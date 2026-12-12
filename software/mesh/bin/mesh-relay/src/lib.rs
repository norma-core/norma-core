use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV6};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use log::{debug, info, warn};
use mesh::{
    EncodedPath, MonotonicClock, RELAY_MAX_SLOTS, RELAY_TCP_IDLE_TIMEOUT, RelayDatagramKind,
    RelayRateLimits, RelayState, UDP_CAP, canonicalize_socket_addr, random_bytes,
    read_relay_tcp_frame, write_relay_tcp_frame,
};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::{Semaphore, mpsc};

const MAX_TCP_RELAY_CONNECTIONS: usize = 1024;
const TCP_CLIENT_TX_QUEUE: usize = 64;
const TCP_WRITE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct RelayConfig {
    /// Tier-2 UDP listener addresses (e.g. `0.0.0.0:47620` or `0.0.0.0:443`).
    pub listen_addrs: Vec<SocketAddr>,
    /// Tier-3 TCP listener addresses for UDP-blocked firewall fallback (e.g. `0.0.0.0:443`).
    pub tcp_listen_addrs: Vec<SocketAddr>,
    pub slots: u32,
    pub per_ip: u32,
    pub work_capacity: u32,
    pub work_interval_ms: u64,
    pub rate_limits: RelayRateLimits,
    pub stats_interval: Duration,
}

impl Default for RelayConfig {
    fn default() -> Self {
        Self {
            listen_addrs: vec![SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 47620)],
            tcp_listen_addrs: Vec::new(),
            slots: 4096,
            per_ip: 8,
            work_capacity: 1024,
            work_interval_ms: 1,
            rate_limits: RelayRateLimits::default(),
            stats_interval: Duration::from_secs(60),
        }
    }
}

impl RelayConfig {
    pub fn validate(&self) -> Result<()> {
        if self.listen_addrs.is_empty() && self.tcp_listen_addrs.is_empty() {
            bail!("at least one --listen (UDP) or --tcp-listen (TCP) address is required");
        }
        if self.slots == 0 || self.slots > RELAY_MAX_SLOTS {
            bail!("--slots must be between 1 and {RELAY_MAX_SLOTS}");
        }
        if self.per_ip == 0 {
            bail!("--per-ip must be >= 1");
        }
        if self.work_capacity == 0 {
            bail!("--work-capacity must be >= 1");
        }
        if self.work_interval_ms == 0 {
            bail!("--work-interval-ms must be >= 1");
        }
        Ok(())
    }
}

#[derive(Debug, Default)]
pub struct AtomicRelayStats {
    pub packets_in: AtomicU64,
    pub challenges_sent: AtomicU64,
    pub peers_sent: AtomicU64,
    pub forwards_sent: AtomicU64,
    pub rejected: AtomicU64,
    pub send_errors: AtomicU64,
    pub active_circuits: AtomicU64,
    pub active_tcp_conns: AtomicU64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct RelayStatsSnapshot {
    pub packets_in: u64,
    pub challenges_sent: u64,
    pub peers_sent: u64,
    pub forwards_sent: u64,
    pub rejected: u64,
    pub send_errors: u64,
    pub active_circuits: u64,
    pub active_tcp_conns: u64,
}

impl AtomicRelayStats {
    pub fn snapshot(&self) -> RelayStatsSnapshot {
        RelayStatsSnapshot {
            packets_in: self.packets_in.load(Ordering::Relaxed),
            challenges_sent: self.challenges_sent.load(Ordering::Relaxed),
            peers_sent: self.peers_sent.load(Ordering::Relaxed),
            forwards_sent: self.forwards_sent.load(Ordering::Relaxed),
            rejected: self.rejected.load(Ordering::Relaxed),
            send_errors: self.send_errors.load(Ordering::Relaxed),
            active_circuits: self.active_circuits.load(Ordering::Relaxed),
            active_tcp_conns: self.active_tcp_conns.load(Ordering::Relaxed),
        }
    }
}

fn encode_listener_client_path(
    socket_id: &[u8; 16],
    listener_local: SocketAddr,
    peer_addr: SocketAddr,
) -> Result<EncodedPath, mesh::MeshError> {
    let remote = canonicalize_socket_addr(peer_addr);
    let local = match (listener_local, remote) {
        (SocketAddr::V6(v6), SocketAddr::V4(_)) if v6.ip().is_unspecified() => {
            SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), v6.port())
        }
        (loc, _) => canonicalize_socket_addr(loc),
    };
    EncodedPath::from_sockets(socket_id, 1, local, remote, &[])
}

