use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

use crate::{NodeId, PublicKey, SigningSeed, canonicalize_socket_addr, random_bytes, sys};

/// Root seed filename shared with NormFS / Station (`<data_dir>/.crypto_seed`).
pub const ROOT_CRYPTO_SEED_FILE: &str = ".crypto_seed";

const STORE_LOCK_FILE: &str = ".store.lock";

/// Number of initiator handshake sequence numbers reserved per durable `fsync` lease.
///
/// On sudden crash (`SIGKILL` / power loss), recovery starts at `persisted_ceiling + 1`,
/// guaranteeing strict monotonicity while reducing flash/disk `fsync` wear by `64x`.
/// On graceful shutdown, `flush_leases` checkpoints the exact highest used sequence.
pub const SEQ_LEASE_BATCH: u64 = 64;

static ACTIVE_STORE_PATHS: LazyLock<Mutex<HashSet<PathBuf>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

#[derive(Clone, Copy, Debug)]
struct SeqLease {
    next: u64,
    ceiling: u64,
}

#[derive(Default)]
struct StoreInner {
    leases: HashMap<NodeId, SeqLease>,
    floors: HashMap<NodeId, u64>,
}

/// Persisted peer identity and learned out-of-list endpoint hints loaded on restart.
#[derive(Clone, Debug)]
pub struct SavedPeer {
    pub public_key: PublicKey,
    pub name: Option<String>,
    pub relays: Vec<SocketAddr>,
    pub tcp_relays: Vec<SocketAddr>,
    pub direct_addrs: Vec<SocketAddr>,
}

/// Crash-safe single-writer durable store for a mesh endpoint's root `.crypto_seed`
/// (from which the isolated `"mesh.signing.mldsa65.v1"` subkey is derived), dynamically
/// enrolled peer public keys & relay hints, and per-peer monotonic `seq` / `floor` counters.
///
/// Layout under `root`:
/// - `.store.lock` (exclusive non-blocking writer lock held for lifetime of `DurableStore`)
/// - `.crypto_seed` (32 bytes, mode `0600`, `O_CREAT | O_EXCL` compatible with NormFS)
/// - `identity.pub` (1,952 bytes, derived mesh ML-DSA-65 public key)
/// - `peers/<96-hex-peer-id>.pub` (1,952 bytes, self-certifying ML-DSA-65 public key)
/// - `peers/<96-hex-peer-id>.meta` (optional name + learned out-of-list relay/direct hints)
/// - `peers/<96-hex-peer-id>.seq` (8-byte big-endian `u64`, reserved initiator seq ceiling)
/// - `peers/<96-hex-peer-id>.floor` (8-byte big-endian `u64`, responder sequence floor)
pub struct DurableStore {
    root: PathBuf,
    canonical_root: PathBuf,
    seed_dir: PathBuf,
    peers_dir: PathBuf,
    _lock_file: File,
    inner: Mutex<StoreInner>,
    seq_disk_writes: AtomicU64,
}

impl Drop for DurableStore {
    fn drop(&mut self) {
        let mut active = ACTIVE_STORE_PATHS.lock().unwrap_or_else(|e| e.into_inner());
        active.remove(&self.canonical_root);
    }
}

impl DurableStore {
    pub fn open(root: impl AsRef<Path>) -> io::Result<Self> {
        let root = root.as_ref().to_path_buf();
        Self::open_with_seed_dir(&root, &root)
    }

