use std::fs;
use std::future::Future;
use std::io;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use mesh::service::{MeshEvent, MeshHandle, MeshService, MeshServiceConfig, PeerConfig};
use mesh::stream::{MeshStreamMux, PORT_NORMFS, PORT_WEB};
use mesh::{MeshAddress, NodeId, PublicKey};
use normfs::NormFS;
use normfs::proto::{ClientRequest, EncodeError, Response};
use normfs::server::{CommandProcessor, ResponseSender};
use station_iface::config::MeshConfig;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::sync::{Semaphore, mpsc};
use tokio::task::JoinHandle;

use crate::web::server::WebServer;

const MAX_MESH_NORMFS_STREAMS: usize = 32;
const MAX_MESH_WEB_STREAMS: usize = 32;
const MAX_NORMFS_FRAME_BYTES: usize = 16 * 1024 * 1024;
const RESPONSE_CHANNEL_BUFFER: usize = 10;

#[derive(Clone, Debug, Default)]
pub(crate) struct MeshCliOverrides {
    pub enable: bool,
    pub disable: bool,
    pub listen: Option<String>,
    pub name: Option<String>,
    pub relays: Vec<String>,
    pub tcp_relays: Vec<String>,
    pub allow_ids: Vec<String>,
    pub connect: Vec<String>,
    pub peers: Vec<String>,
    pub open_peers: bool,
    pub print_invite: bool,
}

impl MeshCliOverrides {
    pub fn any_cli_enable_flag(&self) -> bool {
        self.enable
            || self.listen.is_some()
            || self.name.is_some()
            || !self.relays.is_empty()
            || !self.tcp_relays.is_empty()
            || !self.allow_ids.is_empty()
            || !self.connect.is_empty()
            || !self.peers.is_empty()
            || self.open_peers
            || self.print_invite
    }
}

pub(crate) fn redact_uri_for_diag(uri: &str) -> String {
    let trimmed = uri.trim();
    let (before_frag, frag_opt) = match trimmed.split_once('#') {
        Some((b, f)) => (b, Some(f)),
        None => (trimmed, None),
    };
    let Some((base, _query)) = before_frag.split_once('?') else {
        return trimmed.to_string();
    };
    match frag_opt {
        Some(f) => format!("{base}?<redacted>#{f}"),
        None => format!("{base}?<redacted>"),
    }
}

pub(crate) fn resolve_effective_mesh_config(
    yaml_cfg: Option<&MeshConfig>,
    cli: &MeshCliOverrides,
    fallback_name: Option<&str>,
) -> Result<Option<MeshConfig>, String> {
    if cli.disable {
        return Ok(None);
    }

    let mut cfg = match yaml_cfg {
        Some(existing) => {
            if !existing.enabled && !cli.any_cli_enable_flag() {
                return Ok(None);
            }
            let mut c = existing.clone();
            c.enabled = true;
            c
        }
        None => {
            if !cli.any_cli_enable_flag() {
                return Ok(None);
            }
            MeshConfig::default()
        }
    };

    if let Some(listen) = &cli.listen {
        cfg.listen.clone_from(listen);
    }
    if let Some(name) = &cli.name {
        cfg.name = Some(name.clone());
    } else if cfg.name.is_none()
        && let Some(fallback) = fallback_name
        && !fallback.trim().is_empty()
    {
        cfg.name = Some(fallback.trim().to_string());
    }

    for r in &cli.relays {
        if !cfg.relays.contains(r) {
            cfg.relays.push(r.clone());
        }
    }
    for tr in &cli.tcp_relays {
        if !cfg.tcp_relays.contains(tr) {
            cfg.tcp_relays.push(tr.clone());
        }
    }
    for id in &cli.allow_ids {
        if !cfg.allow_ids.contains(id) {
            cfg.allow_ids.push(id.clone());
        }
    }
    for uri in &cli.connect {
        if !cfg.connect.contains(uri) {
            cfg.connect.push(uri.clone());
        }
    }
    for peer in &cli.peers {
        if !cfg.peers.contains(peer) {
            cfg.peers.push(peer.clone());
        }
    }
    if cli.open_peers {
        cfg.open_peers = true;
    }

    Ok(Some(cfg))
}

