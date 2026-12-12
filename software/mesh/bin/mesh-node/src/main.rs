use std::collections::HashMap;
use std::fs;
use std::io::{self, Write};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use clap::{Parser, Subcommand};
use log::{info, warn};
use mesh::service::{MeshEvent, MeshService, MeshServiceConfig, PeerConfig};
use mesh::store::DurableStore;
use mesh::stream::{MeshStreamMux, PORT_NORMFS, PORT_WEB, proxy_tcp_listener};
use mesh::{MeshAddress, NodeId, PublicKey};

/// Standalone NormaCore mesh peer node binary (R1 post-quantum secure channel).
#[derive(Debug, Parser)]
#[command(name = "mesh-node", version, about)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Generate (or load existing) durable ML-DSA-65 identity derived from `.crypto_seed`.
    Keygen {
        /// Directory holding `.crypto_seed`, `identity.pub`, and `peers/` sequence state.
        #[arg(long)]
        state_dir: PathBuf,

        /// Optional external directory containing `.crypto_seed` (e.g. Station data directory).
        #[arg(long)]
        seed_dir: Option<PathBuf>,

        /// Optional path to also write a copy of the 1,952-byte public key.
        #[arg(long)]
        out_pub: Option<PathBuf>,
    },

    /// Print this node's shareable `mesh://` address (with optional relay / LAN hints).
    Address {
        /// Directory holding `.crypto_seed` (or `--seed-dir`) and `identity.pub`.
        #[arg(long)]
        state_dir: PathBuf,

        /// Optional external directory containing `.crypto_seed` (e.g. Station data directory).
        #[arg(long)]
        seed_dir: Option<PathBuf>,

        /// Optional human label appended as `#<name>` to the `mesh://` URI.
        #[arg(long)]
        name: Option<String>,

        /// Optional Tier-2 UDP relay(s) to embed in the `mesh://` URI (omitting uses default/known relays).
        #[arg(short = 'r', long = "relay")]
        relays: Vec<SocketAddr>,

        /// Optional Tier-3 TCP relay(s) to embed in the `mesh://` URI.
        #[arg(short = 't', long = "tcp-relay")]
        tcp_relays: Vec<SocketAddr>,

        /// Optional direct UDP hint(s) (`?direct=HOST:PORT`) to embed in the `mesh://` URI.
        #[arg(long = "direct")]
        direct_addrs: Vec<SocketAddr>,
    },

    /// Run the async multi-peer mesh endpoint.
    Run {
        /// Directory holding `.crypto_seed`, `identity.pub`, and `peers/` sequence state.
        #[arg(long)]
        state_dir: PathBuf,

        /// Optional external directory containing `.crypto_seed` (e.g. Station data directory).
        #[arg(long)]
        seed_dir: Option<PathBuf>,

        /// Optional human label included as `#<name>` in shareable `mesh://` addresses.
        #[arg(long)]
        name: Option<String>,

        /// Local UDP socket address to bind.
        #[arg(short = 'l', long, default_value = "0.0.0.0:0")]
        listen: SocketAddr,

        /// Tier-2 open `mesh-relay` UDP server address(es) for ID broadcast & NAT traversal.
        #[arg(short = 'r', long = "relay")]
        relays: Vec<SocketAddr>,

        /// Tier-3 open `mesh-relay` TCP fallback address(es) when outbound UDP is blocked.
        #[arg(short = 't', long = "tcp-relay")]
        tcp_relays: Vec<SocketAddr>,

        /// Opt in to resolving `DEFAULT_RELAY_HOSTS` (`relay*.mesh.normacore.dev`) once provisioned.
        #[arg(long)]
        use_default_relays: bool,

        /// Explicit opt-out for default public relays (retained for CLI compatibility).
        #[arg(long)]
        no_default_relays: bool,

        /// Pinned peer public-key file with optional direct UDP address: `<PUB_PATH>[@HOST:PORT]`.
        #[arg(short = 'p', long = "peer")]
        peers: Vec<String>,

        /// Shareable `mesh://...` peer address or invite URI to resolve & exchange keys dynamically.
        #[arg(short = 'c', long = "connect")]
        connect_addrs: Vec<String>,

        /// Pre-approved self-certifying `NodeId` (64-char base64url or 96-char hex) allowed to enroll without invite.
        #[arg(long = "allow-id")]
        allow_ids: Vec<String>,

        /// Accept dynamic key exchange from any valid self-certifying `NodeId` up to `--max-peers`.
        #[arg(long)]
        open_peers: bool,

        /// Maximum number of peers when `--open-peers` or invite enrollment is enabled.
        #[arg(long, default_value_t = 128)]
        max_peers: usize,

        /// Mint and print a single-use `mesh://...?invite=...` pairing URI on stdout at startup.
        #[arg(long)]
        print_invite: bool,

        /// Validity window in seconds for `--print-invite`.
        #[arg(long, default_value_t = 3600)]
        invite_ttl_secs: u64,

        /// Optional direct-UDP NAT keepalive interval override in milliseconds (default: 15000).
        #[arg(long)]
        direct_keepalive_ms: Option<u64>,

        /// Optional direct-UDP dead-path fallback window override in milliseconds (default: 4500).
        #[arg(long)]
        direct_dead_ms: Option<u64>,

        /// Optional relay presence keepalive interval override in milliseconds (default: 10000).
        #[arg(long)]
        discovery_keepalive_ms: Option<u64>,

        /// Disable automatic relay -> direct UDP hole-punch probing (keep traffic relayed).
        #[arg(long)]
        no_direct_upgrade: bool,

        /// Optional UTF-8 payload (`1..=8192` B) to send periodically to connected peers.
        #[arg(long)]
        send_message: Option<String>,

        /// Interval in milliseconds for `--send-message`.
        #[arg(long, default_value_t = 500)]
        send_interval_ms: u64,

        /// Optional: exit cleanly (sending CLOSE) once at least N messages have arrived from every expected peer.
        #[arg(long)]
        exit_after_messages: Option<usize>,
    },

    /// Expose a remote Station's NormFS TCP server (`:8888`) and/or Web UI + WebSocket (`:8889`)
    /// on local `127.0.0.1` ports over an end-to-end encrypted post-quantum `mesh` session.
    Proxy {
        /// Directory holding `.crypto_seed`, `identity.pub`, and `peers/` sequence state.
        #[arg(long)]
        state_dir: PathBuf,

        /// Optional external directory containing `.crypto_seed`.
        #[arg(long)]
        seed_dir: Option<PathBuf>,

        /// Optional human label for this client node.
        #[arg(long)]
        name: Option<String>,

        /// Local UDP socket address to bind for mesh transport.
        #[arg(short = 'l', long, default_value = "0.0.0.0:0")]
        listen: SocketAddr,

        /// Tier-2 open `mesh-relay` UDP server address(es).
        #[arg(short = 'r', long = "relay")]
        relays: Vec<SocketAddr>,

        /// Tier-3 open `mesh-relay` TCP fallback address(es).
        #[arg(short = 't', long = "tcp-relay")]
        tcp_relays: Vec<SocketAddr>,

        /// Opt in to resolving `DEFAULT_RELAY_HOSTS` (`relay*.mesh.normacore.dev`).
        #[arg(long)]
        use_default_relays: bool,

        /// Target Station `mesh://...` address or single-use invite URI (mutually exclusive with `--peer`).
        #[arg(short = 'c', long = "connect")]
        connect: Option<String>,

        /// Target Station pinned `.pub` file (`<PUB_PATH>[@HOST:PORT]`, alternative to `--connect`).
        #[arg(short = 'p', long = "peer")]
        peer: Option<String>,

        /// Local TCP address to expose remote NormFS TCP server (`PORT_NORMFS = 1`).
        /// Defaults to `127.0.0.1:8888` when neither `--normfs-listen` nor `--web-listen` is specified.
        #[arg(long)]
        normfs_listen: Option<SocketAddr>,

        /// Local TCP address to expose remote Station Web UI + WebSocket (`PORT_WEB = 2`).
        /// Defaults to `127.0.0.1:8889` when neither `--normfs-listen` nor `--web-listen` is specified.
        #[arg(long)]
        web_listen: Option<SocketAddr>,

        /// Maximum concurrent local TCP connections per proxied listener.
        #[arg(long, default_value_t = 32)]
        max_connections: usize,
    },
}

