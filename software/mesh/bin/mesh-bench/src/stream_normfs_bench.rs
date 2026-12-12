use std::future::Future;
use std::io;
use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Result, ensure};
use bytes::Bytes;
use mesh::PublicKey;
use mesh::service::{MeshService, MeshServiceConfig, PeerConfig};
use mesh::store::DurableStore;
use mesh::stream::{MeshStreamMux, PORT_NORMFS};
use mesh_relay::{RelayConfig, RelayServer};
use normfs::proto::{ClientRequest, EncodeError, Offset, Request, Response, ServerResponse};
use normfs::server::{CommandProcessor, ResponseSender};
use normfs::{NormFS, NormFsSettings, QueueSettings};
use tempfile::TempDir;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot};

#[derive(Debug, Clone)]
pub struct StreamMuxRow {
    pub profile: &'static str,
    pub streams: usize,
    pub open_us: f64,
    pub rtt_p50_us: f64,
    pub rtt_p95_us: f64,
    pub rtt_p99_us: f64,
    pub mib_per_sec: f64,
    pub mbps: f64,
}

#[derive(Debug, Clone)]
pub struct NormFsBenchRow {
    pub transport: &'static str,
    pub ping_p50_us: f64,
    pub ping_p95_us: f64,
    pub ping_p99_us: f64,
    pub small_write_ops_s: f64,
    pub frame_write_mib_s: f64,
    pub frame_read_mib_s: f64,
}

fn percentile_us(sorted_ns: &[u128], p: f64) -> f64 {
    if sorted_ns.is_empty() {
        return 0.0;
    }
    let idx = (((sorted_ns.len() - 1) as f64) * p).round() as usize;
    (sorted_ns[idx.min(sorted_ns.len() - 1)] as f64) / 1_000.0
}

#[derive(Clone, Copy)]
enum TransportMode {
    DirectUdp,
    UdpRelay,
    TcpRelay,
}

struct ConnectedMuxPair {
    _dir_a: TempDir,
    _dir_b: TempDir,
    handle_a: mesh::service::MeshHandle,
    mux_a: MeshStreamMux,
    join_a: tokio::task::JoinHandle<()>,
    handle_b: mesh::service::MeshHandle,
    mux_b: MeshStreamMux,
    join_b: tokio::task::JoinHandle<()>,
    id_b: mesh::NodeId,
    relay_stop: Option<oneshot::Sender<()>>,
    relay_join: Option<tokio::task::JoinHandle<Result<mesh_relay::RelayStatsSnapshot>>>,
}

impl ConnectedMuxPair {
    async fn shutdown(self) {
        self.mux_a.shutdown().await;
        self.mux_b.shutdown().await;
        self.handle_a.shutdown().await;
        self.handle_b.shutdown().await;
        let _ = self.join_a.await;
        let _ = self.join_b.await;
        if let Some(stop) = self.relay_stop {
            let _ = stop.send(());
        }
        if let Some(rj) = self.relay_join {
            let _ = rj.await;
        }
    }
}

fn make_ordered_dirs() -> Result<(TempDir, PublicKey, TempDir, PublicKey)> {
    let d1 = TempDir::new()?;
    let d2 = TempDir::new()?;
    let pk1 = DurableStore::open(d1.path())?
        .load_or_generate_identity()?
        .1;
    let pk2 = DurableStore::open(d2.path())?
        .load_or_generate_identity()?
        .1;
    if pk1.node_id().as_bytes() < pk2.node_id().as_bytes() {
        Ok((d1, pk1, d2, pk2))
    } else {
        Ok((d2, pk2, d1, pk1))
    }
}