fn parse_peer_spec(spec: &str) -> Result<PeerConfig, String> {
    let (path_str, addr_opt) = match spec.rsplit_once('@') {
        Some((p, a)) if !p.is_empty() && a.contains(':') => {
            let addr: SocketAddr = a
                .parse()
                .map_err(|e| format!("invalid SocketAddr {a:?} in mesh peer {spec:?}: {e}"))?;
            (p, Some(addr))
        }
        _ => (spec, None),
    };

    let path = Path::new(path_str);
    let bytes = fs::read(path)
        .map_err(|e| format!("failed to read peer public key {}: {e}", path.display()))?;
    let pk = PublicKey::try_from_slice(&bytes)
        .map_err(|e| format!("invalid ML-DSA-65 public key in {}: {e}", path.display()))?;
    let name = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(ToOwned::to_owned);
    Ok(PeerConfig {
        public_key: pk,
        direct_addr: addr_opt,
        name,
    })
}

struct AbortOnDrop(JoinHandle<()>);

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        self.0.abort();
    }
}

type EncodedNormFs = Result<Vec<u8>, EncodeError>;

struct MeshNormFsResponseSender {
    client_id: String,
    response_tx: mpsc::Sender<EncodedNormFs>,
}

impl ResponseSender for MeshNormFsResponseSender {
    fn send_response<'a>(
        &'a self,
        response: Response<'a>,
    ) -> Pin<Box<dyn Future<Output = bool> + Send + 'a>> {
        let encoded = response.encode();
        Box::pin(async move {
            let ok = encoded.is_ok();
            self.response_tx.send(encoded).await.is_ok() && ok
        })
    }

    fn client_id(&self) -> String {
        self.client_id.clone()
    }
}

async fn read_normfs_frame_len<R: AsyncRead + Unpin>(rx: &mut R) -> io::Result<Option<usize>> {
    let mut hdr = [0u8; 8];
    let n0 = rx.read(&mut hdr[..1]).await?;
    if n0 == 0 {
        return Ok(None);
    }
    rx.read_exact(&mut hdr[1..]).await?;
    let len_u64 = u64::from_le_bytes(hdr);
    if len_u64 > MAX_NORMFS_FRAME_BYTES as u64 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!(
                "NormFS frame length {len_u64} exceeds mesh stream limit {MAX_NORMFS_FRAME_BYTES}"
            ),
        ));
    }
    Ok(Some(len_u64 as usize))
}

/// Serves the native NormFS binary TCP framing (`[u64_le len][protobuf]`) over any
/// in-memory `AsyncRead + AsyncWrite` stream (`MeshStream` on `PORT_NORMFS = 1`).
pub(crate) async fn handle_normfs_stream<S>(stream: S, normfs: Arc<NormFS>, client_id: String)
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let (mut rx, mut tx) = tokio::io::split(stream);
    let (response_tx, mut response_rx) = mpsc::channel::<EncodedNormFs>(RESPONSE_CHANNEL_BUFFER);
    let command_processor = CommandProcessor::new(normfs);
    let response_sender = Arc::new(MeshNormFsResponseSender {
        client_id: client_id.clone(),
        response_tx,
    });

    let reader_id = client_id.clone();
    let _reader = AbortOnDrop(tokio::spawn(async move {
        loop {
            let frame_len = match read_normfs_frame_len(&mut rx).await {
                Ok(Some(len)) => len,
                Ok(None) => break,
                Err(e) => {
                    log::debug!("Mesh NormFS stream {reader_id} read closed: {e}");
                    break;
                }
            };
            let mut payload = vec![0u8; frame_len];
            if let Err(e) = rx.read_exact(&mut payload).await {
                log::debug!("Mesh NormFS stream {reader_id} payload EOF: {e}");
                break;
            }
            match ClientRequest::decode(bytes::Bytes::from(payload)) {
                Ok(request) => {
                    command_processor
                        .handle_request(request, response_sender.clone())
                        .await;
                }
                Err(e) => {
                    log::warn!("Mesh NormFS stream {reader_id} invalid ClientRequest: {e:?}");
                    break;
                }
            }
        }
    }));

    while let Some(response) = response_rx.recv().await {
        let encoded = match response {
            Ok(bytes) => bytes,
            Err(e) => {
                log::error!("Mesh NormFS stream {client_id} response encode error: {e}");
                break;
            }
        };
        let hdr = (encoded.len() as u64).to_le_bytes();
        if tx.write_all(&hdr).await.is_err() || tx.write_all(&encoded).await.is_err() {
            break;
        }
        if response_rx.is_empty() && tx.flush().await.is_err() {
            break;
        }
    }

    let _ = tx.shutdown().await;
}