struct BoundUdpSocket {
    socket: Arc<UdpSocket>,
    local_addr: SocketAddr,
    socket_id: [u8; 16],
}

impl BoundUdpSocket {
    fn encode_client_path(&self, peer_addr: SocketAddr) -> Result<EncodedPath, mesh::MeshError> {
        encode_listener_client_path(&self.socket_id, self.local_addr, peer_addr)
    }

    async fn send_to_peer(&self, payload: &[u8], dst_remote: SocketAddr) -> io::Result<usize> {
        let target = match (self.local_addr, dst_remote) {
            (SocketAddr::V6(_), SocketAddr::V4(v4)) => {
                SocketAddr::V6(SocketAddrV6::new(v4.ip().to_ipv6_mapped(), v4.port(), 0, 0))
            }
            (_, dst) => dst,
        };
        self.socket.send_to(payload, target).await
    }
}

struct BoundTcpListener {
    listener: Option<TcpListener>,
    local_addr: SocketAddr,
    socket_id: [u8; 16],
}

impl BoundTcpListener {
    fn encode_client_path(&self, peer_addr: SocketAddr) -> Result<EncodedPath, mesh::MeshError> {
        encode_listener_client_path(&self.socket_id, self.local_addr, peer_addr)
    }
}

struct TcpClientHandle {
    conn_id: u64,
    tx: mpsc::Sender<Box<[u8]>>,
}

enum InboundEvent {
    UdpPacket {
        sock_idx: usize,
        peer_addr: SocketAddr,
        len: usize,
        buf: [u8; UDP_CAP + 1],
    },
    TcpConnected {
        tcp_idx: usize,
        peer_addr: SocketAddr,
        conn_id: u64,
        tx: mpsc::Sender<Box<[u8]>>,
    },
    TcpPacket {
        tcp_idx: usize,
        peer_addr: SocketAddr,
        len: usize,
        buf: [u8; UDP_CAP],
    },
    TcpDisconnected {
        tcp_idx: usize,
        peer_addr: SocketAddr,
        conn_id: u64,
    },
}

#[derive(Clone, Copy)]
enum ListenerRef {
    Udp(usize),
    Tcp(usize),
}

pub struct RelayServer {
    config: RelayConfig,
    sockets: Vec<BoundUdpSocket>,
    tcp_listeners: Vec<BoundTcpListener>,
    tcp_clients: HashMap<(usize, SocketAddr), TcpClientHandle>,
    state: RelayState,
    clock: Arc<MonotonicClock>,
    stats: Arc<AtomicRelayStats>,
}