async fn setup_mux_pair(mode: TransportMode) -> Result<ConnectedMuxPair> {
    let (dir_a, pk_a, dir_b, pk_b) = make_ordered_dirs()?;
    let mut relay_stop = None;
    let mut relay_join = None;
    let mut udp_relay_addr = None;
    let mut tcp_relay_addr = None;

    match mode {
        TransportMode::DirectUdp => {}
        TransportMode::UdpRelay => {
            let rcfg = RelayConfig {
                listen_addrs: vec!["127.0.0.1:0".parse()?],
                tcp_listen_addrs: Vec::new(),
                ..RelayConfig::default()
            };
            let server = RelayServer::bind(rcfg).await?;
            udp_relay_addr = Some(server.local_addrs()[0]);
            let (tx, rx) = oneshot::channel();
            relay_stop = Some(tx);
            relay_join = Some(tokio::spawn(async move {
                server
                    .run(async move {
                        let _ = rx.await;
                    })
                    .await
            }));
        }
        TransportMode::TcpRelay => {
            let rcfg = RelayConfig {
                listen_addrs: Vec::new(),
                tcp_listen_addrs: vec!["127.0.0.1:0".parse()?],
                ..RelayConfig::default()
            };
            let server = RelayServer::bind(rcfg).await?;
            tcp_relay_addr = Some(server.tcp_local_addrs()[0]);
            let (tx, rx) = oneshot::channel();
            relay_stop = Some(tx);
            relay_join = Some(tokio::spawn(async move {
                server
                    .run(async move {
                        let _ = rx.await;
                    })
                    .await
            }));
        }
    }

    let mut cfg_b = MeshServiceConfig::new(dir_b.path(), "127.0.0.1:0".parse()?);
    cfg_b.auto_upgrade_direct = false;
    cfg_b.tick_interval = Duration::from_millis(10);
    cfg_b.discovery_fast_interval = Duration::from_millis(80);
    if let Some(r) = udp_relay_addr {
        cfg_b.relays = vec![r];
    }
    if let Some(tr) = tcp_relay_addr {
        cfg_b.tcp_relays = vec![tr];
    }
    cfg_b.peers = vec![PeerConfig {
        public_key: pk_a,
        direct_addr: None,
        name: Some("bench-a".into()),
    }];
    let (handle_b, ev_b, join_b) = MeshService::start(cfg_b).await?;
    let addr_b: SocketAddr = handle_b.local_addr();
    let id_b = handle_b.local_node_id();
    let (mux_b, mut pass_b) = MeshStreamMux::new(handle_b.clone(), ev_b);
    tokio::spawn(async move { while pass_b.recv().await.is_some() {} });

    let mut cfg_a = MeshServiceConfig::new(dir_a.path(), "127.0.0.1:0".parse()?);
    cfg_a.auto_upgrade_direct = false;
    cfg_a.tick_interval = Duration::from_millis(10);
    cfg_a.discovery_fast_interval = Duration::from_millis(80);
    if let Some(r) = udp_relay_addr {
        cfg_a.relays = vec![r];
    }
    if let Some(tr) = tcp_relay_addr {
        cfg_a.tcp_relays = vec![tr];
    }
    cfg_a.peers = vec![PeerConfig {
        public_key: pk_b,
        direct_addr: matches!(mode, TransportMode::DirectUdp).then_some(addr_b),
        name: Some("bench-b".into()),
    }];
    let (handle_a, ev_a, join_a) = MeshService::start(cfg_a).await?;
    let (mux_a, mut pass_a) = MeshStreamMux::new(handle_a.clone(), ev_a);
    tokio::spawn(async move { while pass_a.recv().await.is_some() {} });

    mux_a
        .wait_peer_connected(id_b, Duration::from_secs(10))
        .await
        .map_err(|e| anyhow::anyhow!("mux pair connect failed: {e}"))?;

    Ok(ConnectedMuxPair {
        _dir_a: dir_a,
        _dir_b: dir_b,
        handle_a,
        mux_a,
        join_a,
        handle_b,
        mux_b,
        join_b,
        id_b,
        relay_stop,
        relay_join,
    })
}