pub(crate) struct StationMeshServer {
    handle: MeshHandle,
    mux: MeshStreamMux,
    #[allow(dead_code)]
    pub shareable_uri: String,
    #[allow(dead_code)]
    pub invite_uri: Option<String>,
    service_join: JoinHandle<()>,
    tasks: Vec<JoinHandle<()>>,
}

impl StationMeshServer {
    pub async fn start(
        base_path: &Path,
        mesh_cfg: &MeshConfig,
        print_invite: bool,
        invite_ttl_secs: u64,
        normfs: Arc<NormFS>,
        web_server: Option<Arc<WebServer>>,
    ) -> Result<Self, Box<dyn std::error::Error>> {
        let listen_addr: SocketAddr = mesh_cfg
            .listen
            .parse()
            .or_else(|_| format!("0.0.0.0:{}", mesh_cfg.listen).parse())
            .map_err(|e| format!("invalid mesh.listen {:?}: {e}", mesh_cfg.listen))?;

        let (udp_relays, tcp_relays) = mesh_cfg.resolve_relay_endpoints()?;

        let mut parsed_peers = Vec::with_capacity(mesh_cfg.peers.len());
        for spec in &mesh_cfg.peers {
            parsed_peers.push(parse_peer_spec(spec)?);
        }

        let mut parsed_addresses = Vec::with_capacity(mesh_cfg.connect.len());
        for uri in &mesh_cfg.connect {
            let addr = MeshAddress::parse(uri).map_err(|e| {
                format!(
                    "invalid mesh.connect URI {:?}: {e}",
                    redact_uri_for_diag(uri)
                )
            })?;
            parsed_addresses.push(addr);
        }

        let mut parsed_allow_ids = Vec::with_capacity(mesh_cfg.allow_ids.len());
        for raw_id in &mesh_cfg.allow_ids {
            let id = NodeId::from_b64url_or_hex(raw_id)
                .map_err(|e| format!("invalid mesh.allow-ids entry {raw_id:?}: {e}"))?;
            if !parsed_allow_ids.contains(&id) {
                parsed_allow_ids.push(id);
            }
        }

        let state_dir: PathBuf = base_path.join("mesh");
        let has_explicit_relays =
            !udp_relays.is_empty() || !tcp_relays.is_empty() || mesh_cfg.use_default_relays;

        let mut svc_cfg = MeshServiceConfig::new(state_dir, listen_addr);
        svc_cfg.root_seed_dir = Some(base_path.to_path_buf());
        svc_cfg.node_name.clone_from(&mesh_cfg.name);
        svc_cfg.relays = udp_relays;
        svc_cfg.tcp_relays = tcp_relays;
        svc_cfg.use_default_relays = mesh_cfg.use_default_relays;
        svc_cfg.peers = parsed_peers;
        svc_cfg.peer_addresses = parsed_addresses;
        svc_cfg.allowed_peer_ids = parsed_allow_ids;
        svc_cfg.open_peers = mesh_cfg.open_peers;
        svc_cfg.max_peers = mesh_cfg.max_peers.max(1);

        let (handle, events, service_join) = MeshService::start(svc_cfg)
            .await
            .map_err(|e| format!("failed to start station mesh service: {e}"))?;

        let shareable = handle
            .shareable_address(has_explicit_relays)
            .await
            .map_err(|e| format!("failed to build station mesh address: {e}"))?;
        let shareable_uri = shareable.to_uri();

        log::info!(
            "Station mesh node {} listening on UDP {} (address: {})",
            handle.local_node_id().short_prefix(),
            handle.local_addr(),
            shareable_uri
        );

        let invite_uri = if print_invite {
            let inv = handle
                .create_invite(
                    Duration::from_secs(invite_ttl_secs.max(1)),
                    true,
                    has_explicit_relays,
                )
                .await
                .map_err(|e| format!("failed to mint station mesh invite: {e}"))?;
            let uri = inv.to_uri();
            log::info!("Station single-use mesh pairing invite: {uri}");
            println!("MESH_INVITE {uri}");
            Some(uri)
        } else {
            None
        };

        let (mux, mut pass_events) = MeshStreamMux::new(handle.clone(), events);
        let mut tasks = Vec::new();

        tasks.push(tokio::spawn(async move {
            while let Some(ev) = pass_events.recv().await {
                match ev {
                    MeshEvent::PeerConnected { peer_id, transport } => {
                        log::info!(
                            "Mesh peer {} connected ({transport:?})",
                            peer_id.short_prefix()
                        );
                    }
                    MeshEvent::PeerMigrated { peer_id, transport } => {
                        log::info!(
                            "Mesh peer {} migrated path ({transport:?})",
                            peer_id.short_prefix()
                        );
                    }
                    MeshEvent::PeerClosed { peer_id, reason } => {
                        log::info!(
                            "Mesh peer {} session closed (reason={reason})",
                            peer_id.short_prefix()
                        );
                    }
                    MeshEvent::MessageReceived { .. } => {}
                }
            }
        }));

        if mesh_cfg.serve_normfs {
            let mut normfs_listener = mux
                .listen(PORT_NORMFS)
                .await
                .map_err(|e| format!("failed to bind mesh PORT_NORMFS ({PORT_NORMFS}): {e}"))?;
            let sem = Arc::new(Semaphore::new(MAX_MESH_NORMFS_STREAMS));
            log::info!("Station NormFS server exposed over mesh port {PORT_NORMFS}");
            tasks.push(tokio::spawn(async move {
                static STREAM_SEQ: AtomicU64 = AtomicU64::new(1);
                while let Some((peer_id, stream)) = normfs_listener.accept().await {
                    let Ok(permit) = Arc::clone(&sem).try_acquire_owned() else {
                        log::warn!(
                            "Mesh NormFS stream limit ({MAX_MESH_NORMFS_STREAMS}) reached; dropping stream from {}",
                            peer_id.short_prefix()
                        );
                        drop(stream);
                        continue;
                    };
                    let normfs_c = normfs.clone();
                    let seq = STREAM_SEQ.fetch_add(1, Ordering::Relaxed);
                    let cid = format!("mesh:{}:{seq}", peer_id.short_prefix());
                    tokio::spawn(async move {
                        let _permit = permit;
                        handle_normfs_stream(stream, normfs_c, cid).await;
                    });
                }
            }));
        }

        if mesh_cfg.serve_web
            && let Some(web_srv) = web_server
        {
            let mut web_listener = mux
                .listen(PORT_WEB)
                .await
                .map_err(|e| format!("failed to bind mesh PORT_WEB ({PORT_WEB}): {e}"))?;
            let sem = Arc::new(Semaphore::new(MAX_MESH_WEB_STREAMS));
            log::info!("Station Web UI + WebSocket exposed over mesh port {PORT_WEB}");
            tasks.push(tokio::spawn(async move {
                while let Some((peer_id, stream)) = web_listener.accept().await {
                    let Ok(permit) = Arc::clone(&sem).try_acquire_owned() else {
                        log::warn!(
                            "Mesh Web stream limit ({MAX_MESH_WEB_STREAMS}) reached; dropping stream from {}",
                            peer_id.short_prefix()
                        );
                        drop(stream);
                        continue;
                    };
                    let srv = web_srv.clone();
                    tokio::spawn(async move {
                        let _permit = permit;
                        srv.serve_stream(stream).await;
                    });
                }
            }));
        }

        Ok(Self {
            handle,
            mux,
            shareable_uri,
            invite_uri,
            service_join,
            tasks,
        })
    }

