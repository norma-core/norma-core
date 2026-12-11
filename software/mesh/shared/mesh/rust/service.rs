use std::collections::HashMap;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV6};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use log::{debug, info, warn};
use tokio::net::UdpSocket;
use tokio::sync::{mpsc, oneshot};

use crate::chunk::{
    DEFAULT_REASSEMBLY_SLOTS, MAX_MESSAGE_SIZE, MessageReassembler, record_wire_meta,
};
use crate::store::DurableStore;
use crate::{
    CircuitId, EncodedPath, Hub, LinkEvent, MeshError, NodeId, PublicKey, RECORD_MAX_PLAINTEXT,
    RELAY_BIND_SIZE, RELAY_HELLO_SIZE, RelayDatagramKind, SigningSeed, UDP_CAP,
    canonicalize_socket_addr, random_bytes, relay_bind_encode, relay_challenge_check,
    relay_forward_unwrap, relay_forward_wrap, relay_hello_encode, relay_peers_decode,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransportKind {
    Direct(SocketAddr),
    Relayed {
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
    pub relays: Vec<SocketAddr>,
    pub peers: Vec<PeerConfig>,
    pub auto_connect: bool,
    pub auto_upgrade_direct: bool,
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
            peers: Vec::new(),
            auto_connect: true,
            auto_upgrade_direct: true,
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

struct PeerRuntime {
    peer_id: NodeId,
    name: String,
    static_direct: Option<SocketAddr>,
    discovered_direct: Option<SocketAddr>,
    discovered_relay: Option<(SocketAddr, CircuitId)>,
    reassembler: MessageReassembler,
    attempt_counter: u64,
    last_direct_probe_ms: u64,
    direct_probes_sent: u32,
}

struct PendingRelayQuery {
    relay_addr: SocketAddr,
    target_peer_id: NodeId,
    nonce: [u8; 16],
    sent_at_ms: u64,
}

pub struct MeshService {
    config: MeshServiceConfig,
    store: DurableStore,
    socket: Arc<UdpSocket>,
    local_addr: SocketAddr,
    socket_id: [u8; 16],
    epoch: Instant,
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
        let store = DurableStore::open(&config.state_dir)?;
        let (seed, local_pk) = store.load_or_generate_identity()?;
        let local_id = local_pk.node_id();

        let socket = UdpSocket::bind(config.listen_addr).await?;
        let local_addr = socket.local_addr()?;
        let mut socket_id = [0u8; 16];
        random_bytes(&mut socket_id).map_err(|e| io::Error::other(e.to_string()))?;

        let epoch = Instant::now();
        let pool_cap = (config.peers.len() as u32 * 4).clamp(8, 256);
        let mut hub = Hub::new(local_pk, pool_cap, 2, 128, 5, 1_048_576, 1)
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
                static_direct: p.direct_addr.map(canonicalize_socket_addr),
                discovered_direct: None,
                discovered_relay: None,
                reassembler: MessageReassembler::new(DEFAULT_REASSEMBLY_SLOTS),
                attempt_counter: 0,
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
            cmd_tx,
        };

        let svc = Self {
            config,
            store,
            socket: Arc::new(socket),
            local_addr,
            socket_id,
            epoch,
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
        let ms = u64::try_from(self.epoch.elapsed().as_millis()).unwrap_or(u64::MAX - 1);
        ms.saturating_add(1)
    }

    fn encode_path(&self, remote: SocketAddr, label: &[u8]) -> Result<EncodedPath, MeshError> {
        let remote_canon = canonicalize_socket_addr(remote);
        let local_canon = match (self.local_addr, remote_canon) {
            (SocketAddr::V6(v6), SocketAddr::V4(_)) if v6.ip().is_unspecified() => {
                SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), v6.port())
            }
            (loc, _) => canonicalize_socket_addr(loc),
        };
        EncodedPath::from_sockets(&self.socket_id, 1, local_canon, remote_canon, label)
    }

    async fn raw_send(&self, bytes: &[u8], dst: SocketAddr) {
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

    async fn send_on_path(&self, mr1_bytes: &[u8], tx_path: &EncodedPath) {
        let Ok(dec) = tx_path.decode() else {
            return;
        };
        if let Some(cid) = dec.relay_circuit() {
            let mut wrapped = [0u8; UDP_CAP];
            if let Ok(wlen) = relay_forward_wrap(&cid, mr1_bytes, &mut wrapped) {
                self.raw_send(&wrapped[..wlen], dec.remote).await;
            }
        } else {
            self.raw_send(mr1_bytes, dec.remote).await;
        }
    }

    fn classify_transport(&self, peer_idx: usize) -> Option<TransportKind> {
        let path = self.hub.route(peer_idx).ok().flatten()?;
        let dec = path.decode().ok()?;
        if let Some(cid) = dec.relay_circuit() {
            Some(TransportKind::Relayed {
                relay: dec.remote,
                circuit_id: cid,
            })
        } else {
            Some(TransportKind::Direct(dec.remote))
        }
    }

    async fn emit_event(&self, ev: MeshEvent) {
        let _ = self.event_tx.send(ev).await;
    }

    async fn send_relay_hellos(&mut self, now: u64) {
        if self.config.relays.is_empty() {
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

        let mut hello = [0u8; RELAY_HELLO_SIZE];
        for &relay_addr in &self.config.relays {
            let relay_canon = canonicalize_socket_addr(relay_addr);
            for &target_peer_id in &targets {
                let mut nonce = [0u8; 16];
                if random_bytes(&mut nonce).is_err() {
                    continue;
                }
                relay_hello_encode(&local_id, &nonce, &mut hello);
                self.pending_queries.push(PendingRelayQuery {
                    relay_addr: relay_canon,
                    target_peer_id,
                    nonce,
                    sent_at_ms: now,
                });
                self.raw_send(&hello, relay_canon).await;
            }
        }
        self.last_discovery_ms = now;
    }

    async fn maybe_refresh_discovery(&mut self, now: u64) {
        if self.config.relays.is_empty() {
            return;
        }
        let needs_fast = self.peers.iter().enumerate().any(|(idx, p)| {
            let connected = self.hub.link_is_connected(idx).unwrap_or(false);
            !connected
                || (self.config.auto_upgrade_direct
                    && matches!(
                        self.classify_transport(idx),
                        Some(TransportKind::Relayed { .. })
                    )
                    && p.discovered_direct.is_none())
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

    fn select_connect_path(&mut self, peer_idx: usize) -> Option<EncodedPath> {
        let p = &mut self.peers[peer_idx];
        let direct_opt = p.discovered_direct.or(p.static_direct);
        let relay_opt = p.discovered_relay;

        match (direct_opt, relay_opt) {
            (Some(d), Some((r, cid))) => {
                // Alternate between relay and direct across attempts so NATted peers always
                // succeed via relay while LAN peers can connect straight over UDP.
                let use_relay = p.attempt_counter.is_multiple_of(2);
                p.attempt_counter = p.attempt_counter.wrapping_add(1);
                if use_relay {
                    self.encode_path(r, cid.as_bytes()).ok()
                } else {
                    self.encode_path(d, &[]).ok()
                }
            }
            (None, Some((r, cid))) => {
                p.attempt_counter = p.attempt_counter.wrapping_add(1);
                self.encode_path(r, cid.as_bytes()).ok()
            }
            (Some(d), None) => {
                p.attempt_counter = p.attempt_counter.wrapping_add(1);
                self.encode_path(d, &[]).ok()
            }
            (None, None) => None,
        }
    }

    async fn drive_connects_and_upgrades(&mut self, now: u64) {
        let peer_count = self.peers.len();
        for idx in 0..peer_count {
            if self.config.auto_connect && self.hub.connect_due(idx, now).unwrap_or(false) {
                let active_route = self.hub.route(idx).ok().flatten();
                let connect_path = active_route.or_else(|| self.select_connect_path(idx));
                if let Some(path) = connect_path {
                    let pid = self.peers[idx].peer_id;
                    match self.store.reserve_next_seq(&pid) {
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
                && matches!(
                    self.classify_transport(idx),
                    Some(TransportKind::Relayed { .. })
                )
            {
                let direct_target = self.peers[idx]
                    .discovered_direct
                    .or(self.peers[idx].static_direct);
                if let Some(d_addr) = direct_target
                    && self.peers[idx].direct_probes_sent < 8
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

    async fn handle_relay_packet(&mut self, from: SocketAddr, raw: &[u8], kind: RelayDatagramKind) {
        let from_canon = canonicalize_socket_addr(from);
        let now = self.now_ms();
        match kind {
            RelayDatagramKind::Challenge => {
                let local_id = self.hub.local_node_id();
                let pos = self.pending_queries.iter().position(|q| {
                    q.relay_addr == from_canon
                        && relay_challenge_check(raw, &local_id, &q.nonce).is_ok()
                });
                if let Some(i) = pos {
                    let q = &self.pending_queries[i];
                    let mut bind = [0u8; RELAY_BIND_SIZE];
                    if relay_bind_encode(raw, &local_id, &q.nonce, &q.target_peer_id, &mut bind)
                        .is_ok()
                    {
                        self.raw_send(&bind, from_canon).await;
                    }
                }
            }
            RelayDatagramKind::Peers => {
                let pos = self.pending_queries.iter().position(|q| {
                    q.relay_addr == from_canon && relay_peers_decode(raw, &q.nonce).is_ok()
                });
                if let Some(i) = pos {
                    let q = self.pending_queries.swap_remove(i);
                    if let Ok(peers_msg) = relay_peers_decode(raw, &q.nonce)
                        && let Some(&peer_idx) = self.peer_by_id.get(&peers_msg.peer_id)
                        && let Some(cand) = peers_msg.candidates.first()
                    {
                        let p = &mut self.peers[peer_idx];
                        let prev_direct = p.discovered_direct;
                        let direct_canon = canonicalize_socket_addr(cand.direct_addr);
                        p.discovered_relay = Some((from_canon, cand.circuit_id));
                        p.discovered_direct = Some(direct_canon);
                        if prev_direct != Some(direct_canon) {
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
                    && let Ok(in_path) = self.encode_path(from_canon, src_cid.as_bytes())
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

        // Persist side B's sequence floor durably BEFORE emitting M2!
        if let (Some(idx), LinkEvent::Floor(floor)) = (outcome.peer_index, outcome.event) {
            let pid = self.peers[idx].peer_id;
            if let Err(err) = self.store.raise_floor(&pid, floor) {
                warn!(
                    "failed to persist sequence floor={} for {}: {err}",
                    floor, self.peers[idx].name
                );
                return;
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
                    if let Some(transport) = self.classify_transport(idx) {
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
                        .or_else(|| self.select_connect_path(idx))
                        .ok_or(MeshError::Rejected)?;
                    let seq = self
                        .store
                        .reserve_next_seq(&peer_id)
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
                        None => break,
                    }
                }
                res = sock.recv_from(&mut rx_buf) => {
                    if let Ok((len, from)) = res
                        && len <= UDP_CAP
                    {
                        let pkt = &rx_buf[..len];
                        if let Some(kind) = RelayDatagramKind::classify(pkt) {
                            self.handle_relay_packet(from, pkt, kind).await;
                        } else if let Ok(in_path) = self.encode_path(from, &[]) {
                            let t = self.now_ms();
                            self.handle_mr1_packet(pkt, &in_path, t).await;
                        }
                    }
                }
                _ = ticker.tick() => {
                    let t = self.now_ms();
                    self.maybe_refresh_discovery(t).await;
                    self.drive_connects_and_upgrades(t).await;
                    self.poll_all_peers(t).await;
                }
            }
        }
    }
}