async fn bench_one_mux_profile(
    profile: &'static str,
    mode: TransportMode,
    streams: usize,
    rtt_iters: usize,
    total_bytes: usize,
) -> Result<StreamMuxRow> {
    const ECHO_PORT: u16 = 10;
    const SINK_PORT: u16 = 11;

    let pair = setup_mux_pair(mode).await?;

    let mut echo_listener = pair
        .mux_b
        .listen(ECHO_PORT)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    let echo_srv = tokio::spawn(async move {
        while let Some((_pid, mut st)) = echo_listener.accept().await {
            tokio::spawn(async move {
                let mut buf = [0u8; 4096];
                while let Ok(n) = st.read(&mut buf).await {
                    if n == 0 || st.write_all(&buf[..n]).await.is_err() {
                        break;
                    }
                    let _ = st.flush().await;
                }
                let _ = st.shutdown().await;
            });
        }
    });

    let mut sink_listener = pair
        .mux_b
        .listen(SINK_PORT)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    let sink_srv = tokio::spawn(async move {
        while let Some((_pid, mut st)) = sink_listener.accept().await {
            tokio::spawn(async move {
                let mut buf = vec![0u8; 64 * 1024];
                let mut got = 0u64;
                loop {
                    match st.read(&mut buf).await {
                        Ok(0) => break,
                        Ok(n) => got += n as u64,
                        Err(_) => break,
                    }
                }
                let _ = st.write_all(&got.to_le_bytes()).await;
                let _ = st.flush().await;
                let _ = st.shutdown().await;
            });
        }
    });

    // Measure stream SYN -> SYN_ACK open latency + 64-byte echo RTT
    let open_t0 = Instant::now();
    let mut echo_stream = pair
        .mux_a
        .connect(pair.id_b, ECHO_PORT)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    let open_us = open_t0.elapsed().as_secs_f64() * 1e6;

    let ping_msg = [0x5au8; 64];
    let mut pong_buf = [0u8; 64];
    echo_stream.write_all(&ping_msg).await?;
    echo_stream.flush().await?;
    echo_stream.read_exact(&mut pong_buf).await?;

    let mut rtts = Vec::with_capacity(rtt_iters);
    for _ in 0..rtt_iters {
        let t0 = Instant::now();
        echo_stream.write_all(&ping_msg).await?;
        echo_stream.flush().await?;
        echo_stream.read_exact(&mut pong_buf).await?;
        rtts.push(t0.elapsed().as_nanos());
    }
    let _ = echo_stream.shutdown().await;
    rtts.sort_unstable();

    // Measure bulk reliable throughput across `streams` concurrent multiplexed streams
    let per_stream_bytes = (total_bytes / streams.max(1)).max(32 * 1024);
    let actual_total_bytes = per_stream_bytes * streams;
    let chunk = Arc::new(vec![0xa5u8; 32 * 1024]);

    let bulk_t0 = Instant::now();
    let mut workers = Vec::with_capacity(streams);
    for _ in 0..streams {
        let mux_c = pair.mux_a.clone();
        let target = pair.id_b;
        let chunk_c = Arc::clone(&chunk);
        workers.push(tokio::spawn(async move {
            let mut st = mux_c
                .connect(target, SINK_PORT)
                .await
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            let mut rem = per_stream_bytes;
            while rem > 0 {
                let n = rem.min(chunk_c.len());
                st.write_all(&chunk_c[..n]).await?;
                rem -= n;
            }
            st.shutdown().await?;
            let mut ack = [0u8; 8];
            st.read_exact(&mut ack).await?;
            let echoed = u64::from_le_bytes(ack) as usize;
            ensure!(echoed == per_stream_bytes);
            Ok::<_, anyhow::Error>(())
        }));
    }
    for w in workers {
        w.await??;
    }
    let bulk_secs = bulk_t0.elapsed().as_secs_f64();

    echo_srv.abort();
    sink_srv.abort();
    pair.shutdown().await;

    Ok(StreamMuxRow {
        profile,
        streams,
        open_us,
        rtt_p50_us: percentile_us(&rtts, 0.50),
        rtt_p95_us: percentile_us(&rtts, 0.95),
        rtt_p99_us: percentile_us(&rtts, 0.99),
        mib_per_sec: (actual_total_bytes as f64) / (1024.0 * 1024.0) / bulk_secs,
        mbps: (actual_total_bytes as f64) * 8.0 / 1_000_000.0 / bulk_secs,
    })
}