fn open_store(state_dir: &Path, seed_dir: Option<&Path>) -> Result<DurableStore> {
    match seed_dir {
        Some(sd) => DurableStore::open_with_seed_dir(state_dir, sd).with_context(|| {
            format!(
                "failed to open state dir {} with seed dir {}",
                state_dir.display(),
                sd.display()
            )
        }),
        None => DurableStore::open(state_dir)
            .with_context(|| format!("failed to open state dir {}", state_dir.display())),
    }
}

/// Redacts query parameters (such as `?invite=<secret>`) before formatting a
/// `mesh://` URI into any CLI error or log diagnostic.
fn redact_uri_for_diag(raw: &str) -> String {
    let trimmed = raw.trim();
    match trimmed.split_once('?') {
        Some((before_q, after_q)) => {
            let frag_suffix = match after_q.split_once('#') {
                Some((_, frag)) if !frag.is_empty() => format!("#{frag}"),
                _ => String::new(),
            };
            let prefix: String = before_q.chars().take(128).collect();
            format!("{prefix}?[REDACTED]{frag_suffix}")
        }
        None => trimmed.chars().take(128).collect(),
    }
}

fn parse_peer_spec(spec: &str) -> Result<PeerConfig> {
    let (pub_path_str, addr_opt) = match spec.rsplit_once('@') {
        Some((left, right)) if right.parse::<SocketAddr>().is_ok() => {
            (left, Some(right.parse::<SocketAddr>()?))
        }
        _ => (spec, None),
    };
    let pub_path = Path::new(pub_path_str);
    let raw = fs::read(pub_path)
        .with_context(|| format!("failed to read peer public key {}", pub_path.display()))?;
    let public_key = PublicKey::try_from_slice(&raw)
        .with_context(|| format!("invalid 1,952-byte ML-DSA-65 key in {}", pub_path.display()))?;
    let name = pub_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::to_owned);
    Ok(PeerConfig {
        public_key,
        direct_addr: addr_opt,
        name,
    })
}