    #[allow(dead_code)]
    pub fn handle(&self) -> &MeshHandle {
        &self.handle
    }

    #[allow(dead_code)]
    pub fn mux(&self) -> &MeshStreamMux {
        &self.mux
    }

    pub async fn shutdown(self) {
        log::info!("Shutting down station mesh service...");
        for t in self.tasks {
            t.abort();
        }
        self.mux.shutdown().await;
        self.handle.shutdown().await;
        let _ = self.service_join.await;
        log::info!("Station mesh service shut down.");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cloud::enrollment::Enrollment;
    use mesh::{EncodedPath, MonotonicClock, RelayState, UDP_CAP};
    use normfs::NormFsSettings;
    use tokio::net::UdpSocket;

    async fn spawn_local_udp_relay() -> (SocketAddr, JoinHandle<()>) {
        let sock = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let addr = sock.local_addr().unwrap();
        let clock = MonotonicClock::new();
        let mut relay = RelayState::new(256, 32, 4096, 1, clock.now_ms()).unwrap();
        let sock_id = [1u8; 16];
        let join = tokio::spawn(async move {
            let mut in_buf = [0u8; UDP_CAP];
            let mut out_buf = [0u8; UDP_CAP];
            while let Ok((n, peer)) = sock.recv_from(&mut in_buf).await {
                let Ok(in_path) = EncodedPath::from_sockets(&sock_id, 1, addr, peer, &[]) else {
                    continue;
                };
                if let Ok((out_len, dst_path)) =
                    relay.receive(&in_buf[..n], &in_path, &mut out_buf, clock.now_ms())
                    && let Ok(dec) = dst_path.decode()
                {
                    let _ = sock.send_to(&out_buf[..out_len], dec.remote).await;
                }
            }
        });
        (addr, join)
    }

    #[test]
    fn effective_mesh_config_merges_yaml_relays_and_cli_overrides() {
        let cli_empty = MeshCliOverrides::default();
        assert!(
            resolve_effective_mesh_config(None, &cli_empty, Some("rover"))
                .unwrap()
                .is_none()
        );

        let yaml = MeshConfig {
            enabled: true,
            name: None,
            relays: vec!["127.0.0.1:47610".into(), "tcp://127.0.0.1:4443".into()],
            ..MeshConfig::default()
        };
        let mut cli = MeshCliOverrides {
            relays: vec!["udp://127.0.0.1:47611".into()],
            open_peers: true,
            ..MeshCliOverrides::default()
        };
        let resolved = resolve_effective_mesh_config(Some(&yaml), &cli, Some("dogzilla"))
            .unwrap()
            .unwrap();
        assert_eq!(resolved.name.as_deref(), Some("dogzilla"));
        assert!(resolved.open_peers);
        let (udp, tcp) = resolved.resolve_relay_endpoints().unwrap();
        assert_eq!(
            udp,
            vec![
                "127.0.0.1:47610".parse::<SocketAddr>().unwrap(),
                "127.0.0.1:47611".parse::<SocketAddr>().unwrap(),
            ]
        );
        assert_eq!(tcp, vec!["127.0.0.1:4443".parse::<SocketAddr>().unwrap()]);

        cli.disable = true;
        assert!(
            resolve_effective_mesh_config(Some(&yaml), &cli, Some("dogzilla"))
                .unwrap()
                .is_none()
        );
    }

    #[tokio::test]
    async fn station_serves_normfs_and_web_over_mesh_relay_with_zero_tcp_ports() {
        let (relay_addr, relay_task) = spawn_local_udp_relay().await;
        let station_dir = tempfile::tempdir().unwrap();
        let client_dir = tempfile::tempdir().unwrap();

        let normfs = Arc::new(
            NormFS::new(
                station_dir.path().to_path_buf(),
                NormFsSettings {
                    queue_settings: normfs::QueueSettings::all_active(),
                    ..Default::default()
                },
            )
            .await
            .unwrap(),
        );
        let test_queue = normfs.resolve("commands");
        normfs
            .ensure_queue_exists_for_write(&test_queue)
            .await
            .unwrap();
        normfs
            .enqueue(
                &test_queue,
                bytes::Bytes::from_static(b"mesh-normfs-entry-1"),
            )
            .await
            .unwrap();

        let yaml_path = station_dir.path().join("station.yaml");
        fs::write(&yaml_path, "drivers:\n  system-info: false\n").unwrap();
        let enrollment =
            Enrollment::new(yaml_path, "https://cloud.normacore.dev", &normfs).unwrap();
        let web_server = WebServer::new(normfs.clone(), None, enrollment);

        let station_mesh_cfg = MeshConfig {
            enabled: true,
            name: Some("rover-alpha".into()),
            listen: "127.0.0.1:0".into(),
            relays: vec![relay_addr.to_string()],
            serve_normfs: true,
            serve_web: true,
            ..MeshConfig::default()
        };

        let station_mesh = StationMeshServer::start(
            station_dir.path(),
            &station_mesh_cfg,
            true,
            300,
            normfs.clone(),
            Some(web_server),
        )
        .await
        .unwrap();

        let invite_uri = station_mesh.invite_uri.clone().unwrap();
        let mut parsed_invite = MeshAddress::parse(&invite_uri).unwrap();
        let station_node_id = parsed_invite.node_id;
        // Strip local LAN direct hint so the test proves 100% relayed resolution & transport.
        parsed_invite.direct_addrs.clear();

        // Verify exclusive `.store.lock` on live `station_dir/mesh`, and verify `.crypto_seed`
        // subkey derivation yields the exact same `NodeId` from `station_dir/.crypto_seed`.
        assert!(
            mesh::store::DurableStore::open_with_seed_dir(
                station_dir.path().join("mesh"),
                station_dir.path(),
            )
            .is_err()
        );
        let verify_store = mesh::store::DurableStore::open_with_seed_dir(
            station_dir.path().join("mesh_verify"),
            station_dir.path(),
        )
        .unwrap();
        assert_eq!(
            verify_store
                .load_or_generate_identity()
                .unwrap()
                .1
                .node_id(),
            station_node_id
        );

        // Start remote client connecting via the single-use `mesh://...@relay?invite=...` URI.
        let mut client_cfg =
            MeshServiceConfig::new(client_dir.path(), "127.0.0.1:0".parse().unwrap());
        client_cfg.auto_upgrade_direct = false; // Force traffic strictly through the local relay!
        client_cfg.peer_addresses = vec![parsed_invite];

        let (cli_handle, cli_events, cli_join) = MeshService::start(client_cfg).await.unwrap();
        let (cli_mux, _cli_pass) = MeshStreamMux::new(cli_handle.clone(), cli_events);

        async fn send_req<W: AsyncWrite + Unpin>(w: &mut W, req: normfs::proto::Request<'_>) {
            let encoded = req.encode().unwrap();
            w.write_all(&(encoded.len() as u64).to_le_bytes())
                .await
                .unwrap();
            w.write_all(&encoded).await.unwrap();
            w.flush().await.unwrap();
        }

        async fn recv_resp<R: AsyncRead + Unpin>(r: &mut R) -> normfs::proto::ServerResponse {
            let len = read_normfs_frame_len(r).await.unwrap().unwrap();
            let mut buf = vec![0u8; len];
            r.read_exact(&mut buf).await.unwrap();
            normfs::proto::ServerResponse::decode(bytes::Bytes::from(buf)).unwrap()
        }

        // 1. Test NormFS binary TCP protocol (`PORT_NORMFS = 1`) directly over `MeshStream`!
        let mut normfs_stream = cli_mux
            .connect_timeout(station_node_id, PORT_NORMFS, Duration::from_secs(10))
            .await
            .unwrap();

        send_req(
            &mut normfs_stream,
            normfs::proto::Request::Setup { version: 1 },
        )
        .await;
        let setup_resp = recv_resp(&mut normfs_stream).await;
        assert_eq!(
            setup_resp.setup().unwrap().instance_id(),
            normfs.get_instance_id()
        );

        send_req(
            &mut normfs_stream,
            normfs::proto::Request::Ping {
                sequence: 42,
                client_timestamp_ns: 123_456_789,
            },
        )
        .await;
        let ping_resp = recv_resp(&mut normfs_stream).await;
        assert_eq!(ping_resp.ping().unwrap().request.unwrap().sequence, 42);

        let large_entry: Vec<u8> = (0..(128 * 1024)).map(|i| (i % 251) as u8).collect();
        let packets = [bytes::Bytes::from(large_entry.clone())];
        send_req(
            &mut normfs_stream,
            normfs::proto::Request::Write {
                write_id: 7,
                queue_id: test_queue.as_str(),
                packets: &packets,
            },
        )
        .await;
        let write_resp = recv_resp(&mut normfs_stream).await;
        assert_eq!(write_resp.write().unwrap().write_id(), 7);
        assert_eq!(
            write_resp.write().unwrap().result(),
            normfs::proto::write_response::Result::WrDone
        );

        // Also test `proxy_tcp_listener` (`127.0.0.1:0` -> `PORT_NORMFS`) reading both entries back!
        let local_proxy_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let local_proxy_addr = local_proxy_listener.local_addr().unwrap();
        let mux_for_proxy = cli_mux.clone();
        let proxy_task = tokio::spawn(async move {
            let _ = mesh::stream::proxy_tcp_listener(
                local_proxy_listener,
                mux_for_proxy,
                station_node_id,
                PORT_NORMFS,
                8,
            )
            .await;
        });

        let mut tcp_client = tokio::net::TcpStream::connect(local_proxy_addr)
            .await
            .unwrap();
        send_req(
            &mut tcp_client,
            normfs::proto::Request::Setup { version: 1 },
        )
        .await;
        let _ = recv_resp(&mut tcp_client).await;

        let zero_id = [0u8; 1];
        send_req(
            &mut tcp_client,
            normfs::proto::Request::Read {
                read_id: 99,
                queue_id: test_queue.as_str(),
                offset: Some(normfs::proto::Offset {
                    id: Some(&zero_id),
                    r#type: 0, // OT_ABSOLUTE from 0
                }),
                limit: 2,
                step: 1,
                accept_encodings: &[0], // raw
            },
        )
        .await;
        let mut seen_entries = Vec::new();
        while seen_entries.len() < 2 {
            let r = recv_resp(&mut tcp_client).await;
            let rd = r.read().unwrap();
            assert_eq!(rd.read_id(), 99);
            let data = rd.data();
            if !data.is_empty() {
                seen_entries.push(data.to_vec());
            }
        }
        assert_eq!(seen_entries[0], b"mesh-normfs-entry-1");
        assert_eq!(seen_entries[1], large_entry);

        // 2. Test Station HTTP + WebSocket UI (`PORT_WEB = 2`) over the exact same mesh session!
        let mut web_stream = cli_mux
            .connect_timeout(station_node_id, PORT_WEB, Duration::from_secs(5))
            .await
            .unwrap();
        web_stream
            .write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
            .await
            .unwrap();
        web_stream.flush().await.unwrap();
        let mut http_resp = Vec::new();
        web_stream.read_to_end(&mut http_resp).await.unwrap();
        let http_text = String::from_utf8_lossy(&http_resp);
        assert!(
            http_text.starts_with("HTTP/1.1 200 OK"),
            "unexpected HTTP response over PORT_WEB: {http_text}"
        );

        let ws_stream = cli_mux
            .connect_timeout(station_node_id, PORT_WEB, Duration::from_secs(5))
            .await
            .unwrap();
        let ws_req = hyper::Request::builder()
            .method("GET")
            .uri("http://localhost/api")
            .header("Host", "localhost")
            .header(hyper::header::UPGRADE, "websocket")
            .header(hyper::header::CONNECTION, "Upgrade")
            .header(
                "Sec-WebSocket-Key",
                fastwebsockets::handshake::generate_key(),
            )
            .header("Sec-WebSocket-Version", "13")
            .body(http_body_util::Empty::<bytes::Bytes>::new())
            .unwrap();
        struct SpawnExec;
        impl<F: Future + Send + 'static> hyper::rt::Executor<F> for SpawnExec {
            fn execute(&self, fut: F) {
                tokio::spawn(async move {
                    let _ = fut.await;
                });
            }
        }
        let (mut ws, _) = fastwebsockets::handshake::client(&SpawnExec, ws_req, ws_stream)
            .await
            .unwrap();
        let ws_ping = normfs::proto::Request::Ping {
            sequence: 777,
            client_timestamp_ns: 999,
        }
        .encode()
        .unwrap();
        ws.write_frame(fastwebsockets::Frame::binary(ws_ping.into()))
            .await
            .unwrap();
        ws.flush().await.unwrap();
        let ws_frame = ws.read_frame().await.unwrap();
        let ws_decoded =
            normfs::proto::ServerResponse::decode(bytes::Bytes::copy_from_slice(&ws_frame.payload))
                .unwrap();
        assert_eq!(ws_decoded.ping().unwrap().request.unwrap().sequence, 777);

        proxy_task.abort();
        let _ = tcp_client.shutdown().await;
        let _ = normfs_stream.shutdown().await;
        cli_mux.shutdown().await;
        cli_handle.shutdown().await;
        let _ = cli_join.await;
        station_mesh.shutdown().await;
        normfs.close().await.unwrap();
        relay_task.abort();
    }
}
