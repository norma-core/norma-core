use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV6};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use log::{debug, info, warn};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::{mpsc, oneshot};

use crate::chunk::{
    DEFAULT_REASSEMBLY_SLOTS, MAX_MESSAGE_SIZE, MessageReassembler, record_wire_meta,
};
use crate::store::DurableStore;
use crate::{
    CircuitId, DEFAULT_VERIFY_HORIZON, EncodedPath, Hub, LinkEvent, MeshError, MonotonicClock,
    NodeId, PublicKey, RECORD_MAX_PLAINTEXT, RELAY_BIND_SIZE, RELAY_HELLO_SIZE,
    RELAY_TCP_IDLE_TIMEOUT, RelayDatagramKind, SigningSeed, UDP_CAP, canonicalize_socket_addr,
    random_bytes, read_relay_tcp_frame, relay_bind_encode, relay_challenge_check,
    relay_forward_unwrap, relay_forward_wrap, relay_hello_encode, relay_peers_decode,
    write_relay_tcp_frame,
};

const MAX_DISCOVERED_CANDIDATES: usize = 16;
const CANDIDATE_STALE_MS: u64 = 35_000;
const PROBING_FAILOVER_MS: u64 = 1_200;
const TCP_RELAY_CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const TCP_RELAY_RECONNECT_DELAY: Duration = Duration::from_millis(200);
const TCP_RELAY_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const TCP_RELAY_TX_QUEUE: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransportKind {
    /// Tier 1: Direct peer-to-peer UDP.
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

#[derive(Debug, Clone)]
pub struct MeshServiceConfig {
    pub state_dir: PathBuf,
    pub listen_addr: SocketAddr,
    /// Tier-2 `"MRY\0"` UDP relay server addresses.
    pub relays: Vec<SocketAddr>,
    /// Tier-3 `"MRY\0"`-over-TCP fallback relay server addresses for UDP-blocked networks.
    pub tcp_relays: Vec<SocketAddr>,
    pub peers: Vec<PeerConfig>,
    pub auto_connect: bool,
    pub auto_upgrade_direct: bool,
    pub verify_horizon: u64,
    pub tick_interval: Duration,
    pub discovery_fast_interval: Duration,
    pub discovery_keepalive_interval: Duration,
}

impl MeshServiceConfig {
    pub fn new(state_dir: impl Into<PathBuf>, listen_addr: SocketAddr) -> Self {
        Self {
            state_dir: state_dir.into(),
            listen_addr,
            relays: Vec::new(),
            tcp_relays: Vec::new(),
            peers: Vec::new(),
            auto_connect: true,
            auto_upgrade_direct: true,
            verify_horizon: DEFAULT_VERIFY_HORIZON,
            tick_interval: Duration::from_millis(50),
            discovery_fast_interval: Duration::from_millis(400),
            discovery_keepalive_interval: Duration::from_secs(10),
        }
    }
}

enum Command {
    SendMessage {
        peer_id: NodeId,
        payload: Vec<u8>,
        resp: oneshot::Sender<Result<(), MeshError>>,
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

struct PeerRuntime {
    peer_id: NodeId,
    name: String,
    persisted_floor: u64,
    static_direct: Option<SocketAddr>,
    candidates: Vec<DiscoveredCandidate>,
    pending_attempt_relay: Option<(RelayEndpointKey, CircuitId)>,
    reassembler: MessageReassembler,
    attempt_counter: usize,
    last_probed_direct: Option<SocketAddr>,
    last_direct_probe_ms: u64,
    direct_probes_sent: u32,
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
            let changed_direct = existing.direct_addr != direct_addr;
            existing.direct_addr = direct_addr;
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
        self.candidates
            .iter()
            .any(|c| c.relay == relay && c.circuit_id == cid)
    }

    /// Resolves the best direct UDP endpoint to probe when upgrading off a relay:
    /// prefers the reflexive `IP:port` bound to the authenticated session's own
    /// `(relay, circuit_id)` so squatted relay slots cannot poison direct upgrades.
    fn direct_upgrade_target(
        &self,
        active_relay: RelayEndpointKey,
        active_cid: CircuitId,
    ) -> Option<SocketAddr> {
        if let Some(matched) = self
            .candidates
            .iter()
            .find(|c| c.relay == active_relay && c.circuit_id == active_cid)
        {
            return Some(matched.direct_addr);
        }
        self.static_direct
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

fn spawn_tcp_relay_connector(
    relay_addr: SocketAddr,
    mut out_rx: mpsc::Receiver<Box<[u8]>>,
    in_tx: mpsc::Sender<InboundTcpRelayFrame>,
) -> tokio::task::JoinHandle<()> {
    use tokio::io::{AsyncWriteExt, BufReader, BufWriter};

    let relay_canon = canonicalize_socket_addr(relay_addr);
    tokio::spawn(async move {
        loop {
            let connect_res =
                tokio::time::timeout(TCP_RELAY_CONNECT_TIMEOUT, TcpStream::connect(relay_addr))
                    .await;
            let stream = match connect_res {
                Ok(Ok(s)) => s,
                _ => {
                    tokio::time::sleep(TCP_RELAY_RECONNECT_DELAY).await;
                    while out_rx.try_recv().is_ok() {}
                    continue;
                }
            };
            let _ = stream.set_nodelay(true);
            let (raw_reader, raw_writer) = stream.into_split();
            let mut reader = BufReader::with_capacity(32 * 1024, raw_reader);
            let mut writer = BufWriter::with_capacity(32 * 1024, raw_writer);

            let mut rx_buf = [0u8; UDP_CAP];
            loop {
                tokio::select! {
                    biased;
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
                            None => return,
                        }
                    }
                    read_res = tokio::time::timeout(
                        RELAY_TCP_IDLE_TIMEOUT,
                        read_relay_tcp_frame(&mut reader, &mut rx_buf),
                    ) => {
                        match read_res {
                            Ok(Ok(Some(len))) => {
                                let msg = InboundTcpRelayFrame {
                                    relay_addr: relay_canon,
                                    len,
                                    buf: rx_buf,
                                };
                                if in_tx.send(msg).await.is_err() {
                                    return;
                                }
                            }
                            _ => break,
                        }
                    }
                }
            }
            tokio::time::sleep(TCP_RELAY_RECONNECT_DELAY).await;
        }
    })
}

pub struct MeshService {
    config: MeshServiceConfig,
    store: Arc<DurableStore>,
    socket: Arc<UdpSocket>,
    local_addr: SocketAddr,
    socket_id: [u8; 16],
    tcp_socket_id: [u8; 16],
    tcp_txs: HashMap<SocketAddr, mpsc::Sender<Box<[u8]>>>,
    tcp_in_rx: mpsc::Receiver<InboundTcpRelayFrame>,
    tcp_tasks: Vec<tokio::task::JoinHandle<()>>,
    clock: Arc<MonotonicClock>,
    hub: Hub,
    seed: SigningSeed,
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
        let store = Arc::new(DurableStore::open(&config.state_dir)?);
        let (seed, local_pk) = store.load_or_generate_identity()?;
        let local_id = local_pk.node_id();

        let socket = UdpSocket::bind(config.listen_addr).await?;
        let local_addr = socket.local_addr()?;
        let mut socket_id = [0u8; 16];
        random_bytes(&mut socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        let mut tcp_socket_id = [0u8; 16];
        random_bytes(&mut tcp_socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        while tcp_socket_id == socket_id {
            random_bytes(&mut tcp_socket_id).map_err(|e| io::Error::other(e.to_string()))?;
        }

        let (tcp_in_tx, tcp_in_rx) = mpsc::channel::<InboundTcpRelayFrame>(512);
        let mut tcp_txs = HashMap::new();
        let mut tcp_tasks = Vec::new();
        for &tcp_relay_raw in &config.tcp_relays {
            let tcp_canon = canonicalize_socket_addr(tcp_relay_raw);
            if let std::collections::hash_map::Entry::Vacant(v) = tcp_txs.entry(tcp_canon) {
                let (out_tx, out_rx) = mpsc::channel::<Box<[u8]>>(TCP_RELAY_TX_QUEUE);
                v.insert(out_tx);
                tcp_tasks.push(spawn_tcp_relay_connector(
                    tcp_relay_raw,
                    out_rx,
                    tcp_in_tx.clone(),
                ));
            }
        }
        drop(tcp_in_tx);

        let clock = Arc::new(MonotonicClock::new());
        let pool_cap = (config.peers.len() as u32 * 4).clamp(8, 256);
        let verify_horizon = config.verify_horizon.max(1);
        let mut hub = Hub::new(
            local_pk,
            pool_cap,
            2,
            128,
            5,
            verify_horizon,
            clock.now_ms(),
        )
        .map_err(|e| io::Error::other(e.to_string()))?;

        let mut peers = Vec::with_capacity(config.peers.len());
        let mut peer_by_id = HashMap::with_capacity(config.peers.len());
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
                name: label,
                persisted_floor: floor,
                static_direct: p.direct_addr.map(canonicalize_socket_addr),
                candidates: Vec::new(),
                pending_attempt_relay: None,
                reassembler: MessageReassembler::new(DEFAULT_REASSEMBLY_SLOTS),
                attempt_counter: 0,
                last_probed_direct: None,
                last_direct_probe_ms: 0,
                direct_probes_sent: 0,
            });
            peer_by_id.insert(pid, idx);
        }

        let (cmd_tx, cmd_rx) = mpsc::channel(256);
        let (event_tx, event_rx) = mpsc::channel(512);
        let handle = MeshHandle {
            local_addr,
            local_pk,
            local_id,
            clock: Arc::clone(&clock),
            cmd_tx,
        };

        let svc = Self {
            config,
            store,
            socket: Arc::new(socket),
            local_addr,
            socket_id,
            tcp_socket_id,
            tcp_txs,
            tcp_in_rx,
            tcp_tasks,
            clock,
            hub,
            seed,
            peers,
            peer_by_id,
            pending_queries: Vec::new(),
            last_discovery_ms: 0,
            cmd_rx,
            event_tx,
        };
        let join = tokio::spawn(svc.run_loop());
        Ok((handle, event_rx, join))
    }

    fn now_ms(&self) -> u64 {
        self.clock.now_ms()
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
                SocketAddr::V6(_) => SocketAddr::new(
                    IpAddr::V6(std::net::Ipv6Addr::UNSPECIFIED),
                    self.local_addr.port(),
                ),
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
        if let Some(tx) = self.tcp_txs.get(&dst_canon) {
            let boxed: Box<[u8]> = bytes.into();
            if let Err(err) = tx.try_send(boxed) {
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

    async fn send_on_path(&self, mr1_bytes: &[u8], tx_path: &EncodedPath) {
        let Ok(dec) = tx_path.decode() else {
            return;
        };
        let is_tcp = dec.socket_id == self.tcp_socket_id;
        if let Some(cid) = dec.relay_circuit() {
            let mut wrapped = [0u8; UDP_CAP];
            if let Ok(wlen) = relay_forward_wrap(&cid, mr1_bytes, &mut wrapped) {
                if is_tcp {
                    self.raw_send_tcp(&wrapped[..wlen], dec.remote);
                } else {
                    self.raw_send_udp(&wrapped[..wlen], dec.remote).await;
                }
            }
        } else {
            self.raw_send_udp(mr1_bytes, dec.remote).await;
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
        !self.config.relays.is_empty() || !self.config.tcp_relays.is_empty()
    }

    async fn send_relay_hellos(&mut self, now: u64) {
        if !self.has_any_relays() {
            return;
        }
        self.pending_queries
            .retain(|q| now.saturating_sub(q.sent_at_ms) < 5_000);

        let local_id = self.hub.local_node_id();
        let targets: Vec<NodeId> = if self.peers.is_empty() {
            vec![NodeId::ZERO]
        } else {
            self.peers.iter().map(|p| p.peer_id).collect()
        };

        let mut relay_endpoints =
            Vec::with_capacity(self.config.relays.len() + self.config.tcp_relays.len());
        for &r in &self.config.relays {
            relay_endpoints.push(RelayEndpointKey {
                addr: canonicalize_socket_addr(r),
                is_tcp: false,
            });
        }
        for &r in &self.config.tcp_relays {
            relay_endpoints.push(RelayEndpointKey {
                addr: canonicalize_socket_addr(r),
                is_tcp: true,
            });
        }

        let mut hello = [0u8; RELAY_HELLO_SIZE];
        for relay in relay_endpoints {
            for &target_peer_id in &targets {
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
        }
        self.last_discovery_ms = now;
    }

    async fn maybe_refresh_discovery(&mut self, now: u64) {
        if !self.has_any_relays() {
            return;
        }
        let needs_fast = self.peers.iter().enumerate().any(|(idx, p)| {
            let connected = self.hub.link_is_connected(idx).unwrap_or(false);
            if !connected {
                return true;
            }
            if self.config.auto_upgrade_direct
                && let Some((relay_ep, circuit_id)) = self.active_relay_endpoint(idx)
            {
                return !p.has_direct_for_circuit(relay_ep, circuit_id)
                    && p.static_direct.is_none();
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

    /// Selects the next initial handshake path for `peer_idx`, ranking relay candidates
    /// by `(failures, is_tcp)` so Tier-2 UDP always wins over Tier-3 TCP whenever UDP is
    /// reachable, and Tier-3 TCP automatically takes over as soon as UDP is blocked.
    fn select_connect_path(&mut self, peer_idx: usize, now: u64) -> Option<EncodedPath> {
        let (chosen_target, chosen_relay_meta) = {
            let p = &mut self.peers[peer_idx];
            p.prune_stale_candidates(now);

            let best_rank = p
                .candidates
                .iter()
                .map(|c| (c.failures, c.relay.is_tcp))
                .min();
            let mut best_relays: Vec<(RelayEndpointKey, CircuitId, SocketAddr)> = match best_rank {
                Some(rank) => p
                    .candidates
                    .iter()
                    .filter(|c| (c.failures, c.relay.is_tcp) == rank)
                    .map(|c| (c.relay, c.circuit_id, c.direct_addr))
                    .collect(),
                None => Vec::new(),
            };
            best_relays.sort_by(|a, b| {
                a.0.addr
                    .cmp(&b.0.addr)
                    .then_with(|| a.0.is_tcp.cmp(&b.0.is_tcp))
                    .then_with(|| a.1.0.cmp(&b.1.0))
            });

            let step = p.attempt_counter;
            p.attempt_counter = p.attempt_counter.wrapping_add(1);

            match (p.static_direct, best_relays.is_empty()) {
                (None, false) => {
                    let (r_ep, cid, _d_addr) = best_relays[step % best_relays.len()];
                    ((r_ep.addr, Some((cid, r_ep.is_tcp))), Some((r_ep, cid)))
                }
                (Some(d), false) => {
                    if step.is_multiple_of(2) {
                        let (r_ep, cid, _d_addr) = best_relays[(step / 2) % best_relays.len()];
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

    async fn drive_connects_and_upgrades(&mut self, now: u64) {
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
                    + usize::from(self.peers[idx].static_direct.is_some());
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

            if self.config.auto_upgrade_direct
                && self.hub.link_is_connected(idx).unwrap_or(false)
                && let Some((relay_ep, circuit_id)) = self.active_relay_endpoint(idx)
                && let Some(d_addr) = self.peers[idx].direct_upgrade_target(relay_ep, circuit_id)
            {
                if self.peers[idx].last_probed_direct != Some(d_addr) {
                    self.peers[idx].last_probed_direct = Some(d_addr);
                    self.peers[idx].direct_probes_sent = 0;
                    self.peers[idx].last_direct_probe_ms = 0;
                }
                if self.peers[idx].direct_probes_sent < 8
                    && (self.peers[idx].last_direct_probe_ms == 0
                        || now.saturating_sub(self.peers[idx].last_direct_probe_ms) >= 1_200)
                    && let Ok(direct_path) = self.encode_path(d_addr, &[])
                    && self.hub.probe_path(idx, &direct_path, now).is_ok()
                {
                    self.peers[idx].last_direct_probe_ms = now;
                    self.peers[idx].direct_probes_sent += 1;
                }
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
                        && let Some(&peer_idx) = self.peer_by_id.get(&peers_msg.peer_id)
                        && !peers_msg.candidates.is_empty()
                    {
                        let p = &mut self.peers[peer_idx];
                        let mut changed = false;
                        for cand in &peers_msg.candidates {
                            let direct_canon = canonicalize_socket_addr(cand.direct_addr);
                            if p.upsert_candidate(relay_ep, cand.circuit_id, direct_canon, now) {
                                changed = true;
                            }
                        }
                        if changed {
                            p.direct_probes_sent = 0;
                            p.last_direct_probe_ms = 0;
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
                    self.handle_mr1_packet(inner, &in_path, now).await;
                }
            }
            RelayDatagramKind::Hello | RelayDatagramKind::Bind => {}
        }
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
            let pid = self.peers[idx].peer_id;
            match outcome.event {
                LinkEvent::None | LinkEvent::Floor(_) => {}
                LinkEvent::Connected => {
                    self.peers[idx].direct_probes_sent = 0;
                    self.peers[idx].last_direct_probe_ms = 0;
                    self.peers[idx].last_probed_direct = None;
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
                    }
                }
                LinkEvent::Migrated => {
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
                    if let Some((sid, pkt_num)) = record_meta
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
            Command::PeerStatus { peer_id, resp } => {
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
                // Give queued Tier-3 TCP CLOSE frames a brief moment to flush before aborting TCP tasks.
                if !self.tcp_tasks.is_empty() {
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
        let has_tcp = !self.tcp_tasks.is_empty();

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
                            self.handle_mr1_packet(pkt, &in_path, t).await;
                        }
                    }
                }
                maybe_tcp = self.tcp_in_rx.recv(), if has_tcp => {
                    if let Some(frame) = maybe_tcp {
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

        for task in self.tcp_tasks {
            task.abort();
        }
    }
}