pub async fn bench_stream_mux(quick: bool) -> Result<Vec<StreamMuxRow>> {
    let (rtt_iters, direct_bytes, relay_bytes) = if quick {
        (30, 512 * 1024, 256 * 1024)
    } else {
        (400, 16 * 1024 * 1024, 8 * 1024 * 1024)
    };
    Ok(vec![
        bench_one_mux_profile(
            "MeshStreamMux Direct UDP (single stream)",
            TransportMode::DirectUdp,
            1,
            rtt_iters,
            direct_bytes,
        )
        .await?,
        bench_one_mux_profile(
            "MeshStreamMux Direct UDP (8 multiplexed streams)",
            TransportMode::DirectUdp,
            8,
            rtt_iters,
            direct_bytes,
        )
        .await?,
        bench_one_mux_profile(
            "MeshStreamMux via Live mesh-relay (Tier-2 UDP)",
            TransportMode::UdpRelay,
            1,
            rtt_iters,
            relay_bytes,
        )
        .await?,
        bench_one_mux_profile(
            "MeshStreamMux via Live mesh-relay (Tier-3 TCP)",
            TransportMode::TcpRelay,
            1,
            rtt_iters,
            relay_bytes,
        )
        .await?,
    ])
}

// -------------------- Station NormFS Server Benchmarks

type EncodedNormFs = std::result::Result<Vec<u8>, EncodeError>;

struct BenchResponseSender {
    client_id: String,
    tx: mpsc::Sender<EncodedNormFs>,
}

impl ResponseSender for BenchResponseSender {
    fn send_response<'a>(
        &'a self,
        response: Response<'a>,
    ) -> Pin<Box<dyn Future<Output = bool> + Send + 'a>> {
        let enc = response.encode();
        Box::pin(async move {
            let ok = enc.is_ok();
            self.tx.send(enc).await.is_ok() && ok
        })
    }

    fn client_id(&self) -> String {
        self.client_id.clone()
    }
}

async fn read_normfs_len<R: AsyncRead + Unpin>(rx: &mut R) -> io::Result<Option<usize>> {
    let mut hdr = [0u8; 8];
    let n0 = rx.read(&mut hdr[..1]).await?;
    if n0 == 0 {
        return Ok(None);
    }
    rx.read_exact(&mut hdr[1..]).await?;
    Ok(Some(u64::from_le_bytes(hdr) as usize))
}

async fn serve_normfs_io<S>(stream: S, normfs: Arc<NormFS>)
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let (mut rx, mut tx) = tokio::io::split(stream);
    let (resp_tx, mut resp_rx) = mpsc::channel::<EncodedNormFs>(16);
    let processor = CommandProcessor::new(normfs);
    let sender = Arc::new(BenchResponseSender {
        client_id: "bench".into(),
        tx: resp_tx,
    });
    let reader = tokio::spawn(async move {
        while let Ok(Some(len)) = read_normfs_len(&mut rx).await {
            let mut payload = vec![0u8; len];
            if rx.read_exact(&mut payload).await.is_err() {
                break;
            }
            let Ok(req) = ClientRequest::decode(Bytes::from(payload)) else {
                break;
            };
            processor.handle_request(req, sender.clone()).await;
        }
    });

    while let Some(Ok(encoded)) = resp_rx.recv().await {
        let hdr = (encoded.len() as u64).to_le_bytes();
        if tx.write_all(&hdr).await.is_err() || tx.write_all(&encoded).await.is_err() {
            break;
        }
        if resp_rx.is_empty() && tx.flush().await.is_err() {
            break;
        }
    }
    reader.abort();
    let _ = tx.shutdown().await;
}

async fn send_normfs_req<W: AsyncWrite + Unpin>(w: &mut W, req: Request<'_>) -> Result<()> {
    let encoded = req.encode()?;
    w.write_all(&(encoded.len() as u64).to_le_bytes()).await?;
    w.write_all(&encoded).await?;
    w.flush().await?;
    Ok(())
}