fn generate_unique_socket_id(used: &[[u8; 16]]) -> Result<[u8; 16]> {
    let mut id = [0u8; 16];
    random_bytes(&mut id).context("failed to generate random socket_id")?;
    while id == [0u8; 16] || used.contains(&id) {
        random_bytes(&mut id).context("failed to regenerate socket_id")?;
    }
    Ok(id)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum TcpSourceBucket {
    Ipv4([u8; 4]),
    Ipv6Prefix64([u8; 8]),
}

impl TcpSourceBucket {
    fn from_socket_addr(addr: SocketAddr) -> Self {
        match canonicalize_socket_addr(addr).ip() {
            IpAddr::V4(v4) => Self::Ipv4(v4.octets()),
            IpAddr::V6(v6) => {
                let oct = v6.octets();
                let mut prefix = [0u8; 8];
                prefix.copy_from_slice(&oct[..8]);
                Self::Ipv6Prefix64(prefix)
            }
        }
    }
}

struct TcpPerIpLimiter {
    limit: u32,
    counts: Mutex<HashMap<TcpSourceBucket, u32>>,
}

struct TcpIpPermit {
    limiter: Arc<TcpPerIpLimiter>,
    bucket: TcpSourceBucket,
}

impl Drop for TcpIpPermit {
    fn drop(&mut self) {
        if let Ok(mut map) = self.limiter.counts.lock()
            && let Some(entry) = map.get_mut(&self.bucket)
        {
            if *entry <= 1 {
                map.remove(&self.bucket);
            } else {
                *entry -= 1;
            }
        }
    }
}

impl TcpPerIpLimiter {
    fn new(limit: u32) -> Arc<Self> {
        Arc::new(Self {
            limit: limit.max(1),
            counts: Mutex::new(HashMap::new()),
        })
    }

    fn try_acquire(self: &Arc<Self>, peer_addr: SocketAddr) -> Option<TcpIpPermit> {
        let bucket = TcpSourceBucket::from_socket_addr(peer_addr);
        let mut map = self.counts.lock().ok()?;
        let cur = map.get(&bucket).copied().unwrap_or(0);
        if cur >= self.limit {
            return None;
        }
        map.insert(bucket, cur + 1);
        drop(map);
        Some(TcpIpPermit {
            limiter: Arc::clone(self),
            bucket,
        })
    }
}

fn spawn_tcp_client_worker(
    tcp_idx: usize,
    stream: TcpStream,
    peer_addr: SocketAddr,
    conn_id: u64,
    ip_permit: TcpIpPermit,
    permit: tokio::sync::OwnedSemaphorePermit,
    ev_tx: mpsc::Sender<InboundEvent>,
) {
    use tokio::io::{AsyncWriteExt, BufReader, BufWriter};

    let peer_canon = canonicalize_socket_addr(peer_addr);
    let _ = stream.set_nodelay(true);
    let (raw_reader, raw_writer) = stream.into_split();
    let mut reader = BufReader::with_capacity(32 * 1024, raw_reader);
    let mut writer = BufWriter::with_capacity(32 * 1024, raw_writer);
    let (out_tx, mut out_rx) = mpsc::channel::<Box<[u8]>>(TCP_CLIENT_TX_QUEUE);

    tokio::spawn(async move {
        let _ip_permit = ip_permit;
        let _permit = permit;
        if ev_tx
            .send(InboundEvent::TcpConnected {
                tcp_idx,
                peer_addr: peer_canon,
                conn_id,
                tx: out_tx,
            })
            .await
            .is_err()
        {
            return;
        }

        let writer_task = tokio::spawn(async move {
            while let Some(first) = out_rx.recv().await {
                let batch_res = tokio::time::timeout(TCP_WRITE_TIMEOUT, async {
                    write_relay_tcp_frame(&mut writer, &first).await?;
                    // Coalesce any already-queued burst frames into a single kernel write
                    // while flushing immediately when only 1 interactive packet is pending.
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
        });

        let mut buf = [0u8; UDP_CAP];
        while let Ok(Ok(Some(len))) = tokio::time::timeout(
            RELAY_TCP_IDLE_TIMEOUT,
            read_relay_tcp_frame(&mut reader, &mut buf),
        )
        .await
        {
            if ev_tx
                .send(InboundEvent::TcpPacket {
                    tcp_idx,
                    peer_addr: peer_canon,
                    len,
                    buf,
                })
                .await
                .is_err()
            {
                break;
            }
        }

        writer_task.abort();
        let _ = ev_tx
            .send(InboundEvent::TcpDisconnected {
                tcp_idx,
                peer_addr: peer_canon,
                conn_id,
            })
            .await;
    });
}

impl RelayServer {
    pub async fn bind(config: RelayConfig) -> Result<Self> {
        config.validate()?;
        let clock = Arc::new(MonotonicClock::new());
        let now_ms = clock.now_ms();
        let mut state = RelayState::new(
            config.slots,
            config.per_ip,
            config.work_capacity,
            config.work_interval_ms,
            now_ms,
        )
        .context("failed to initialize mesh relay state")?;
        state
            .set_limits(config.rate_limits, now_ms)
            .context("failed to configure open-relay FORWARD rate limits")?;

        let mut used_ids: Vec<[u8; 16]> =
            Vec::with_capacity(config.listen_addrs.len() + config.tcp_listen_addrs.len());
        let mut sockets = Vec::with_capacity(config.listen_addrs.len());
        for addr in &config.listen_addrs {
            let sock = UdpSocket::bind(addr)
                .await
                .with_context(|| format!("failed to bind Tier-2 UDP relay socket on {addr}"))?;
            let local_addr = sock
                .local_addr()
                .context("failed to query bound UDP socket local address")?;
            let socket_id = generate_unique_socket_id(&used_ids)?;
            used_ids.push(socket_id);
            sockets.push(BoundUdpSocket {
                socket: Arc::new(sock),
                local_addr,
                socket_id,
            });
        }

        let mut tcp_listeners = Vec::with_capacity(config.tcp_listen_addrs.len());
        for addr in &config.tcp_listen_addrs {
            let listener = TcpListener::bind(addr)
                .await
                .with_context(|| format!("failed to bind Tier-3 TCP relay listener on {addr}"))?;
            let local_addr = listener
                .local_addr()
                .context("failed to query bound TCP listener local address")?;
            let socket_id = generate_unique_socket_id(&used_ids)?;
            used_ids.push(socket_id);
            tcp_listeners.push(BoundTcpListener {
                listener: Some(listener),
                local_addr,
                socket_id,
            });
        }

        Ok(Self {
            config,
            sockets,
            tcp_listeners,
            tcp_clients: HashMap::new(),
            state,
            clock,
            stats: Arc::new(AtomicRelayStats::default()),
        })
    }

    /// Bound Tier-2 UDP listener addresses.
    pub fn local_addrs(&self) -> Vec<SocketAddr> {
        self.sockets.iter().map(|s| s.local_addr).collect()
    }

    /// Bound Tier-3 TCP listener addresses.
    pub fn tcp_local_addrs(&self) -> Vec<SocketAddr> {
        self.tcp_listeners.iter().map(|l| l.local_addr).collect()
    }

    pub fn stats(&self) -> Arc<AtomicRelayStats> {
        Arc::clone(&self.stats)
    }

    pub fn clock(&self) -> Arc<MonotonicClock> {
        Arc::clone(&self.clock)
    }

    fn now_ms(&self) -> u64 {
        self.clock.now_ms()
    }

    fn resolve_listener_by_id(&self, socket_id: &[u8; 16]) -> Option<ListenerRef> {
        if let Some(i) = self.sockets.iter().position(|s| &s.socket_id == socket_id) {
            return Some(ListenerRef::Udp(i));
        }
        if let Some(i) = self
            .tcp_listeners
            .iter()
            .position(|l| &l.socket_id == socket_id)
        {
            return Some(ListenerRef::Tcp(i));
        }
        None
    }

    fn record_sent_stat(&self, kind: Option<RelayDatagramKind>) {
        match kind {
            Some(RelayDatagramKind::Challenge) => {
                self.stats.challenges_sent.fetch_add(1, Ordering::Relaxed);
            }
            Some(RelayDatagramKind::Peers) => {
                self.stats.peers_sent.fetch_add(1, Ordering::Relaxed);
            }
            Some(RelayDatagramKind::Forward) => {
                self.stats.forwards_sent.fetch_add(1, Ordering::Relaxed);
            }
            _ => {}
        }
    }

    async fn handle_datagram(
        &mut self,
        src_listener: ListenerRef,
        peer_addr: SocketAddr,
        datagram: &[u8],
        tx_buf: &mut [u8; UDP_CAP],
    ) {
        self.stats.packets_in.fetch_add(1, Ordering::Relaxed);
        if datagram.len() > UDP_CAP {
            self.stats.rejected.fetch_add(1, Ordering::Relaxed);
            return;
        }
        let client_path_res = match src_listener {
            ListenerRef::Udp(i) => self.sockets[i].encode_client_path(peer_addr),
            ListenerRef::Tcp(i) => self.tcp_listeners[i].encode_client_path(peer_addr),
        };
        let Ok(client_path) = client_path_res else {
            self.stats.rejected.fetch_add(1, Ordering::Relaxed);
            return;
        };
        let now = self.now_ms();
        let Ok((out_len, dst_path)) = self.state.receive(datagram, &client_path, tx_buf, now)
        else {
            self.stats.rejected.fetch_add(1, Ordering::Relaxed);
            return;
        };
        self.stats
            .active_circuits
            .store(self.state.active_circuits(now) as u64, Ordering::Relaxed);

        let Ok(decoded_dst) = dst_path.decode() else {
            self.stats.rejected.fetch_add(1, Ordering::Relaxed);
            return;
        };
        let target_listener = self
            .resolve_listener_by_id(&decoded_dst.socket_id)
            .unwrap_or(src_listener);
        let kind = RelayDatagramKind::classify(&tx_buf[..out_len]);

        match target_listener {
            ListenerRef::Udp(out_idx) => {
                match self.sockets[out_idx]
                    .send_to_peer(&tx_buf[..out_len], decoded_dst.remote)
                    .await
                {
                    Ok(_) => self.record_sent_stat(kind),
                    Err(err) => {
                        self.stats.send_errors.fetch_add(1, Ordering::Relaxed);
                        debug!(
                            "UDP send_to {} via {} failed: {err}",
                            decoded_dst.remote, self.sockets[out_idx].local_addr
                        );
                    }
                }
            }
            ListenerRef::Tcp(tcp_idx) => {
                let remote_canon = canonicalize_socket_addr(decoded_dst.remote);
                if let Some(client) = self.tcp_clients.get(&(tcp_idx, remote_canon)) {
                    let boxed: Box<[u8]> = tx_buf[..out_len].into();
                    match client.tx.try_send(boxed) {
                        Ok(()) => self.record_sent_stat(kind),
                        Err(_) => {
                            self.stats.send_errors.fetch_add(1, Ordering::Relaxed);
                            debug!("Tier-3 TCP relay tx queue full/closed for {remote_canon}");
                        }
                    }
                } else {
                    self.stats.send_errors.fetch_add(1, Ordering::Relaxed);
                    debug!("no live Tier-3 TCP session for {remote_canon} on listener {tcp_idx}");
                }
            }
        }
    }

    fn log_periodic_stats(&self) {
        let now = self.now_ms();
        let active = self.state.active_circuits(now) as u64;
        self.stats.active_circuits.store(active, Ordering::Relaxed);
        self.stats
            .active_tcp_conns
            .store(self.tcp_clients.len() as u64, Ordering::Relaxed);
        let snap = self.stats.snapshot();
        info!(
            "mesh-relay stats: active_circuits={}/{} tcp_conns={} packets_in={} challenges={} binds={} forwards={} rejected={} send_errors={}",
            snap.active_circuits,
            self.config.slots,
            snap.active_tcp_conns,
            snap.packets_in,
            snap.challenges_sent,
            snap.peers_sent,
            snap.forwards_sent,
            snap.rejected,
            snap.send_errors,
        );
    }

    pub async fn run(mut self, shutdown: impl Future<Output = ()>) -> Result<RelayStatsSnapshot> {
        for s in &self.sockets {
            info!(
                "mesh-relay listening on UDP {} (Tier 2, slots={}, per_ip={}, work_cap={}, work_interval_ms={})",
                s.local_addr,
                self.config.slots,
                self.config.per_ip,
                self.config.work_capacity,
                self.config.work_interval_ms,
            );
        }
        for l in &self.tcp_listeners {
            info!(
                "mesh-relay listening on TCP {} (Tier 3 fallback, max_conns={MAX_TCP_RELAY_CONNECTIONS})",
                l.local_addr,
            );
        }

        tokio::pin!(shutdown);
        let mut tx_buf = [0u8; UDP_CAP];
        let stats_enabled = !self.config.stats_interval.is_zero();
        let mut stats_ticker = tokio::time::interval(if stats_enabled {
            self.config.stats_interval
        } else {
            Duration::from_secs(3600)
        });
        stats_ticker.tick().await;

        // Fast path: single UDP listener and zero TCP listeners (zero channel hop).
        if self.sockets.len() == 1 && self.tcp_listeners.is_empty() {
            let sock = Arc::clone(&self.sockets[0].socket);
            let mut rx_buf = [0u8; UDP_CAP + 1];
            loop {
                tokio::select! {
                    biased;
                    _ = &mut shutdown => {
                        break;
                    }
                    res = sock.recv_from(&mut rx_buf) => {
                        match res {
                            Ok((len, peer_addr)) => {
                                self.handle_datagram(
                                    ListenerRef::Udp(0),
                                    peer_addr,
                                    &rx_buf[..len],
                                    &mut tx_buf,
                                ).await;
                            }
                            Err(err) => {
                                warn!("UDP recv_from error: {err}");
                            }
                        }
                    }
                    _ = stats_ticker.tick(), if stats_enabled => {
                        self.log_periodic_stats();
                    }
                }
            }
        } else {
            let (ev_tx, mut ev_rx) = mpsc::channel::<InboundEvent>(2048);
            let mut tasks = Vec::new();

            // Spawn Tier-2 UDP reader tasks.
            for (idx, bound) in self.sockets.iter().enumerate() {
                let sock = Arc::clone(&bound.socket);
                let sender = ev_tx.clone();
                tasks.push(tokio::spawn(async move {
                    let mut buf = [0u8; UDP_CAP + 1];
                    loop {
                        match sock.recv_from(&mut buf).await {
                            Ok((len, peer_addr)) => {
                                let ev = InboundEvent::UdpPacket {
                                    sock_idx: idx,
                                    peer_addr,
                                    len,
                                    buf,
                                };
                                if sender.send(ev).await.is_err() {
                                    break;
                                }
                            }
                            Err(err) => {
                                warn!("UDP recv_from error on socket {idx}: {err}");
                            }
                        }
                    }
                }));
            }

            // Spawn Tier-3 TCP accept loops (capped per IPv4 /32 & IPv6 /64 BEFORE global semaphore).
            let tcp_sem = Arc::new(Semaphore::new(MAX_TCP_RELAY_CONNECTIONS));
            let tcp_ip_limiter = TcpPerIpLimiter::new(self.config.per_ip);
            let next_conn_id = Arc::new(AtomicU64::new(1));
            for (tcp_idx, bound_tcp) in self.tcp_listeners.iter_mut().enumerate() {
                if let Some(listener) = bound_tcp.listener.take() {
                    let sender = ev_tx.clone();
                    let sem = Arc::clone(&tcp_sem);
                    let ip_lim = Arc::clone(&tcp_ip_limiter);
                    let id_gen = Arc::clone(&next_conn_id);
                    let stats_ref = Arc::clone(&self.stats);
                    tasks.push(tokio::spawn(async move {
                        loop {
                            match listener.accept().await {
                                Ok((stream, peer_addr)) => {
                                    let Some(ip_permit) = ip_lim.try_acquire(peer_addr) else {
                                        stats_ref.rejected.fetch_add(1, Ordering::Relaxed);
                                        debug!(
                                            "dropping Tier-3 TCP client {peer_addr}: per-IP/prefix cap reached"
                                        );
                                        continue;
                                    };
                                    match Arc::clone(&sem).try_acquire_owned() {
                                        Ok(permit) => {
                                            let conn_id = id_gen.fetch_add(1, Ordering::Relaxed);
                                            spawn_tcp_client_worker(
                                                tcp_idx,
                                                stream,
                                                peer_addr,
                                                conn_id,
                                                ip_permit,
                                                permit,
                                                sender.clone(),
                                            );
                                        }
                                        Err(_) => {
                                            stats_ref.rejected.fetch_add(1, Ordering::Relaxed);
                                            debug!(
                                                "dropping Tier-3 TCP client {peer_addr}: max connections reached"
                                            );
                                        }
                                    }
                                }
                                Err(err) => {
                                    warn!("TCP accept error on listener {tcp_idx}: {err}");
                                }
                            }
                        }
                    }));
                }
            }
            drop(ev_tx);

            loop {
                tokio::select! {
                    biased;
                    _ = &mut shutdown => {
                        break;
                    }
                    maybe_ev = ev_rx.recv() => {
                        match maybe_ev {
                            Some(InboundEvent::UdpPacket { sock_idx, peer_addr, len, buf }) => {
                                self.handle_datagram(
                                    ListenerRef::Udp(sock_idx),
                                    peer_addr,
                                    &buf[..len],
                                    &mut tx_buf,
                                ).await;
                            }
                            Some(InboundEvent::TcpConnected { tcp_idx, peer_addr, conn_id, tx }) => {
                                self.tcp_clients.insert(
                                    (tcp_idx, peer_addr),
                                    TcpClientHandle { conn_id, tx },
                                );
                                self.stats
                                    .active_tcp_conns
                                    .store(self.tcp_clients.len() as u64, Ordering::Relaxed);
                            }
                            Some(InboundEvent::TcpPacket { tcp_idx, peer_addr, len, buf }) => {
                                self.handle_datagram(
                                    ListenerRef::Tcp(tcp_idx),
                                    peer_addr,
                                    &buf[..len],
                                    &mut tx_buf,
                                ).await;
                            }
                            Some(InboundEvent::TcpDisconnected { tcp_idx, peer_addr, conn_id }) => {
                                if let Some(existing) = self.tcp_clients.get(&(tcp_idx, peer_addr))
                                    && existing.conn_id == conn_id
                                {
                                    self.tcp_clients.remove(&(tcp_idx, peer_addr));
                                    self.stats
                                        .active_tcp_conns
                                        .store(self.tcp_clients.len() as u64, Ordering::Relaxed);
                                }
                            }
                            None => break,
                        }
                    }
                    _ = stats_ticker.tick(), if stats_enabled => {
                        self.log_periodic_stats();
                    }
                }
            }
            for task in tasks {
                task.abort();
            }
        }

        self.log_periodic_stats();
        info!("mesh-relay shutting down cleanly");
        Ok(self.stats.snapshot())
    }
}
