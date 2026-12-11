use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use crate::{NodeId, PublicKey, SigningSeed, random_bytes, sys};

/// Number of initiator handshake sequence numbers reserved per durable `fsync` lease.
///
/// On sudden crash (`SIGKILL` / power loss), recovery starts at `persisted_ceiling + 1`,
/// guaranteeing strict monotonicity while reducing flash/disk `fsync` wear by `64x`.
/// On graceful shutdown, `flush_leases` checkpoints the exact highest used sequence.
pub const SEQ_LEASE_BATCH: u64 = 64;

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

/// Crash-safe durable store for a mesh endpoint's 32-byte ML-DSA-65 signing seed
/// and per-peer monotonic handshake sequence (`seq`) and admission floor (`floor`).
///
/// Layout under `root`:
/// - `identity.seed` (32 bytes, mode `0600` on Unix)
/// - `identity.pub` (1,952 bytes)
/// - `peers/<96-hex-peer-id>.seq` (8-byte big-endian `u64`, reserved initiator seq ceiling)
/// - `peers/<96-hex-peer-id>.floor` (8-byte big-endian `u64`, responder sequence floor)
pub struct DurableStore {
    root: PathBuf,
    peers_dir: PathBuf,
    inner: Mutex<StoreInner>,
    seq_disk_writes: AtomicU64,
}

impl DurableStore {
    pub fn open(root: impl AsRef<Path>) -> io::Result<Self> {
        let root = root.as_ref().to_path_buf();
        let peers_dir = root.join("peers");
        create_private_dir(&root)?;
        create_private_dir(&peers_dir)?;
        Ok(Self {
            root,
            peers_dir,
            inner: Mutex::new(StoreInner::default()),
            seq_disk_writes: AtomicU64::new(0),
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn seed_path(&self) -> PathBuf {
        self.root.join("identity.seed")
    }

    pub fn public_key_path(&self) -> PathBuf {
        self.root.join("identity.pub")
    }

    /// Number of on-disk `.seq` atomic `fsync` writes performed since opening this store.
    pub fn seq_disk_writes(&self) -> u64 {
        self.seq_disk_writes.load(Ordering::Acquire)
    }

    /// Loads the existing 32-byte ML-DSA-65 seed from `identity.seed`, or generates
    /// and atomically persists a fresh seed + `identity.pub` on first boot.
    pub fn load_or_generate_identity(&self) -> io::Result<(SigningSeed, PublicKey)> {
        let seed_path = self.seed_path();
        let pub_path = self.public_key_path();

        if seed_path.exists() {
            let mut raw = fs::read(&seed_path)?;
            if raw.len() != sys::MESH_SEED_SIZE {
                wipe_vec(&mut raw);
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "identity.seed must be exactly 32 bytes",
                ));
            }
            let mut arr = [0u8; sys::MESH_SEED_SIZE];
            arr.copy_from_slice(&raw);
            wipe_vec(&mut raw);
            let seed = SigningSeed::from_bytes(arr);
            unsafe {
                sys::mesh_crypto_wipe(arr.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
            }
            let pk = seed
                .public_key()
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
            if !pub_path.exists() {
                atomic_write(&pub_path, pk.as_bytes(), false)?;
            }
            Ok((seed, pk))
        } else {
            let seed = SigningSeed::generate()
                .map_err(|e| io::Error::other(format!("failed to generate signing seed: {e}")))?;
            let pk = seed
                .public_key()
                .map_err(|e| io::Error::other(format!("failed to derive public key: {e}")))?;
            atomic_write(&seed_path, seed.as_bytes(), true)?;
            atomic_write(&pub_path, pk.as_bytes(), false)?;
            Ok((seed, pk))
        }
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

    /// Non-blocking async version of `reserve_next_seq`: serves 63/64 reservations directly
    /// from RAM with zero task spawn, and offloads the 1-in-64 `fsync` lease refill to
    /// `tokio::task::spawn_blocking` so the UDP event loop never blocks on disk I/O.
    pub async fn reserve_next_seq_async(self: &Arc<Self>, peer_id: NodeId) -> io::Result<u64> {
        if let Some(seq) = self.try_take_cached_seq(&peer_id) {
            return Ok(seq);
        }
        let store = Arc::clone(self);
        tokio::task::spawn_blocking(move || store.reserve_next_seq(&peer_id))
            .await
            .map_err(|e| io::Error::other(format!("sequence persistence task failed: {e}")))?
    }

    /// Checkpoints all active sequence leases down to their exact highest handed-out value.
    /// Safe to call during graceful shutdown so clean restarts do not skip unused lease numbers.
    pub fn flush_leases(&self) -> io::Result<()> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        for (peer_id, lease) in &mut guard.leases {
            let highest_used = lease.next.saturating_sub(1);
            if highest_used < lease.ceiling {
                let path = self.peers_dir.join(format!("{peer_id}.seq"));
                atomic_write(&path, &highest_used.to_be_bytes(), true)?;
                self.seq_disk_writes.fetch_add(1, Ordering::Release);
                lease.ceiling = highest_used;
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

    /// Loads the persisted responder admission floor for `peer_id` (defaults to `1`).
    pub fn load_floor(&self, peer_id: &NodeId) -> io::Result<u64> {
        let path = self.peers_dir.join(format!("{peer_id}.floor"));
        let val = read_u64_or(&path, 1)?.max(1);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let entry = guard.floors.entry(*peer_id).or_insert(val);
        *entry = (*entry).max(val);
        Ok(*entry)
    }

    /// Monotonically raises and fsyncs the responder admission floor for `peer_id`.
    /// Call on `LinkEvent::Floor(floor)` BEFORE polling `M2` onto the network.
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

    /// Non-blocking async version of `raise_floor`: skips redundant writes from RAM cache,
    /// and offloads new floor `fsync`s to `tokio::task::spawn_blocking`.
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

fn create_private_dir(path: &Path) -> io::Result<()> {
    fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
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
        if let Ok(dir) = File::open(parent) {
            let _ = dir.sync_all();
        }
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }
    write_res
}

fn wipe_vec(v: &mut Vec<u8>) {
    if !v.is_empty() {
        unsafe {
            sys::mesh_crypto_wipe(v.as_mut_ptr(), v.len() as u32);
        }
    }
    v.clear();
}