async fn recv_normfs_resp<R: AsyncRead + Unpin>(r: &mut R) -> Result<ServerResponse> {
    let len = read_normfs_len(r)
        .await?
        .ok_or_else(|| anyhow::anyhow!("unexpected NormFS EOF"))?;
    let mut buf = vec![0u8; len];
    r.read_exact(&mut buf).await?;
    Ok(ServerResponse::decode(Bytes::from(buf))?)
}

async fn run_normfs_workload<S>(
    transport: &'static str,
    mut stream: S,
    queue_name: &str,
    ping_iters: usize,
    small_writes: usize,
    large_frames: usize,
) -> Result<NormFsBenchRow>
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    const LARGE_FRAME_BYTES: usize = 64 * 1024;

    send_normfs_req(&mut stream, Request::Setup { version: 1 }).await?;
    let setup = recv_normfs_resp(&mut stream).await?;
    ensure!(setup.setup().is_some());

    // 1. Ping RTT
    let mut ping_rtts = Vec::with_capacity(ping_iters);
    for seq in 0..ping_iters {
        let t0 = Instant::now();
        send_normfs_req(
            &mut stream,
            Request::Ping {
                sequence: seq as u64,
                client_timestamp_ns: 1_000,
            },
        )
        .await?;
        let resp = recv_normfs_resp(&mut stream).await?;
        ensure!(resp.ping().unwrap().request.unwrap().sequence == seq as u64);
        ping_rtts.push(t0.elapsed().as_nanos());
    }
    ping_rtts.sort_unstable();

    // 2. 128 B teleop command writes (`StationCommandsPack`-sized)
    let teleop_pkt = [Bytes::from(vec![0x33u8; 128])];
    let tw0 = Instant::now();
    for i in 0..small_writes {
        send_normfs_req(
            &mut stream,
            Request::Write {
                write_id: (i + 1) as u64,
                queue_id: queue_name,
                packets: &teleop_pkt,
            },
        )
        .await?;
        let resp = recv_normfs_resp(&mut stream).await?;
        ensure!(resp.write().unwrap().write_id() == (i + 1) as u64);
    }
    let small_write_ops_s = (small_writes as f64) / tw0.elapsed().as_secs_f64();

    // 3. 64 KiB camera frame writes (batched 4 frames per WriteRequest, matching video pipelines)
    let frame_bytes = Bytes::from(vec![0x7fu8; LARGE_FRAME_BYTES]);
    let batch_size = 4usize;
    let batches = (large_frames / batch_size).max(1);
    let actual_frames = batches * batch_size;
    let batch_pkts = vec![frame_bytes; batch_size];
    let total_frame_bytes = (actual_frames * LARGE_FRAME_BYTES) as f64;

    let fw0 = Instant::now();
    for b in 0..batches {
        let wid = 10_000 + (b as u64);
        send_normfs_req(
            &mut stream,
            Request::Write {
                write_id: wid,
                queue_id: queue_name,
                packets: &batch_pkts,
            },
        )
        .await?;
        let resp = recv_normfs_resp(&mut stream).await?;
        ensure!(resp.write().unwrap().write_id() == wid);
    }
    let frame_write_mib_s = total_frame_bytes / (1024.0 * 1024.0) / fw0.elapsed().as_secs_f64();

    // 4. Streaming Read back of the `actual_frames` 64 KiB camera frames
    let start_idx = (small_writes as u64).to_le_bytes();
    let start_trimmed_len = (8 - start_idx.iter().rev().take_while(|&&b| b == 0).count()).max(1);
    let fr0 = Instant::now();
    send_normfs_req(
        &mut stream,
        Request::Read {
            read_id: 50_000,
            queue_id: queue_name,
            offset: Some(Offset {
                id: Some(&start_idx[..start_trimmed_len]),
                r#type: 0, // OT_ABSOLUTE
            }),
            limit: actual_frames as u64,
            step: 1,
            accept_encodings: &[0],
        },
    )
    .await?;

    let mut read_bytes = 0usize;
    let mut read_entries = 0usize;
    while read_entries < actual_frames {
        let resp = recv_normfs_resp(&mut stream).await?;
        let rd = resp
            .read()
            .ok_or_else(|| anyhow::anyhow!("expected ReadResponse"))?;
        let d = rd.data();
        if !d.is_empty() {
            read_bytes += d.len();
            read_entries += 1;
        }
    }
    let frame_read_mib_s = (read_bytes as f64) / (1024.0 * 1024.0) / fr0.elapsed().as_secs_f64();
    let _ = stream.shutdown().await;

    Ok(NormFsBenchRow {
        transport,
        ping_p50_us: percentile_us(&ping_rtts, 0.50),
        ping_p95_us: percentile_us(&ping_rtts, 0.95),
        ping_p99_us: percentile_us(&ping_rtts, 0.99),
        small_write_ops_s,
        frame_write_mib_s,
        frame_read_mib_s,
    })
}

