use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, SocketAddrV6};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use log::{debug, info, warn};
use tokio::net::{TcpStream, UdpSocket, lookup_host};
use tokio::sync::{mpsc, oneshot};

use crate::address::{DEFAULT_RELAY_HOSTS, DEFAULT_TCP_RELAY_HOSTS, InviteSecret, MeshAddress};
use crate::chunk::{
    DEFAULT_REASSEMBLY_SLOTS, MAX_MESSAGE_SIZE, MessageReassembler, record_wire_meta,
};
use crate::store::DurableStore;
use crate::{
    CircuitId, DEFAULT_VERIFY_HORIZON, ENROLL_HELLO_SIZE, ENROLL_PART_SIZE, ENROLL_PUSH_SIZE,
    ENROLL_REPLY_SIZE, EncodedPath, EnrollCookieBox, EnrollDatagramKind, Hub, LinkEvent,
    MIN_VERIFY_HORIZON, MeshError, MonotonicClock, NodeId, PublicKey, RECORD_MAX_PLAINTEXT,
    RELAY_BIND_SIZE, RELAY_HELLO_SIZE, RELAY_TCP_IDLE_TIMEOUT, RelayDatagramKind, SigningSeed,
    UDP_CAP, canonicalize_socket_addr, enroll_invite_check, enroll_key_check, enroll_probe_encode,
    enroll_push_encode, enroll_reply_decode, enroll_reply_encode, random_bytes,
    read_relay_tcp_frame, relay_bind_encode, relay_challenge_check, relay_forward_unwrap,
    relay_forward_wrap, relay_hello_encode, relay_peers_decode, sys, write_relay_tcp_frame,
};

const MAX_DISCOVERED_CANDIDATES: usize = 16;
const MAX_PENDING_INBOUND_ENROLLS: usize = 16;
const MAX_ACTIVE_INVITES: usize = 64;
const MAX_PEER_LAN_HINTS: usize = 8;
const MAX_PEER_EXTRA_UDP_RELAYS: usize = 4;
const MAX_PEER_EXTRA_TCP_RELAYS: usize = 2;
const MAX_DYNAMIC_TCP_CONNECTORS: usize = 16;
const CANDIDATE_STALE_MS: u64 = 35_000;
const PROBING_FAILOVER_MS: u64 = 1_200;
const ENROLL_RETRY_MS: u64 = 600;
const ENROLL_ENTRY_TTL_MS: u64 = 10_000;
const PROVISIONAL_PEER_TTL_MS: u64 = 15_000;
const RELAY_SWITCH_MIN_SAVING_MS: u64 = 15;
const HINTS_REFRESH_MS: u64 = 30_000;
const MIN_INBOUND_HINTS_UPDATE_MS: u64 = 5_000;
const MIN_INBOUND_HINTS_PONG_MS: u64 = 100;
const CHANNEL_CTRL_VERSION: u8 = 1;
const CHANNEL_ENDPOINT_HINTS: u8 = 2;
const ENDPOINT_HINTS_HDR_LEN: usize = 16;
const ENDPOINT_WIRE_LEN: usize = 19;

