use aws_lc_sys as _;

pub mod address;
pub mod chunk;
pub mod service;
pub mod store;
pub mod stream;
pub mod sys;

pub use address::{
    DEFAULT_RELAY_HOSTS, DEFAULT_TCP_RELAY_HOSTS, InviteSecret, MeshAddress, decode_b64url,
    encode_b64url,
};

use std::fmt;
use std::mem::MaybeUninit;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

pub const UDP_CAP: usize = sys::MESH_UDP_CAP;
pub const CHUNK_CAP: usize = sys::MESH_CHUNK;
pub const RECORD_MAX_PLAINTEXT: usize = sys::MESH_RECORD_MAX_PLAINTEXT;
pub const DATA_HEADER_SIZE: usize = sys::MESH_DATA_HEADER_SIZE;
pub const RELAY_HELLO_SIZE: usize = sys::MESH_RELAY_HELLO_SIZE;
pub const RELAY_BIND_SIZE: usize = sys::MESH_RELAY_BIND_SIZE;
pub const RELAY_FORWARD_HEADER_SIZE: usize = sys::MESH_RELAY_FORWARD_HEADER_SIZE;
pub const RELAY_MAX_INNER: usize = sys::MESH_RELAY_MAX_INNER;
pub const RELAY_TTL_MS: u64 = sys::MESH_RELAY_TTL_MS;
pub const RELAY_MAX_SLOTS: u32 = sys::MESH_RELAY_MAX_SLOTS;
pub const ENROLL_HELLO_SIZE: usize = sys::MESH_ENROLL_HELLO_SIZE;
pub const ENROLL_PUSH_SIZE: usize = sys::MESH_ENROLL_PUSH_SIZE;
pub const ENROLL_REPLY_SIZE: usize = sys::MESH_ENROLL_REPLY_SIZE;
pub const ENROLL_PART_SIZE: usize = sys::MESH_ENROLL_PART_SIZE;

/// Default node-wide multi-key AEAD verification attempt horizon (`2^50` attempts).
///
/// `mesh_aggregate` counts every AEAD verification attempt across the lifetime of a
/// `mesh_node` (including valid records) to bound multi-user ChaCha20-Poly1305 tag
/// forgery advantage (`<= q / 2^128 < 2^-78` at `q = 2^50`) while supporting over
/// `1.15 Exabytes` of traffic without process restart.
pub const DEFAULT_VERIFY_HORIZON: u64 = 1u64 << 50;

/// Minimum `verify_horizon` accepted by `MeshService` so a misconfigured small ceiling
/// cannot self-DoS normal encrypted traffic (since `mesh_aggregate` counts every AEAD open).
pub const MIN_VERIFY_HORIZON: u64 = 65_536;

/// Suspend-aware monotonic millisecond clock (`>= 1`) satisfying `mesh.h`'s contract
/// that elapsed session time includes time spent while the host OS is suspended
/// (`CLOCK_BOOTTIME` on Linux, `mach_continuous_time`-backed `CLOCK_MONOTONIC` on macOS,
/// `GetTickCount64` on Windows), clamped with an atomic high-water mark.
pub struct MonotonicClock {
    boot_origin_ms: Option<u64>,
    fallback_origin: Instant,
    extra_offset_ms: AtomicU64,
    high_water_ms: AtomicU64,
}

impl MonotonicClock {
    pub fn new() -> Self {
        Self {
            boot_origin_ms: Self::read_os_continuous_ms(),
            fallback_origin: Instant::now(),
            extra_offset_ms: AtomicU64::new(0),
            high_water_ms: AtomicU64::new(1),
        }
    }

    fn read_os_continuous_ms() -> Option<u64> {
        let mut val = 0u64;
        let rc = unsafe { sys::mesh_ffi_continuous_ms(&mut val) };
        if rc == 0 { Some(val) } else { None }
    }

    /// Returns strictly non-decreasing elapsed milliseconds (`>= 1`) since clock creation,
    /// including OS suspend/hibernate duration.
    pub fn now_ms(&self) -> u64 {
        let base_elapsed = match (self.boot_origin_ms, Self::read_os_continuous_ms()) {
            (Some(origin), Some(cur)) => cur.saturating_sub(origin),
            _ => u64::try_from(self.fallback_origin.elapsed().as_millis()).unwrap_or(u64::MAX - 1),
        };
        let offset = self.extra_offset_ms.load(Ordering::Relaxed);
        let candidate = base_elapsed.saturating_add(offset).saturating_add(1);
        let prev = self.high_water_ms.fetch_max(candidate, Ordering::AcqRel);
        candidate.max(prev)
    }

    /// Advances the clock forward by `delta_ms` (e.g., to simulate OS suspend in tests).
    pub fn advance_by_ms(&self, delta_ms: u64) {
        self.extra_offset_ms.fetch_add(delta_ms, Ordering::AcqRel);
    }
}

impl Default for MonotonicClock {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MeshError {
    Rejected,
    Busy,
    Timeout,
    InvalidArgument(&'static str),
}

impl fmt::Display for MeshError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Rejected => write!(f, "mesh operation rejected"),
            Self::Busy => write!(f, "mesh resource busy"),
            Self::Timeout => write!(f, "mesh operation timed out"),
            Self::InvalidArgument(msg) => write!(f, "invalid mesh argument: {msg}"),
        }
    }
}

impl std::error::Error for MeshError {}

pub fn random_bytes(out: &mut [u8]) -> Result<(), MeshError> {
    if out.is_empty() {
        return Ok(());
    }
    let len =
        u32::try_from(out.len()).map_err(|_| MeshError::InvalidArgument("buffer too large"))?;
    let rc = unsafe { sys::mesh_crypto_random(out.as_mut_ptr(), len) };
    if rc == sys::MESH_OK {
        Ok(())
    } else {
        Err(MeshError::Rejected)
    }
}

fn encode_hex(bytes: &[u8], f: &mut fmt::Formatter<'_>) -> fmt::Result {
    for b in bytes {
        write!(f, "{b:02x}")?;
    }
    Ok(())
}

fn decode_hex<const N: usize>(s: &str) -> Result<[u8; N], MeshError> {
    if s.len() != N * 2 {
        return Err(MeshError::InvalidArgument("unexpected hex string length"));
    }
    let mut out = [0u8; N];
    let raw = s.as_bytes();
    for (i, slot) in out.iter_mut().enumerate() {
        let hi = hex_nibble(raw[i * 2])?;
        let lo = hex_nibble(raw[i * 2 + 1])?;
        *slot = (hi << 4) | lo;
    }
    Ok(out)
}

fn hex_nibble(b: u8) -> Result<u8, MeshError> {
    match b {
        b'0'..=b'9' => Ok(b - b'0'),
        b'a'..=b'f' => Ok(b - b'a' + 10),
        b'A'..=b'F' => Ok(b - b'A' + 10),
        _ => Err(MeshError::InvalidArgument("invalid hex character")),
    }
}

/// 32-byte ML-DSA-65 signing seed; wiped via `mesh_crypto_wipe` on drop.
pub struct SigningSeed([u8; sys::MESH_SEED_SIZE]);

impl SigningSeed {
    pub fn generate() -> Result<Self, MeshError> {
        let mut seed = [0u8; sys::MESH_SEED_SIZE];
        random_bytes(&mut seed)?;
        Ok(Self(seed))
    }

    pub fn from_bytes(bytes: [u8; sys::MESH_SEED_SIZE]) -> Self {
        Self(bytes)
    }

    /// Derives an isolated 32-byte ML-DSA-65 mesh signing seed from a 32-byte root
    /// `.crypto_seed` using HKDF-SHA-384 with domain `"mesh.signing.mldsa65.v1"`.
    pub fn derive_from_root(root_seed: &[u8; sys::MESH_SEED_SIZE]) -> Self {
        let mut derived = Self([0u8; sys::MESH_SEED_SIZE]);
        unsafe {
            sys::mesh_seed_derive(derived.0.as_mut_ptr(), root_seed.as_ptr());
        }
        derived
    }

    pub fn as_bytes(&self) -> &[u8; sys::MESH_SEED_SIZE] {
        &self.0
    }

    pub fn public_key(&self) -> Result<PublicKey, MeshError> {
        let mut pk = [0u8; sys::MESH_PK_SIZE];
        let rc = unsafe { sys::mesh_crypto_sign_public_key(pk.as_mut_ptr(), self.0.as_ptr()) };
        if rc == sys::MESH_OK {
            Ok(PublicKey(pk))
        } else {
            Err(MeshError::Rejected)
        }
    }
}

impl Drop for SigningSeed {
    fn drop(&mut self) {
        unsafe {
            sys::mesh_crypto_wipe(self.0.as_mut_ptr(), sys::MESH_SEED_SIZE as u32);
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct PublicKey([u8; sys::MESH_PK_SIZE]);

impl PublicKey {
    pub const SIZE: usize = sys::MESH_PK_SIZE;

    pub fn from_bytes(bytes: [u8; sys::MESH_PK_SIZE]) -> Self {
        Self(bytes)
    }

    pub fn try_from_slice(slice: &[u8]) -> Result<Self, MeshError> {
        let arr: [u8; sys::MESH_PK_SIZE] = slice
            .try_into()
            .map_err(|_| MeshError::InvalidArgument("invalid ML-DSA-65 public key length"))?;
        Ok(Self(arr))
    }

    pub fn as_bytes(&self) -> &[u8; sys::MESH_PK_SIZE] {
        &self.0
    }

    pub fn node_id(&self) -> NodeId {
        let mut id = [0u8; sys::MESH_ID_SIZE];
        unsafe {
            sys::mesh_identity(id.as_mut_ptr(), self.0.as_ptr());
        }
        NodeId(id)
    }
}

impl fmt::Debug for PublicKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "PublicKey({})", self.node_id())
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId(pub [u8; sys::MESH_ID_SIZE]);

impl NodeId {
    pub const ZERO: Self = Self([0u8; sys::MESH_ID_SIZE]);

    pub fn from_hex(s: &str) -> Result<Self, MeshError> {
        decode_hex(s).map(Self)
    }

    pub fn as_bytes(&self) -> &[u8; sys::MESH_ID_SIZE] {
        &self.0
    }
}

impl fmt::Display for NodeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        encode_hex(&self.0, f)
    }
}