    /// Opens `state_dir` for mesh durable state while sharing `<seed_dir>/.crypto_seed`
    /// with an existing Station / NormFS data directory (preserving an existing external
    /// `seed_dir`'s permissions untouched). Enforces one active writer per `state_dir`.
    pub fn open_with_seed_dir(
        state_dir: impl AsRef<Path>,
        seed_dir: impl AsRef<Path>,
    ) -> io::Result<Self> {
        let root = state_dir.as_ref().to_path_buf();
        let seed_dir = seed_dir.as_ref().to_path_buf();
        let peers_dir = root.join("peers");

        ensure_owned_private_dir(&root)?;
        if seed_dir != root {
            ensure_external_dir_exists(&seed_dir)?;
        }
        ensure_owned_private_dir(&peers_dir)?;

        let canonical_root = fs::canonicalize(&root)?;
        let lock_path = root.join(STORE_LOCK_FILE);
        let lock_file = open_and_try_lock(&lock_path)?;

        {
            let mut active = ACTIVE_STORE_PATHS.lock().unwrap_or_else(|e| e.into_inner());
            if !active.insert(canonical_root.clone()) {
                return Err(io::Error::new(
                    io::ErrorKind::WouldBlock,
                    format!(
                        "mesh state directory {} is already open by another DurableStore writer",
                        root.display()
                    ),
                ));
            }
        }

        Ok(Self {
            root,
            canonical_root,
            seed_dir,
            peers_dir,
            _lock_file: lock_file,
            inner: Mutex::new(StoreInner::default()),
            seq_disk_writes: AtomicU64::new(0),
        })
    }

    /// Reads an already-initialized mesh public key without acquiring `.store.lock`
    /// or modifying directory permissions/files (e.g. for `mesh-node address` while
    /// a live `mesh-node run` daemon holds the exclusive writer lock).
    pub fn read_only_identity(
        state_dir: impl AsRef<Path>,
        seed_dir: Option<&Path>,
    ) -> io::Result<Option<PublicKey>> {
        let root = state_dir.as_ref();
        let sd = seed_dir.unwrap_or(root);
        let seed_path = sd.join(ROOT_CRYPTO_SEED_FILE);
        if seed_path.is_file() {
            let seed = derive_from_root_file(&seed_path)?;
            let pk = seed
                .public_key()
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
            return Ok(Some(pk));
        }
        let legacy = root.join("identity.seed");
        if legacy.is_file() {
            let seed = load_legacy_seed_file(&legacy)?;
            let pk = seed
                .public_key()
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
            return Ok(Some(pk));
        }
        let pub_path = root.join("identity.pub");
        if pub_path.is_file() {
            let raw = fs::read(&pub_path)?;
            let pk = PublicKey::try_from_slice(&raw)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
            return Ok(Some(pk));
        }
        Ok(None)
    }

