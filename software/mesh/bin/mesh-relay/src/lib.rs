use std::future::Future;
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, SocketAddrV6};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use log::{debug, info, warn};
use mesh::{
    EncodedPath, RELAY_MAX_SLOTS, RelayDatagramKind, RelayState, UDP_CAP, canonicalize_socket_addr,
    random_bytes,
};
use tokio::net::UdpSocket;
use tokio::sync::mpsc;

#[derive(Debug, Clone)]
pub struct RelayConfig {
    pub listen_addrs: Vec<SocketAddr>,
    pub slots: u32,
    pub per_ip: u32,
    pub work_capacity: u32,
    pub work_interval_ms: u64,
    pub stats_interval: Duration,
}

impl Default for RelayConfig {
    fn default() -> Self {
        Self {
            listen_addrs: vec![SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 47620)],
            slots: 4096,
            per_ip: 8,
            work_capacity: 256,
            work_interval_ms: 5,
            stats_interval: Duration::from_secs(60),
        }
    }
}

impl RelayConfig {
    pub fn validate(&self) -> Result<()> {
        if self.listen_addrs.is_empty() {
            bail!("at least one --listen address is required");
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
        }
    }
}

struct BoundSocket {
    socket: Arc<UdpSocket>,
    local_addr: SocketAddr,
    socket_id: [u8; 16],
}

impl BoundSocket {
    fn encode_client_path(&self, peer_addr: SocketAddr) -> Result<EncodedPath, mesh::MeshError> {
        let remote = canonicalize_socket_addr(peer_addr);
        // On a dual-stack wildcard IPv6 socket (`[::]:port`), an IPv4 peer arrives as
        // `[::ffff:a.b.c.d]:p` and canonicalizes to IPv4, so match local family to IPv4.
        let local = match (self.local_addr, remote) {
            (SocketAddr::V6(v6), SocketAddr::V4(_)) if v6.ip().is_unspecified() => {
                SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), v6.port())
            }
            (loc, _) => canonicalize_socket_addr(loc),
        };
        EncodedPath::from_sockets(&self.socket_id, 1, local, remote, &[])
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

pub struct RelayServer {
    config: RelayConfig,
    sockets: Vec<BoundSocket>,
    state: RelayState,
    epoch: Instant,
    stats: Arc<AtomicRelayStats>,
}

struct InboundPacket {
    sock_idx: usize,
    peer_addr: SocketAddr,
    len: usize,
    buf: [u8; UDP_CAP + 1],
}

impl RelayServer {
    pub async fn bind(config: RelayConfig) -> Result<Self> {
        config.validate()?;
        let epoch = Instant::now();
        let state = RelayState::new(
            config.slots,
            config.per_ip,
            config.work_capacity,
            config.work_interval_ms,
            1,
        )
        .context("failed to initialize mesh relay state")?;

        let mut sockets = Vec::with_capacity(config.listen_addrs.len());
        for addr in &config.listen_addrs {
            let sock = UdpSocket::bind(addr)
                .await
                .with_context(|| format!("failed to bind UDP relay socket on {addr}"))?;
            let local_addr = sock
                .local_addr()
                .context("failed to query bound UDP socket local address")?;
            let mut socket_id = [0u8; 16];
            random_bytes(&mut socket_id).context("failed to generate random socket_id")?;
            // Ensure unique socket_id across bound listeners.
            while sockets
                .iter()
                .any(|s: &BoundSocket| s.socket_id == socket_id)
            {
                random_bytes(&mut socket_id).context("failed to regenerate socket_id")?;
            }
            sockets.push(BoundSocket {
                socket: Arc::new(sock),
                local_addr,
                socket_id,
            });
        }

        Ok(Self {
            config,
            sockets,
            state,
            epoch,
            stats: Arc::new(AtomicRelayStats::default()),
        })
    }

    pub fn local_addrs(&self) -> Vec<SocketAddr> {
        self.sockets.iter().map(|s| s.local_addr).collect()
    }

    pub fn stats(&self) -> Arc<AtomicRelayStats> {
        Arc::clone(&self.stats)
    }

    fn now_ms(&self) -> u64 {
        let elapsed = u64::try_from(self.epoch.elapsed().as_millis()).unwrap_or(u64::MAX - 1);
        elapsed.saturating_add(1)
    }

    async fn handle_datagram(
        &mut self,
        sock_idx: usize,
        peer_addr: SocketAddr,
        datagram: &[u8],
        tx_buf: &mut [u8; UDP_CAP],
    ) {
        self.stats.packets_in.fetch_add(1, Ordering::Relaxed);
        if datagram.len() > UDP_CAP {
            self.stats.rejected.fetch_add(1, Ordering::Relaxed);
            return;
        }
        let Ok(client_path) = self.sockets[sock_idx].encode_client_path(peer_addr) else {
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
        let out_sock_idx = self
            .sockets
            .iter()
            .position(|s| s.socket_id == decoded_dst.socket_id)
            .unwrap_or(sock_idx);

        let kind = RelayDatagramKind::classify(&tx_buf[..out_len]);
        match self.sockets[out_sock_idx]
            .send_to_peer(&tx_buf[..out_len], decoded_dst.remote)
            .await
        {
            Ok(_) => match kind {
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
            },
            Err(err) => {
                self.stats.send_errors.fetch_add(1, Ordering::Relaxed);
                debug!(
                    "UDP send_to {} via {} failed: {err}",
                    decoded_dst.remote, self.sockets[out_sock_idx].local_addr
                );
            }
        }
    }

    fn log_periodic_stats(&self) {
        let now = self.now_ms();
        let active = self.state.active_circuits(now) as u64;
        self.stats.active_circuits.store(active, Ordering::Relaxed);
        let snap = self.stats.snapshot();
        info!(
            "mesh-relay stats: active_circuits={}/{} packets_in={} challenges={} binds={} forwards={} rejected={} send_errors={}",
            snap.active_circuits,
            self.config.slots,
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
                "mesh-relay listening on {} (slots={}, per_ip={}, work_cap={}, work_interval_ms={})",
                s.local_addr,
                self.config.slots,
                self.config.per_ip,
                self.config.work_capacity,
                self.config.work_interval_ms,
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
        // Skip the immediate initial tick.
        stats_ticker.tick().await;

        if self.sockets.len() == 1 {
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
                                self.handle_datagram(0, peer_addr, &rx_buf[..len], &mut tx_buf).await;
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
            let (tx, mut rx) = mpsc::channel::<InboundPacket>(1024);
            let mut tasks = Vec::with_capacity(self.sockets.len());
            for (idx, bound) in self.sockets.iter().enumerate() {
                let sock = Arc::clone(&bound.socket);
                let sender = tx.clone();
                tasks.push(tokio::spawn(async move {
                    let mut buf = [0u8; UDP_CAP + 1];
                    loop {
                        match sock.recv_from(&mut buf).await {
                            Ok((len, peer_addr)) => {
                                let pkt = InboundPacket {
                                    sock_idx: idx,
                                    peer_addr,
                                    len,
                                    buf,
                                };
                                if sender.send(pkt).await.is_err() {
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
            drop(tx);

            loop {
                tokio::select! {
                    biased;
                    _ = &mut shutdown => {
                        break;
                    }
                    maybe_pkt = rx.recv() => {
                        match maybe_pkt {
                            Some(pkt) => {
                                self.handle_datagram(
                                    pkt.sock_idx,
                                    pkt.peer_addr,
                                    &pkt.buf[..pkt.len],
                                    &mut tx_buf,
                                ).await;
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