const TCP_RELAY_CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const TCP_RELAY_RECONNECT_DELAY: Duration = Duration::from_millis(200);
const TCP_RELAY_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const TCP_RELAY_TX_QUEUE: usize = 64;
const DEFAULT_DNS_RESOLVE_TIMEOUT: Duration = Duration::from_millis(1_500);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransportKind {
    /// Tier 0 / Tier 1: Direct peer-to-peer UDP (LAN or hole-punched WAN).
    Direct(SocketAddr),
    /// Tier 2: Relayed UDP (`"MRY\0"` over UDP).
    Relayed {
        relay: SocketAddr,
        circuit_id: CircuitId,
    },
    /// Tier 3: Relayed TCP (`[u16_be len]["MRY\0"]` over `TCP_NODELAY` stream)
    /// used automatically when outbound UDP is blocked by a restrictive firewall.
    RelayedTcp {
        relay: SocketAddr,
        circuit_id: CircuitId,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeerStatus {
    pub peer_id: NodeId,
    pub connected: bool,
    pub is_initiator: bool,
    pub floor: u64,
    pub transport: Option<TransportKind>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MeshEvent {
    PeerConnected {
        peer_id: NodeId,
        transport: TransportKind,
    },
    PeerMigrated {
        peer_id: NodeId,
        transport: TransportKind,
    },
    MessageReceived {
        peer_id: NodeId,
        payload: Vec<u8>,
    },
    PeerClosed {
        peer_id: NodeId,
        reason: u8,
    },
}

#[derive(Debug, Clone)]
pub struct PeerConfig {
    pub public_key: PublicKey,
    pub direct_addr: Option<SocketAddr>,
    pub name: Option<String>,
}

#[derive(Clone)]
pub struct MeshServiceConfig {
    pub state_dir: PathBuf,
    /// Optional external directory containing `.crypto_seed` (e.g. Station's `station_data/`).
    /// Defaults to `state_dir` when `None`.
    pub root_seed_dir: Option<PathBuf>,
    /// Optional human label included as `#name` in shareable `mesh://` addresses.
    pub node_name: Option<String>,
    pub listen_addr: SocketAddr,
    /// Tier-2 `"MRY\0"` open UDP relay server addresses.
    pub relays: Vec<SocketAddr>,
    /// Tier-3 `"MRY\0"`-over-TCP fallback relay server addresses for UDP-blocked networks.
    pub tcp_relays: Vec<SocketAddr>,
    /// Resolve and include `DEFAULT_RELAY_HOSTS` / `DEFAULT_TCP_RELAY_HOSTS`.
    pub use_default_relays: bool,
    /// Pre-pinned peers with full `1,952`-byte public keys.
    pub peers: Vec<PeerConfig>,
    /// Shareable `mesh://...` peer addresses/invites to resolve and connect dynamically.
    pub peer_addresses: Vec<MeshAddress>,
    /// Self-certifying 48-byte `NodeId`s allowed to exchange public keys without an invite token.
    pub allowed_peer_ids: Vec<NodeId>,
    /// Open decentralized admission (`identity-v3` mode): accept any valid self-certifying `NodeId`
    /// up to `max_peers`.
    pub open_peers: bool,
    pub max_peers: usize,
    pub auto_connect: bool,
    pub auto_upgrade_direct: bool,
    pub verify_horizon: u64,
    pub tick_interval: Duration,
    pub discovery_fast_interval: Duration,
    pub discovery_keepalive_interval: Duration,
    /// Idle duration on a Direct UDP path before sending a `PATH_CHALLENGE` NAT keepalive.
    pub direct_keepalive_interval: Duration,
    /// Unanswered keepaliveprobe window on Direct UDP before seamless fallback to best relay.
    pub direct_dead_timeout: Duration,
    /// Periodic background upgrade re-probing interval while on a relay (`RS-3` / `RS-4`).
    pub upgrade_retry_interval: Duration,
}

impl std::fmt::Debug for MeshServiceConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MeshServiceConfig")
            .field("state_dir", &self.state_dir)
            .field("node_name", &self.node_name)
            .field("listen_addr", &self.listen_addr)
            .field("relays", &self.relays)
            .field("tcp_relays", &self.tcp_relays)
            .field("use_default_relays", &self.use_default_relays)
            .field("open_peers", &self.open_peers)
            .field("max_peers", &self.max_peers)
            .finish()
    }
}

impl MeshServiceConfig {
    pub fn new(state_dir: impl Into<PathBuf>, listen_addr: SocketAddr) -> Self {
        Self {
            state_dir: state_dir.into(),
            root_seed_dir: None,
            node_name: None,
            listen_addr,
            relays: Vec::new(),
            tcp_relays: Vec::new(),
            use_default_relays: false,
            peers: Vec::new(),
            peer_addresses: Vec::new(),
            allowed_peer_ids: Vec::new(),
            open_peers: false,
            max_peers: 128,
            auto_connect: true,
            auto_upgrade_direct: true,
            verify_horizon: DEFAULT_VERIFY_HORIZON,
            tick_interval: Duration::from_millis(50),
            discovery_fast_interval: Duration::from_millis(400),
            discovery_keepalive_interval: Duration::from_secs(10),
            direct_keepalive_interval: Duration::from_secs(15),
            direct_dead_timeout: Duration::from_millis(4_500),
            upgrade_retry_interval: Duration::from_secs(30),
        }
    }
}

enum Command {
    SendMessage {
        peer_id: NodeId,
        payload: Vec<u8>,
        resp: oneshot::Sender<Result<(), MeshError>>,
    },
    SendBatch {
        peer_id: NodeId,
        payloads: Vec<Vec<u8>>,
    },
    RekeyPeer {
        peer_id: NodeId,
        resp: oneshot::Sender<Result<(), MeshError>>,
    },
    ClosePeer {
        peer_id: NodeId,
        reason: u8,
        resp: oneshot::Sender<Result<(), MeshError>>,
    },
    ShareableAddress {
        include_relays: bool,
        resp: oneshot::Sender<MeshAddress>,
    },
    CreateInvite {
        ttl: Duration,
        single_use: bool,
        include_relays: bool,
        resp: oneshot::Sender<Result<MeshAddress, MeshError>>,
    },
    ConnectAddress {
        address: Box<MeshAddress>,
        resp: oneshot::Sender<Result<NodeId, MeshError>>,
    },
    AddRelay {
        addr: SocketAddr,
        is_tcp: bool,
        resp: oneshot::Sender<()>,
    },
    PeerStatus {
        peer_id: NodeId,
        resp: oneshot::Sender<Option<PeerStatus>>,
    },
    AllStatuses {
        resp: oneshot::Sender<Vec<PeerStatus>>,
    },
    Shutdown {
        resp: oneshot::Sender<()>,
    },
}

#[derive(Clone)]
pub struct MeshHandle {
    local_addr: SocketAddr,
    local_pk: PublicKey,
    local_id: NodeId,
    clock: Arc<MonotonicClock>,
    cmd_tx: mpsc::Sender<Command>,
}

impl MeshHandle {
    pub fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    pub fn local_public_key(&self) -> &PublicKey {
        &self.local_pk
    }

    pub fn local_node_id(&self) -> NodeId {
        self.local_id
    }

    pub fn clock(&self) -> &Arc<MonotonicClock> {
        &self.clock
    }

    /// Builds a public shareable `mesh://` address for this node, optionally embedding
    /// its active UDP/TCP relay list and LAN hints for out-of-list bootstrap.
    pub async fn shareable_address(&self, include_relays: bool) -> Result<MeshAddress, MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::ShareableAddress {
                include_relays,
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)
    }

    /// Mints a time-bounded pairing invite (`mesh://...?invite=<token>`). When `single_use`
    /// is true, the invite is burned only after the caller completes the 4-flight R1
    /// ML-DSA-65 handshake (`PeerConnected`).
    pub async fn create_invite(
        &self,
        ttl: Duration,
        single_use: bool,
        include_relays: bool,
    ) -> Result<MeshAddress, MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::CreateInvite {
                ttl,
                single_use,
                include_relays,
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    /// Dynamically connects to a shareable `mesh://` address or invite, learning any
    /// out-of-list relays / LAN hints, exchanging `1,952`-byte ML-DSA-65 public keys
    /// peer-to-peer (`"MRP\0"`), and establishing an R1 session.
    pub async fn connect_address(&self, address: MeshAddress) -> Result<NodeId, MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::ConnectAddress {
                address: Box::new(address),
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    /// Adds an open Tier-2 UDP or Tier-3 TCP relay at runtime and immediately broadcasts presence.
    pub async fn add_relay(&self, addr: SocketAddr, is_tcp: bool) -> Result<(), MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::AddRelay {
                addr,
                is_tcp,
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)
    }

    pub async fn send_message(&self, peer_id: NodeId, payload: Vec<u8>) -> Result<(), MeshError> {
        if payload.is_empty() || payload.len() > MAX_MESSAGE_SIZE {
            return Err(MeshError::InvalidArgument(
                "message length must be in 1..=8192 bytes",
            ));
        }
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::SendMessage {
                peer_id,
                payload,
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    /// Non-blocking pipelined batch send for multiplexed stream segments (`1..=8192` bytes each).
    /// Uses `try_send` so callers draining `MeshEvent`s can never deadlock against `emit_event`.
    pub fn try_send_batch(&self, peer_id: NodeId, payloads: Vec<Vec<u8>>) -> Result<(), MeshError> {
        if payloads.is_empty() {
            return Ok(());
        }
        if payloads
            .iter()
            .any(|p| p.is_empty() || p.len() > MAX_MESSAGE_SIZE)
        {
            return Err(MeshError::InvalidArgument(
                "batch message length must be in 1..=8192 bytes",
            ));
        }
        self.cmd_tx
            .try_send(Command::SendBatch { peer_id, payloads })
            .map_err(|_| MeshError::Busy)
    }

    pub async fn rekey_peer(&self, peer_id: NodeId) -> Result<(), MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::RekeyPeer { peer_id, resp: tx })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    pub async fn close_peer(&self, peer_id: NodeId, reason: u8) -> Result<(), MeshError> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::ClosePeer {
                peer_id,
                reason,
                resp: tx,
            })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    pub async fn peer_status(&self, peer_id: NodeId) -> Option<PeerStatus> {
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(Command::PeerStatus { peer_id, resp: tx })
            .await
            .ok()?;
        rx.await.ok()?
    }

    pub async fn all_statuses(&self) -> Vec<PeerStatus> {
        let (tx, rx) = oneshot::channel();
        if self
            .cmd_tx
            .send(Command::AllStatuses { resp: tx })
            .await
            .is_err()
        {
            return Vec::new();
        }
        rx.await.unwrap_or_default()
    }

    pub async fn shutdown(&self) {
        let (tx, rx) = oneshot::channel();
        if self
            .cmd_tx
            .send(Command::Shutdown { resp: tx })
            .await
            .is_ok()
        {
            let _ = rx.await;
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
struct RelayEndpointKey {
    addr: SocketAddr,
    is_tcp: bool,
}

#[derive(Clone, Copy, Debug)]
struct DiscoveredCandidate {
    relay: RelayEndpointKey,
    circuit_id: CircuitId,
    direct_addr: SocketAddr,
    last_seen_ms: u64,
    failures: u32,
}

struct ActiveInvite {
    id: u64,
    secret: InviteSecret,
    expires_ms: u64,
    single_use: bool,
}

struct OutboundEnroll {
    target_id: NodeId,
    name: Option<String>,
    invite: Option<InviteSecret>,
    direct_addrs: Vec<SocketAddr>,
    extra_relays: Vec<SocketAddr>,
    extra_tcp_relays: Vec<SocketAddr>,
    candidates: Vec<DiscoveredCandidate>,
    nonce: [u8; sys::MESH_ENROLL_NONCE_SIZE],
    have_part: [bool; 2],
    pk_buf: [u8; sys::MESH_PK_SIZE],
    last_probe_ms: u64,
    attempt_step: usize,
}

struct InboundEnrollPartial {
    sender_id: NodeId,
    nonce: [u8; sys::MESH_ENROLL_NONCE_SIZE],
    has_invite: bool,
    invite_tag: [u8; sys::MESH_HASH_SIZE],
    have_part: [bool; 2],
    pk_buf: [u8; sys::MESH_PK_SIZE],
    created_ms: u64,
}

struct PeerRuntime {
    peer_id: NodeId,
    peer_pk: PublicKey,
    name: String,
    raw_name: Option<String>,
    persisted_floor: u64,
    durable_committed: bool,
    pending_invite_id: Option<u64>,
    provisional_created_ms: u64,
    requeue_outbound_on_expiry: bool,
    pending_outbound_invite: Option<InviteSecret>,
    enroll_bootstrap_path: Option<(EncodedPath, u64)>,
    static_direct: Option<SocketAddr>,
    lan_candidates: Vec<SocketAddr>,
    extra_relays: Vec<SocketAddr>,
    extra_tcp_relays: Vec<SocketAddr>,
    candidates: Vec<DiscoveredCandidate>,
    pending_attempt_relay: Option<(RelayEndpointKey, CircuitId)>,
    reassembler: MessageReassembler,
    attempt_counter: usize,
    direct_probe_cursor: usize,
    last_direct_probe_ms: u64,
    direct_probes_sent: u32,
    upgrade_cooldown_until_ms: u64,
    last_relay_switch_probe_ms: u64,
    last_inbound_ms: u64,
    last_keepalive_probe_ms: u64,
    keepalive_unanswered: u32,
    last_hints_sent_ms: u64,
    last_hints_update_ms: u64,
    last_hints_pong_ms: u64,
}

impl PeerRuntime {
    fn prune_stale_candidates(&mut self, now: u64) {
        self.candidates
            .retain(|c| now.saturating_sub(c.last_seen_ms) <= CANDIDATE_STALE_MS);
    }

    fn record_failed_pending_attempt(&mut self) {
        if let Some((relay, cid)) = self.pending_attempt_relay.take()
            && let Some(cand) = self
                .candidates
                .iter_mut()
                .find(|c| c.relay == relay && c.circuit_id == cid)
        {
            cand.failures = cand.failures.saturating_add(1);
        }
    }

    fn mark_candidate_succeeded(&mut self, relay: RelayEndpointKey, cid: CircuitId) {
        self.pending_attempt_relay = None;
        if let Some(cand) = self
            .candidates
            .iter_mut()
            .find(|c| c.relay == relay && c.circuit_id == cid)
        {
            cand.failures = 0;
        }
    }

    fn upsert_candidate(
        &mut self,
        relay: RelayEndpointKey,
        circuit_id: CircuitId,
        direct_addr: SocketAddr,
        now: u64,
    ) -> bool {
        self.prune_stale_candidates(now);
        if let Some(existing) = self
            .candidates
            .iter_mut()
            .find(|c| c.relay == relay && c.circuit_id == circuit_id)
        {
            let changed_direct =
                !direct_addr.ip().is_unspecified() && existing.direct_addr != direct_addr;
            if !direct_addr.ip().is_unspecified() && direct_addr.port() != 0 {
                existing.direct_addr = direct_addr;
            }
            existing.last_seen_ms = now;
            return changed_direct;
        }

        if self.candidates.len() >= MAX_DISCOVERED_CANDIDATES
            && let Some((worst_idx, _)) = self.candidates.iter().enumerate().max_by_key(|(_, c)| {
                (
                    c.failures,
                    c.relay.is_tcp,
                    u64::MAX.saturating_sub(c.last_seen_ms),
                )
            })
        {
            self.candidates.swap_remove(worst_idx);
        }

        self.candidates.push(DiscoveredCandidate {
            relay,
            circuit_id,
            direct_addr,
            last_seen_ms: now,
            failures: 0,
        });
        true
    }

    fn has_direct_for_circuit(&self, relay: RelayEndpointKey, cid: CircuitId) -> bool {
        self.candidates.iter().any(|c| {
            c.relay == relay && c.circuit_id == cid && !c.direct_addr.ip().is_unspecified()
        })
    }

    /// Ordered direct UDP upgrade targets: Tier-0 LAN hints first, then the reflexive
    /// WAN `direct_addr` matching the authenticated relay circuit, then `static_direct`.
    fn direct_upgrade_targets(
        &self,
        active_relay: Option<(RelayEndpointKey, CircuitId)>,
    ) -> Vec<SocketAddr> {
        let mut out = Vec::with_capacity(self.lan_candidates.len() + 2);
        for &lan in &self.lan_candidates {
            if !lan.ip().is_unspecified() && lan.port() != 0 && !out.contains(&lan) {
                out.push(lan);
            }
        }
        if let Some((r_ep, cid)) = active_relay
            && let Some(matched) = self
                .candidates
                .iter()
                .find(|c| c.relay == r_ep && c.circuit_id == cid)
            && !matched.direct_addr.ip().is_unspecified()
            && matched.direct_addr.port() != 0
            && !out.contains(&matched.direct_addr)
        {
            out.push(matched.direct_addr);
        }
        if let Some(sd) = self.static_direct
            && !sd.ip().is_unspecified()
            && sd.port() != 0
            && !out.contains(&sd)
        {
            out.push(sd);
        }
        out
    }
}

struct PendingRelayQuery {
    relay: RelayEndpointKey,
    target_peer_id: NodeId,
    nonce: [u8; 16],
    sent_at_ms: u64,
}

struct InboundTcpRelayFrame {
    relay_addr: SocketAddr,
    len: usize,
    buf: [u8; UDP_CAP],
}

struct TcpRelayConnector {
    tx: mpsc::Sender<Box<[u8]>>,
    task: tokio::task::JoinHandle<()>,
    is_global: bool,
}

struct AbortOnDrop<T>(tokio::task::JoinHandle<T>);

impl<T> Drop for AbortOnDrop<T> {
    fn drop(&mut self) {
        self.0.abort();
    }
}

fn spawn_tcp_relay_connector(
    relay_addr: SocketAddr,
    mut out_rx: mpsc::Receiver<Box<[u8]>>,
    in_tx: mpsc::Sender<InboundTcpRelayFrame>,
) -> tokio::task::JoinHandle<()> {
    use tokio::io::{AsyncWriteExt, BufReader, BufWriter};

    let relay_canon = canonicalize_socket_addr(relay_addr);
    tokio::spawn(async move {
        loop {
            if out_rx.is_closed() {
                return;
            }
            let connect_res =
                tokio::time::timeout(TCP_RELAY_CONNECT_TIMEOUT, TcpStream::connect(relay_addr))
                    .await;
            let stream = match connect_res {
                Ok(Ok(s)) => s,
                _ => {
                    tokio::time::sleep(TCP_RELAY_RECONNECT_DELAY).await;
                    if out_rx.is_closed() {
                        return;
                    }
                    while out_rx.try_recv().is_ok() {}
                    continue;
                }
            };
            let _ = stream.set_nodelay(true);
            let (raw_reader, raw_writer) = stream.into_split();
            let mut reader = BufReader::with_capacity(32 * 1024, raw_reader);
            let mut writer = BufWriter::with_capacity(32 * 1024, raw_writer);

            // Dedicated reader task so outbound writes never cancel `read_relay_tcp_frame`
            // (`read_exact`) mid-frame inside `tokio::select!`.
            let (stop_tx, mut stop_rx) = oneshot::channel::<()>();
            let in_tx_conn = in_tx.clone();
            let mut reader_guard = AbortOnDrop(tokio::spawn(async move {
                let mut rx_buf = [0u8; UDP_CAP];
                let mut service_closed = false;
                loop {
                    let read_res = tokio::time::timeout(
                        RELAY_TCP_IDLE_TIMEOUT,
                        read_relay_tcp_frame(&mut reader, &mut rx_buf),
                    )
                    .await;
                    match read_res {
                        Ok(Ok(Some(len))) => {
                            let msg = InboundTcpRelayFrame {
                                relay_addr: relay_canon,
                                len,
                                buf: rx_buf,
                            };
                            if in_tx_conn.send(msg).await.is_err() {
                                service_closed = true;
                                break;
                            }
                        }
                        _ => break,
                    }
                }
                let _ = stop_tx.send(());
                service_closed
            }));

            let mut writer_closed = false;
            loop {
                tokio::select! {
                    biased;
                    _ = &mut stop_rx => {
                        break;
                    }
                    maybe_out = out_rx.recv() => {
                        match maybe_out {
                            Some(first) => {
                                let batch_res = tokio::time::timeout(TCP_RELAY_WRITE_TIMEOUT, async {
                                    write_relay_tcp_frame(&mut writer, &first).await?;
                                    for _ in 0..31 {
                                        let Ok(more) = out_rx.try_recv() else {
                                            break;
                                        };
                                        write_relay_tcp_frame(&mut writer, &more).await?;
                                    }
                                    writer.flush().await
                                })
                                .await;
                                if !matches!(batch_res, Ok(Ok(()))) {
                                    break;
                                }
                            }
                            None => {
                                writer_closed = true;
                                break;
                            }
                        }
                    }
                }
            }

            reader_guard.0.abort();
            let reader_closed_service = matches!((&mut reader_guard.0).await, Ok(true));
            if writer_closed || reader_closed_service {
                return;
            }
            tokio::time::sleep(TCP_RELAY_RECONNECT_DELAY).await;
        }
    })
}

/// Deterministic `RS-4` tie-breaker `SHA-384(min(a,b) || max(a,b) || relay)[0..8]`,
/// ensuring both endpoints rank equal-RTT relays identically without oscillation.
fn deterministic_relay_tie_break(a: &NodeId, b: &NodeId, relay: RelayEndpointKey) -> u64 {
    let (lo, hi) = if a < b { (a, b) } else { (b, a) };
    let mut input = [0u8; sys::MESH_ID_SIZE * 2 + 19];
    input[..48].copy_from_slice(lo.as_bytes());
    input[48..96].copy_from_slice(hi.as_bytes());
    encode_wire_sockaddr(relay.addr, &mut input[96..115]);
    if relay.is_tcp {
        input[96] |= 0x80;
    }
    let mut digest = [0u8; 48];
    unsafe {
        sys::mesh_crypto_sha384(digest.as_mut_ptr(), input.as_ptr(), input.len() as u32);
    }
    u64::from_be_bytes(digest[..8].try_into().unwrap())
}

fn encode_wire_sockaddr(addr: SocketAddr, out: &mut [u8]) {
    match canonicalize_socket_addr(addr) {
        SocketAddr::V4(v4) => {
            out[0] = 4;
            out[1..3].copy_from_slice(&v4.port().to_be_bytes());
            out[3..7].copy_from_slice(&v4.ip().octets());
            out[7..19].fill(0);
        }
        SocketAddr::V6(v6) => {
            out[0] = 6;
            out[1..3].copy_from_slice(&v6.port().to_be_bytes());
            out[3..19].copy_from_slice(&v6.ip().octets());
        }
    }
}

fn decode_wire_sockaddr(raw: &[u8]) -> Option<SocketAddr> {
    if raw.len() < ENDPOINT_WIRE_LEN {
        return None;
    }
    let port = u16::from_be_bytes([raw[1], raw[2]]);
    if port == 0 {
        return None;
    }
    match raw[0] {
        4 => {
            let ip = Ipv4Addr::new(raw[3], raw[4], raw[5], raw[6]);
            if ip.is_unspecified() || ip.is_multicast() || ip.is_broadcast() {
                return None;
            }
            Some(SocketAddr::new(IpAddr::V4(ip), port))
        }
        6 => {
            let octets: [u8; 16] = raw[3..19].try_into().ok()?;
            let ip = Ipv6Addr::from(octets);
            if ip.is_unspecified() || ip.is_multicast() {
                return None;
            }
            Some(canonicalize_socket_addr(SocketAddr::new(
                IpAddr::V6(ip),
                port,
            )))
        }
        _ => None,
    }
}

fn encode_endpoint_hints_frame(
    lan: &[SocketAddr],
    udp_relays: &[SocketAddr],
    tcp_relays: &[SocketAddr],
    ping: bool,
) -> Vec<u8> {
    let lc = lan.len().min(8);
    let uc = udp_relays.len().min(8);
    let tc = tcp_relays.len().min(8);
    let total_eps = lc + uc + tc;
    let mut buf = vec![0u8; ENDPOINT_HINTS_HDR_LEN + total_eps * ENDPOINT_WIRE_LEN];
    buf[0] = CHANNEL_CTRL_VERSION;
    buf[1] = CHANNEL_ENDPOINT_HINTS;
    buf[2] = lc as u8;
    buf[3] = uc as u8;
    buf[4] = tc as u8;
    buf[5] = u8::from(ping);
    let mut off = ENDPOINT_HINTS_HDR_LEN;
    for &a in &lan[..lc] {
        encode_wire_sockaddr(a, &mut buf[off..off + ENDPOINT_WIRE_LEN]);
        off += ENDPOINT_WIRE_LEN;
    }
    for &a in &udp_relays[..uc] {
        encode_wire_sockaddr(a, &mut buf[off..off + ENDPOINT_WIRE_LEN]);
        off += ENDPOINT_WIRE_LEN;
    }
    for &a in &tcp_relays[..tc] {
        encode_wire_sockaddr(a, &mut buf[off..off + ENDPOINT_WIRE_LEN]);
        off += ENDPOINT_WIRE_LEN;
    }
    buf
}

type DecodedEndpointHints = (bool, Vec<SocketAddr>, Vec<SocketAddr>, Vec<SocketAddr>);

fn decode_endpoint_hints_frame(pt: &[u8]) -> Option<DecodedEndpointHints> {
    if pt.len() < ENDPOINT_HINTS_HDR_LEN
        || pt[0] != CHANNEL_CTRL_VERSION
        || pt[1] != CHANNEL_ENDPOINT_HINTS
    {
        return None;
    }
    let lc = usize::from(pt[2]);
    let uc = usize::from(pt[3]);
    let tc = usize::from(pt[4]);
    let is_ping = (pt[5] & 1) != 0;
    if lc > 8 || uc > 8 || tc > 8 {
        return None;
    }
    let total = lc + uc + tc;
    if pt.len() != ENDPOINT_HINTS_HDR_LEN + total * ENDPOINT_WIRE_LEN {
        return None;
    }
    let mut off = ENDPOINT_HINTS_HDR_LEN;
    let mut lan = Vec::with_capacity(lc);
    let mut udp_r = Vec::with_capacity(uc);
    let mut tcp_r = Vec::with_capacity(tc);
    for _ in 0..lc {
        if let Some(a) = decode_wire_sockaddr(&pt[off..off + ENDPOINT_WIRE_LEN]) {
            push_unique_sock(&mut lan, a);
        }
        off += ENDPOINT_WIRE_LEN;
    }
    for _ in 0..uc {
        if let Some(a) = decode_wire_sockaddr(&pt[off..off + ENDPOINT_WIRE_LEN]) {
            push_unique_sock(&mut udp_r, a);
        }
        off += ENDPOINT_WIRE_LEN;
    }
    for _ in 0..tc {
        if let Some(a) = decode_wire_sockaddr(&pt[off..off + ENDPOINT_WIRE_LEN]) {
            push_unique_sock(&mut tcp_r, a);
        }
        off += ENDPOINT_WIRE_LEN;
    }
    Some((is_ping, lan, udp_r, tcp_r))
}

/// Discovers local outbound LAN interface addresses using non-transmitting UDP route
/// lookups in pure `std::net` (cross-platform Linux / macOS / Windows, zero external crates).
fn detect_local_lan_addrs(bound_addr: SocketAddr, route_hints: &[SocketAddr]) -> Vec<SocketAddr> {
    let port = bound_addr.port();
    if port == 0 {
        return Vec::new();
    }
    let bound_canon = canonicalize_socket_addr(bound_addr);
    if !bound_canon.ip().is_unspecified() {
        return vec![bound_canon];
    }

    let mut probes: Vec<SocketAddr> = vec!["192.0.2.1:80".parse().unwrap()];
    if matches!(bound_addr, SocketAddr::V6(_)) {
        probes.push("[2001:db8::1]:80".parse().unwrap());
    }
    for &h in route_hints.iter().take(4) {
        let hc = canonicalize_socket_addr(h);
        if !hc.ip().is_loopback() && !hc.ip().is_unspecified() {
            probes.push(hc);
        }
    }

    let mut out = Vec::new();
    for target in probes {
        let bind_any = match target {
            SocketAddr::V4(_) => "0.0.0.0:0",
            SocketAddr::V6(_) if matches!(bound_addr, SocketAddr::V6(_)) => "[::]:0",
            SocketAddr::V6(_) => continue,
        };
        if let Ok(tmp) = std::net::UdpSocket::bind(bind_any)
            && tmp.connect(target).is_ok()
            && let Ok(loc) = tmp.local_addr()
        {
            let ip = canonicalize_socket_addr(loc).ip();
            if !ip.is_unspecified() && !ip.is_loopback() && !ip.is_multicast() {
                push_unique_sock(&mut out, SocketAddr::new(ip, port));
            }
        }
    }
    out
}

fn push_unique_sock(list: &mut Vec<SocketAddr>, addr: SocketAddr) -> bool {
    let canon = canonicalize_socket_addr(addr);
    if list.contains(&canon) {
        false
    } else {
        list.push(canon);
        true
    }
}

fn push_capped_sock(list: &mut Vec<SocketAddr>, addr: SocketAddr, cap: usize) -> bool {
    if cap == 0 {
        return false;
    }
    let canon = canonicalize_socket_addr(addr);
    if list.contains(&canon) {
        return false;
    }
    if list.len() >= cap {
        list.remove(0);
    }
    list.push(canon);
    true
}

fn is_non_routable_special_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_unspecified()
                || v4.is_multicast()
                || v4.is_broadcast()
                || v4.is_link_local()
                || o[0] == 0
        }
        IpAddr::V6(v6) => {
            v6.is_unspecified() || v6.is_multicast() || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

fn is_private_or_cgnat_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_private() || (o[0] == 100 && (o[1] & 0xc0) == 64)
        }
        IpAddr::V6(v6) => (v6.segments()[0] & 0xfe00) == 0xfc00,
    }
}

fn is_global_wan_ip(ip: IpAddr) -> bool {
    !ip.is_loopback() && !is_non_routable_special_ip(ip) && !is_private_or_cgnat_ip(ip)
}

fn is_valid_hint_addr(addr: SocketAddr, allow_loopback: bool) -> bool {
    let canon = canonicalize_socket_addr(addr);
    if canon.port() == 0 || is_non_routable_special_ip(canon.ip()) {
        return false;
    }
    if !allow_loopback && canon.ip().is_loopback() {
        return false;
    }
    true
}

fn is_valid_relay_hint_addr(addr: SocketAddr, route_ip: Option<IpAddr>) -> bool {
    let allow_loopback = route_ip.is_some_and(|ip| ip.is_loopback());
    if !is_valid_hint_addr(addr, allow_loopback) {
        return false;
    }
    let canon = canonicalize_socket_addr(addr);
    if route_ip.is_none_or(is_global_wan_ip) && !is_global_wan_ip(canon.ip()) {
        return false;
    }
    true
}

/// Sanitizes a reflexive `direct_addr` reported in `PEERS` by an untrusted relay.
/// If the relay reports a bogus loopback, link-local, or (from a global WAN relay)
/// private RFC1918/ULA address, strips `direct_addr` to `UNSPECIFIED:0` so the
/// relay circuit remains usable while preventing internal UDP probe reflection.
fn sanitize_relay_reported_direct_addr(
    direct_addr: SocketAddr,
    relay_addr: SocketAddr,
) -> SocketAddr {
    let canon = canonicalize_socket_addr(direct_addr);
    let relay_ip = canonicalize_socket_addr(relay_addr).ip();
    let unspec = match canon {
        SocketAddr::V4(_) => SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0),
        SocketAddr::V6(_) => SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), 0),
    };
    if canon.port() == 0 || is_non_routable_special_ip(canon.ip()) {
        return unspec;
    }
    if canon.ip().is_loopback() && !relay_ip.is_loopback() {
        return unspec;
    }
    if is_global_wan_ip(relay_ip) && !is_global_wan_ip(canon.ip()) {
        return unspec;
    }
    canon
}