    /// Reads persisted peers under `<state_dir>/peers/` without acquiring `.store.lock`.
    pub fn inspect_saved_peers(state_dir: impl AsRef<Path>) -> io::Result<Vec<SavedPeer>> {
        read_saved_peers_from_dir(&state_dir.as_ref().join("peers"))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Path to the 32-byte root `.crypto_seed` (`0600`).
    pub fn seed_path(&self) -> PathBuf {
        self.seed_dir.join(ROOT_CRYPTO_SEED_FILE)
    }

    fn legacy_seed_path(&self) -> PathBuf {
        self.root.join("identity.seed")
    }

    pub fn public_key_path(&self) -> PathBuf {
        self.root.join("identity.pub")
    }

    /// Number of on-disk `.seq` atomic `fsync` writes performed since opening this store.
    pub fn seq_disk_writes(&self) -> u64 {
        self.seq_disk_writes.load(Ordering::Acquire)
    }

    /// Loads `<seed_dir>/.crypto_seed` (or creates it atomically with `O_CREAT | O_EXCL`
    /// so concurrent NormFS/Station startup never clobbers an existing seed), derives the
    /// isolated `"mesh.signing.mldsa65.v1"` 32-byte ML-DSA-65 signing seed, and wipes the
    /// temporary root buffer immediately. Falls back to legacy `identity.seed` if present.
    pub fn load_or_generate_identity(&self) -> io::Result<(SigningSeed, PublicKey)> {
        let crypto_seed_path = self.seed_path();
        let legacy_path = self.legacy_seed_path();
        let pub_path = self.public_key_path();

        let seed = if crypto_seed_path.exists() {
            derive_from_root_file(&crypto_seed_path)?
        } else if legacy_path.exists() {
            load_legacy_seed_file(&legacy_path)?
        } else {
            create_or_load_root_seed(&crypto_seed_path)?
        };

        let pk = seed
            .public_key()
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
        atomic_write(&pub_path, pk.as_bytes(), false)?;
        Ok((seed, pk))
    }

    /// Persists a dynamically verified peer public key and any learned out-of-list
    /// relay / direct hints. Self-certifying consistency (`pk.node_id()`) is intrinsic.
    pub fn save_peer(
        &self,
        pk: &PublicKey,
        name: Option<&str>,
        relays: &[SocketAddr],
        tcp_relays: &[SocketAddr],
        direct_addrs: &[SocketAddr],
    ) -> io::Result<()> {
        let pid = pk.node_id();
        let pub_path = self.peers_dir.join(format!("{pid}.pub"));
        atomic_write(&pub_path, pk.as_bytes(), false)?;

        let meta_path = self.peers_dir.join(format!("{pid}.meta"));
        let mut meta = String::new();
        if let Some(n) = name
            && !n.trim().is_empty()
        {
            let clean: String = n
                .trim()
                .chars()
                .filter(|c| !matches!(c, '\r' | '\n'))
                .take(64)
                .collect();
            if !clean.is_empty() {
                meta.push_str("name=");
                meta.push_str(&clean);
                meta.push('\n');
            }
        }
        for &r in relays {
            meta.push_str(&format!("relay={}\n", canonicalize_socket_addr(r)));
        }
        for &tr in tcp_relays {
            meta.push_str(&format!("tcp={}\n", canonicalize_socket_addr(tr)));
        }
        for &d in direct_addrs {
            meta.push_str(&format!("direct={}\n", canonicalize_socket_addr(d)));
        }
        if !meta.is_empty() || meta_path.exists() {
            atomic_write(&meta_path, meta.as_bytes(), false)?;
        }
        Ok(())
    }

    pub async fn save_peer_async(
        self: &Arc<Self>,
        pk: PublicKey,
        name: Option<String>,
        relays: Vec<SocketAddr>,
        tcp_relays: Vec<SocketAddr>,
        direct_addrs: Vec<SocketAddr>,
    ) -> io::Result<()> {
        let store = Arc::clone(self);
        tokio::task::spawn_blocking(move || {
            store.save_peer(&pk, name.as_deref(), &relays, &tcp_relays, &direct_addrs)
        })
        .await
        .map_err(|e| io::Error::other(format!("save_peer task failed: {e}")))?
    }

    /// Loads all previously enrolled peers from `peers/*.pub`, strictly verifying
    /// `pk.node_id() == filename_id` (`R2` defense-in-depth against disk tampering).
    pub fn load_saved_peers(&self) -> io::Result<Vec<SavedPeer>> {
        read_saved_peers_from_dir(&self.peers_dir)
    }

    fn try_take_cached_seq(&self, peer_id: &NodeId) -> Option<u64> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(lease) = guard.leases.get_mut(peer_id)
            && lease.next <= lease.ceiling
        {
            let seq = lease.next;
            lease.next += 1;
            return Some(seq);
        }
        None
    }

    /// Reserves the next strictly increasing handshake sequence number (`>= 1`) for `peer_id`,
    /// amortizing disk `fsync`s across `SEQ_LEASE_BATCH` (`64`) reservations.
    pub fn reserve_next_seq(&self, peer_id: &NodeId) -> io::Result<u64> {
        if let Some(seq) = self.try_take_cached_seq(peer_id) {
            return Ok(seq);
        }

        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(lease) = guard.leases.get_mut(peer_id)
            && lease.next <= lease.ceiling
        {
            let seq = lease.next;
            lease.next += 1;
            return Ok(seq);
        }

        let path = self.peers_dir.join(format!("{peer_id}.seq"));
        let disk_val = read_u64_or(&path, 0)?;
        let base_used = match guard.leases.get(peer_id) {
            Some(lease) => lease.ceiling.max(disk_val),
            None => disk_val,
        };
        let max_safe = u64::MAX - 2;
        if base_used >= max_safe {
            return Err(io::Error::other("handshake sequence space exhausted"));
        }
        let new_ceiling = base_used.saturating_add(SEQ_LEASE_BATCH).min(max_safe);
        atomic_write(&path, &new_ceiling.to_be_bytes(), true)?;
        self.seq_disk_writes.fetch_add(1, Ordering::Release);

        let seq = base_used + 1;
        guard.leases.insert(
            *peer_id,
            SeqLease {
                next: seq + 1,
                ceiling: new_ceiling,
            },
        );
        Ok(seq)
    }