impl fmt::Debug for NodeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "NodeId({self})")
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct CircuitId(pub [u8; sys::MESH_RELAY_CIRCUIT_SIZE]);

impl CircuitId {
    pub fn from_hex(s: &str) -> Result<Self, MeshError> {
        decode_hex(s).map(Self)
    }

    pub fn as_bytes(&self) -> &[u8; sys::MESH_RELAY_CIRCUIT_SIZE] {
        &self.0
    }
}

impl fmt::Display for CircuitId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        encode_hex(&self.0, f)
    }
}

impl fmt::Debug for CircuitId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "CircuitId({self})")
    }
}

/// Normalizes an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) into canonical IPv4,
/// matching `mesh_path_encode`'s R1 canonical route rule.
pub fn canonicalize_socket_addr(addr: SocketAddr) -> SocketAddr {
    match addr {
        SocketAddr::V4(_) => addr,
        SocketAddr::V6(v6) => match v6.ip().to_ipv4_mapped() {
            Some(v4) => SocketAddr::new(IpAddr::V4(v4), v6.port()),
            None => SocketAddr::V6(v6),
        },
    }
}

fn addr_to_raw(addr: SocketAddr) -> (u8, [u8; 16], u16) {
    match canonicalize_socket_addr(addr) {
        SocketAddr::V4(v4) => {
            let mut buf = [0u8; 16];
            buf[..4].copy_from_slice(&v4.ip().octets());
            (4, buf, v4.port())
        }
        SocketAddr::V6(v6) => (6, v6.ip().octets(), v6.port()),
    }
}

fn raw_to_addr(family: u8, ip: &[u8; 16], port: u16) -> Result<SocketAddr, MeshError> {
    match family {
        4 => {
            let v4 = Ipv4Addr::new(ip[0], ip[1], ip[2], ip[3]);
            Ok(SocketAddr::new(IpAddr::V4(v4), port))
        }
        6 => {
            let v6 = Ipv6Addr::from(*ip);
            Ok(SocketAddr::new(IpAddr::V6(v6), port))
        }
        _ => Err(MeshError::Rejected),
    }
}

/// Canonical R1 encoded path (`80..=168` bytes), stack-allocated.
#[derive(Clone, Copy)]
pub struct EncodedPath {
    buf: [u8; sys::MESH_PATH_MAX_SIZE],
    len: usize,
}

impl PartialEq for EncodedPath {
    fn eq(&self, other: &Self) -> bool {
        self.as_bytes() == other.as_bytes()
    }
}

impl Eq for EncodedPath {}

impl fmt::Debug for EncodedPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.decode() {
            Ok(dec) => f
                .debug_struct("EncodedPath")
                .field("local", &dec.local)
                .field("remote", &dec.remote)
                .field("label_len", &dec.label_len)
                .finish(),
            Err(_) => write!(f, "EncodedPath(<{} bytes>)", self.len),
        }
    }
}

impl EncodedPath {
    pub fn from_raw(bytes: &[u8]) -> Result<Self, MeshError> {
        if bytes.is_empty() || bytes.len() > sys::MESH_PATH_MAX_SIZE {
            return Err(MeshError::InvalidArgument("invalid encoded path length"));
        }
        let mut buf = [0u8; sys::MESH_PATH_MAX_SIZE];
        buf[..bytes.len()].copy_from_slice(bytes);
        let candidate = Self {
            buf,
            len: bytes.len(),
        };
        let _ = candidate.decode()?;
        Ok(candidate)
    }

    pub fn from_sockets(
        socket_id: &[u8; 16],
        interface_index: u32,
        local: SocketAddr,
        remote: SocketAddr,
        relay_label: &[u8],
    ) -> Result<Self, MeshError> {
        if relay_label.len() > sys::MESH_RELAY_LABEL_MAX {
            return Err(MeshError::InvalidArgument("relay label exceeds 64 bytes"));
        }
        let (lfam, lip, lport) = addr_to_raw(local);
        let (rfam, rip, rport) = addr_to_raw(remote);
        if lfam != rfam {
            return Err(MeshError::InvalidArgument(
                "local and remote address families differ",
            ));
        }
        let mut buf = [0u8; sys::MESH_PATH_MAX_SIZE];
        let mut written = 0u32;
        let label_ptr = if relay_label.is_empty() {
            [0u8; 1].as_ptr()
        } else {
            relay_label.as_ptr()
        };
        let rc = unsafe {
            sys::mesh_path_encode(
                buf.as_mut_ptr(),
                &mut written,
                socket_id.as_ptr(),
                interface_index,
                lfam,
                lip.as_ptr(),
                lport,
                rip.as_ptr(),
                rport,
                label_ptr,
                relay_label.len() as u32,
            )
        };
        if rc != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        Ok(Self {
            buf,
            len: written as usize,
        })
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.buf[..self.len]
    }