async fn resolve_default_relay_hosts(hosts: &[&str]) -> Vec<SocketAddr> {
    let mut out = Vec::new();
    for &h in hosts {
        if let Ok(Ok(addrs)) =
            tokio::time::timeout(DEFAULT_DNS_RESOLVE_TIMEOUT, lookup_host(h)).await
        {
            for a in addrs {
                push_unique_sock(&mut out, a);
            }
        }
    }
    out
}

pub struct MeshService {
    config: MeshServiceConfig,
    store: Arc<DurableStore>,
    socket: Arc<UdpSocket>,
    local_addr: SocketAddr,
    local_pk: PublicKey,
    socket_id: [u8; 16],
    tcp_socket_id: [u8; 16],
    known_relays: Vec<SocketAddr>,
    known_tcp_relays: Vec<SocketAddr>,
    relay_rtt_ms: HashMap<RelayEndpointKey, u64>,
    local_lan_addrs: Vec<SocketAddr>,
    last_lan_scan_ms: u64,
    tcp_in_tx: mpsc::Sender<InboundTcpRelayFrame>,
    tcp_connectors: HashMap<SocketAddr, TcpRelayConnector>,
    tcp_in_rx: mpsc::Receiver<InboundTcpRelayFrame>,
    clock: Arc<MonotonicClock>,
    hub: Hub,
    seed: SigningSeed,
    enroll_cookies: EnrollCookieBox,
    active_invites: Vec<ActiveInvite>,
    next_invite_id: u64,
    outbound_enrolls: HashMap<NodeId, OutboundEnroll>,
    inbound_enrolls: Vec<InboundEnrollPartial>,
    peers: Vec<PeerRuntime>,
    peer_by_id: HashMap<NodeId, usize>,
    pending_queries: Vec<PendingRelayQuery>,
    last_discovery_ms: u64,
    cmd_rx: mpsc::Receiver<Command>,
    event_tx: mpsc::Sender<MeshEvent>,
}

impl MeshService {
    pub async fn start(
        config: MeshServiceConfig,
    ) -> io::Result<(
        MeshHandle,
        mpsc::Receiver<MeshEvent>,
        tokio::task::JoinHandle<()>,
    )> {
        let store = match &config.root_seed_dir {
            Some(seed_dir) => Arc::new(DurableStore::open_with_seed_dir(
                &config.state_dir,
                seed_dir,
            )?),
            None => Arc::new(DurableStore::open(&config.state_dir)?),
        };
        let (seed, local_pk) = store.load_or_generate_identity()?;
        let local_id = local_pk.node_id();
        let saved_peers = store.load_saved_peers()?;

        let socket = UdpSocket::bind(config.listen_addr).await?;
        let local_addr = socket.local_addr()?;
        let mut socket_id = [0u8; 16];
        random_bytes(&mut socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        let mut tcp_socket_id = [0u8; 16];
        random_bytes(&mut tcp_socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        while tcp_socket_id == socket_id {
            random_bytes(&mut tcp_socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        }

        let mut known_relays = Vec::new();
        let mut known_tcp_relays = Vec::new();
        for &r in &config.relays {
            push_unique_sock(&mut known_relays, r);
        }
        for &tr in &config.tcp_relays {
            push_unique_sock(&mut known_tcp_relays, tr);
        }
        if config.use_default_relays {
            for r in resolve_default_relay_hosts(DEFAULT_RELAY_HOSTS).await {
                push_unique_sock(&mut known_relays, r);
            }
            for tr in resolve_default_relay_hosts(DEFAULT_TCP_RELAY_HOSTS).await {
                push_unique_sock(&mut known_tcp_relays, tr);
            }
        }

        let (tcp_in_tx, tcp_in_rx) = mpsc::channel::<InboundTcpRelayFrame>(512);
        let mut tcp_connectors = HashMap::new();
        for &tcp_relay_raw in &known_tcp_relays {
            let tcp_canon = canonicalize_socket_addr(tcp_relay_raw);
            if let std::collections::hash_map::Entry::Vacant(v) = tcp_connectors.entry(tcp_canon) {
                let (out_tx, out_rx) = mpsc::channel::<Box<[u8]>>(TCP_RELAY_TX_QUEUE);
                let task = spawn_tcp_relay_connector(tcp_canon, out_rx, tcp_in_tx.clone());
                v.insert(TcpRelayConnector {
                    tx: out_tx,
                    task,
                    is_global: true,
                });
            }
        }

        let clock = Arc::new(MonotonicClock::new());
        let now_init = clock.now_ms();
        let pool_cap = ((config.peers.len() + saved_peers.len() + 8) as u32 * 4).clamp(16, 256);
        let verify_horizon = config.verify_horizon.max(MIN_VERIFY_HORIZON);
        let mut hub = Hub::new(local_pk, pool_cap, 2, 128, 5, verify_horizon, now_init)
            .map_err(|e| io::Error::other(e.to_string()))?;

        let enroll_cookies = EnrollCookieBox::new().map_err(|e| io::Error::other(e.to_string()))?;

        let mut peers = Vec::with_capacity(config.peers.len() + saved_peers.len());
        let mut peer_by_id = HashMap::with_capacity(config.peers.len() + saved_peers.len());

        for p in &config.peers {
            let pid = p.public_key.node_id();
            if peer_by_id.contains_key(&pid) {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("duplicate peer public key ({pid})"),
                ));
            }
            let floor = store.load_floor(&pid)?;
            let idx = hub
                .add_peer(&seed, &p.public_key, floor)
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e.to_string()))?;
            let label = p
                .name
                .clone()
                .unwrap_or_else(|| pid.to_string()[..12].to_string());
            peers.push(PeerRuntime {
                peer_id: pid,
                peer_pk: p.public_key,
                name: label,
                raw_name: p.name.clone(),
                persisted_floor: floor,
                durable_committed: true,
                pending_invite_id: None,
                provisional_created_ms: now_init,
                requeue_outbound_on_expiry: false,
                pending_outbound_invite: None,
                enroll_bootstrap_path: None,
                static_direct: p.direct_addr.map(canonicalize_socket_addr),
                lan_candidates: Vec::new(),
                extra_relays: Vec::new(),
                extra_tcp_relays: Vec::new(),
                candidates: Vec::new(),
                pending_attempt_relay: None,
                reassembler: MessageReassembler::new(DEFAULT_REASSEMBLY_SLOTS),
                attempt_counter: 0,
                direct_probe_cursor: 0,
                last_direct_probe_ms: 0,
                direct_probes_sent: 0,
                upgrade_cooldown_until_ms: 0,
                last_relay_switch_probe_ms: 0,
                last_inbound_ms: now_init,
                last_keepalive_probe_ms: 0,
                keepalive_unanswered: 0,
                last_hints_sent_ms: 0,
                last_hints_update_ms: 0,
                last_hints_pong_ms: 0,
            });
            peer_by_id.insert(pid, idx);
        }

        for sp in saved_peers {
            let pid = sp.public_key.node_id();
            if pid == local_id || peer_by_id.contains_key(&pid) {
                continue;
            }
            if peers.len() >= config.max_peers {
                break;
            }
            let floor = store.load_floor(&pid)?;
            if let Ok(idx) = hub.add_peer(&seed, &sp.public_key, floor) {
                let mut direct_sanitized = Vec::new();
                for d in sp.direct_addrs {
                    if is_valid_hint_addr(d, true) {
                        push_capped_sock(&mut direct_sanitized, d, MAX_PEER_LAN_HINTS);
                    }
                }
                let mut relays_sanitized = Vec::new();
                for r in sp.relays {
                    if is_valid_hint_addr(r, true) {
                        push_capped_sock(&mut relays_sanitized, r, MAX_PEER_EXTRA_UDP_RELAYS);
                    }
                }
                let mut tcp_relays_sanitized = Vec::new();
                for tr in sp.tcp_relays {
                    if is_valid_hint_addr(tr, true) {
                        push_capped_sock(&mut tcp_relays_sanitized, tr, MAX_PEER_EXTRA_TCP_RELAYS);
                    }
                }
                let label = sp
                    .name
                    .clone()
                    .unwrap_or_else(|| pid.to_string()[..12].to_string());
                peers.push(PeerRuntime {
                    peer_id: pid,
                    peer_pk: sp.public_key,
                    name: label,
                    raw_name: sp.name,
                    persisted_floor: floor,
                    durable_committed: true,
                    pending_invite_id: None,
                    provisional_created_ms: now_init,
                    requeue_outbound_on_expiry: false,
                    pending_outbound_invite: None,
                    enroll_bootstrap_path: None,
                    static_direct: direct_sanitized.first().copied(),
                    lan_candidates: direct_sanitized,
                    extra_relays: relays_sanitized,
                    extra_tcp_relays: tcp_relays_sanitized,
                    candidates: Vec::new(),
                    pending_attempt_relay: None,
                    reassembler: MessageReassembler::new(DEFAULT_REASSEMBLY_SLOTS),
                    attempt_counter: 0,
                    direct_probe_cursor: 0,
                    last_direct_probe_ms: 0,
                    direct_probes_sent: 0,
                    upgrade_cooldown_until_ms: 0,
                    last_relay_switch_probe_ms: 0,
                    last_inbound_ms: now_init,
                    last_keepalive_probe_ms: 0,
                    keepalive_unanswered: 0,
                    last_hints_sent_ms: 0,
                    last_hints_update_ms: 0,
                    last_hints_pong_ms: 0,
                });
                peer_by_id.insert(pid, idx);
            }
        }

        let local_lan_addrs = detect_local_lan_addrs(local_addr, &known_relays);

        let (cmd_tx, cmd_rx) = mpsc::channel(256);
        let (event_tx, event_rx) = mpsc::channel(512);
        let handle = MeshHandle {
            local_addr,
            local_pk,
            local_id,
            clock: Arc::clone(&clock),
            cmd_tx,
        };