    pub async fn reserve_next_seq_async(self: &Arc<Self>, peer_id: NodeId) -> io::Result<u64> {
        if let Some(seq) = self.try_take_cached_seq(&peer_id) {
            return Ok(seq);
        }
        let store = Arc::clone(self);
        tokio::task::spawn_blocking(move || store.reserve_next_seq(&peer_id))
            .await
            .map_err(|e| io::Error::other(format!("sequence persistence task failed: {e}")))?
    }

    pub fn flush_leases(&self) -> io::Result<()> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        for (peer_id, lease) in &mut guard.leases {
            let highest_used = lease.next.saturating_sub(1);
            if highest_used < lease.ceiling {
                let path = self.peers_dir.join(format!("{peer_id}.seq"));
                let disk_val = read_u64_or(&path, 0)?;
                // Never roll back a higher ceiling observed on disk.
                if disk_val <= lease.ceiling {
                    atomic_write(&path, &highest_used.to_be_bytes(), true)?;
                    self.seq_disk_writes.fetch_add(1, Ordering::Release);
                    lease.ceiling = highest_used;
                } else {
                    lease.ceiling = disk_val;
                    lease.next = disk_val.saturating_add(1);
                }
            }
        }
        Ok(())
    }

    pub async fn flush_leases_async(self: &Arc<Self>) -> io::Result<()> {
        let store = Arc::clone(self);
        tokio::task::spawn_blocking(move || store.flush_leases())
            .await
            .map_err(|e| io::Error::other(format!("flush_leases task failed: {e}")))?
    }

    pub fn load_floor(&self, peer_id: &NodeId) -> io::Result<u64> {
        let path = self.peers_dir.join(format!("{peer_id}.floor"));
        let val = read_u64_or(&path, 1)?.max(1);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let entry = guard.floors.entry(*peer_id).or_insert(val);
        *entry = (*entry).max(val);
        Ok(*entry)
    }

    pub fn raise_floor(&self, peer_id: &NodeId, floor: u64) -> io::Result<()> {
        let target = floor.max(1);
        {
            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(&cached) = guard.floors.get(peer_id)
                && cached >= target
            {
                return Ok(());
            }
        }
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let path = self.peers_dir.join(format!("{peer_id}.floor"));
        let disk_cur = read_u64_or(&path, 1)?.max(1);
        let current = guard
            .floors
            .get(peer_id)
            .copied()
            .unwrap_or(1)
            .max(disk_cur);
        if target > current {
            atomic_write(&path, &target.to_be_bytes(), true)?;
            guard.floors.insert(*peer_id, target);
        } else {
            guard.floors.insert(*peer_id, current);
        }
        Ok(())
    }

    pub async fn raise_floor_async(
        self: &Arc<Self>,
        peer_id: NodeId,
        floor: u64,
    ) -> io::Result<()> {
        let target = floor.max(1);
        {
            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(&cached) = guard.floors.get(&peer_id)
                && cached >= target
            {
                return Ok(());
            }
        }
        let store = Arc::clone(self);
        tokio::task::spawn_blocking(move || store.raise_floor(&peer_id, target))
            .await
            .map_err(|e| io::Error::other(format!("floor persistence task failed: {e}")))?
    }
}