async fn make_bench_normfs() -> Result<(TempDir, Arc<NormFS>, String)> {
    let dir = TempDir::new()?;
    let normfs = Arc::new(
        NormFS::new(
            dir.path().to_path_buf(),
            NormFsSettings {
                queue_settings: QueueSettings::all_active(),
                ..Default::default()
            },
        )
        .await?,
    );
    let q = normfs.resolve("bench_frames");
    normfs.ensure_queue_exists_for_write(&q).await?;
    Ok((dir, normfs, q.as_str().to_owned()))
}

pub async fn bench_normfs_transports(quick: bool) -> Result<Vec<NormFsBenchRow>> {
    let (ping_iters, small_writes, large_frames) = if quick {
        (25, 40, 16)
    } else {
        (300, 400, 128) // 128 * 64 KiB = 8 MiB write + 8 MiB read per transport
    };

    let mut rows = Vec::with_capacity(4);

    // 1. Native Local TCP NormFS baseline
    {
        let (_dir, normfs, q_name) = make_bench_normfs().await?;
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let nf_srv = normfs.clone();
        let srv_task = tokio::spawn(async move {
            if let Ok((sock, _)) = listener.accept().await {
                let _ = sock.set_nodelay(true);
                serve_normfs_io(sock, nf_srv).await;
            }
        });
        let client = TcpStream::connect(addr).await?;
        client.set_nodelay(true)?;
        let row = run_normfs_workload(
            "Native Local TCP NormFS (127.0.0.1, unencrypted)",
            client,
            &q_name,
            ping_iters,
            small_writes,
            large_frames,
        )
        .await?;
        rows.push(row);
        let _ = srv_task.await;
        normfs.close().await?;
    }

    // 2..4. Station NormFS over mesh (Direct UDP, Tier-2 UDP Relay, Tier-3 TCP Relay)
    for (label, mode) in [
        (
            "Station NormFS over mesh Direct UDP (PQ R1 + MST1)",
            TransportMode::DirectUdp,
        ),
        (
            "Station NormFS over mesh Relay (Tier-2 UDP)",
            TransportMode::UdpRelay,
        ),
        (
            "Station NormFS over mesh Relay (Tier-3 TCP)",
            TransportMode::TcpRelay,
        ),
    ] {
        let (_dir, normfs, q_name) = make_bench_normfs().await?;
        let pair = setup_mux_pair(mode).await?;
        let mut listener = pair
            .mux_b
            .listen(PORT_NORMFS)
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?;
        let nf_srv = normfs.clone();
        let srv_task = tokio::spawn(async move {
            if let Some((_pid, st)) = listener.accept().await {
                serve_normfs_io(st, nf_srv).await;
            }
        });
        let client_stream = pair
            .mux_a
            .connect(pair.id_b, PORT_NORMFS)
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?;
        let row = run_normfs_workload(
            label,
            client_stream,
            &q_name,
            ping_iters,
            small_writes,
            large_frames,
        )
        .await?;
        rows.push(row);
        let _ = srv_task.await;
        pair.shutdown().await;
        normfs.close().await?;
    }

    Ok(rows)
}