        let initial_addresses = config.peer_addresses.clone();
        let mut svc = Self {
            config,
            store,
            socket: Arc::new(socket),
            local_addr,
            local_pk,
            socket_id,
            tcp_socket_id,
            known_relays,
            known_tcp_relays,
            relay_rtt_ms: HashMap::new(),
            local_lan_addrs,
            last_lan_scan_ms: now_init,
            tcp_in_tx,
            tcp_connectors,
            tcp_in_rx,
            clock,
            hub,
            seed,
            enroll_cookies,
            active_invites: Vec::new(),
            next_invite_id: 1,
            outbound_enrolls: HashMap::new(),
            inbound_enrolls: Vec::new(),
            peers,
            peer_by_id,
            pending_queries: Vec::new(),
            last_discovery_ms: 0,
            cmd_rx,
            event_tx,
        };
        let initial_peer_tcp: Vec<SocketAddr> = svc
            .peers
            .iter()
            .flat_map(|p| p.extra_tcp_relays.iter().copied())
            .collect();
        for tr in initial_peer_tcp {
            svc.ensure_peer_tcp_connector(tr);
        }
        for addr in initial_addresses {
            let _ = svc.register_target_address(addr, now_init);
        }

        let join = tokio::spawn(svc.run_loop());
        Ok((handle, event_rx, join))
    }

    fn now_ms(&self) -> u64 {
        self.clock.now_ms()
    }

    fn ensure_udp_relay(&mut self, addr: SocketAddr) -> bool {
        push_unique_sock(&mut self.known_relays, addr)
    }

    fn ensure_global_tcp_relay(&mut self, addr: SocketAddr) -> bool {
        let canon = canonicalize_socket_addr(addr);
        let added = push_unique_sock(&mut self.known_tcp_relays, canon);
        match self.tcp_connectors.entry(canon) {
            std::collections::hash_map::Entry::Occupied(mut o) => {
                o.get_mut().is_global = true;
            }
            std::collections::hash_map::Entry::Vacant(v) => {
                let (out_tx, out_rx) = mpsc::channel::<Box<[u8]>>(TCP_RELAY_TX_QUEUE);
                let task = spawn_tcp_relay_connector(canon, out_rx, self.tcp_in_tx.clone());
                v.insert(TcpRelayConnector {
                    tx: out_tx,
                    task,
                    is_global: true,
                });
            }
        }
        added
    }

    fn gc_unused_dynamic_tcp_connectors(&mut self) {
        let peers = &self.peers;
        let outbound_enrolls = &self.outbound_enrolls;
        self.tcp_connectors.retain(|addr, conn| {
            if conn.is_global {
                return true;
            }
            let referenced = peers.iter().any(|p| p.extra_tcp_relays.contains(addr))
                || outbound_enrolls
                    .values()
                    .any(|e| e.extra_tcp_relays.contains(addr));
            if !referenced {
                conn.task.abort();
            }
            referenced
        });
        let known_relays = &self.known_relays;
        let known_tcp_relays = &self.known_tcp_relays;
        let tcp_connectors = &self.tcp_connectors;
        self.relay_rtt_ms.retain(|ep, _| {
            if ep.is_tcp {
                known_tcp_relays.contains(&ep.addr) || tcp_connectors.contains_key(&ep.addr)
            } else {
                known_relays.contains(&ep.addr)
                    || peers.iter().any(|p| p.extra_relays.contains(&ep.addr))
                    || outbound_enrolls
                        .values()
                        .any(|e| e.extra_relays.contains(&ep.addr))
            }
        });
    }

    fn ensure_peer_tcp_connector(&mut self, addr: SocketAddr) -> bool {
        self.gc_unused_dynamic_tcp_connectors();
        let canon = canonicalize_socket_addr(addr);
        if self.tcp_connectors.contains_key(&canon) {
            return false;
        }
        let dyn_count = self
            .tcp_connectors
            .values()
            .filter(|c| !c.is_global)
            .count();
        if dyn_count >= MAX_DYNAMIC_TCP_CONNECTORS {
            return false;
        }
        let (out_tx, out_rx) = mpsc::channel::<Box<[u8]>>(TCP_RELAY_TX_QUEUE);
        let task = spawn_tcp_relay_connector(canon, out_rx, self.tcp_in_tx.clone());
        self.tcp_connectors.insert(
            canon,
            TcpRelayConnector {
                tx: out_tx,
                task,
                is_global: false,
            },
        );
        true
    }

    fn build_local_address(&self, include_relays: bool) -> MeshAddress {
        let mut addr = MeshAddress::new(self.hub.local_node_id());
        if let Some(name) = &self.config.node_name {
            addr = addr.with_name(name.clone());
        }
        if include_relays {
            addr = addr
                .with_relays(self.known_relays.iter().copied())
                .with_tcp_relays(self.known_tcp_relays.iter().copied())
                .with_direct_addrs(self.local_lan_addrs.iter().copied());
        }
        addr
    }

    fn register_target_address(
        &mut self,
        addr: MeshAddress,
        now: u64,
    ) -> Result<NodeId, MeshError> {
        let target_id = addr.node_id;
        if target_id == NodeId::ZERO || target_id == self.hub.local_node_id() {
            return Err(MeshError::InvalidArgument(
                "cannot connect to zero or own NodeId",
            ));
        }

        if let Some(&idx) = self.peer_by_id.get(&target_id) {
            let p = &mut self.peers[idx];
            if p.raw_name.is_none() && addr.name.is_some() {
                p.raw_name = addr.name.clone();
                if let Some(n) = &addr.name {
                    p.name = n.clone();
                }
            }
            for &d in &addr.direct_addrs {
                if is_valid_hint_addr(d, true) {
                    push_capped_sock(&mut p.lan_candidates, d, MAX_PEER_LAN_HINTS);
                    if p.static_direct.is_none() {
                        p.static_direct = Some(canonicalize_socket_addr(d));
                    }
                }
            }
            for &r in &addr.relays {
                if is_valid_hint_addr(r, true) {
                    push_capped_sock(&mut p.extra_relays, r, MAX_PEER_EXTRA_UDP_RELAYS);
                }
            }
            for &tr in &addr.tcp_relays {
                if is_valid_hint_addr(tr, true) {
                    push_capped_sock(&mut p.extra_tcp_relays, tr, MAX_PEER_EXTRA_TCP_RELAYS);
                }
            }
            let tcp_to_open = p.extra_tcp_relays.clone();
            p.direct_probes_sent = 0;
            p.upgrade_cooldown_until_ms = 0;
            self.gc_unused_dynamic_tcp_connectors();
            for tr in tcp_to_open {
                self.ensure_peer_tcp_connector(tr);
            }
            return Ok(target_id);
        }

        if addr.invite.is_none() && !self.config.allowed_peer_ids.contains(&target_id) {
            self.config.allowed_peer_ids.push(target_id);
        }

        let mut nonce = [0u8; sys::MESH_ENROLL_NONCE_SIZE];
        random_bytes(&mut nonce)?;
        if nonce == [0u8; sys::MESH_ENROLL_NONCE_SIZE] {
            nonce[0] = 1;
        }

        let mut tcp_to_open = Vec::new();
        {
            let entry = self
                .outbound_enrolls
                .entry(target_id)
                .or_insert_with(|| OutboundEnroll {
                    target_id,
                    name: addr.name.clone(),
                    invite: addr.invite.clone(),
                    direct_addrs: Vec::new(),
                    extra_relays: Vec::new(),
                    extra_tcp_relays: Vec::new(),
                    candidates: Vec::new(),
                    nonce,
                    have_part: [false, false],
                    pk_buf: [0u8; sys::MESH_PK_SIZE],
                    last_probe_ms: 0,
                    attempt_step: 0,
                });
            if addr.invite.is_some() {
                entry.invite = addr.invite;
            }
            if entry.name.is_none() && addr.name.is_some() {
                entry.name = addr.name;
            }
            for &d in &addr.direct_addrs {
                if is_valid_hint_addr(d, true) {
                    push_capped_sock(&mut entry.direct_addrs, d, MAX_PEER_LAN_HINTS);
                }
            }
            for &r in &addr.relays {
                if is_valid_hint_addr(r, true) {
                    push_capped_sock(&mut entry.extra_relays, r, MAX_PEER_EXTRA_UDP_RELAYS);
                }
            }
            for &tr in &addr.tcp_relays {
                if is_valid_hint_addr(tr, true) {
                    push_capped_sock(&mut entry.extra_tcp_relays, tr, MAX_PEER_EXTRA_TCP_RELAYS);
                }
            }
            tcp_to_open.extend_from_slice(&entry.extra_tcp_relays);
            entry.last_probe_ms = 0;
        }
        self.gc_unused_dynamic_tcp_connectors();
        for tr in tcp_to_open {
            self.ensure_peer_tcp_connector(tr);
        }
        let _ = now;
        Ok(target_id)
    }

    fn encode_path_with_transport(
        &self,
        remote: SocketAddr,
        label: &[u8],
        is_tcp: bool,
    ) -> Result<EncodedPath, MeshError> {
        let remote_canon = canonicalize_socket_addr(remote);
        let local_canon = if is_tcp {
            match remote_canon {
                SocketAddr::V4(_) => {
                    SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), self.local_addr.port())
                }
                SocketAddr::V6(_) => {
                    SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), self.local_addr.port())
                }
            }
        } else {
            match (self.local_addr, remote_canon) {
                (SocketAddr::V6(v6), SocketAddr::V4(_)) if v6.ip().is_unspecified() => {
                    SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), v6.port())
                }
                (loc, _) => canonicalize_socket_addr(loc),
            }
        };
        let sid = if is_tcp {
            &self.tcp_socket_id
        } else {
            &self.socket_id
        };
        EncodedPath::from_sockets(sid, 1, local_canon, remote_canon, label)
    }

    fn encode_path(&self, remote: SocketAddr, label: &[u8]) -> Result<EncodedPath, MeshError> {
        self.encode_path_with_transport(remote, label, false)
    }

    async fn raw_send_udp(&self, bytes: &[u8], dst: SocketAddr) {
        let target = match (self.local_addr, dst) {
            (SocketAddr::V6(_), SocketAddr::V4(v4)) => {
                SocketAddr::V6(SocketAddrV6::new(v4.ip().to_ipv6_mapped(), v4.port(), 0, 0))
            }
            (_, d) => d,
        };
        if let Err(err) = self.socket.send_to(bytes, target).await {
            debug!("UDP send_to {target} failed: {err}");
        }
    }

    fn raw_send_tcp(&self, bytes: &[u8], dst: SocketAddr) {
        let dst_canon = canonicalize_socket_addr(dst);
        if let Some(conn) = self.tcp_connectors.get(&dst_canon) {
            let boxed: Box<[u8]> = bytes.into();
            if let Err(err) = conn.tx.try_send(boxed) {
                debug!("Tier-3 TCP relay queue full/disconnected for {dst_canon}: {err}");
            }
        }
    }

    async fn raw_send_relay(&self, bytes: &[u8], relay: RelayEndpointKey) {
        if relay.is_tcp {
            self.raw_send_tcp(bytes, relay.addr);
        } else {
            self.raw_send_udp(bytes, relay.addr).await;
        }
    }

    async fn send_on_path(&self, inner_bytes: &[u8], tx_path: &EncodedPath) {
        let Ok(dec) = tx_path.decode() else {
            return;
        };
        let is_tcp = dec.socket_id == self.tcp_socket_id;
        if let Some(cid) = dec.relay_circuit() {
            let mut wrapped = [0u8; UDP_CAP];
            if let Ok(wlen) = relay_forward_wrap(&cid, inner_bytes, &mut wrapped) {
                if is_tcp {
                    self.raw_send_tcp(&wrapped[..wlen], dec.remote);
                } else {
                    self.raw_send_udp(&wrapped[..wlen], dec.remote).await;
                }
            }
        } else {
            self.raw_send_udp(inner_bytes, dec.remote).await;
        }
    }

    fn classify_transport(&self, peer_idx: usize) -> Option<TransportKind> {
        let path = self.hub.route(peer_idx).ok().flatten()?;
        let dec = path.decode().ok()?;
        if let Some(cid) = dec.relay_circuit() {
            if dec.socket_id == self.tcp_socket_id {
                Some(TransportKind::RelayedTcp {
                    relay: dec.remote,
                    circuit_id: cid,
                })
            } else {
                Some(TransportKind::Relayed {
                    relay: dec.remote,
                    circuit_id: cid,
                })
            }
        } else {
            Some(TransportKind::Direct(dec.remote))
        }
    }

    fn active_relay_endpoint(&self, peer_idx: usize) -> Option<(RelayEndpointKey, CircuitId)> {
        match self.classify_transport(peer_idx)? {
            TransportKind::Relayed { relay, circuit_id } => Some((
                RelayEndpointKey {
                    addr: relay,
                    is_tcp: false,
                },
                circuit_id,
            )),
            TransportKind::RelayedTcp { relay, circuit_id } => Some((
                RelayEndpointKey {
                    addr: relay,
                    is_tcp: true,
                },
                circuit_id,
            )),
            TransportKind::Direct(_) => None,
        }
    }

    async fn emit_event(&self, ev: MeshEvent) {
        let _ = self.event_tx.send(ev).await;
    }

    fn has_any_relays(&self) -> bool {
        !self.known_relays.is_empty()
            || !self.known_tcp_relays.is_empty()
            || self
                .peers
                .iter()
                .any(|p| !p.extra_relays.is_empty() || !p.extra_tcp_relays.is_empty())
            || self
                .outbound_enrolls
                .values()
                .any(|e| !e.extra_relays.is_empty() || !e.extra_tcp_relays.is_empty())
    }

    fn relay_rtt(&self, relay: RelayEndpointKey) -> u64 {
        self.relay_rtt_ms.get(&relay).copied().unwrap_or(500)
    }

    /// Broadcasts this node's self-certifying `NodeId` on global operator relays for all targets,
    /// while querying peer-scoped (`EndpointHints` / `--connect`) relays strictly for their
    /// owning peer's `NodeId` so one peer's advertised relay never learns unrelated peer IDs.
    async fn send_relay_hellos(&mut self, now: u64) {
        if !self.has_any_relays() {
            return;
        }
        self.pending_queries
            .retain(|q| now.saturating_sub(q.sent_at_ms) < 5_000);

        let local_id = self.hub.local_node_id();
        let mut global_targets: Vec<NodeId> =
            Vec::with_capacity(self.peers.len() + self.outbound_enrolls.len() + 1);
        for p in &self.peers {
            if !global_targets.contains(&p.peer_id) {
                global_targets.push(p.peer_id);
            }
        }
        for &tid in self.outbound_enrolls.keys() {
            if !global_targets.contains(&tid) {
                global_targets.push(tid);
            }
        }
        if global_targets.is_empty() {
            global_targets.push(NodeId::ZERO);
        }

        let mut query_pairs: Vec<(RelayEndpointKey, NodeId)> = Vec::new();
        let mut push_pair = |relay: RelayEndpointKey, target: NodeId| {
            if !query_pairs.contains(&(relay, target)) {
                query_pairs.push((relay, target));
            }
        };

        for &r in &self.known_relays {
            let ep = RelayEndpointKey {
                addr: canonicalize_socket_addr(r),
                is_tcp: false,
            };
            for &t in &global_targets {
                push_pair(ep, t);
            }
        }
        for &tr in &self.known_tcp_relays {
            let ep = RelayEndpointKey {
                addr: canonicalize_socket_addr(tr),
                is_tcp: true,
            };
            for &t in &global_targets {
                push_pair(ep, t);
            }
        }

        for p in &self.peers {
            for &r in &p.extra_relays {
                push_pair(
                    RelayEndpointKey {
                        addr: canonicalize_socket_addr(r),
                        is_tcp: false,
                    },
                    p.peer_id,
                );
            }
            for &tr in &p.extra_tcp_relays {
                let canon = canonicalize_socket_addr(tr);
                if self.tcp_connectors.contains_key(&canon) {
                    push_pair(
                        RelayEndpointKey {
                            addr: canon,
                            is_tcp: true,
                        },
                        p.peer_id,
                    );
                }
            }
        }

        for e in self.outbound_enrolls.values() {
            for &r in &e.extra_relays {
                push_pair(
                    RelayEndpointKey {
                        addr: canonicalize_socket_addr(r),
                        is_tcp: false,
                    },
                    e.target_id,
                );
            }
            for &tr in &e.extra_tcp_relays {
                let canon = canonicalize_socket_addr(tr);
                if self.tcp_connectors.contains_key(&canon) {
                    push_pair(
                        RelayEndpointKey {
                            addr: canon,
                            is_tcp: true,
                        },
                        e.target_id,
                    );
                }
            }
        }

        let mut hello = [0u8; RELAY_HELLO_SIZE];
        for (relay, target_peer_id) in query_pairs {
            let mut nonce = [0u8; 16];
            if random_bytes(&mut nonce).is_err() {
                continue;
            }
            relay_hello_encode(&local_id, &nonce, &mut hello);
            self.pending_queries.push(PendingRelayQuery {
                relay,
                target_peer_id,
                nonce,
                sent_at_ms: now,
            });
            self.raw_send_relay(&hello, relay).await;
        }
        self.last_discovery_ms = now;
    }

    async fn maybe_refresh_discovery(&mut self, now: u64) {
        if now.saturating_sub(self.last_lan_scan_ms) >= HINTS_REFRESH_MS {
            self.last_lan_scan_ms = now;
            let refreshed = detect_local_lan_addrs(self.local_addr, &self.known_relays);
            if refreshed != self.local_lan_addrs {
                self.local_lan_addrs = refreshed;
                for idx in 0..self.peers.len() {
                    if self.hub.link_is_connected(idx).unwrap_or(false) {
                        self.send_endpoint_hints(idx, now).await;
                    }
                }
            }
        }

        if !self.has_any_relays() {
            return;
        }
        let needs_fast = !self.outbound_enrolls.is_empty()
            || self.peers.iter().enumerate().any(|(idx, p)| {
                let connected = self.hub.link_is_connected(idx).unwrap_or(false);
                if !connected {
                    return true;
                }
                if self.config.auto_upgrade_direct
                    && let Some((relay_ep, circuit_id)) = self.active_relay_endpoint(idx)
                {
                    return !p.has_direct_for_circuit(relay_ep, circuit_id)
                        && p.static_direct.is_none()
                        && p.lan_candidates.is_empty();
                }
                false
            });
        let interval_ms = if needs_fast {
            u64::try_from(self.config.discovery_fast_interval.as_millis()).unwrap_or(400)
        } else {
            u64::try_from(self.config.discovery_keepalive_interval.as_millis()).unwrap_or(10_000)
        };
        if self.last_discovery_ms == 0 || now.saturating_sub(self.last_discovery_ms) >= interval_ms
        {
            self.send_relay_hellos(now).await;
        }
    }

    fn seed_peer_inbound_path(&mut self, peer_idx: usize, in_path: &EncodedPath, now: u64) {
        let Ok(dec) = in_path.decode() else {
            return;
        };
        let is_tcp = dec.socket_id == self.tcp_socket_id;
        let unspec = match dec.remote {
            SocketAddr::V4(_) => SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0),
            SocketAddr::V6(_) => SocketAddr::new(IpAddr::V6(Ipv6Addr::UNSPECIFIED), 0),
        };
        if let Some(cid) = dec.relay_circuit() {
            let relay_ep = RelayEndpointKey {
                addr: canonicalize_socket_addr(dec.remote),
                is_tcp,
            };
            let _ = self.peers[peer_idx].upsert_candidate(relay_ep, cid, unspec, now);
        } else if is_valid_hint_addr(dec.remote, true) {
            push_capped_sock(
                &mut self.peers[peer_idx].lan_candidates,
                dec.remote,
                MAX_PEER_LAN_HINTS,
            );
            if self.peers[peer_idx].static_direct.is_none() {
                self.peers[peer_idx].static_direct = Some(canonicalize_socket_addr(dec.remote));
            }
        }
    }

    fn remove_peer_slot(&mut self, idx: usize) -> Option<PeerRuntime> {
        if idx >= self.peers.len() {
            return None;
        }
        let _ = self.hub.remove_peer(idx);
        let removed = self.peers.swap_remove(idx);
        self.peer_by_id.remove(&removed.peer_id);
        if idx < self.peers.len() {
            let moved_id = self.peers[idx].peer_id;
            self.peer_by_id.insert(moved_id, idx);
        }
        self.gc_unused_dynamic_tcp_connectors();
        Some(removed)
    }

    fn reap_expired_provisional_peers(&mut self, now: u64) {
        self.active_invites.retain(|inv| now < inv.expires_ms);
        let mut idx = self.peers.len();
        while idx > 0 {
            idx -= 1;
            let connected = self.hub.link_is_connected(idx).unwrap_or(false);
            if connected || self.peers[idx].durable_committed {
                continue;
            }
            let ttl_expired = now.saturating_sub(self.peers[idx].provisional_created_ms)
                > PROVISIONAL_PEER_TTL_MS;
            let invite_dead = self.peers[idx]
                .pending_invite_id
                .is_some_and(|inv_id| !self.active_invites.iter().any(|inv| inv.id == inv_id));
            if !ttl_expired && !invite_dead {
                continue;
            }
            if let Some(removed) = self.remove_peer_slot(idx)
                && removed.requeue_outbound_on_expiry
            {
                let mut nonce = [0u8; sys::MESH_ENROLL_NONCE_SIZE];
                if random_bytes(&mut nonce).is_ok() {
                    if nonce == [0u8; sys::MESH_ENROLL_NONCE_SIZE] {
                        nonce[0] = 1;
                    }
                    let tcp_relays = removed.extra_tcp_relays.clone();
                    self.outbound_enrolls
                        .entry(removed.peer_id)
                        .or_insert(OutboundEnroll {
                            target_id: removed.peer_id,
                            name: removed.raw_name,
                            invite: removed.pending_outbound_invite,
                            direct_addrs: removed.lan_candidates,
                            extra_relays: removed.extra_relays,
                            extra_tcp_relays: removed.extra_tcp_relays,
                            candidates: removed.candidates,
                            nonce,
                            have_part: [false, false],
                            pk_buf: [0u8; sys::MESH_PK_SIZE],
                            last_probe_ms: 0,
                            attempt_step: 0,
                        });
                    for tr in tcp_relays {
                        self.ensure_peer_tcp_connector(tr);
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn install_dynamic_peer(
        &mut self,
        peer_pk: PublicKey,
        name: Option<String>,
        durable_committed: bool,
        pending_invite_id: Option<u64>,
        requeue_outbound_on_expiry: bool,
        pending_outbound_invite: Option<InviteSecret>,
        enroll_bootstrap_path: Option<(EncodedPath, u64)>,
        direct_addrs: Vec<SocketAddr>,
        extra_relays: Vec<SocketAddr>,
        extra_tcp_relays: Vec<SocketAddr>,
        candidates: Vec<DiscoveredCandidate>,
        now: u64,
    ) -> Result<usize, MeshError> {
        self.reap_expired_provisional_peers(now);
        let pid = peer_pk.node_id();
        if let Some(&existing_idx) = self.peer_by_id.get(&pid) {
            return Ok(existing_idx);
        }
        if self.peers.len() >= self.config.max_peers {
            return Err(MeshError::Rejected);
        }
        let floor = self
            .store
            .load_floor(&pid)
            .map_err(|_| MeshError::Rejected)?;
        let idx = self.hub.add_peer(&self.seed, &peer_pk, floor)?;
        let label = name
            .clone()
            .unwrap_or_else(|| pid.to_string()[..12].to_string());
        self.peers.push(PeerRuntime {
            peer_id: pid,
            peer_pk,
            name: label,
            raw_name: name,
            persisted_floor: floor,
            durable_committed,
            pending_invite_id,
            provisional_created_ms: now,
            requeue_outbound_on_expiry,
            pending_outbound_invite,
            enroll_bootstrap_path,
            static_direct: direct_addrs.first().copied(),
            lan_candidates: direct_addrs,
            extra_relays,
            extra_tcp_relays,
            candidates,
            pending_attempt_relay: None,
            reassembler: MessageReassembler::new(DEFAULT_REASSEMBLY_SLOTS),
            attempt_counter: 0,
            direct_probe_cursor: 0,
            last_direct_probe_ms: 0,
            direct_probes_sent: 0,
            upgrade_cooldown_until_ms: 0,
            last_relay_switch_probe_ms: 0,
            last_inbound_ms: now,
            last_keepalive_probe_ms: 0,
            keepalive_unanswered: 0,
            last_hints_sent_ms: 0,
            last_hints_update_ms: 0,
            last_hints_pong_ms: 0,
        });
        self.peer_by_id.insert(pid, idx);
        Ok(idx)
    }

    async fn drive_outbound_enrolls(&mut self, now: u64) {
        if self.outbound_enrolls.is_empty() {
            return;
        }
        let local_id = self.hub.local_node_id();
        let relay_rtts = &self.relay_rtt_ms;
        let mut to_send: Vec<(SocketAddr, Option<CircuitId>, bool, [u8; ENROLL_HELLO_SIZE])> =
            Vec::new();

        for enroll in self.outbound_enrolls.values_mut() {
            enroll
                .candidates
                .retain(|c| now.saturating_sub(c.last_seen_ms) <= CANDIDATE_STALE_MS);
            if enroll.last_probe_ms != 0
                && now.saturating_sub(enroll.last_probe_ms) < ENROLL_RETRY_MS
            {
                continue;
            }
            let mut routes: Vec<(u8, u64, SocketAddr, Option<CircuitId>, bool)> = Vec::new();
            for &d in &enroll.direct_addrs {
                routes.push((0, 0, d, None, false));
            }
            for c in &enroll.candidates {
                let rtt = relay_rtts.get(&c.relay).copied().unwrap_or(500);
                let tier = if c.relay.is_tcp { 2 } else { 1 };
                routes.push((tier, rtt, c.relay.addr, Some(c.circuit_id), c.relay.is_tcp));
            }
            if routes.is_empty() {
                continue;
            }
            routes.sort_by_key(|(tier, rtt, _, _, _)| (*tier, *rtt));
            let pick = enroll.attempt_step % routes.len();
            enroll.attempt_step = enroll.attempt_step.wrapping_add(1);
            enroll.last_probe_ms = now;

            let mut probe = [0u8; ENROLL_HELLO_SIZE];
            enroll_probe_encode(&enroll.nonce, &local_id, &enroll.target_id, &mut probe);
            let (_, _, addr, cid_opt, is_tcp) = routes[pick];
            to_send.push((addr, cid_opt, is_tcp, probe));
        }

        for (addr, cid_opt, is_tcp, probe) in to_send {
            let ext: &[u8] = match &cid_opt {
                Some(cid) => cid.as_bytes(),
                None => &[],
            };
            if let Ok(path) = self.encode_path_with_transport(addr, ext, is_tcp) {
                self.send_on_path(&probe, &path).await;
            }
        }
    }

    async fn handle_enroll_packet(
        &mut self,
        datagram: &[u8],
        in_path: &EncodedPath,
        kind: EnrollDatagramKind,
        now: u64,
    ) {
        let local_id = self.hub.local_node_id();
        self.reap_expired_provisional_peers(now);
        self.inbound_enrolls
            .retain(|e| now.saturating_sub(e.created_ms) <= ENROLL_ENTRY_TTL_MS);

        match kind {
            EnrollDatagramKind::Probe => {
                let mut cookie = [0u8; ENROLL_HELLO_SIZE];
                if self
                    .enroll_cookies
                    .issue_cookie(datagram, &local_id, in_path, now, &mut cookie)
                    .is_ok()
                {
                    self.send_on_path(&cookie, in_path).await;
                }
            }
            EnrollDatagramKind::Cookie => {
                if datagram.len() != ENROLL_HELLO_SIZE {
                    return;
                }
                let mut target_arr = [0u8; sys::MESH_ID_SIZE];
                target_arr.copy_from_slice(&datagram[72..120]);
                let target_id = NodeId(target_arr);
                let Some(out_e) = self.outbound_enrolls.get(&target_id) else {
                    return;
                };
                let mut push0 = [0u8; ENROLL_PUSH_SIZE];
                let mut push1 = [0u8; ENROLL_PUSH_SIZE];
                if enroll_push_encode(
                    0,
                    datagram,
                    &local_id,
                    &target_id,
                    &out_e.nonce,
                    &self.local_pk,
                    out_e.invite.as_ref(),
                    &mut push0,
                )
                .is_ok()
                    && enroll_push_encode(
                        1,
                        datagram,
                        &local_id,
                        &target_id,
                        &out_e.nonce,
                        &self.local_pk,
                        out_e.invite.as_ref(),
                        &mut push1,
                    )
                    .is_ok()
                {
                    self.send_on_path(&push0, in_path).await;
                    self.send_on_path(&push1, in_path).await;
                }
            }
            EnrollDatagramKind::Push => {
                let Ok(verified) = self
                    .enroll_cookies
                    .verify_push(datagram, &local_id, in_path, now)
                else {
                    return;
                };

                // Check admission policy BEFORE allocating or replying!
                let already_known = self.peer_by_id.contains_key(&verified.sender_id);
                if !already_known && self.peers.len() >= self.config.max_peers {
                    return;
                }
                let mut matched_invite_id = None;
                let admitted = if already_known
                    || self.config.allowed_peer_ids.contains(&verified.sender_id)
                {
                    true
                } else if verified.has_invite {
                    if let Some(inv) = self.active_invites.iter().find(|inv| {
                        enroll_invite_check(
                            &inv.secret,
                            &verified.nonce,
                            &verified.sender_id,
                            &local_id,
                            &verified.invite_tag,
                        )
                    }) {
                        matched_invite_id = Some(inv.id);
                        true
                    } else {
                        false
                    }
                } else {
                    self.config.open_peers
                };
                if !admitted {
                    return;
                }

                let pos = self
                    .inbound_enrolls
                    .iter()
                    .position(|e| e.sender_id == verified.sender_id && e.nonce == verified.nonce);
                let slot_idx = match pos {
                    Some(i) => i,
                    None => {
                        if self.inbound_enrolls.len() >= MAX_PENDING_INBOUND_ENROLLS {
                            return;
                        }
                        self.inbound_enrolls.push(InboundEnrollPartial {
                            sender_id: verified.sender_id,
                            nonce: verified.nonce,
                            has_invite: verified.has_invite,
                            invite_tag: verified.invite_tag,
                            have_part: [false, false],
                            pk_buf: [0u8; sys::MESH_PK_SIZE],
                            created_ms: now,
                        });
                        self.inbound_enrolls.len() - 1
                    }
                };

                let entry = &mut self.inbound_enrolls[slot_idx];
                if entry.has_invite != verified.has_invite
                    || entry.invite_tag != verified.invite_tag
                {
                    self.inbound_enrolls.swap_remove(slot_idx);
                    return;
                }
                let p_idx = usize::from(verified.part);
                let off = p_idx * ENROLL_PART_SIZE;
                entry.pk_buf[off..off + ENROLL_PART_SIZE].copy_from_slice(&verified.pk_part);
                entry.have_part[p_idx] = true;

                if entry.have_part[0] && entry.have_part[1] {
                    let completed = self.inbound_enrolls.swap_remove(slot_idx);
                    let Ok(peer_pk) =
                        enroll_key_check(&completed.pk_buf, &completed.sender_id, &local_id)
                    else {
                        return;
                    };

                    // P1-2: Never mutate a known peer's route table (`candidates`, `lan_candidates`,
                    // `static_direct`) on unauthenticated `"MRP\0"` PUSH! Keep `in_path` purely as
                    // a temporary `enroll_bootstrap_path` until 4-flight R1 proves private-key ownership.
                    let ready = if let Some(&existing_idx) =
                        self.peer_by_id.get(&completed.sender_id)
                    {
                        if !self.hub.link_is_connected(existing_idx).unwrap_or(false) {
                            self.peers[existing_idx].enroll_bootstrap_path = Some((*in_path, now));
                        }
                        true
                    } else {
                        self.install_dynamic_peer(
                            peer_pk,
                            None,
                            false,
                            matched_invite_id,
                            false,
                            None,
                            Some((*in_path, now)),
                            Vec::new(),
                            Vec::new(),
                            Vec::new(),
                            Vec::new(),
                            now,
                        )
                        .is_ok()
                    };

                    if ready {
                        let mut rep0 = [0u8; ENROLL_REPLY_SIZE];
                        let mut rep1 = [0u8; ENROLL_REPLY_SIZE];
                        if enroll_reply_encode(
                            0,
                            &completed.nonce,
                            &local_id,
                            &completed.sender_id,
                            &self.local_pk,
                            &mut rep0,
                        )
                        .is_ok()
                            && enroll_reply_encode(
                                1,
                                &completed.nonce,
                                &local_id,
                                &completed.sender_id,
                                &self.local_pk,
                                &mut rep1,
                            )
                            .is_ok()
                        {
                            self.send_on_path(&rep0, in_path).await;
                            self.send_on_path(&rep1, in_path).await;
                        }
                        self.drive_connects_and_upgrades(now).await;
                        self.poll_all_peers(now).await;
                    }
                }
            }
            EnrollDatagramKind::Reply => {
                if datagram.len() != ENROLL_REPLY_SIZE {
                    return;
                }
                let mut sender_arr = [0u8; sys::MESH_ID_SIZE];
                sender_arr.copy_from_slice(&datagram[24..72]);
                let sender_id = NodeId(sender_arr);

                let Some(out_e) = self.outbound_enrolls.get_mut(&sender_id) else {
                    return;
                };
                let Ok((part, pk_part)) =
                    enroll_reply_decode(datagram, &out_e.nonce, &sender_id, &local_id)
                else {
                    return;
                };
                let p_idx = usize::from(part);
                let off = p_idx * ENROLL_PART_SIZE;
                out_e.pk_buf[off..off + ENROLL_PART_SIZE].copy_from_slice(&pk_part);
                out_e.have_part[p_idx] = true;

                if out_e.have_part[0] && out_e.have_part[1] {
                    let completed = self.outbound_enrolls.remove(&sender_id).unwrap();
                    let Ok(peer_pk) = enroll_key_check(&completed.pk_buf, &sender_id, &local_id)
                    else {
                        return;
                    };
                    // P1-2: Outbound `"MRP\0"` REPLY only proves public-key hash (`SHA-384`), not
                    // private-key possession. Keep the peer provisional (`durable_committed = false`)
                    // and `in_path` temporary until 4-flight R1 `LinkEvent::Connected` succeeds.
                    let tcp_to_keep = completed.extra_tcp_relays.clone();
                    if self
                        .install_dynamic_peer(
                            peer_pk,
                            completed.name,
                            false,
                            None,
                            true,
                            completed.invite,
                            Some((*in_path, now)),
                            completed.direct_addrs,
                            completed.extra_relays,
                            completed.extra_tcp_relays,
                            completed.candidates,
                            now,
                        )
                        .is_ok()
                    {
                        for tr in tcp_to_keep {
                            self.ensure_peer_tcp_connector(tr);
                        }
                        self.drive_connects_and_upgrades(now).await;
                        self.poll_all_peers(now).await;
                    } else {
                        self.gc_unused_dynamic_tcp_connectors();
                    }
                }
            }
        }
    }

    async fn send_endpoint_hints(&mut self, peer_idx: usize, now: u64) {
        let _ = self
            .send_endpoint_hints_with_ping(peer_idx, false, now)
            .await;
    }

    async fn send_endpoint_hints_with_ping(
        &mut self,
        peer_idx: usize,
        ping: bool,
        now: u64,
    ) -> bool {
        let Some(route) = self.hub.route(peer_idx).ok().flatten() else {
            return false;
        };
        let frame = encode_endpoint_hints_frame(
            &self.local_lan_addrs,
            &self.known_relays,
            &self.known_tcp_relays,
            ping,
        );
        let mut out = [0u8; UDP_CAP];
        if let Ok(n) = self.hub.send_raw_data(peer_idx, &frame, &mut out, now) {
            self.peers[peer_idx].last_hints_sent_ms = now;
            self.send_on_path(&out[..n], &route).await;
            true
        } else {
            false
        }
    }

    /// Selects the best initial handshake path for `peer_idx`, ranking relay candidates by
    /// `(failures, is_tcp, smoothed_rtt_ms, deterministic_rs4_tie_break)` so Tier-2 lowest-RTT
    /// UDP relays always win over slower relays and Tier-3 TCP relays.
    fn select_connect_path(&mut self, peer_idx: usize, now: u64) -> Option<EncodedPath> {
        let local_id = self.hub.local_node_id();
        let relay_rtts = &self.relay_rtt_ms;

        let (chosen_target, chosen_relay_meta) = {
            let p = &mut self.peers[peer_idx];
            p.prune_stale_candidates(now);
            if let Some((_, ts)) = p.enroll_bootstrap_path
                && now.saturating_sub(ts) > PROVISIONAL_PEER_TTL_MS
            {
                p.enroll_bootstrap_path = None;
            }
            let boot_opt = p.enroll_bootstrap_path.map(|(bp, _)| bp);

            type RankedRelay = ((u32, bool, u64, u64), RelayEndpointKey, CircuitId);
            let mut ranked_relays: Vec<RankedRelay> = p
                .candidates
                .iter()
                .map(|c| {
                    let rtt = relay_rtts.get(&c.relay).copied().unwrap_or(500);
                    let tie = deterministic_relay_tie_break(&local_id, &p.peer_id, c.relay);
                    (
                        (c.failures, c.relay.is_tcp, rtt, tie),
                        c.relay,
                        c.circuit_id,
                    )
                })
                .collect();
            ranked_relays.sort_by_key(|(score, _, _)| *score);

            let direct_hint = p
                .static_direct
                .or_else(|| p.lan_candidates.first().copied());

            let step = p.attempt_counter;
            p.attempt_counter = p.attempt_counter.wrapping_add(1);

            if let Some(boot_path) = boot_opt {
                if direct_hint.is_none() && ranked_relays.is_empty() {
                    p.pending_attempt_relay = None;
                    return Some(boot_path);
                }
                if step > 0 && step % 3 == 2 {
                    p.pending_attempt_relay = None;
                    return Some(boot_path);
                }
            }

            match (direct_hint, ranked_relays.is_empty()) {
                (None, false) => {
                    let best_tier = (ranked_relays[0].0.0, ranked_relays[0].0.1);
                    let top_len = ranked_relays
                        .iter()
                        .take_while(|(s, _, _)| (s.0, s.1) == best_tier)
                        .count()
                        .max(1);
                    let (_, r_ep, cid) = ranked_relays[step % top_len];
                    ((r_ep.addr, Some((cid, r_ep.is_tcp))), Some((r_ep, cid)))
                }
                (Some(d), false) => {
                    if step.is_multiple_of(2) {
                        let (_, r_ep, cid) = ranked_relays[(step / 2) % ranked_relays.len()];
                        ((r_ep.addr, Some((cid, r_ep.is_tcp))), Some((r_ep, cid)))
                    } else {
                        ((d, None), None)
                    }
                }
                (Some(d), true) => ((d, None), None),
                (None, true) => return None,
            }
        };

        self.peers[peer_idx].pending_attempt_relay = chosen_relay_meta;
        match chosen_target {
            (r_addr, Some((cid, is_tcp))) => self
                .encode_path_with_transport(r_addr, cid.as_bytes(), is_tcp)
                .ok(),
            (d_addr, None) => self.encode_path(d_addr, &[]).ok(),
        }
    }

    fn best_live_relay_candidate(
        &mut self,
        peer_idx: usize,
        now: u64,
    ) -> Option<(RelayEndpointKey, CircuitId, u64)> {
        let local_id = self.hub.local_node_id();
        self.peers[peer_idx].prune_stale_candidates(now);
        let peer_id = self.peers[peer_idx].peer_id;
        self.peers[peer_idx]
            .candidates
            .iter()
            .map(|c| {
                let rtt = self.relay_rtt_ms.get(&c.relay).copied().unwrap_or(500);
                let tie = deterministic_relay_tie_break(&local_id, &peer_id, c.relay);
                (
                    (c.failures, c.relay.is_tcp, rtt, tie),
                    c.relay,
                    c.circuit_id,
                    rtt,
                )
            })
            .min_by_key(|(score, _, _, _)| *score)
            .map(|(_, r_ep, cid, rtt)| (r_ep, cid, rtt))
    }

    async fn drive_connects_and_upgrades(&mut self, now: u64) {
        self.reap_expired_provisional_peers(now);
        self.drive_outbound_enrolls(now).await;

        let keepalive_ms =
            u64::try_from(self.config.direct_keepalive_interval.as_millis()).unwrap_or(15_000);
        let dead_ms = u64::try_from(self.config.direct_dead_timeout.as_millis()).unwrap_or(4_500);
        let retry_upgrade_ms =
            u64::try_from(self.config.upgrade_retry_interval.as_millis()).unwrap_or(30_000);

        let peer_count = self.peers.len();
        for idx in 0..peer_count {
            let connected = self.hub.link_is_connected(idx).unwrap_or(false);

            let mut should_connect =
                self.config.auto_connect && self.hub.connect_due(idx, now).unwrap_or(false);

            if self.config.auto_connect
                && !connected
                && !should_connect
                && let Ok(Some(started_ms)) = self.hub.link_probing_started_ms(idx)
                && now.saturating_sub(started_ms) >= PROBING_FAILOVER_MS
            {
                self.peers[idx].prune_stale_candidates(now);
                let alt_count = self.peers[idx].candidates.len()
                    + usize::from(
                        self.peers[idx].static_direct.is_some()
                            || !self.peers[idx].lan_candidates.is_empty(),
                    )
                    + usize::from(self.peers[idx].enroll_bootstrap_path.is_some());
                if alt_count > 1 {
                    should_connect = true;
                }
            }

            if should_connect {
                if !connected {
                    self.peers[idx].record_failed_pending_attempt();
                }
                let active_route = self.hub.route(idx).ok().flatten();
                let connect_path = active_route.or_else(|| self.select_connect_path(idx, now));
                if let Some(path) = connect_path {
                    let pid = self.peers[idx].peer_id;
                    match self.store.reserve_next_seq_async(pid).await {
                        Ok(seq) => {
                            if let Err(err) = self.hub.connect(idx, seq, &path, now) {
                                debug!(
                                    "connect(peer={}, seq={seq}) rejected: {err}",
                                    self.peers[idx].name
                                );
                            }
                        }
                        Err(err) => {
                            warn!(
                                "failed to persist handshake seq for {}: {err}",
                                self.peers[idx].name
                            );
                        }
                    }
                }
            }

            if !connected {
                continue;
            }

            match self.classify_transport(idx) {
                Some(TransportKind::Direct(_d_addr)) => {
                    // Direct-path NAT keepalive + dead-path fallback back to best warm relay (RS-2).
                    // Note: `mesh_link_probe_path` intentionally rejects probing the *current*
                    // `active_path`, so active-path keepalive sends an AEAD-authenticated
                    // `EndpointHints(ping=true)` DATA control frame expecting a `ping=false` pong.
                    let probe_spacing_ms = (dead_ms / 3).clamp(100, 1_500);
                    let probe_ready = self.peers[idx].last_keepalive_probe_ms == 0
                        || now.saturating_sub(self.peers[idx].last_keepalive_probe_ms)
                            >= probe_spacing_ms;
                    let idle_ms = now.saturating_sub(self.peers[idx].last_inbound_ms);
                    if probe_ready
                        && idle_ms >= keepalive_ms.saturating_add(dead_ms)
                        && self.peers[idx].keepalive_unanswered >= 2
                        && let Some((best_r, best_cid, _)) =
                            self.best_live_relay_candidate(idx, now)
                        && let Ok(relay_path) = self.encode_path_with_transport(
                            best_r.addr,
                            best_cid.as_bytes(),
                            best_r.is_tcp,
                        )
                        && self.hub.probe_path(idx, &relay_path, now).is_ok()
                    {
                        self.peers[idx].last_keepalive_probe_ms = now;
                    } else if probe_ready
                        && idle_ms >= keepalive_ms
                        && self.send_endpoint_hints_with_ping(idx, true, now).await
                    {
                        self.peers[idx].last_keepalive_probe_ms = now;
                        self.peers[idx].keepalive_unanswered =
                            self.peers[idx].keepalive_unanswered.saturating_add(1);
                    }
                }
                Some(TransportKind::Relayed { .. } | TransportKind::RelayedTcp { .. }) => {
                    let active_rel = self.active_relay_endpoint(idx);

                    // 1. Periodic direct upgrade search (Tier 0 LAN -> Tier 1 WAN hole-punch).
                    if self.config.auto_upgrade_direct {
                        if self.peers[idx].direct_probes_sent >= 8
                            && self.peers[idx].upgrade_cooldown_until_ms == 0
                        {
                            self.peers[idx].upgrade_cooldown_until_ms =
                                now.saturating_add(retry_upgrade_ms);
                        }
                        if self.peers[idx].upgrade_cooldown_until_ms != 0
                            && now >= self.peers[idx].upgrade_cooldown_until_ms
                        {
                            self.peers[idx].upgrade_cooldown_until_ms = 0;
                            self.peers[idx].direct_probes_sent = 0;
                        }

                        let targets = self.peers[idx].direct_upgrade_targets(active_rel);
                        if !targets.is_empty()
                            && self.peers[idx].direct_probes_sent < 8
                            && (self.peers[idx].last_direct_probe_ms == 0
                                || now.saturating_sub(self.peers[idx].last_direct_probe_ms)
                                    >= 1_200)
                        {
                            let cursor = self.peers[idx].direct_probe_cursor % targets.len();
                            let d_addr = targets[cursor];
                            if let Ok(direct_path) = self.encode_path(d_addr, &[])
                                && self.hub.probe_path(idx, &direct_path, now).is_ok()
                            {
                                self.peers[idx].direct_probe_cursor =
                                    self.peers[idx].direct_probe_cursor.wrapping_add(1);
                                self.peers[idx].last_direct_probe_ms = now;
                                self.peers[idx].direct_probes_sent += 1;
                                continue;
                            }
                        }
                    }

                    // 2. Relay-to-Better-Relay migration (Tier 3 TCP -> Tier 2 UDP, or lower-RTT relay with hysteresis).
                    if let Some((cur_rel, _cur_cid)) = active_rel
                        && (self.peers[idx].last_relay_switch_probe_ms == 0
                            || now.saturating_sub(self.peers[idx].last_relay_switch_probe_ms)
                                >= 5_000)
                        && let Some((best_rel, best_cid, best_rtt)) =
                            self.best_live_relay_candidate(idx, now)
                        && best_rel != cur_rel
                    {
                        let cur_rtt = self.relay_rtt(cur_rel);
                        let tier_upgrade = cur_rel.is_tcp && !best_rel.is_tcp;
                        let rtt_hysteresis_win = cur_rel.is_tcp == best_rel.is_tcp
                            && cur_rtt >= best_rtt.saturating_add(RELAY_SWITCH_MIN_SAVING_MS)
                            && best_rtt.saturating_mul(4) <= cur_rtt.saturating_mul(3);
                        if (tier_upgrade || rtt_hysteresis_win)
                            && let Ok(better_path) = self.encode_path_with_transport(
                                best_rel.addr,
                                best_cid.as_bytes(),
                                best_rel.is_tcp,
                            )
                            && self.hub.probe_path(idx, &better_path, now).is_ok()
                        {
                            self.peers[idx].last_relay_switch_probe_ms = now;
                        }
                    }
                }
                None => {}
            }
        }
    }

    async fn poll_all_peers(&mut self, now: u64) {
        let mut tx_buf = [0u8; UDP_CAP];
        for idx in 0..self.peers.len() {
            while let Ok(Some((n, tx_path))) = self.hub.poll_to(idx, &mut tx_buf, now) {
                self.send_on_path(&tx_buf[..n], &tx_path).await;
            }
        }
    }

    async fn handle_relay_packet(
        &mut self,
        from: SocketAddr,
        is_tcp: bool,
        raw: &[u8],
        kind: RelayDatagramKind,
    ) {
        let relay_ep = RelayEndpointKey {
            addr: canonicalize_socket_addr(from),
            is_tcp,
        };
        let now = self.now_ms();
        match kind {
            RelayDatagramKind::Challenge => {
                let local_id = self.hub.local_node_id();
                let pos = self.pending_queries.iter().position(|q| {
                    q.relay == relay_ep && relay_challenge_check(raw, &local_id, &q.nonce).is_ok()
                });
                if let Some(i) = pos {
                    let sample_rtt = now
                        .saturating_sub(self.pending_queries[i].sent_at_ms)
                        .max(1);
                    let ewma = match self.relay_rtt_ms.get(&relay_ep).copied() {
                        Some(old) => (old.saturating_mul(7).saturating_add(sample_rtt)) / 8,
                        None => sample_rtt,
                    };
                    self.relay_rtt_ms.insert(relay_ep, ewma.max(1));

                    let q = &self.pending_queries[i];
                    let mut bind = [0u8; RELAY_BIND_SIZE];
                    if relay_bind_encode(raw, &local_id, &q.nonce, &q.target_peer_id, &mut bind)
                        .is_ok()
                    {
                        self.raw_send_relay(&bind, relay_ep).await;
                    }
                }
            }
            RelayDatagramKind::Peers => {
                let pos = self
                    .pending_queries
                    .iter()
                    .position(|q| q.relay == relay_ep && relay_peers_decode(raw, &q.nonce).is_ok());
                if let Some(i) = pos {
                    let q = self.pending_queries.swap_remove(i);
                    if let Ok(peers_msg) = relay_peers_decode(raw, &q.nonce)
                        && q.target_peer_id != NodeId::ZERO
                        && peers_msg.peer_id == q.target_peer_id
                        && !peers_msg.candidates.is_empty()
                    {
                        if let Some(&peer_idx) = self.peer_by_id.get(&peers_msg.peer_id) {
                            let p = &mut self.peers[peer_idx];
                            let mut changed = false;
                            for cand in &peers_msg.candidates {
                                let direct_canon = sanitize_relay_reported_direct_addr(
                                    cand.direct_addr,
                                    relay_ep.addr,
                                );
                                if p.upsert_candidate(relay_ep, cand.circuit_id, direct_canon, now)
                                {
                                    changed = true;
                                }
                            }
                            if changed {
                                p.direct_probes_sent = 0;
                                p.last_direct_probe_ms = 0;
                                p.upgrade_cooldown_until_ms = 0;
                            }
                        } else if let Some(out_e) =
                            self.outbound_enrolls.get_mut(&peers_msg.peer_id)
                        {
                            for cand in &peers_msg.candidates {
                                let direct_canon = sanitize_relay_reported_direct_addr(
                                    cand.direct_addr,
                                    relay_ep.addr,
                                );
                                if let Some(existing) = out_e.candidates.iter_mut().find(|c| {
                                    c.relay == relay_ep && c.circuit_id == cand.circuit_id
                                }) {
                                    if !direct_canon.ip().is_unspecified()
                                        && direct_canon.port() != 0
                                    {
                                        existing.direct_addr = direct_canon;
                                    }
                                    existing.last_seen_ms = now;
                                } else if out_e.candidates.len() < MAX_DISCOVERED_CANDIDATES {
                                    out_e.candidates.push(DiscoveredCandidate {
                                        relay: relay_ep,
                                        circuit_id: cand.circuit_id,
                                        direct_addr: direct_canon,
                                        last_seen_ms: now,
                                        failures: 0,
                                    });
                                }
                            }
                            out_e.last_probe_ms = 0;
                        }
                        self.drive_connects_and_upgrades(now).await;
                        self.poll_all_peers(now).await;
                    }
                }
            }
            RelayDatagramKind::Forward => {
                if let Ok((src_cid, inner)) = relay_forward_unwrap(raw)
                    && let Ok(in_path) =
                        self.encode_path_with_transport(relay_ep.addr, src_cid.as_bytes(), is_tcp)
                {
                    if let Some(ekind) = EnrollDatagramKind::classify(inner) {
                        self.handle_enroll_packet(inner, &in_path, ekind, now).await;
                    } else {
                        self.handle_mr1_packet(inner, &in_path, now).await;
                    }
                }
            }
            RelayDatagramKind::Hello | RelayDatagramKind::Bind => {}
        }
    }

    async fn commit_peer_if_provisional(
        &mut self,
        idx: usize,
        in_path: &EncodedPath,
        now: u64,
    ) -> Result<(), MeshError> {
        self.active_invites.retain(|inv| now < inv.expires_ms);
        if let Some(inv_id) = self.peers[idx].pending_invite_id
            && !self.active_invites.iter().any(|inv| inv.id == inv_id)
        {
            return Err(MeshError::Rejected);
        }

        let auth_route = self.hub.route(idx).ok().flatten().unwrap_or(*in_path);
        self.peers[idx].enroll_bootstrap_path = None;
        self.seed_peer_inbound_path(idx, &auth_route, now);

        if !self.peers[idx].durable_committed {
            let pk = self.peers[idx].peer_pk;
            let name = self.peers[idx].raw_name.clone();
            let relays = self.peers[idx].extra_relays.clone();
            let tcp_relays = self.peers[idx].extra_tcp_relays.clone();
            let direct = self.peers[idx].lan_candidates.clone();
            if let Err(err) = self
                .store
                .save_peer_async(pk, name, relays, tcp_relays, direct)
                .await
            {
                warn!(
                    "failed to durably commit enrolled peer {}: {err}",
                    self.peers[idx].name
                );
                return Err(MeshError::Rejected);
            }
            self.peers[idx].durable_committed = true;
            self.peers[idx].requeue_outbound_on_expiry = false;
            self.peers[idx].pending_outbound_invite = None;
        }

        if let Some(inv_id) = self.peers[idx].pending_invite_id.take()
            && let Some(pos) = self.active_invites.iter().position(|inv| inv.id == inv_id)
            && self.active_invites[pos].single_use
        {
            self.active_invites.swap_remove(pos);
        }
        Ok(())
    }

    async fn handle_mr1_packet(&mut self, datagram: &[u8], in_path: &EncodedPath, now: u64) {
        let record_meta = record_wire_meta(datagram).ok();
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];

        let Ok(outcome) = self
            .hub
            .receive(datagram, in_path, &mut pt, &mut reply, now)
        else {
            return;
        };

        if let (Some(idx), LinkEvent::Floor(floor)) = (outcome.peer_index, outcome.event) {
            let pid = self.peers[idx].peer_id;
            match self.store.raise_floor_async(pid, floor).await {
                Ok(()) => {
                    self.peers[idx].persisted_floor = self.peers[idx].persisted_floor.max(floor);
                }
                Err(err) => {
                    warn!(
                        "failed to persist sequence floor={} for {}: {err}",
                        floor, self.peers[idx].name
                    );
                    let prev = self.peers[idx].persisted_floor;
                    let _ = self.hub.abort_pending_handshake(idx, prev);
                    return;
                }
            }
        }

        if outcome.reply_len > 0 {
            self.send_on_path(&reply[..outcome.reply_len], in_path)
                .await;
        }

        if let Some(idx) = outcome.peer_index {
            if outcome.on_current_session {
                self.peers[idx].last_inbound_ms = now;
                self.peers[idx].keepalive_unanswered = 0;

                if self.config.auto_upgrade_direct
                    && self.hub.link_is_connected(idx).unwrap_or(false)
                    && self.active_relay_endpoint(idx).is_some()
                    && let Ok(dec) = in_path.decode()
                    && dec.relay_circuit().is_none()
                    && is_valid_hint_addr(dec.remote, true)
                    && push_capped_sock(
                        &mut self.peers[idx].lan_candidates,
                        dec.remote,
                        MAX_PEER_LAN_HINTS,
                    )
                {
                    self.peers[idx].direct_probes_sent = 0;
                    self.peers[idx].last_direct_probe_ms = 0;
                    self.peers[idx].upgrade_cooldown_until_ms = 0;
                }
            }

            let pid = self.peers[idx].peer_id;
            match outcome.event {
                LinkEvent::None | LinkEvent::Floor(_) => {}
                LinkEvent::Connected => {
                    if self
                        .commit_peer_if_provisional(idx, in_path, now)
                        .await
                        .is_err()
                    {
                        let mut close_pkt = [0u8; UDP_CAP];
                        if let Ok(Some(route)) = self.hub.route(idx)
                            && let Ok(n) = self.hub.close(idx, 1, &mut close_pkt, now)
                        {
                            self.send_on_path(&close_pkt[..n], &route).await;
                        }
                        if !self.peers[idx].durable_committed {
                            let _ = self.remove_peer_slot(idx);
                        }
                        return;
                    }
                    self.peers[idx].direct_probes_sent = 0;
                    self.peers[idx].last_direct_probe_ms = 0;
                    self.peers[idx].upgrade_cooldown_until_ms = 0;
                    if let Some(transport) = self.classify_transport(idx) {
                        if let Some((relay_ep, cid)) = self.active_relay_endpoint(idx) {
                            self.peers[idx].mark_candidate_succeeded(relay_ep, cid);
                        } else {
                            self.peers[idx].pending_attempt_relay = None;
                        }
                        info!(
                            "mesh peer {} connected ({:?})",
                            self.peers[idx].name, transport
                        );
                        self.emit_event(MeshEvent::PeerConnected {
                            peer_id: pid,
                            transport,
                        })
                        .await;
                        // Flush queued READY / READY_ACK BEFORE sending EndpointHints DATA so
                        // Side B's MESH_EVENT_ACTIVATED is normally consumed by READY. On Side B
                        // (`!is_initiator`), set `ping = true` so if WAN UDP reordering delivered
                        // Side A's initial EndpointHints ahead of READY (swallowing it during
                        // activation), Side A immediately echoes a fresh `ping = false` copy!
                        self.poll_all_peers(now).await;
                        let is_side_b = !self.hub.link_is_a(idx).unwrap_or(true);
                        let _ = self
                            .send_endpoint_hints_with_ping(idx, is_side_b, now)
                            .await;
                    }
                }
                LinkEvent::Migrated => {
                    self.peers[idx].direct_probes_sent = 0;
                    self.peers[idx].upgrade_cooldown_until_ms = 0;
                    if let Some(transport) = self.classify_transport(idx) {
                        info!(
                            "mesh peer {} migrated route ({:?})",
                            self.peers[idx].name, transport
                        );
                        self.emit_event(MeshEvent::PeerMigrated {
                            peer_id: pid,
                            transport,
                        })
                        .await;
                    }
                }
                LinkEvent::Data(plen) => {
                    if let Some((is_ping, lan, udp_r, tcp_r)) =
                        decode_endpoint_hints_frame(&pt[..plen])
                    {
                        if !outcome.on_current_session {
                            debug!(
                                "ignoring EndpointHints from retired previous session on peer {}",
                                self.peers[idx].name
                            );
                        } else {
                            if is_ping
                                && (self.peers[idx].last_hints_pong_ms == 0
                                    || now.saturating_sub(self.peers[idx].last_hints_pong_ms)
                                        >= MIN_INBOUND_HINTS_PONG_MS)
                            {
                                self.peers[idx].last_hints_pong_ms = now.max(1);
                                let _ = self.send_endpoint_hints_with_ping(idx, false, now).await;
                            }
                            let can_update_hints = self.peers[idx].last_hints_update_ms == 0
                                || now.saturating_sub(self.peers[idx].last_hints_update_ms)
                                    >= MIN_INBOUND_HINTS_UPDATE_MS;
                            if can_update_hints {
                                let route_ip = self
                                    .hub
                                    .route(idx)
                                    .ok()
                                    .flatten()
                                    .and_then(|r| r.decode().ok())
                                    .map(|d| canonicalize_socket_addr(d.remote).ip());
                                let allow_loopback = route_ip.is_some_and(|ip| ip.is_loopback());
                                let mut changed = false;
                                let mut new_relay = false;
                                let mut new_tcp_relay = false;
                                for a in lan {
                                    if is_valid_hint_addr(a, allow_loopback)
                                        && push_capped_sock(
                                            &mut self.peers[idx].lan_candidates,
                                            a,
                                            MAX_PEER_LAN_HINTS,
                                        )
                                    {
                                        changed = true;
                                    }
                                }
                                for r in udp_r {
                                    if is_valid_relay_hint_addr(r, route_ip)
                                        && push_capped_sock(
                                            &mut self.peers[idx].extra_relays,
                                            r,
                                            MAX_PEER_EXTRA_UDP_RELAYS,
                                        )
                                    {
                                        new_relay = true;
                                    }
                                }
                                for tr in tcp_r {
                                    if is_valid_relay_hint_addr(tr, route_ip)
                                        && push_capped_sock(
                                            &mut self.peers[idx].extra_tcp_relays,
                                            tr,
                                            MAX_PEER_EXTRA_TCP_RELAYS,
                                        )
                                    {
                                        new_relay = true;
                                        new_tcp_relay = true;
                                    }
                                }
                                self.gc_unused_dynamic_tcp_connectors();
                                if new_tcp_relay {
                                    let tcp_to_open = self.peers[idx].extra_tcp_relays.clone();
                                    for tr in tcp_to_open {
                                        self.ensure_peer_tcp_connector(tr);
                                    }
                                }
                                if changed {
                                    self.peers[idx].direct_probes_sent = 0;
                                    self.peers[idx].last_direct_probe_ms = 0;
                                    self.peers[idx].upgrade_cooldown_until_ms = 0;
                                }
                                if changed || new_relay {
                                    self.peers[idx].last_hints_update_ms = now.max(1);
                                    if self.peers[idx].durable_committed {
                                        let pk = self.peers[idx].peer_pk;
                                        let name = self.peers[idx].raw_name.clone();
                                        let relays = self.peers[idx].extra_relays.clone();
                                        let tcp_relays = self.peers[idx].extra_tcp_relays.clone();
                                        let direct = self.peers[idx].lan_candidates.clone();
                                        let _ = self
                                            .store
                                            .save_peer_async(pk, name, relays, tcp_relays, direct)
                                            .await;
                                    }
                                }
                                if new_relay {
                                    self.send_relay_hellos(now).await;
                                }
                            }
                        }
                    } else if let Some((sid, pkt_num)) = record_meta
                        && let Ok(Some(msg)) =
                            self.peers[idx]
                                .reassembler
                                .push_chunk(&sid, pkt_num, &pt[..plen], now)
                    {
                        self.emit_event(MeshEvent::MessageReceived {
                            peer_id: pid,
                            payload: msg,
                        })
                        .await;
                    }
                }
                LinkEvent::Closed(reason) => {
                    self.peers[idx].reassembler.clear();
                    self.peers[idx].pending_attempt_relay = None;
                    self.peers[idx].last_hints_update_ms = 0;
                    info!(
                        "mesh peer {} closed session (reason={reason})",
                        self.peers[idx].name
                    );
                    self.emit_event(MeshEvent::PeerClosed {
                        peer_id: pid,
                        reason,
                    })
                    .await;
                }
            }
        }

        self.drive_connects_and_upgrades(now).await;
        self.poll_all_peers(now).await;
    }

    async fn handle_command(&mut self, cmd: Command) -> bool {
        let now = self.now_ms();
        match cmd {
            Command::SendMessage {
                peer_id,
                payload,
                resp,
            } => {
                self.poll_all_peers(now).await;
                let res = async {
                    let &idx = self
                        .peer_by_id
                        .get(&peer_id)
                        .ok_or(MeshError::InvalidArgument("unknown peer_id"))?;
                    let route = self.hub.route(idx)?.ok_or(MeshError::Rejected)?;
                    let packets = self.hub.seal_multi_chunk_message(idx, &payload, now)?;
                    for pkt in &packets {
                        self.send_on_path(pkt, &route).await;
                    }
                    Ok(())
                }
                .await;
                let _ = resp.send(res);
                false
            }
            Command::SendBatch { peer_id, payloads } => {
                self.poll_all_peers(now).await;
                if let Some(&idx) = self.peer_by_id.get(&peer_id)
                    && let Ok(Some(route)) = self.hub.route(idx)
                {
                    for payload in &payloads {
                        if let Ok(packets) = self.hub.seal_multi_chunk_message(idx, payload, now) {
                            for pkt in &packets {
                                self.send_on_path(pkt, &route).await;
                            }
                        }
                    }
                }
                false
            }
            Command::RekeyPeer { peer_id, resp } => {
                let res = async {
                    let &idx = self
                        .peer_by_id
                        .get(&peer_id)
                        .ok_or(MeshError::InvalidArgument("unknown peer_id"))?;
                    if !self.hub.link_is_a(idx)? {
                        return Err(MeshError::InvalidArgument(
                            "only side A can initiate a rekey directly",
                        ));
                    }
                    let path = self
                        .hub
                        .route(idx)?
                        .or_else(|| self.select_connect_path(idx, now))
                        .ok_or(MeshError::Rejected)?;
                    let seq = self
                        .store
                        .reserve_next_seq_async(peer_id)
                        .await
                        .map_err(|_| MeshError::Rejected)?;
                    self.hub.connect(idx, seq, &path, now)?;
                    self.poll_all_peers(now).await;
                    Ok(())
                }
                .await;
                let _ = resp.send(res);
                false
            }
            Command::ClosePeer {
                peer_id,
                reason,
                resp,
            } => {
                let res = async {
                    let &idx = self
                        .peer_by_id
                        .get(&peer_id)
                        .ok_or(MeshError::InvalidArgument("unknown peer_id"))?;
                    let route = self.hub.route(idx)?.ok_or(MeshError::Rejected)?;
                    let mut out = [0u8; UDP_CAP];
                    let n = self.hub.close(idx, reason, &mut out, now)?;
                    self.peers[idx].reassembler.clear();
                    self.send_on_path(&out[..n], &route).await;
                    Ok(())
                }
                .await;
                let _ = resp.send(res);
                false
            }
            Command::ShareableAddress {
                include_relays,
                resp,
            } => {
                let _ = resp.send(self.build_local_address(include_relays));
                false
            }
            Command::CreateInvite {
                ttl,
                single_use,
                include_relays,
                resp,
            } => {
                self.active_invites.retain(|inv| now < inv.expires_ms);
                let res = (|| -> Result<MeshAddress, MeshError> {
                    if self.active_invites.len() >= MAX_ACTIVE_INVITES {
                        self.active_invites.remove(0);
                    }
                    let secret = InviteSecret::generate()?;
                    let ttl_ms = u64::try_from(ttl.as_millis()).unwrap_or(300_000).max(1_000);
                    let id = self.next_invite_id;
                    self.next_invite_id = self.next_invite_id.saturating_add(1);
                    self.active_invites.push(ActiveInvite {
                        id,
                        secret: secret.clone(),
                        expires_ms: now.saturating_add(ttl_ms),
                        single_use,
                    });
                    Ok(self.build_local_address(include_relays).with_invite(secret))
                })();
                let _ = resp.send(res);
                false
            }
            Command::ConnectAddress { address, resp } => {
                let res = self.register_target_address(*address, now);
                if res.is_ok() {
                    self.send_relay_hellos(now).await;
                    self.drive_connects_and_upgrades(now).await;
                    self.poll_all_peers(now).await;
                }
                let _ = resp.send(res);
                false
            }
            Command::AddRelay { addr, is_tcp, resp } => {
                if is_tcp {
                    self.ensure_global_tcp_relay(addr);
                } else {
                    self.ensure_udp_relay(addr);
                }
                self.send_relay_hellos(now).await;
                let _ = resp.send(());
                false
            }
            Command::PeerStatus { peer_id, resp } => {
                self.reap_expired_provisional_peers(now);
                self.poll_all_peers(now).await;
                let status = self.peer_by_id.get(&peer_id).map(|&idx| PeerStatus {
                    peer_id,
                    connected: self.hub.link_is_connected(idx).unwrap_or(false),
                    is_initiator: self.hub.link_is_a(idx).unwrap_or(false),
                    floor: self.hub.link_floor(idx).unwrap_or(1),
                    transport: self.classify_transport(idx),
                });
                let _ = resp.send(status);
                false
            }
            Command::AllStatuses { resp } => {
                self.reap_expired_provisional_peers(now);
                self.poll_all_peers(now).await;
                let mut out = Vec::with_capacity(self.peers.len());
                for (idx, p) in self.peers.iter().enumerate() {
                    out.push(PeerStatus {
                        peer_id: p.peer_id,
                        connected: self.hub.link_is_connected(idx).unwrap_or(false),
                        is_initiator: self.hub.link_is_a(idx).unwrap_or(false),
                        floor: self.hub.link_floor(idx).unwrap_or(1),
                        transport: self.classify_transport(idx),
                    });
                }
                let _ = resp.send(out);
                false
            }
            Command::Shutdown { resp } => {
                let mut out = [0u8; UDP_CAP];
                for idx in 0..self.peers.len() {
                    if let Ok(Some(route)) = self.hub.route(idx)
                        && let Ok(n) = self.hub.close(idx, 0, &mut out, now)
                    {
                        self.peers[idx].reassembler.clear();
                        self.send_on_path(&out[..n], &route).await;
                    }
                }
                if !self.tcp_connectors.is_empty() {
                    tokio::time::sleep(Duration::from_millis(15)).await;
                }
                let _ = self.store.flush_leases_async().await;
                let _ = resp.send(());
                true
            }
        }
    }

    async fn run_loop(mut self) {
        let _ = &self.seed;
        let mut rx_buf = [0u8; UDP_CAP + 1];
        let mut ticker = tokio::time::interval(self.config.tick_interval);

        let now = self.now_ms();
        self.maybe_refresh_discovery(now).await;
        self.drive_connects_and_upgrades(now).await;
        self.poll_all_peers(now).await;

        loop {
            let sock = Arc::clone(&self.socket);
            tokio::select! {
                biased;
                maybe_cmd = self.cmd_rx.recv() => {
                    match maybe_cmd {
                        Some(cmd) => {
                            if self.handle_command(cmd).await {
                                break;
                            }
                        }
                        None => {
                            let _ = self.store.flush_leases_async().await;
                            break;
                        }
                    }
                }
                res = sock.recv_from(&mut rx_buf) => {
                    if let Ok((len, from)) = res
                        && len <= UDP_CAP
                    {
                        let pkt = &rx_buf[..len];
                        if let Some(kind) = RelayDatagramKind::classify(pkt) {
                            self.handle_relay_packet(from, false, pkt, kind).await;
                        } else if let Ok(in_path) = self.encode_path(from, &[]) {
                            let t = self.now_ms();
                            if let Some(ekind) = EnrollDatagramKind::classify(pkt) {
                                self.handle_enroll_packet(pkt, &in_path, ekind, t).await;
                            } else {
                                self.handle_mr1_packet(pkt, &in_path, t).await;
                            }
                        }
                    }
                }
                maybe_tcp = self.tcp_in_rx.recv() => {
                    if let Some(frame) = maybe_tcp
                        && self.tcp_connectors.contains_key(&frame.relay_addr)
                    {
                        let pkt = &frame.buf[..frame.len];
                        if let Some(kind) = RelayDatagramKind::classify(pkt) {
                            self.handle_relay_packet(frame.relay_addr, true, pkt, kind).await;
                        }
                    }
                }
                _ = ticker.tick() => {
                    let t = self.now_ms();
                    self.poll_all_peers(t).await;
                    self.maybe_refresh_discovery(t).await;
                    self.drive_connects_and_upgrades(t).await;
                    self.poll_all_peers(t).await;
                }
            }
        }

        for (_, conn) in self.tcp_connectors {
            conn.task.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relay_reported_direct_addr_blocks_loopback_link_local_and_private_from_wan() {
        let wan_relay: SocketAddr = "203.0.113.10:47620".parse().unwrap();
        let lan_relay: SocketAddr = "172.28.0.10:47620".parse().unwrap();
        let lo_relay: SocketAddr = "127.0.0.1:47620".parse().unwrap();

        // Global WAN relay reporting a global WAN peer IP -> kept.
        let global_peer: SocketAddr = "198.51.100.77:51820".parse().unwrap();
        assert_eq!(
            sanitize_relay_reported_direct_addr(global_peer, wan_relay),
            global_peer
        );

        // Global WAN relay reporting loopback, link-local (IMDS), or RFC1918 -> stripped to 0.0.0.0:0.
        for bogus in [
            "127.0.0.1:9000",
            "169.254.169.254:80",
            "10.0.0.5:51820",
            "192.168.1.20:51820",
            "100.64.0.9:51820",
        ] {
            let sanitized = sanitize_relay_reported_direct_addr(bogus.parse().unwrap(), wan_relay);
            assert!(
                sanitized.ip().is_unspecified() && sanitized.port() == 0,
                "expected {bogus} from WAN relay to be stripped, got {sanitized}"
            );
        }

        // Private/sim relay (`172.28.0.10`) allows private WAN NAT gateway (`172.28.0.2`),
        // but STILL rejects loopback and link-local!
        let sim_nat: SocketAddr = "172.28.0.2:41234".parse().unwrap();
        assert_eq!(
            sanitize_relay_reported_direct_addr(sim_nat, lan_relay),
            sim_nat
        );
        assert!(
            sanitize_relay_reported_direct_addr("127.0.0.1:8080".parse().unwrap(), lan_relay)
                .ip()
                .is_unspecified()
        );
        assert!(
            sanitize_relay_reported_direct_addr("169.254.169.254:80".parse().unwrap(), lo_relay)
                .ip()
                .is_unspecified()
        );
        assert!(
            sanitize_relay_reported_direct_addr("[fe80::1]:51820".parse().unwrap(), lo_relay)
                .ip()
                .is_unspecified()
        );

        // WAN peer EndpointHints: LAN field allows RFC1918 for Tier-0 same-LAN upgrade,
        // while Relay field rejects RFC1918/loopback/link-local when peer route is global WAN!
        let wan_route = Some("198.51.100.77".parse::<IpAddr>().unwrap());
        assert!(is_valid_hint_addr(
            "192.168.1.50:51820".parse().unwrap(),
            false
        ));
        assert!(!is_valid_hint_addr(
            "127.0.0.1:51820".parse().unwrap(),
            false
        ));
        assert!(!is_valid_hint_addr(
            "169.254.1.1:51820".parse().unwrap(),
            true
        ));
        assert!(!is_valid_relay_hint_addr(
            "10.0.0.99:47620".parse().unwrap(),
            wan_route
        ));
        assert!(is_valid_relay_hint_addr(
            "203.0.113.55:47620".parse().unwrap(),
            wan_route
        ));
        // Unknown route (`None`) fails closed to requiring a global WAN relay IP.
        assert!(!is_valid_relay_hint_addr(
            "10.0.0.99:47620".parse().unwrap(),
            None
        ));
        assert!(!is_valid_relay_hint_addr(
            "127.0.0.1:47620".parse().unwrap(),
            None
        ));
        assert!(is_valid_relay_hint_addr(
            "203.0.113.55:47620".parse().unwrap(),
            None
        ));
    }
}