async fn wait_for_shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        match signal(SignalKind::terminate()) {
            Ok(mut sigterm) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {}
                    _ = sigterm.recv() => {}
                }
            }
            Err(_) => {
                let _ = tokio::signal::ctrl_c().await;
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let cli = Cli::parse();

    match cli.command {
        Commands::Keygen {
            state_dir,
            seed_dir,
            out_pub,
        } => {
            let store = open_store(&state_dir, seed_dir.as_deref())?;
            let (_seed, pk) = store
                .load_or_generate_identity()
                .context("failed to load or generate ML-DSA-65 identity")?;
            if let Some(out) = out_pub {
                if let Some(parent) = out.parent()
                    && !parent.as_os_str().is_empty()
                {
                    fs::create_dir_all(parent)?;
                }
                fs::write(&out, pk.as_bytes())
                    .with_context(|| format!("failed to write {}", out.display()))?;
            }
            println!("{}", pk.node_id());
            Ok(())
        }
        Commands::Address {
            state_dir,
            seed_dir,
            name,
            relays,
            tcp_relays,
            direct_addrs,
        } => {
            let pk = match DurableStore::read_only_identity(&state_dir, seed_dir.as_deref())
                .context("failed to inspect existing ML-DSA-65 identity")?
            {
                Some(existing_pk) => existing_pk,
                None => {
                    let store = open_store(&state_dir, seed_dir.as_deref())?;
                    let (_seed, generated_pk) = store
                        .load_or_generate_identity()
                        .context("failed to load or generate ML-DSA-65 identity")?;
                    generated_pk
                }
            };
            let id = pk.node_id();
            let mut addr = MeshAddress::new(id)
                .with_relays(relays)
                .with_tcp_relays(tcp_relays)
                .with_direct_addrs(direct_addrs);
            if let Some(n) = name {
                addr = addr.with_name(n);
            }
            info!(
                "node_id={} short={} overlay_ipv6={}",
                id,
                addr.qualified_name(),
                id.overlay_ipv6()
            );
            println!("{}", addr.to_uri());
            Ok(())
        }
        Commands::Run {
            state_dir,
            seed_dir,
            name,
            listen,
            relays,
            tcp_relays,
            use_default_relays,
            no_default_relays,
            peers,
            connect_addrs,
            allow_ids,
            open_peers,
            max_peers,
            print_invite,
            invite_ttl_secs,
            direct_keepalive_ms,
            direct_dead_ms,
            discovery_keepalive_ms,
            no_direct_upgrade,
            send_message,
            send_interval_ms,
            exit_after_messages,
        } => {
            if let Some(target) = exit_after_messages {
                if target == 0 {
                    bail!("--exit-after-messages requires >= 1");
                }
                if peers.is_empty()
                    && connect_addrs.is_empty()
                    && allow_ids.is_empty()
                    && !open_peers
                    && !print_invite
                {
                    bail!(
                        "--exit-after-messages requires at least one --peer, --connect, --allow-id, --open-peers, or --print-invite"
                    );
                }
            }

            let mut parsed_peers = Vec::with_capacity(peers.len());
            for spec in &peers {
                parsed_peers.push(parse_peer_spec(spec)?);
            }

            let mut parsed_addresses = Vec::with_capacity(connect_addrs.len());
            for uri in &connect_addrs {
                let addr = MeshAddress::parse(uri).map_err(|e| {
                    anyhow!(
                        "invalid --connect address {:?}: {e}",
                        redact_uri_for_diag(uri)
                    )
                })?;
                parsed_addresses.push(addr);
            }

            let mut parsed_allow_ids = Vec::with_capacity(allow_ids.len());
            for raw_id in &allow_ids {
                let id = NodeId::from_b64url_or_hex(raw_id)
                    .map_err(|e| anyhow!("invalid --allow-id {raw_id:?}: {e}"))?;
                parsed_allow_ids.push(id);
            }

            let has_explicit_relays = !relays.is_empty()
                || !tcp_relays.is_empty()
                || (use_default_relays && !no_default_relays);
            let mut cfg = MeshServiceConfig::new(state_dir, listen);
            cfg.root_seed_dir = seed_dir;
            cfg.node_name = name;
            cfg.relays = relays;
            cfg.tcp_relays = tcp_relays;
            cfg.use_default_relays = use_default_relays && !no_default_relays;
            cfg.peers = parsed_peers;
            cfg.peer_addresses = parsed_addresses;
            cfg.allowed_peer_ids = parsed_allow_ids;
            cfg.open_peers = open_peers;
            cfg.max_peers = max_peers.max(1);
            if no_direct_upgrade {
                cfg.auto_upgrade_direct = false;
            }
            if let Some(ms) = direct_keepalive_ms {
                cfg.direct_keepalive_interval = Duration::from_millis(ms.max(100));
            }
            if let Some(ms) = direct_dead_ms {
                cfg.direct_dead_timeout = Duration::from_millis(ms.max(200));
            }
            if let Some(ms) = discovery_keepalive_ms {
                cfg.discovery_keepalive_interval = Duration::from_millis(ms.max(200));
            }

            let mut expected_peers: Vec<NodeId> =
                cfg.peers.iter().map(|p| p.public_key.node_id()).collect();
            for addr in &cfg.peer_addresses {
                if !expected_peers.contains(&addr.node_id) {
                    expected_peers.push(addr.node_id);
                }
            }
            for &id in &cfg.allowed_peer_ids {
                if !expected_peers.contains(&id) {
                    expected_peers.push(id);
                }
            }
            let mut recv_counts: HashMap<NodeId, usize> =
                expected_peers.iter().map(|&id| (id, 0usize)).collect();

            let (handle, mut events, join) = MeshService::start(cfg)
                .await
                .context("failed to start mesh-node service")?;
            let public_addr = handle
                .shareable_address(has_explicit_relays)
                .await
                .map_err(|e| anyhow!("failed to build shareable address: {e}"))?;
            info!(
                "mesh-node {} ({}) listening on {} shareable={}",
                handle.local_node_id(),
                handle.local_node_id().overlay_ipv6(),
                handle.local_addr(),
                public_addr.to_uri()
            );

            if print_invite {
                let invite = handle
                    .create_invite(
                        Duration::from_secs(invite_ttl_secs.max(1)),
                        true,
                        has_explicit_relays,
                    )
                    .await
                    .map_err(|e| anyhow!("failed to create invite: {e}"))?;
                println!("INVITE {}", invite.to_uri());
                let _ = io::stdout().flush();
            }

            let shutdown_sig = wait_for_shutdown_signal();
            tokio::pin!(shutdown_sig);

            let send_enabled = send_message.is_some();
            let mut send_ticker =
                tokio::time::interval(Duration::from_millis(send_interval_ms.max(20)));
            let mut goal_met_at: Option<tokio::time::Instant> = None;

            loop {
                tokio::select! {
                    biased;
                    _ = &mut shutdown_sig => {
                        info!("shutdown signal received; sending CLOSE to active peers");
                        break;
                    }
                    maybe_ev = events.recv() => {
                        let Some(ev) = maybe_ev else { break; };
                        match ev {
                            MeshEvent::PeerConnected { peer_id, transport } => {
                                println!("CONNECTED peer={peer_id} transport={transport:?}");
                                let _ = io::stdout().flush();
                                recv_counts.entry(peer_id).or_insert(0);
                                if let Some(msg) = &send_message {
                                    let _ = handle.send_message(peer_id, msg.as_bytes().to_vec()).await;
                                }
                            }
                            MeshEvent::PeerMigrated { peer_id, transport } => {
                                println!("MIGRATED peer={peer_id} transport={transport:?}");
                                let _ = io::stdout().flush();
                            }
                            MeshEvent::MessageReceived { peer_id, payload } => {
                                let text = String::from_utf8_lossy(&payload);
                                println!("MESSAGE peer={peer_id} len={} text={text:?}", payload.len());
                                let _ = io::stdout().flush();
                                *recv_counts.entry(peer_id).or_insert(0) += 1;
                                if let Some(goal) = exit_after_messages
                                    && !recv_counts.is_empty()
                                    && recv_counts.values().all(|&c| c >= goal)
                                    && goal_met_at.is_none()
                                {
                                    // Send one final round so our peer also reaches its receive goal before we close.
                                    if let Some(msg) = &send_message {
                                        for &pid in recv_counts.keys() {
                                            let _ = handle.send_message(pid, msg.as_bytes().to_vec()).await;
                                        }
                                    }
                                    goal_met_at = Some(tokio::time::Instant::now() + Duration::from_millis(250));
                                }
                            }
                            MeshEvent::PeerClosed { peer_id, reason } => {
                                println!("CLOSED peer={peer_id} reason={reason}");
                                let _ = io::stdout().flush();
                            }
                        }
                    }
                    _ = send_ticker.tick(), if send_enabled => {
                        if let Some(deadline) = goal_met_at
                            && tokio::time::Instant::now() >= deadline
                        {
                            break;
                        }
                        if let Some(msg) = &send_message {
                            for st in handle.all_statuses().await {
                                if st.connected
                                    && let Err(err) = handle.send_message(st.peer_id, msg.as_bytes().to_vec()).await
                                {
                                    warn!("send_message to {} failed: {err}", st.peer_id);
                                }
                            }
                        }
                    }
                    _ = tokio::time::sleep(Duration::from_millis(50)), if goal_met_at.is_some() => {
                        if let Some(deadline) = goal_met_at
                            && tokio::time::Instant::now() >= deadline
                        {
                            break;
                        }
                    }
                }
            }

            handle.shutdown().await;
            let _ = join.await;
            Ok(())
        }
        Commands::Proxy {
            state_dir,
            seed_dir,
            name,
            listen,
            relays,
            tcp_relays,
            use_default_relays,
            connect,
            peer,
            normfs_listen,
            web_listen,
            max_connections,
        } => {
            let (parsed_peers, parsed_addresses, target_id) = match (connect, peer) {
                (Some(uri), None) => {
                    let addr = MeshAddress::parse(&uri).map_err(|e| {
                        anyhow!(
                            "invalid --connect address {:?}: {e}",
                            redact_uri_for_diag(&uri)
                        )
                    })?;
                    let tid = addr.node_id;
                    (Vec::new(), vec![addr], tid)
                }
                (None, Some(spec)) => {
                    let p = parse_peer_spec(&spec)?;
                    let tid = p.public_key.node_id();
                    (vec![p], Vec::new(), tid)
                }
                _ => {
                    bail!(
                        "`mesh-node proxy` requires exactly one target: `--connect <mesh://...>` or `--peer <pub>`"
                    );
                }
            };

            let (bind_normfs, bind_web) = if normfs_listen.is_none() && web_listen.is_none() {
                (
                    Some("127.0.0.1:8888".parse::<SocketAddr>().unwrap()),
                    Some("127.0.0.1:8889".parse::<SocketAddr>().unwrap()),
                )
            } else {
                (normfs_listen, web_listen)
            };

            let normfs_listener = match bind_normfs {
                Some(addr) => Some(
                    tokio::net::TcpListener::bind(addr)
                        .await
                        .with_context(|| format!("failed to bind --normfs-listen {addr}"))?,
                ),
                None => None,
            };
            let web_listener = match bind_web {
                Some(addr) => Some(
                    tokio::net::TcpListener::bind(addr)
                        .await
                        .with_context(|| format!("failed to bind --web-listen {addr}"))?,
                ),
                None => None,
            };

            let mut cfg = MeshServiceConfig::new(state_dir, listen);
            cfg.root_seed_dir = seed_dir;
            cfg.node_name = name;
            cfg.relays = relays;
            cfg.tcp_relays = tcp_relays;
            cfg.use_default_relays = use_default_relays;
            cfg.peers = parsed_peers;
            cfg.peer_addresses = parsed_addresses;

            let (handle, events, join) = MeshService::start(cfg)
                .await
                .context("failed to start mesh-node proxy service")?;
            let (mux, mut pass_events) = MeshStreamMux::new(handle.clone(), events);

            let mut proxy_tasks = Vec::new();
            if let Some(listener) = normfs_listener {
                let local = listener.local_addr()?;
                info!(
                    "NormFS TCP proxy listening on {local} -> mesh://{target_id} (port {PORT_NORMFS})"
                );
                println!("PROXY_NORMFS {local}");
                let mux_c = mux.clone();
                proxy_tasks.push(tokio::spawn(async move {
                    if let Err(err) =
                        proxy_tcp_listener(listener, mux_c, target_id, PORT_NORMFS, max_connections)
                            .await
                    {
                        warn!("NormFS TCP proxy stopped: {err}");
                    }
                }));
            }
            if let Some(listener) = web_listener {
                let local = listener.local_addr()?;
                info!(
                    "Station Web/WS proxy listening on http://{local} -> mesh://{target_id} (port {PORT_WEB})"
                );
                println!("PROXY_WEB http://{local}");
                let mux_c = mux.clone();
                proxy_tasks.push(tokio::spawn(async move {
                    if let Err(err) =
                        proxy_tcp_listener(listener, mux_c, target_id, PORT_WEB, max_connections)
                            .await
                    {
                        warn!("Station Web/WS proxy stopped: {err}");
                    }
                }));
            }
            let _ = io::stdout().flush();

            let shutdown_sig = wait_for_shutdown_signal();
            tokio::pin!(shutdown_sig);

            loop {
                tokio::select! {
                    biased;
                    _ = &mut shutdown_sig => {
                        info!("shutdown signal received; closing mesh proxy");
                        break;
                    }
                    maybe_ev = pass_events.recv() => {
                        let Some(ev) = maybe_ev else { break; };
                        match ev {
                            MeshEvent::PeerConnected { peer_id, transport } => {
                                info!("target station {peer_id} connected ({transport:?})");
                            }
                            MeshEvent::PeerMigrated { peer_id, transport } => {
                                info!("target station {peer_id} migrated route ({transport:?})");
                            }
                            MeshEvent::PeerClosed { peer_id, reason } => {
                                warn!("target station {peer_id} closed session (reason={reason})");
                            }
                            MeshEvent::MessageReceived { .. } => {}
                        }
                    }
                }
            }

            for t in proxy_tasks {
                t.abort();
            }
            mux.shutdown().await;
            handle.shutdown().await;
            let _ = join.await;
            Ok(())
        }
    }
}