    pub fn decode(&self) -> Result<DecodedPath, MeshError> {
        let mut raw = MaybeUninit::<sys::mesh_path>::zeroed();
        let rc =
            unsafe { sys::mesh_path_decode(self.buf.as_ptr(), self.len as u32, raw.as_mut_ptr()) };
        if rc != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        let raw = unsafe { raw.assume_init() };
        let local = raw_to_addr(raw.family, &raw.local, raw.local_port)?;
        let remote = raw_to_addr(raw.family, &raw.remote, raw.remote_port)?;
        Ok(DecodedPath {
            socket_id: raw.socket_id,
            interface_index: raw.interface_index,
            local,
            remote,
            label: raw.label,
            label_len: raw.label_len as usize,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DecodedPath {
    pub socket_id: [u8; 16],
    pub interface_index: u32,
    pub local: SocketAddr,
    pub remote: SocketAddr,
    label: [u8; sys::MESH_RELAY_LABEL_MAX],
    pub label_len: usize,
}

impl DecodedPath {
    pub fn label(&self) -> &[u8] {
        &self.label[..self.label_len]
    }

    pub fn relay_circuit(&self) -> Option<CircuitId> {
        if self.label_len == sys::MESH_RELAY_CIRCUIT_SIZE {
            let mut cid = [0u8; sys::MESH_RELAY_CIRCUIT_SIZE];
            cid.copy_from_slice(&self.label[..sys::MESH_RELAY_CIRCUIT_SIZE]);
            Some(CircuitId(cid))
        } else {
            None
        }
    }
}

/* ------------------------------ Layer-2 untrusted relay & discovery ("MRY\0") */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelayDatagramKind {
    Hello,
    Challenge,
    Bind,
    Peers,
    Forward,
}

impl RelayDatagramKind {
    pub fn classify(datagram: &[u8]) -> Option<Self> {
        let len = u32::try_from(datagram.len()).ok()?;
        if datagram.is_empty() {
            return None;
        }
        match unsafe { sys::mesh_relay_datagram_kind(datagram.as_ptr(), len) } {
            sys::MESH_RELAY_KIND_HELLO => Some(Self::Hello),
            sys::MESH_RELAY_KIND_CHALLENGE => Some(Self::Challenge),
            sys::MESH_RELAY_KIND_BIND => Some(Self::Bind),
            sys::MESH_RELAY_KIND_PEERS => Some(Self::Peers),
            sys::MESH_RELAY_KIND_FORWARD => Some(Self::Forward),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RelayCandidate {
    pub circuit_id: CircuitId,
    pub direct_addr: SocketAddr,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RelayPeers {
    pub nonce: [u8; sys::MESH_RELAY_NONCE_SIZE],
    pub self_circuit: CircuitId,
    pub self_addr: SocketAddr,
    pub peer_id: NodeId,
    pub candidates: Vec<RelayCandidate>,
}

pub fn relay_hello_encode(
    node_id: &NodeId,
    nonce: &[u8; sys::MESH_RELAY_NONCE_SIZE],
    out: &mut [u8; RELAY_HELLO_SIZE],
) {
    unsafe {
        sys::mesh_relay_hello_encode(out.as_mut_ptr(), node_id.0.as_ptr(), nonce.as_ptr());
    }
}

pub fn relay_challenge_check(
    datagram: &[u8],
    node_id: &NodeId,
    nonce: &[u8; sys::MESH_RELAY_NONCE_SIZE],
) -> Result<(), MeshError> {
    if datagram.is_empty() {
        return Err(MeshError::Rejected);
    }
    let len = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
    let rc = unsafe {
        sys::mesh_relay_challenge_check(datagram.as_ptr(), len, node_id.0.as_ptr(), nonce.as_ptr())
    };
    if rc == sys::MESH_OK {
        Ok(())
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn relay_bind_encode(
    challenge: &[u8],
    node_id: &NodeId,
    nonce: &[u8; sys::MESH_RELAY_NONCE_SIZE],
    peer_id: &NodeId,
    out: &mut [u8; RELAY_BIND_SIZE],
) -> Result<(), MeshError> {
    if challenge.is_empty() {
        return Err(MeshError::Rejected);
    }
    let clen = u32::try_from(challenge.len()).map_err(|_| MeshError::Rejected)?;
    let rc = unsafe {
        sys::mesh_relay_bind_encode(
            out.as_mut_ptr(),
            challenge.as_ptr(),
            clen,
            node_id.0.as_ptr(),
            nonce.as_ptr(),
            peer_id.0.as_ptr(),
        )
    };
    if rc == sys::MESH_OK {
        Ok(())
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn relay_peers_decode(
    datagram: &[u8],
    expected_nonce: &[u8; sys::MESH_RELAY_NONCE_SIZE],
) -> Result<RelayPeers, MeshError> {
    if datagram.is_empty() {
        return Err(MeshError::Rejected);
    }
    let len = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
    let mut raw = MaybeUninit::<sys::mesh_relay_peers>::zeroed();
    let rc = unsafe {
        sys::mesh_relay_peers_decode(
            datagram.as_ptr(),
            len,
            expected_nonce.as_ptr(),
            raw.as_mut_ptr(),
        )
    };
    if rc != sys::MESH_OK {
        return Err(MeshError::Rejected);
    }
    let raw = unsafe { raw.assume_init() };
    let self_addr = raw_to_addr(raw.self_family, &raw.self_ip, raw.self_port)?;
    let count = usize::from(raw.count);
    let mut candidates = Vec::with_capacity(count);
    for c in &raw.candidates[..count] {
        let direct_addr = raw_to_addr(c.family, &c.ip, c.port)?;
        candidates.push(RelayCandidate {
            circuit_id: CircuitId(c.circuit_id),
            direct_addr,
        });
    }
    Ok(RelayPeers {
        nonce: raw.nonce,
        self_circuit: CircuitId(raw.self_circuit),
        self_addr,
        peer_id: NodeId(raw.peer_id),
        candidates,
    })
}

pub fn relay_forward_wrap(
    circuit_id: &CircuitId,
    inner: &[u8],
    out: &mut [u8; UDP_CAP],
) -> Result<usize, MeshError> {
    if inner.is_empty() {
        return Err(MeshError::Rejected);
    }
    let ilen = u32::try_from(inner.len()).map_err(|_| MeshError::Rejected)?;
    let mut written = 0u32;
    let rc = unsafe {
        sys::mesh_relay_forward_wrap(
            out.as_mut_ptr(),
            UDP_CAP as u32,
            &mut written,
            circuit_id.0.as_ptr(),
            inner.as_ptr(),
            ilen,
        )
    };
    if rc == sys::MESH_OK {
        Ok(written as usize)
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn relay_forward_unwrap(datagram: &[u8]) -> Result<(CircuitId, &[u8]), MeshError> {
    if datagram.is_empty() {
        return Err(MeshError::Rejected);
    }
    let len = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
    let mut cid = [0u8; sys::MESH_RELAY_CIRCUIT_SIZE];
    let mut off = 0u32;
    let mut ilen = 0u32;
    let rc = unsafe {
        sys::mesh_relay_forward_unwrap(
            datagram.as_ptr(),
            len,
            cid.as_mut_ptr(),
            &mut off,
            &mut ilen,
        )
    };
    if rc != sys::MESH_OK {
        return Err(MeshError::Rejected);
    }
    let start = off as usize;
    let end = start + (ilen as usize);
    Ok((CircuitId(cid), &datagram[start..end]))
}

/// Idle timeout for Tier-3 `"MRY\0"`-over-TCP relay streams (`4.5x` the 10s keepalive).
pub const RELAY_TCP_IDLE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(45);

/// Writes a single bounded `"MRY\0"` frame (`5..=1200` B) onto a Tier-3 TCP stream
/// using a 2-byte big-endian length prefix (`[u16_be len][frame]`).
pub async fn write_relay_tcp_frame<W>(writer: &mut W, frame: &[u8]) -> std::io::Result<()>
where
    W: tokio::io::AsyncWrite + Unpin,
{
    use tokio::io::AsyncWriteExt;

    if frame.len() < 5 || frame.len() > UDP_CAP {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Tier-3 TCP relay frame must be 5..=1200 bytes",
        ));
    }
    let len_be = (frame.len() as u16).to_be_bytes();
    let mut combined = [0u8; 2 + UDP_CAP];
    combined[..2].copy_from_slice(&len_be);
    combined[2..2 + frame.len()].copy_from_slice(frame);
    writer.write_all(&combined[..2 + frame.len()]).await?;
    Ok(())
}

/// Reads the next `[u16_be len][frame]` `"MRY\0"` packet from a Tier-3 TCP stream into `buf`.
/// Returns `Ok(None)` on clean EOF at a frame boundary, or `Err(InvalidData)` if `len`
/// is outside `5..=1200` (zero dynamic heap allocation).
pub async fn read_relay_tcp_frame<R>(
    reader: &mut R,
    buf: &mut [u8; UDP_CAP],
) -> std::io::Result<Option<usize>>
where
    R: tokio::io::AsyncRead + Unpin,
{
    use tokio::io::AsyncReadExt;

    let mut hdr = [0u8; 2];
    match reader.read(&mut hdr[..1]).await? {
        0 => return Ok(None),
        1 => {
            reader.read_exact(&mut hdr[1..2]).await?;
        }
        _ => unreachable!(),
    }
    let frame_len = usize::from(u16::from_be_bytes(hdr));
    if !(5..=UDP_CAP).contains(&frame_len) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            format!("invalid Tier-3 TCP relay frame length {frame_len}"),
        ));
    }
    reader.read_exact(&mut buf[..frame_len]).await?;
    Ok(Some(frame_len))
}

/// Safe, heap-allocated `"MRY\0"` untrusted relay & reflexive discovery state.
/// Cookie secrets and circuit slots are wiped on drop.
pub struct RelayState {
    relay: Box<sys::mesh_relay>,
    slots: Vec<sys::mesh_relay_slot>,
    per_ip: u32,
}

impl RelayState {
    pub fn new(
        slot_count: u32,
        per_ip: u32,
        work_cap: u32,
        work_interval_ms: u64,
        now_ms: u64,
    ) -> Result<Self, MeshError> {
        let mut boot_id = [0u8; sys::MESH_BOOT_ID_SIZE];
        random_bytes(&mut boot_id)?;
        let result = Self::with_boot_id(
            &boot_id,
            slot_count,
            per_ip,
            work_cap,
            work_interval_ms,
            now_ms,
        );
        unsafe {
            sys::mesh_crypto_wipe(boot_id.as_mut_ptr(), sys::MESH_BOOT_ID_SIZE as u32);
        }
        result
    }

    pub fn with_boot_id(
        boot_id: &[u8; sys::MESH_BOOT_ID_SIZE],
        slot_count: u32,
        per_ip: u32,
        work_cap: u32,
        work_interval_ms: u64,
        now_ms: u64,
    ) -> Result<Self, MeshError> {
        if slot_count == 0 || slot_count > sys::MESH_RELAY_MAX_SLOTS {
            return Err(MeshError::InvalidArgument(
                "slot_count must be in 1..=65536",
            ));
        }
        if per_ip == 0 {
            return Err(MeshError::InvalidArgument("per_ip must be >= 1"));
        }
        if work_cap == 0 || work_interval_ms == 0 {
            return Err(MeshError::InvalidArgument(
                "work_cap and work_interval_ms must be >= 1",
            ));
        }

        let mut relay_uninit = Box::new(MaybeUninit::<sys::mesh_relay>::zeroed());
        unsafe {
            sys::mesh_relay_init(
                relay_uninit.as_mut_ptr(),
                boot_id.as_ptr(),
                work_cap,
                work_interval_ms,
                now_ms,
            );
        }
        let relay = unsafe {
            let raw = Box::into_raw(relay_uninit).cast::<sys::mesh_relay>();
            Box::from_raw(raw)
        };

        let mut slots_uninit =
            Vec::<MaybeUninit<sys::mesh_relay_slot>>::with_capacity(slot_count as usize);
        slots_uninit.resize_with(slot_count as usize, MaybeUninit::zeroed);
        unsafe {
            sys::mesh_relay_slots_init(
                slots_uninit.as_mut_ptr().cast::<sys::mesh_relay_slot>(),
                slot_count,
            );
        }
        let slots = unsafe {
            let mut manual = std::mem::ManuallyDrop::new(slots_uninit);
            Vec::from_raw_parts(
                manual.as_mut_ptr().cast::<sys::mesh_relay_slot>(),
                manual.len(),
                manual.capacity(),
            )
        };

        Ok(Self {
            relay,
            slots,
            per_ip,
        })
    }

    pub fn slot_capacity(&self) -> usize {
        self.slots.len()
    }

    pub fn per_ip_limit(&self) -> u32 {
        self.per_ip
    }

    pub fn active_circuits(&self, now_ms: u64) -> usize {
        self.slots
            .iter()
            .filter(|s| s.active != 0 && now_ms < s.expires)
            .count()
    }

    /// Configures open-relay per-circuit and global `FORWARD` packet and byte rate limits.
    /// Any `*_per_ms == 0` disables that specific cap.
    pub fn set_limits(&mut self, limits: RelayRateLimits, now_ms: u64) -> Result<(), MeshError> {
        if (limits.slot_pkt_per_ms != 0 && limits.slot_pkt_cap == 0)
            || (limits.slot_byte_per_ms != 0 && limits.slot_byte_cap == 0)
            || (limits.total_pkt_per_ms != 0 && limits.total_pkt_cap == 0)
            || (limits.total_byte_per_ms != 0 && limits.total_byte_cap == 0)
        {
            return Err(MeshError::InvalidArgument(
                "non-zero rate limit requires capacity >= 1",
            ));
        }
        unsafe {
            sys::mesh_relay_set_limits(
                &mut *self.relay,
                limits.slot_pkt_cap,
                limits.slot_pkt_per_ms,
                limits.slot_byte_cap,
                limits.slot_byte_per_ms,
                limits.total_pkt_cap,
                limits.total_pkt_per_ms,
                limits.total_byte_cap,
                limits.total_byte_per_ms,
                now_ms,
            );
        }
        Ok(())
    }

    /// Processes one `"MRY\0"` datagram arriving on `client_path`.
    /// On `Ok`, `out[..written]` holds the response/forwarded packet to send to the returned `EncodedPath`.
    pub fn receive(
        &mut self,
        datagram: &[u8],
        client_path: &EncodedPath,
        out: &mut [u8; UDP_CAP],
        now_ms: u64,
    ) -> Result<(usize, EncodedPath), MeshError> {
        if datagram.is_empty() {
            return Err(MeshError::Rejected);
        }
        let dlen = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
        let mut out_len = 0u32;
        let mut dst_buf = [0u8; sys::MESH_PATH_MAX_SIZE];
        let mut dst_len = 0u32;
        let rc = unsafe {
            sys::mesh_relay_receive(
                &mut *self.relay,
                self.slots.as_mut_ptr(),
                self.slots.len() as u32,
                self.per_ip,
                datagram.as_ptr(),
                dlen,
                client_path.as_bytes().as_ptr(),
                client_path.as_bytes().len() as u32,
                out.as_mut_ptr(),
                &mut out_len,
                dst_buf.as_mut_ptr(),
                &mut dst_len,
                now_ms,
            )
        };
        if rc != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        Ok((
            out_len as usize,
            EncodedPath {
                buf: dst_buf,
                len: dst_len as usize,
            },
        ))
    }
}

impl Drop for RelayState {
    fn drop(&mut self) {
        unsafe {
            sys::mesh_ffi_relay_wipe(
                &mut *self.relay,
                self.slots.as_mut_ptr(),
                self.slots.len() as u32,
            );
        }
    }
}

/// Configurable open-relay `FORWARD` packet and byte token-bucket limits (`0` = unlimited).
#[derive(Debug, Clone, Copy, Default)]
pub struct RelayRateLimits {
    pub slot_pkt_cap: u32,
    pub slot_pkt_per_ms: u32,
    pub slot_byte_cap: u32,
    pub slot_byte_per_ms: u32,
    pub total_pkt_cap: u32,
    pub total_pkt_per_ms: u32,
    pub total_byte_cap: u32,
    pub total_byte_per_ms: u32,
}

impl RelayRateLimits {
    /// Converts human-friendly per-circuit and total `Mbps` / `pps` limits into millisecond
    /// token buckets with a `100 ms` burst window (`0` = unlimited).
    pub fn from_mbps_and_pps(
        circuit_mbps: u32,
        circuit_pps: u32,
        total_mbps: u32,
        total_pps: u32,
    ) -> Self {
        let to_pkt = |pps: u32| -> (u32, u32) {
            if pps == 0 {
                (0, 0)
            } else {
                // Packet buckets account in milli-packets (`1` packet = `MESH_RELAY_PKT_COST`
                // = `1,000` tokens), so `per_ms == pps` gives exact `1 pps` resolution without
                // rounding `< 1,000 pps` ceilings up to `1,000 pps`.
                let per_ms = pps.min(4_000_000);
                let min_burst = (8u32).saturating_mul(sys::MESH_RELAY_PKT_COST);
                let cap = per_ms.saturating_mul(100).max(min_burst);
                (cap, per_ms)
            }
        };
        let to_bytes = |mbps: u32| -> (u32, u32) {
            if mbps == 0 {
                (0, 0)
            } else {
                // 1 Mbps = 125,000 bytes/sec = 125 bytes/ms
                let per_ms = mbps.saturating_mul(125).max(1);
                let cap = per_ms.saturating_mul(100).max(64 * 1024);
                (cap, per_ms)
            }
        };
        let (slot_pkt_cap, slot_pkt_per_ms) = to_pkt(circuit_pps);
        let (slot_byte_cap, slot_byte_per_ms) = to_bytes(circuit_mbps);
        let (total_pkt_cap, total_pkt_per_ms) = to_pkt(total_pps);
        let (total_byte_cap, total_byte_per_ms) = to_bytes(total_mbps);
        Self {
            slot_pkt_cap,
            slot_pkt_per_ms,
            slot_byte_cap,
            slot_byte_per_ms,
            total_pkt_cap,
            total_pkt_per_ms,
            total_byte_cap,
            total_byte_per_ms,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnrollDatagramKind {
    Probe,
    Cookie,
    Push,
    Reply,
}

impl EnrollDatagramKind {
    pub fn classify(datagram: &[u8]) -> Option<Self> {
        let len = u32::try_from(datagram.len()).ok()?;
        match unsafe { sys::mesh_enroll_datagram_kind(datagram.as_ptr(), len) } {
            sys::MESH_ENROLL_KIND_PROBE => Some(Self::Probe),
            sys::MESH_ENROLL_KIND_COOKIE => Some(Self::Cookie),
            sys::MESH_ENROLL_KIND_PUSH => Some(Self::Push),
            sys::MESH_ENROLL_KIND_REPLY => Some(Self::Reply),
            _ => None,
        }
    }
}

pub struct VerifiedEnrollPush {
    pub part: u8,
    pub has_invite: bool,
    pub nonce: [u8; sys::MESH_ENROLL_NONCE_SIZE],
    pub sender_id: NodeId,
    pub invite_tag: [u8; sys::MESH_HASH_SIZE],
    pub pk_part: [u8; ENROLL_PART_SIZE],
}

/// Stateless rotating cookie issuer/verifier for `"MRP\0"` decentralized key exchange.
pub struct EnrollCookieBox {
    boot_id: [u8; sys::MESH_BOOT_ID_SIZE],
    cookies: sys::mesh_cookie_keys,
}

impl Drop for EnrollCookieBox {
    fn drop(&mut self) {
        unsafe {
            sys::mesh_crypto_wipe(self.boot_id.as_mut_ptr(), sys::MESH_BOOT_ID_SIZE as u32);
            sys::mesh_crypto_wipe(
                (&raw mut self.cookies).cast::<u8>(),
                std::mem::size_of::<sys::mesh_cookie_keys>() as u32,
            );
        }
    }
}

impl EnrollCookieBox {
    pub fn new() -> Result<Self, MeshError> {
        let mut boot_id = [0u8; sys::MESH_BOOT_ID_SIZE];
        random_bytes(&mut boot_id)?;
        let mut cookies = MaybeUninit::<sys::mesh_cookie_keys>::zeroed();
        unsafe {
            sys::mesh_cookie_keys_init(cookies.as_mut_ptr());
        }
        Ok(Self {
            boot_id,
            cookies: unsafe { cookies.assume_init() },
        })
    }

    pub fn issue_cookie(
        &mut self,
        probe: &[u8],
        local_id: &NodeId,
        path: &EncodedPath,
        now_ms: u64,
        out: &mut [u8; ENROLL_HELLO_SIZE],
    ) -> Result<(), MeshError> {
        let rc_ref = unsafe { sys::mesh_cookie_keys_refresh(&mut self.cookies, now_ms) };
        if rc_ref != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        let plen = u32::try_from(probe.len()).map_err(|_| MeshError::Rejected)?;
        let rc = unsafe {
            sys::mesh_enroll_cookie_issue(
                &self.cookies,
                out.as_mut_ptr(),
                probe.as_ptr(),
                plen,
                local_id.as_bytes().as_ptr(),
                self.boot_id.as_ptr(),
                path.as_bytes().as_ptr(),
                path.as_bytes().len() as u32,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(())
        } else {
            Err(MeshError::Rejected)
        }
    }

    pub fn verify_push(
        &mut self,
        datagram: &[u8],
        local_id: &NodeId,
        path: &EncodedPath,
        now_ms: u64,
    ) -> Result<VerifiedEnrollPush, MeshError> {
        let _ = unsafe { sys::mesh_cookie_keys_refresh(&mut self.cookies, now_ms) };
        let dlen = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
        let mut part = 0u8;
        let mut has_invite = 0u8;
        let mut nonce = [0u8; sys::MESH_ENROLL_NONCE_SIZE];
        let mut sender = [0u8; sys::MESH_ID_SIZE];
        let mut invite_tag = [0u8; sys::MESH_HASH_SIZE];
        let mut pk_part = [0u8; ENROLL_PART_SIZE];
        let rc = unsafe {
            sys::mesh_enroll_push_verify(
                &self.cookies,
                datagram.as_ptr(),
                dlen,
                local_id.as_bytes().as_ptr(),
                self.boot_id.as_ptr(),
                path.as_bytes().as_ptr(),
                path.as_bytes().len() as u32,
                now_ms,
                &mut part,
                &mut has_invite,
                nonce.as_mut_ptr(),
                sender.as_mut_ptr(),
                invite_tag.as_mut_ptr(),
                pk_part.as_mut_ptr(),
            )
        };
        if rc == sys::MESH_OK {
            Ok(VerifiedEnrollPush {
                part,
                has_invite: has_invite != 0,
                nonce,
                sender_id: NodeId(sender),
                invite_tag,
                pk_part,
            })
        } else {
            Err(MeshError::Rejected)
        }
    }
}

pub fn enroll_probe_encode(
    nonce: &[u8; sys::MESH_ENROLL_NONCE_SIZE],
    sender_id: &NodeId,
    target_id: &NodeId,
    out: &mut [u8; ENROLL_HELLO_SIZE],
) {
    unsafe {
        sys::mesh_enroll_probe_encode(
            out.as_mut_ptr(),
            nonce.as_ptr(),
            sender_id.as_bytes().as_ptr(),
            target_id.as_bytes().as_ptr(),
        );
    }
}

#[allow(clippy::too_many_arguments)]
pub fn enroll_push_encode(
    part: u8,
    cookie_pkt: &[u8],
    sender_id: &NodeId,
    target_id: &NodeId,
    nonce: &[u8; sys::MESH_ENROLL_NONCE_SIZE],
    sender_pk: &PublicKey,
    invite: Option<&InviteSecret>,
    out: &mut [u8; ENROLL_PUSH_SIZE],
) -> Result<(), MeshError> {
    let clen = u32::try_from(cookie_pkt.len()).map_err(|_| MeshError::Rejected)?;
    let zero_sec = [0u8; sys::MESH_INVITE_SECRET_SIZE];
    let (has_inv, sec_ptr) = match invite {
        Some(sec) => (1u8, sec.as_bytes().as_ptr()),
        None => (0u8, zero_sec.as_ptr()),
    };
    let rc = unsafe {
        sys::mesh_enroll_push_encode(
            out.as_mut_ptr(),
            part,
            cookie_pkt.as_ptr(),
            clen,
            sender_id.as_bytes().as_ptr(),
            target_id.as_bytes().as_ptr(),
            nonce.as_ptr(),
            sender_pk.as_bytes().as_ptr(),
            has_inv,
            sec_ptr,
        )
    };
    if rc == sys::MESH_OK {
        Ok(())
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn enroll_invite_check(
    invite: &InviteSecret,
    nonce: &[u8; sys::MESH_ENROLL_NONCE_SIZE],
    sender_id: &NodeId,
    local_id: &NodeId,
    invite_tag: &[u8; sys::MESH_HASH_SIZE],
) -> bool {
    let rc = unsafe {
        sys::mesh_enroll_invite_check(
            invite.as_bytes().as_ptr(),
            nonce.as_ptr(),
            sender_id.as_bytes().as_ptr(),
            local_id.as_bytes().as_ptr(),
            invite_tag.as_ptr(),
        )
    };
    rc == sys::MESH_OK
}

pub fn enroll_reply_encode(
    part: u8,
    nonce: &[u8; sys::MESH_ENROLL_NONCE_SIZE],
    local_id: &NodeId,
    recipient_id: &NodeId,
    local_pk: &PublicKey,
    out: &mut [u8; ENROLL_REPLY_SIZE],
) -> Result<(), MeshError> {
    let rc = unsafe {
        sys::mesh_enroll_reply_encode(
            out.as_mut_ptr(),
            part,
            nonce.as_ptr(),
            local_id.as_bytes().as_ptr(),
            recipient_id.as_bytes().as_ptr(),
            local_pk.as_bytes().as_ptr(),
        )
    };
    if rc == sys::MESH_OK {
        Ok(())
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn enroll_reply_decode(
    datagram: &[u8],
    expected_nonce: &[u8; sys::MESH_ENROLL_NONCE_SIZE],
    expected_sender_id: &NodeId,
    local_id: &NodeId,
) -> Result<(u8, [u8; ENROLL_PART_SIZE]), MeshError> {
    let dlen = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
    let mut part = 0u8;
    let mut pk_part = [0u8; ENROLL_PART_SIZE];
    let rc = unsafe {
        sys::mesh_enroll_reply_decode(
            datagram.as_ptr(),
            dlen,
            expected_nonce.as_ptr(),
            expected_sender_id.as_bytes().as_ptr(),
            local_id.as_bytes().as_ptr(),
            &mut part,
            pk_part.as_mut_ptr(),
        )
    };
    if rc == sys::MESH_OK {
        Ok((part, pk_part))
    } else {
        Err(MeshError::Rejected)
    }
}

pub fn enroll_key_check(
    raw_pk: &[u8; sys::MESH_PK_SIZE],
    expected_id: &NodeId,
    local_id: &NodeId,
) -> Result<PublicKey, MeshError> {
    let rc = unsafe {
        sys::mesh_enroll_key_check(
            raw_pk.as_ptr(),
            expected_id.as_bytes().as_ptr(),
            local_id.as_bytes().as_ptr(),
        )
    };
    if rc == sys::MESH_OK {
        Ok(PublicKey::from_bytes(*raw_pk))
    } else {
        Err(MeshError::Rejected)
    }
}

/* ------------------------------------------- Layer-1 multi-peer Hub & Links */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkEvent {
    None,
    /// `pt_out[..len]` holds an authenticated `DATA` record body (14-byte envelope + payload).
    Data(usize),
    /// A fresh session became active on this link.
    Connected,
    /// Side B raised its sequence floor to `floor`; persist durably before next poll.
    Floor(u64),
    /// `PATH_RESPONSE` validated a new active route on this link.
    Migrated,
    /// Peer sent an authenticated `CLOSE(reason)` on the current session and tore down.
    Closed(u8),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HubOutcome {
    pub peer_index: Option<usize>,
    pub event: LinkEvent,
    pub reply_len: usize,
    /// `true` iff this outcome authenticated under `session.current` (or activated/migrated/closed it),
    /// `false` for delayed records accepted under `session.previous` during the rekey grace window
    /// or non-record handshake packets.
    pub on_current_session: bool,
}

/// Multi-peer R1 secure channel hub (`mesh_node` + `mesh_link` array + M1 reassembly pool).
pub struct Hub {
    node: Box<sys::mesh_node>,
    local_pk: PublicKey,
    links: Vec<sys::mesh_link>,
    pool: Vec<sys::mesh_entry>,
    per_path: u32,
}

impl Hub {
    pub fn new(
        local_pk: PublicKey,
        pool_capacity: u32,
        per_path: u32,
        work_capacity: u32,
        work_interval_ms: u64,
        failure_limit: u64,
        now_ms: u64,
    ) -> Result<Self, MeshError> {
        if pool_capacity == 0 || per_path == 0 {
            return Err(MeshError::InvalidArgument(
                "pool_capacity and per_path must be >= 1",
            ));
        }
        if work_capacity == 0 || work_interval_ms == 0 || failure_limit == 0 {
            return Err(MeshError::InvalidArgument(
                "work and failure budgets must be >= 1",
            ));
        }
        let mut boot_id = [0u8; sys::MESH_BOOT_ID_SIZE];
        random_bytes(&mut boot_id)?;

        let mut node_uninit = Box::new(MaybeUninit::<sys::mesh_node>::zeroed());
        unsafe {
            sys::mesh_node_init(
                node_uninit.as_mut_ptr(),
                local_pk.as_bytes().as_ptr(),
                boot_id.as_ptr(),
                work_capacity,
                work_interval_ms,
                failure_limit,
                now_ms,
            );
            sys::mesh_crypto_wipe(boot_id.as_mut_ptr(), sys::MESH_BOOT_ID_SIZE as u32);
        }
        let node = unsafe {
            let raw = Box::into_raw(node_uninit).cast::<sys::mesh_node>();
            Box::from_raw(raw)
        };

        let mut pool_uninit =
            Vec::<MaybeUninit<sys::mesh_entry>>::with_capacity(pool_capacity as usize);
        pool_uninit.resize_with(pool_capacity as usize, MaybeUninit::zeroed);
        unsafe {
            sys::mesh_pool_init(
                pool_uninit.as_mut_ptr().cast::<sys::mesh_entry>(),
                pool_capacity,
            );
        }
        let pool = unsafe {
            let mut manual = std::mem::ManuallyDrop::new(pool_uninit);
            Vec::from_raw_parts(
                manual.as_mut_ptr().cast::<sys::mesh_entry>(),
                manual.len(),
                manual.capacity(),
            )
        };

        Ok(Self {
            node,
            local_pk,
            links: Vec::new(),
            pool,
            per_path,
        })
    }

    pub fn local_public_key(&self) -> &PublicKey {
        &self.local_pk
    }

    pub fn local_node_id(&self) -> NodeId {
        NodeId(self.node.node_id)
    }

    pub fn add_peer(
        &mut self,
        seed: &SigningSeed,
        peer_pk: &PublicKey,
        initial_floor: u64,
    ) -> Result<usize, MeshError> {
        let idx = self.links.len();
        self.links.reserve(1);
        unsafe {
            let slot = self.links.as_mut_ptr().add(idx);
            std::ptr::write_bytes(slot, 0, 1);
            let rc = sys::mesh_link_init(
                slot,
                seed.as_bytes().as_ptr(),
                self.local_pk.as_bytes().as_ptr(),
                peer_pk.as_bytes().as_ptr(),
                initial_floor.max(1),
            );
            if rc != sys::MESH_OK {
                sys::mesh_crypto_wipe(slot.cast::<u8>(), size_of::<sys::mesh_link>() as u32);
                return Err(MeshError::Rejected);
            }
            self.links.set_len(idx + 1);
        }
        Ok(idx)
    }

    pub fn peer_count(&self) -> usize {
        self.links.len()
    }

    /// Wipes and reclaims `peer_idx` via `swap_remove`, returning the index previously occupied
    /// by the swapped tail link (if `peer_idx` was not already the last slot).
    pub fn remove_peer(&mut self, peer_idx: usize) -> Result<(), MeshError> {
        if peer_idx >= self.links.len() {
            return Err(MeshError::InvalidArgument("peer index out of range"));
        }
        unsafe {
            sys::mesh_link_wipe(&mut self.links[peer_idx]);
        }
        let _ = self.links.swap_remove(peer_idx);
        let new_len = self.links.len();
        unsafe {
            let tail_ptr = self.links.as_mut_ptr().add(new_len).cast::<u8>();
            sys::mesh_crypto_wipe(tail_ptr, std::mem::size_of::<sys::mesh_link>() as u32);
        }
        Ok(())
    }

    pub fn link_is_a(&self, peer_idx: usize) -> Result<bool, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        Ok(link.local_is_a == 1)
    }

    pub fn link_floor(&self, peer_idx: usize) -> Result<u64, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        Ok(link.floor)
    }

    pub fn link_is_connected(&self, peer_idx: usize) -> Result<bool, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        Ok(link.session.current < sys::MESH_NO_SLOT)
    }

    pub fn link_probing_started_ms(&self, peer_idx: usize) -> Result<Option<u64>, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        if link.phase == sys::MESH_LINK_PHASE_PROBING {
            Ok(Some(link.started))
        } else {
            Ok(None)
        }
    }

    pub fn node_verify_attempts(&self) -> u64 {
        self.node.failures.attempts
    }

    pub fn node_verify_limit(&self) -> u64 {
        self.node.failures.limit
    }

    /// Configures the dedicated unauthenticated `PROBE` / `M1`-cookie `HMAC-SHA-384` rate
    /// bucket on `mesh_node`, leaving the post-quantum `n->work` handshake budget untouched.
    pub fn set_cookie_limits(&mut self, capacity: u32, refill_per_ms: u32, now_ms: u64) {
        if refill_per_ms > 0 && capacity == 0 {
            return;
        }
        unsafe {
            sys::mesh_node_set_cookie_limits(&mut *self.node, capacity, refill_per_ms, now_ms);
        }
    }

    pub fn node_work_tokens(&self) -> u32 {
        self.node.work.tokens
    }

    pub fn current_verify_failures(&self, peer_idx: usize) -> Result<u64, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let cur = usize::from(link.session.current);
        if cur >= usize::from(sys::MESH_NO_SLOT) {
            return Ok(0);
        }
        Ok(link.session.slot[cur].verify.failed)
    }

    pub fn abort_pending_handshake(
        &mut self,
        peer_idx: usize,
        restore_floor: u64,
    ) -> Result<(), MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        unsafe {
            sys::mesh_ffi_link_abort_attempt(link, restore_floor.max(1));
        }
        Ok(())
    }

    pub fn connect_due(&self, peer_idx: usize, now_ms: u64) -> Result<bool, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        Ok(unsafe { sys::mesh_link_connect_due(link, now_ms) } != 0)
    }

    pub fn connect(
        &mut self,
        peer_idx: usize,
        seq: u64,
        path: &EncodedPath,
        now_ms: u64,
    ) -> Result<(), MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let rc = unsafe {
            sys::mesh_link_connect(
                link,
                seq,
                path.as_bytes().as_ptr(),
                path.as_bytes().len() as u32,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(())
        } else {
            Err(MeshError::Rejected)
        }
    }

    pub fn poll_to(
        &mut self,
        peer_idx: usize,
        out: &mut [u8; UDP_CAP],
        now_ms: u64,
    ) -> Result<Option<(usize, EncodedPath)>, MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let mut written = 0u32;
        let mut path_buf = [0u8; sys::MESH_PATH_MAX_SIZE];
        let mut path_len = 0u32;
        let rc = unsafe {
            sys::mesh_link_poll_to(
                link,
                out.as_mut_ptr(),
                &mut written,
                path_buf.as_mut_ptr(),
                &mut path_len,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(Some((
                written as usize,
                EncodedPath {
                    buf: path_buf,
                    len: path_len as usize,
                },
            )))
        } else {
            Ok(None)
        }
    }

    pub fn route(&self, peer_idx: usize) -> Result<Option<EncodedPath>, MeshError> {
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let mut path_buf = [0u8; sys::MESH_PATH_MAX_SIZE];
        let mut path_len = 0u32;
        let rc = unsafe { sys::mesh_link_route(link, path_buf.as_mut_ptr(), &mut path_len) };
        if rc == sys::MESH_OK {
            Ok(Some(EncodedPath {
                buf: path_buf,
                len: path_len as usize,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn probe_path(
        &mut self,
        peer_idx: usize,
        path: &EncodedPath,
        now_ms: u64,
    ) -> Result<(), MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let rc = unsafe {
            sys::mesh_link_probe_path(
                link,
                path.as_bytes().as_ptr(),
                path.as_bytes().len() as u32,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(())
        } else {
            Err(MeshError::Rejected)
        }
    }

    /// Seals an already-framed DATA record payload (`15..=1038` bytes).
    pub fn send_raw_data(
        &mut self,
        peer_idx: usize,
        framed_payload: &[u8],
        out: &mut [u8; UDP_CAP],
        now_ms: u64,
    ) -> Result<usize, MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        if framed_payload.is_empty() {
            return Err(MeshError::Rejected);
        }
        let plen = u32::try_from(framed_payload.len()).map_err(|_| MeshError::Rejected)?;
        let mut written = 0u32;
        let rc = unsafe {
            sys::mesh_link_send(
                link,
                out.as_mut_ptr(),
                UDP_CAP as u32,
                &mut written,
                framed_payload.as_ptr(),
                plen,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(written as usize)
        } else {
            Err(MeshError::Rejected)
        }
    }

    /// Wraps a `1..=1024`-byte application message in a single-chunk R1 `DATA` envelope
    /// using the current session's next packet number, and seals it into `out`.
    pub fn send_message(
        &mut self,
        peer_idx: usize,
        message: &[u8],
        out: &mut [u8; UDP_CAP],
        now_ms: u64,
    ) -> Result<usize, MeshError> {
        if message.is_empty() || message.len() > CHUNK_CAP {
            return Err(MeshError::InvalidArgument(
                "single-chunk message must be 1..=1024 bytes",
            ));
        }
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let cur = usize::from(link.session.current);
        if cur >= usize::from(sys::MESH_NO_SLOT) {
            return Err(MeshError::Rejected);
        }
        let base = link.session.slot[cur].send.next;
        let mut framed = [0u8; DATA_HEADER_SIZE + CHUNK_CAP];
        let mut info = MaybeUninit::<sys::mesh_data>::zeroed();
        let rc = unsafe {
            sys::mesh_data_header_encode(
                framed.as_mut_ptr(),
                base,
                message.len() as u32,
                0,
                sys::MESH_SESSION_RECORDS,
                CHUNK_CAP as u32,
                info.as_mut_ptr(),
            )
        };
        if rc != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        let total_len = DATA_HEADER_SIZE + message.len();
        framed[DATA_HEADER_SIZE..total_len].copy_from_slice(message);
        self.send_raw_data(peer_idx, &framed[..total_len], out, now_ms)
    }

    /// Fragments and seals a `1..=8192`-byte application message into `1..=8` R1 `DATA`
    /// records starting at the current session's next packet number (`base + index`).
    pub fn seal_multi_chunk_message(
        &mut self,
        peer_idx: usize,
        message: &[u8],
        now_ms: u64,
    ) -> Result<Vec<Vec<u8>>, MeshError> {
        if message.is_empty() || message.len() > chunk::MAX_MESSAGE_SIZE {
            return Err(MeshError::InvalidArgument(
                "message length must be in 1..=8192 bytes",
            ));
        }
        let count = message.len().div_ceil(CHUNK_CAP);
        let link = self
            .links
            .get(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let cur = usize::from(link.session.current);
        if cur >= usize::from(sys::MESH_NO_SLOT) {
            return Err(MeshError::Rejected);
        }
        if link.local_is_a == 1 && link.session.ready_sent == 0 {
            return Err(MeshError::Rejected);
        }
        let base = link.session.slot[cur].send.next;
        if base >= sys::MESH_SESSION_RECORDS || (count as u64) > sys::MESH_SESSION_RECORDS - base {
            return Err(MeshError::Rejected);
        }

        let mut packets = Vec::with_capacity(count);
        let mut framed = [0u8; DATA_HEADER_SIZE + CHUNK_CAP];
        let mut pkt = [0u8; UDP_CAP];
        for idx in 0..count {
            let flen = chunk::encode_message_chunk(base, message, idx, &mut framed)?;
            let plen = self.send_raw_data(peer_idx, &framed[..flen], &mut pkt, now_ms)?;
            packets.push(pkt[..plen].to_vec());
        }
        Ok(packets)
    }

    pub fn close(
        &mut self,
        peer_idx: usize,
        reason: u8,
        out: &mut [u8; UDP_CAP],
        now_ms: u64,
    ) -> Result<usize, MeshError> {
        let link = self
            .links
            .get_mut(peer_idx)
            .ok_or(MeshError::InvalidArgument("peer index out of range"))?;
        let mut written = 0u32;
        let rc = unsafe {
            sys::mesh_link_close(
                link,
                reason,
                out.as_mut_ptr(),
                UDP_CAP as u32,
                &mut written,
                now_ms,
            )
        };
        if rc == sys::MESH_OK {
            Ok(written as usize)
        } else {
            Err(MeshError::Rejected)
        }
    }

    pub fn receive(
        &mut self,
        datagram: &[u8],
        path: &EncodedPath,
        pt_out: &mut [u8; RECORD_MAX_PLAINTEXT],
        reply_out: &mut [u8; 160],
        now_ms: u64,
    ) -> Result<HubOutcome, MeshError> {
        if datagram.is_empty() {
            return Err(MeshError::Rejected);
        }
        let dlen = u32::try_from(datagram.len()).map_err(|_| MeshError::Rejected)?;
        let mut pt_len = 0u32;
        let mut reply_len = 0u32;
        let mut raw_event = 0u8;
        let mut which = sys::MESH_NO_LINK;
        let rc = unsafe {
            sys::mesh_hub_receive(
                &mut *self.node,
                self.links.as_mut_ptr(),
                self.links.len() as u32,
                self.pool.as_mut_ptr(),
                self.pool.len() as u32,
                self.per_path,
                datagram.as_ptr(),
                dlen,
                path.as_bytes().as_ptr(),
                path.as_bytes().len() as u32,
                pt_out.as_mut_ptr(),
                RECORD_MAX_PLAINTEXT as u32,
                &mut pt_len,
                reply_out.as_mut_ptr(),
                &mut reply_len,
                &mut raw_event,
                &mut which,
                now_ms,
            )
        };
        if rc != sys::MESH_OK {
            return Err(MeshError::Rejected);
        }
        let peer_index = if which == sys::MESH_NO_LINK {
            None
        } else {
            Some(which as usize)
        };
        let event = match raw_event {
            sys::MESH_LINK_NONE => LinkEvent::None,
            sys::MESH_LINK_DATA => LinkEvent::Data(pt_len as usize),
            sys::MESH_LINK_CONNECTED => LinkEvent::Connected,
            sys::MESH_LINK_FLOOR => {
                let floor = peer_index.map_or(0, |idx| self.links[idx].floor);
                LinkEvent::Floor(floor)
            }
            sys::MESH_LINK_MIGRATED => LinkEvent::Migrated,
            sys::MESH_LINK_CLOSED => {
                let reason = if pt_len >= 1 { pt_out[0] } else { 0 };
                LinkEvent::Closed(reason)
            }
            _ => return Err(MeshError::Rejected),
        };
        let on_current_session = match peer_index {
            Some(idx) => {
                if matches!(
                    event,
                    LinkEvent::Connected | LinkEvent::Migrated | LinkEvent::Closed(_)
                ) {
                    true
                } else if datagram.len() >= 66 && datagram[..5] == [b'M', b'R', b'1', 0, 4] {
                    let cur = usize::from(self.links[idx].session.current);
                    cur < usize::from(sys::MESH_NO_SLOT)
                        && self.links[idx].session.slot[cur].sid == datagram[8..56]
                } else {
                    false
                }
            }
            None => false,
        };
        Ok(HubOutcome {
            peer_index,
            event,
            reply_len: reply_len as usize,
            on_current_session,
        })
    }
}

/// Extracts the payload from a single-chunk 14-byte R1 `DATA` envelope.
pub fn extract_single_chunk_message(pt: &[u8]) -> Result<&[u8], MeshError> {
    if pt.len() <= DATA_HEADER_SIZE || pt.len() > DATA_HEADER_SIZE + CHUNK_CAP {
        return Err(MeshError::Rejected);
    }
    if pt[0] != 1 || pt[1] != 1 || pt[12] != 0 || pt[13] != 1 {
        return Err(MeshError::Rejected);
    }
    let total = usize::from(u16::from_be_bytes([pt[10], pt[11]]));
    if DATA_HEADER_SIZE + total != pt.len() {
        return Err(MeshError::Rejected);
    }
    Ok(&pt[DATA_HEADER_SIZE..])
}

impl Drop for Hub {
    fn drop(&mut self) {
        for link in &mut self.links {
            unsafe {
                sys::mesh_link_wipe(link);
            }
        }
        unsafe {
            sys::mesh_ffi_node_wipe(&mut *self.node);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn check_ffi_layouts() {
        unsafe {
            assert_eq!(size_of::<sys::mesh_path>(), sys::mesh_ffi_sizeof_path());
            assert_eq!(align_of::<sys::mesh_path>(), sys::mesh_ffi_alignof_path());

            assert_eq!(size_of::<sys::mesh_data>(), sys::mesh_ffi_sizeof_data());
            assert_eq!(align_of::<sys::mesh_data>(), sys::mesh_ffi_alignof_data());

            assert_eq!(size_of::<sys::mesh_node>(), sys::mesh_ffi_sizeof_node());
            assert_eq!(align_of::<sys::mesh_node>(), sys::mesh_ffi_alignof_node());

            assert_eq!(size_of::<sys::mesh_link>(), sys::mesh_ffi_sizeof_link());
            assert_eq!(align_of::<sys::mesh_link>(), sys::mesh_ffi_alignof_link());

            assert_eq!(size_of::<sys::mesh_entry>(), sys::mesh_ffi_sizeof_entry());
            assert_eq!(align_of::<sys::mesh_entry>(), sys::mesh_ffi_alignof_entry());

            assert_eq!(
                size_of::<sys::mesh_relay_candidate>(),
                sys::mesh_ffi_sizeof_relay_candidate()
            );
            assert_eq!(
                align_of::<sys::mesh_relay_candidate>(),
                sys::mesh_ffi_alignof_relay_candidate()
            );

            assert_eq!(
                size_of::<sys::mesh_relay_peers>(),
                sys::mesh_ffi_sizeof_relay_peers()
            );
            assert_eq!(
                align_of::<sys::mesh_relay_peers>(),
                sys::mesh_ffi_alignof_relay_peers()
            );

            assert_eq!(
                size_of::<sys::mesh_relay_slot>(),
                sys::mesh_ffi_sizeof_relay_slot()
            );
            assert_eq!(
                align_of::<sys::mesh_relay_slot>(),
                sys::mesh_ffi_alignof_relay_slot()
            );

            assert_eq!(size_of::<sys::mesh_relay>(), sys::mesh_ffi_sizeof_relay());
            assert_eq!(align_of::<sys::mesh_relay>(), sys::mesh_ffi_alignof_relay());

            let mut node_offs = [0usize; 6];
            sys::mesh_ffi_node_offsets(node_offs.as_mut_ptr());
            assert_eq!(
                node_offs,
                [
                    std::mem::offset_of!(sys::mesh_node, node_id),
                    std::mem::offset_of!(sys::mesh_node, boot_id),
                    std::mem::offset_of!(sys::mesh_node, cookies),
                    std::mem::offset_of!(sys::mesh_node, work),
                    std::mem::offset_of!(sys::mesh_node, cookie_work),
                    std::mem::offset_of!(sys::mesh_node, failures),
                ]
            );

            let mut link_offs = [0usize; 9];
            sys::mesh_ffi_link_offsets(link_offs.as_mut_ptr());
            assert_eq!(
                link_offs,
                [
                    std::mem::offset_of!(sys::mesh_link, pair),
                    std::mem::offset_of!(sys::mesh_link, local_is_a),
                    std::mem::offset_of!(sys::mesh_link, seed),
                    std::mem::offset_of!(sys::mesh_link, peer_pk),
                    std::mem::offset_of!(sys::mesh_link, path),
                    std::mem::offset_of!(sys::mesh_link, active_path),
                    std::mem::offset_of!(sys::mesh_link, floor),
                    std::mem::offset_of!(sys::mesh_link, session),
                    std::mem::offset_of!(sys::mesh_link, resp),
                ]
            );

            let mut relay_offs = [0usize; 6];
            sys::mesh_ffi_relay_offsets(relay_offs.as_mut_ptr());
            assert_eq!(
                relay_offs,
                [
                    std::mem::offset_of!(sys::mesh_relay, boot_id),
                    std::mem::offset_of!(sys::mesh_relay, cookies),
                    std::mem::offset_of!(sys::mesh_relay, work),
                    std::mem::offset_of!(sys::mesh_relay, total_pkts),
                    std::mem::offset_of!(sys::mesh_relay, total_bytes),
                    std::mem::offset_of!(sys::mesh_relay, slot_pkt_cap),
                ]
            );

            let mut slot_offs = [0usize; 7];
            sys::mesh_ffi_relay_slot_offsets(slot_offs.as_mut_ptr());
            assert_eq!(
                slot_offs,
                [
                    std::mem::offset_of!(sys::mesh_relay_slot, active),
                    std::mem::offset_of!(sys::mesh_relay_slot, expires),
                    std::mem::offset_of!(sys::mesh_relay_slot, ip),
                    std::mem::offset_of!(sys::mesh_relay_slot, circuit_id),
                    std::mem::offset_of!(sys::mesh_relay_slot, node_id),
                    std::mem::offset_of!(sys::mesh_relay_slot, fwd_pkts),
                    std::mem::offset_of!(sys::mesh_relay_slot, fwd_bytes),
                ]
            );

            assert_eq!(
                size_of::<sys::mesh_stream_header>(),
                sys::mesh_ffi_sizeof_stream_header()
            );
            assert_eq!(
                align_of::<sys::mesh_stream_header>(),
                sys::mesh_ffi_alignof_stream_header()
            );
            let mut sh_offs = [0usize; 8];
            sys::mesh_ffi_stream_header_offsets(sh_offs.as_mut_ptr());
            assert_eq!(
                sh_offs,
                [
                    std::mem::offset_of!(sys::mesh_stream_header, flags),
                    std::mem::offset_of!(sys::mesh_stream_header, port),
                    std::mem::offset_of!(sys::mesh_stream_header, stream_id),
                    std::mem::offset_of!(sys::mesh_stream_header, seq),
                    std::mem::offset_of!(sys::mesh_stream_header, ack_next),
                    std::mem::offset_of!(sys::mesh_stream_header, sack_bits),
                    std::mem::offset_of!(sys::mesh_stream_header, rwnd_segs),
                    std::mem::offset_of!(sys::mesh_stream_header, payload_len),
                ]
            );
        }
    }

    #[test]
    fn canonical_path_roundtrip_and_ipv4_mapped_normalization() {
        let sock_id = [0x42u8; 16];
        let local: SocketAddr = "[::ffff:192.0.2.10]:47620".parse().unwrap();
        let remote: SocketAddr = "[::ffff:198.51.100.7]:55123".parse().unwrap();
        let label = [0x99u8; 16];

        let encoded = EncodedPath::from_sockets(&sock_id, 1, local, remote, &label).unwrap();
        let decoded = encoded.decode().unwrap();
        assert_eq!(decoded.socket_id, sock_id);
        assert_eq!(decoded.interface_index, 1);
        assert_eq!(decoded.local, "192.0.2.10:47620".parse().unwrap());
        assert_eq!(decoded.remote, "198.51.100.7:55123".parse().unwrap());
        assert_eq!(decoded.relay_circuit(), Some(CircuitId(label)));

        let local6: SocketAddr = "[2001:db8::1]:47620".parse().unwrap();
        let remote6: SocketAddr = "[2001:db8::2]:55124".parse().unwrap();
        let enc6 = EncodedPath::from_sockets(&sock_id, 2, local6, remote6, &[]).unwrap();
        let dec6 = enc6.decode().unwrap();
        assert_eq!(dec6.local, local6);
        assert_eq!(dec6.remote, remote6);
        assert_eq!(dec6.relay_circuit(), None);
    }

    #[test]
    fn relay_discovery_handshake_direct_migration_and_close() {
        let now = 1_000u64;
        let seed_x = SigningSeed::generate().unwrap();
        let pk_x = seed_x.public_key().unwrap();
        let seed_y = SigningSeed::generate().unwrap();
        let pk_y = seed_y.public_key().unwrap();

        let (seed_a, pk_a, seed_b, pk_b) = if pk_x.node_id() < pk_y.node_id() {
            (seed_x, pk_x, seed_y, pk_y)
        } else {
            (seed_y, pk_y, seed_x, pk_x)
        };

        let mut hub_a = Hub::new(pk_a, 8, 2, 64, 1, 1024, now).unwrap();
        let mut hub_b = Hub::new(pk_b, 8, 2, 64, 1, 1024, now).unwrap();
        let idx_ab = hub_a.add_peer(&seed_a, &pk_b, 1).unwrap();
        let idx_ba = hub_b.add_peer(&seed_b, &pk_a, 1).unwrap();
        assert!(hub_a.link_is_a(idx_ab).unwrap());
        assert!(!hub_b.link_is_a(idx_ba).unwrap());

        let mut relay = RelayState::new(64, 4, 64, 1, now).unwrap();
        let relay_sock_id = [0x10u8; 16];
        let a_sock_id = [0x11u8; 16];
        let b_sock_id = [0x12u8; 16];

        let relay_addr: SocketAddr = "198.51.100.1:47620".parse().unwrap();
        let a_addr: SocketAddr = "203.0.113.10:51001".parse().unwrap();
        let b_addr: SocketAddr = "203.0.113.20:52002".parse().unwrap();

        let r_from_a =
            EncodedPath::from_sockets(&relay_sock_id, 1, relay_addr, a_addr, &[]).unwrap();
        let r_from_b =
            EncodedPath::from_sockets(&relay_sock_id, 1, relay_addr, b_addr, &[]).unwrap();

        // Both B and A bind to the untrusted relay; A discovers B's circuit and reflexive address.
        let mut hello = [0u8; RELAY_HELLO_SIZE];
        let mut chal = [0u8; UDP_CAP];
        let mut bind = [0u8; RELAY_BIND_SIZE];
        let mut peers_pkt = [0u8; UDP_CAP];

        let nonce_b = [0xB1u8; 16];
        relay_hello_encode(&pk_b.node_id(), &nonce_b, &mut hello);
        let (clen_b, _) = relay.receive(&hello, &r_from_b, &mut chal, now).unwrap();
        relay_challenge_check(&chal[..clen_b], &pk_b.node_id(), &nonce_b).unwrap();
        relay_bind_encode(
            &chal[..clen_b],
            &pk_b.node_id(),
            &nonce_b,
            &pk_a.node_id(),
            &mut bind,
        )
        .unwrap();
        let (plen_b, _) = relay
            .receive(&bind, &r_from_b, &mut peers_pkt, now)
            .unwrap();
        let peers_b = relay_peers_decode(&peers_pkt[..plen_b], &nonce_b).unwrap();
        assert_eq!(peers_b.self_addr, b_addr);

        let nonce_a = [0xA1u8; 16];
        relay_hello_encode(&pk_a.node_id(), &nonce_a, &mut hello);
        let (clen_a, _) = relay.receive(&hello, &r_from_a, &mut chal, now).unwrap();
        relay_challenge_check(&chal[..clen_a], &pk_a.node_id(), &nonce_a).unwrap();
        relay_bind_encode(
            &chal[..clen_a],
            &pk_a.node_id(),
            &nonce_a,
            &pk_b.node_id(),
            &mut bind,
        )
        .unwrap();
        let (plen_a, _) = relay
            .receive(&bind, &r_from_a, &mut peers_pkt, now)
            .unwrap();
        let peers_a = relay_peers_decode(&peers_pkt[..plen_a], &nonce_a).unwrap();
        assert_eq!(peers_a.candidates.len(), 1);
        assert_eq!(peers_a.candidates[0].direct_addr, b_addr);
        assert_eq!(peers_a.candidates[0].circuit_id, peers_b.self_circuit);
        assert_eq!(relay.active_circuits(now), 2);

        // Run the 4-flight R1 handshake + READY/READY_ACK entirely through the relay!
        let a_via_relay = EncodedPath::from_sockets(
            &a_sock_id,
            1,
            a_addr,
            relay_addr,
            peers_a.candidates[0].circuit_id.as_bytes(),
        )
        .unwrap();
        hub_a.connect(idx_ab, 1, &a_via_relay, now).unwrap();

        let mut tx_buf = [0u8; UDP_CAP];
        let mut fwd_buf = [0u8; UDP_CAP];
        let mut relay_out = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];

        let deliver_via_relay = |sender_is_a: bool,
                                 inner: &[u8],
                                 tx_path: &EncodedPath,
                                 relay: &mut RelayState,
                                 hub_a: &mut Hub,
                                 hub_b: &mut Hub,
                                 fwd_buf: &mut [u8; UDP_CAP],
                                 relay_out: &mut [u8; UDP_CAP],
                                 pt: &mut [u8; RECORD_MAX_PLAINTEXT],
                                 reply: &mut [u8; 160]| {
            let cid = tx_path.decode().unwrap().relay_circuit().unwrap();
            let flen = relay_forward_wrap(&cid, inner, fwd_buf).unwrap();
            let in_path = if sender_is_a { &r_from_a } else { &r_from_b };
            let (rlen, dst_path) = relay
                .receive(&fwd_buf[..flen], in_path, relay_out, now)
                .unwrap();
            let dst_addr = dst_path.decode().unwrap().remote;
            let (src_cid, unwrapped) = relay_forward_unwrap(&relay_out[..rlen]).unwrap();
            if dst_addr == b_addr {
                let b_rx = EncodedPath::from_sockets(
                    &b_sock_id,
                    1,
                    b_addr,
                    relay_addr,
                    src_cid.as_bytes(),
                )
                .unwrap();
                let out = hub_b.receive(unwrapped, &b_rx, pt, reply, now).unwrap();
                if out.reply_len > 0 {
                    let flen2 =
                        relay_forward_wrap(&src_cid, &reply[..out.reply_len], fwd_buf).unwrap();
                    let mut relay_out2 = [0u8; UDP_CAP];
                    let (rlen2, _) = relay
                        .receive(&fwd_buf[..flen2], &r_from_b, &mut relay_out2, now)
                        .unwrap();
                    let (cid_b, unwrapped2) = relay_forward_unwrap(&relay_out2[..rlen2]).unwrap();
                    let a_rx = EncodedPath::from_sockets(
                        &a_sock_id,
                        1,
                        a_addr,
                        relay_addr,
                        cid_b.as_bytes(),
                    )
                    .unwrap();
                    let _ = hub_a.receive(unwrapped2, &a_rx, pt, reply, now).unwrap();
                }
            } else {
                let a_rx = EncodedPath::from_sockets(
                    &a_sock_id,
                    1,
                    a_addr,
                    relay_addr,
                    src_cid.as_bytes(),
                )
                .unwrap();
                let _ = hub_a.receive(unwrapped, &a_rx, pt, reply, now).unwrap();
            }
        };

        for _ in 0..32 {
            let mut moved = false;
            while let Some((n, tx_path)) = hub_a.poll_to(idx_ab, &mut tx_buf, now).unwrap() {
                moved = true;
                deliver_via_relay(
                    true,
                    &tx_buf[..n],
                    &tx_path,
                    &mut relay,
                    &mut hub_a,
                    &mut hub_b,
                    &mut fwd_buf,
                    &mut relay_out,
                    &mut pt,
                    &mut reply,
                );
            }
            while let Some((n, tx_path)) = hub_b.poll_to(idx_ba, &mut tx_buf, now).unwrap() {
                moved = true;
                deliver_via_relay(
                    false,
                    &tx_buf[..n],
                    &tx_path,
                    &mut relay,
                    &mut hub_a,
                    &mut hub_b,
                    &mut fwd_buf,
                    &mut relay_out,
                    &mut pt,
                    &mut reply,
                );
            }
            if !moved {
                break;
            }
        }

        assert!(hub_a.link_is_connected(idx_ab).unwrap());
        assert!(hub_b.link_is_connected(idx_ba).unwrap());
        assert_eq!(hub_b.link_floor(idx_ba).unwrap(), 2);

        // Upgrade A -> B to direct UDP using B's reflexive address discovered via PEERS!
        let direct_ab = EncodedPath::from_sockets(
            &a_sock_id,
            1,
            a_addr,
            peers_a.candidates[0].direct_addr,
            &[],
        )
        .unwrap();
        let direct_ba = EncodedPath::from_sockets(&b_sock_id, 1, b_addr, a_addr, &[]).unwrap();
        hub_a.probe_path(idx_ab, &direct_ab, now + 10).unwrap();

        let (chal_n, chal_path) = hub_a
            .poll_to(idx_ab, &mut tx_buf, now + 10)
            .unwrap()
            .unwrap();
        assert_eq!(chal_path, direct_ab);
        let _ = hub_b
            .receive(&tx_buf[..chal_n], &direct_ba, &mut pt, &mut reply, now + 10)
            .unwrap();
        let (resp_n, resp_path) = hub_b
            .poll_to(idx_ba, &mut tx_buf, now + 10)
            .unwrap()
            .unwrap();
        assert_eq!(resp_path, direct_ba);
        let mig = hub_a
            .receive(&tx_buf[..resp_n], &direct_ab, &mut pt, &mut reply, now + 10)
            .unwrap();
        assert_eq!(mig.event, LinkEvent::Migrated);
        assert_eq!(hub_a.route(idx_ab).unwrap(), Some(direct_ab));

        // Send an encrypted message directly off-relay and close cleanly!
        let msg_len = hub_a
            .send_message(idx_ab, b"direct over rust mesh!", &mut tx_buf, now + 20)
            .unwrap();
        let got = hub_b
            .receive(
                &tx_buf[..msg_len],
                &direct_ba,
                &mut pt,
                &mut reply,
                now + 20,
            )
            .unwrap();
        assert_eq!(
            got.event,
            LinkEvent::Data(DATA_HEADER_SIZE + b"direct over rust mesh!".len())
        );
        assert_eq!(
            extract_single_chunk_message(&pt[..DATA_HEADER_SIZE + b"direct over rust mesh!".len()])
                .unwrap(),
            b"direct over rust mesh!"
        );

        let close_len = hub_a.close(idx_ab, 9, &mut tx_buf, now + 30).unwrap();
        assert!(!hub_a.link_is_connected(idx_ab).unwrap());
        let closed = hub_b
            .receive(
                &tx_buf[..close_len],
                &direct_ba,
                &mut pt,
                &mut reply,
                now + 30,
            )
            .unwrap();
        assert_eq!(closed.event, LinkEvent::Closed(9));
        assert!(!hub_b.link_is_connected(idx_ba).unwrap());
    }
}
