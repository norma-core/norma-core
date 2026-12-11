use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use crate::{NodeId, PublicKey, SigningSeed, random_bytes, sys};

/// Crash-safe durable store for a mesh endpoint's 32-byte ML-DSA-65 signing seed
/// and per-peer monotonic handshake sequence (`seq`) and admission floor (`floor`).
///
/// Layout under `root`:
/// - `identity.seed` (32 bytes, mode `0600` on Unix)
/// - `identity.pub` (1,952 bytes)
/// - `peers/<96-hex-peer-id>.seq` (8-byte big-endian `u64`, highest reserved initiator seq)
/// - `peers/<96-hex-peer-id>.floor` (8-byte big-endian `u64`, responder sequence floor)
pub struct DurableStore {
    root: PathBuf,
    peers_dir: PathBuf,
}

impl DurableStore {
    pub fn open(root: impl AsRef<Path>) -> io::Result<Self> {
        let root = root.as_ref().to_path_buf();
        let peers_dir = root.join("peers");
        create_private_dir(&root)?;
        create_private_dir(&peers_dir)?;
        Ok(Self { root, peers_dir })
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

    /// Reserves and durably persists the next strictly increasing handshake sequence
    /// number (`>= 1`) for `peer_id`. Call BEFORE `Hub::connect`.
    pub fn reserve_next_seq(&self, peer_id: &NodeId) -> io::Result<u64> {
        let path = self.peers_dir.join(format!("{peer_id}.seq"));
        let current = read_u64_or(&path, 0)?;
        if current >= u64::MAX - 2 {
            return Err(io::Error::other("handshake sequence space exhausted"));
        }
        let next = current + 1;
        atomic_write(&path, &next.to_be_bytes(), true)?;
        Ok(next)
    }

    /// Loads the persisted responder admission floor for `peer_id` (defaults to `1`).
    pub fn load_floor(&self, peer_id: &NodeId) -> io::Result<u64> {
        let path = self.peers_dir.join(format!("{peer_id}.floor"));
        Ok(read_u64_or(&path, 1)?.max(1))
    }

    /// Monotonically raises and fsyncs the responder admission floor for `peer_id`.
    /// Call on `LinkEvent::Floor(floor)` BEFORE polling `M2` onto the network.
    pub fn raise_floor(&self, peer_id: &NodeId, floor: u64) -> io::Result<()> {
        let path = self.peers_dir.join(format!("{peer_id}.floor"));
        let current = read_u64_or(&path, 1)?;
        let target = floor.max(current).max(1);
        atomic_write(&path, &target.to_be_bytes(), true)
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