fn read_saved_peers_from_dir(peers_dir: &Path) -> io::Result<Vec<SavedPeer>> {
    let mut out = Vec::new();
    let entries = match fs::read_dir(peers_dir) {
        Ok(e) => e,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(out),
        Err(err) => return Err(err),
    };
    for entry_res in entries {
        let entry = entry_res?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("pub") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let Ok(expected_id) = NodeId::from_hex(stem) else {
            continue;
        };
        let raw = fs::read(&path)?;
        let Ok(arr): Result<[u8; sys::MESH_PK_SIZE], _> = raw.try_into() else {
            continue;
        };
        let public_key = PublicKey::from_bytes(arr);
        if public_key.node_id() != expected_id {
            continue;
        }

        let mut name = None;
        let mut relays = Vec::new();
        let mut tcp_relays = Vec::new();
        let mut direct_addrs = Vec::new();
        let meta_path = peers_dir.join(format!("{expected_id}.meta"));
        if let Ok(meta_str) = fs::read_to_string(&meta_path) {
            for line in meta_str.lines() {
                if let Some((k, v)) = line.split_once('=') {
                    match k {
                        "name" if !v.trim().is_empty() => name = Some(v.trim().to_string()),
                        "relay" => {
                            if let Ok(a) = v.trim().parse::<SocketAddr>() {
                                let c = canonicalize_socket_addr(a);
                                if !relays.contains(&c) {
                                    relays.push(c);
                                }
                            }
                        }
                        "tcp" => {
                            if let Ok(a) = v.trim().parse::<SocketAddr>() {
                                let c = canonicalize_socket_addr(a);
                                if !tcp_relays.contains(&c) {
                                    tcp_relays.push(c);
                                }
                            }
                        }
                        "direct" => {
                            if let Ok(a) = v.trim().parse::<SocketAddr>() {
                                let c = canonicalize_socket_addr(a);
                                if !direct_addrs.contains(&c) {
                                    direct_addrs.push(c);
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
        }
        out.push(SavedPeer {
            public_key,
            name,
            relays,
            tcp_relays,
            direct_addrs,
        });
    }
    out.sort_by_key(|p| p.public_key.node_id().0);
    Ok(out)
}

fn open_and_try_lock(lock_path: &Path) -> io::Result<File> {
    let mut opts = OpenOptions::new();
    opts.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let f = opts.open(lock_path)?;
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let rc = unsafe { sys::mesh_ffi_try_lock_fd(f.as_raw_fd()) };
        if rc != 0 {
            return Err(io::Error::new(
                io::ErrorKind::WouldBlock,
                format!(
                    "mesh state lock {} is already held by another process",
                    lock_path.display()
                ),
            ));
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::io::AsRawHandle;
        let rc = unsafe { sys::mesh_ffi_try_lock_handle(f.as_raw_handle()) };
        if rc != 0 {
            return Err(io::Error::new(
                io::ErrorKind::WouldBlock,
                format!(
                    "mesh state lock {} is already held by another process",
                    lock_path.display()
                ),
            ));
        }
    }
    Ok(f)
}

fn read_exact_seed_file(path: &Path, label: &str) -> io::Result<[u8; sys::MESH_SEED_SIZE]> {
    use std::io::Read;

    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let nofollow = unsafe { sys::mesh_ffi_o_nofollow() };
        if nofollow != 0 {
            opts.custom_flags(nofollow);
        }
    }
    let mut f = opts.open(path)?;
    if !f.metadata()?.file_type().is_file() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("{label} must be a regular file"),
        ));
    }

    let mut scratch = [0u8; sys::MESH_SEED_SIZE + 1];
    let mut filled = 0usize;
    while filled < scratch.len() {
        match f.read(&mut scratch[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => {
                unsafe {
                    sys::mesh_crypto_wipe(scratch.as_mut_ptr(), scratch.len() as u32);
                }
                return Err(err);
            }
        }
    }
    if filled != sys::MESH_SEED_SIZE {
        unsafe {
            sys::mesh_crypto_wipe(scratch.as_mut_ptr(), scratch.len() as u32);
        }
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("{label} must be exactly 32 bytes"),
        ));
    }
    let mut out = [0u8; sys::MESH_SEED_SIZE];
    out.copy_from_slice(&scratch[..sys::MESH_SEED_SIZE]);
    unsafe {
        sys::mesh_crypto_wipe(scratch.as_mut_ptr(), scratch.len() as u32);
    }
    Ok(out)
}

fn derive_from_root_file(path: &Path) -> io::Result<SigningSeed> {
    let mut root_arr = read_exact_seed_file(path, ".crypto_seed")?;
    let seed = SigningSeed::derive_from_root(&root_arr);
    unsafe {
        sys::mesh_crypto_wipe(root_arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
    }
    Ok(seed)
}

fn load_legacy_seed_file(path: &Path) -> io::Result<SigningSeed> {
    let mut arr = read_exact_seed_file(path, "identity.seed")?;
    let seed = SigningSeed::from_bytes(arr);
    unsafe {
        sys::mesh_crypto_wipe(arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
    }
    Ok(seed)
}

/// Atomically creates `.crypto_seed` with `O_CREAT | O_EXCL` (`create_new(true)`, mode `0600`)
/// matching `normfs_seed_save`: if a concurrent NormFS open wins the race (`AlreadyExists`),
/// loads the winner's seed instead of overwriting it.
fn create_or_load_root_seed(path: &Path) -> io::Result<SigningSeed> {
    let mut root_arr = [0u8; sys::MESH_SEED_SIZE];
    random_bytes(&mut root_arr)
        .map_err(|e| io::Error::other(format!("failed to generate .crypto_seed: {e}")))?;

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    match opts.open(path) {
        Ok(mut f) => {
            let write_res = (|| -> io::Result<()> {
                f.write_all(&root_arr)?;
                f.sync_all()?;
                if let Some(parent) = path.parent() {
                    sync_parent_dir(parent)?;
                }
                Ok(())
            })();
            let seed = SigningSeed::derive_from_root(&root_arr);
            unsafe {
                sys::mesh_crypto_wipe(root_arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
            }
            write_res?;
            Ok(seed)
        }
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {
            unsafe {
                sys::mesh_crypto_wipe(root_arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
            }
            derive_from_root_file(path)
        }
        Err(err) => {
            unsafe {
                sys::mesh_crypto_wipe(root_arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
            }
            Err(err)
        }
    }
}

/// Ensures a mesh-owned directory (`state_dir` or `state_dir/peers`) exists with `0700` mode.
fn ensure_owned_private_dir(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true).mode(0o700);
        builder.create(path)?;
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(path)?;
    }
    Ok(())
}

/// Ensures an external `--seed-dir` exists without ever altering permissions on an
/// already-existing directory (preserving Station service group permissions such as `0750`).
fn ensure_external_dir_exists(path: &Path) -> io::Result<()> {
    if path.is_dir() {
        return Ok(());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true).mode(0o700);
        builder.create(path)?;
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(path)?;
    }
    Ok(())
}

fn sync_parent_dir(parent: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        let dir = File::open(parent)?;
        dir.sync_all()?;
    }
    #[cfg(not(unix))]
    {
        let _ = parent;
    }
    Ok(())
}

fn read_u64_or(path: &Path, default: u64) -> io::Result<u64> {
    match fs::read(path) {
        Ok(bytes) => {
            let arr: [u8; 8] = bytes.try_into().map_err(|_| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("expected 8-byte u64 in {}", path.display()),
                )
            })?;
            Ok(u64::from_be_bytes(arr))
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(default),
        Err(err) => Err(err),
    }
}

fn atomic_write(path: &Path, data: &[u8], secret_perms: bool) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "path has no parent"))?;
    let mut suffix = [0u8; 8];
    random_bytes(&mut suffix).map_err(|e| io::Error::other(e.to_string()))?;
    let hex_suffix = u64::from_be_bytes(suffix);
    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("state");
    let tmp_path = parent.join(format!(".{file_name}.{hex_suffix:016x}.tmp"));

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(if secret_perms { 0o600 } else { 0o644 });
    }
    let write_res = (|| -> io::Result<()> {
        let mut f = opts.open(&tmp_path)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp_path, path)?;
        sync_parent_dir(parent)?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}
