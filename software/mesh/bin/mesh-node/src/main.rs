use std::collections::HashMap;
use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use log::{info, warn};
use mesh::service::{MeshEvent, MeshService, MeshServiceConfig, PeerConfig};
use mesh::store::DurableStore;
use mesh::{NodeId, PublicKey};

/// Standalone NormaCore mesh peer node binary (R1 post-quantum secure channel).
#[derive(Debug, Parser)]
#[command(name = "mesh-node", version, about)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Generate (or load existing) durable ML-DSA-65 identity in `--state-dir`.
    Keygen {
        /// Directory holding `identity.seed`, `identity.pub`, and `peers/` sequence state.
        #[arg(long)]
        state_dir: PathBuf,

        /// Optional path to also write a copy of the 1,952-byte public key.
        #[arg(long)]
        out_pub: Option<PathBuf>,
    },

    /// Run the async multi-peer mesh endpoint.
    Run {
        /// Directory holding `identity.seed`, `identity.pub`, and `peers/` sequence state.
        #[arg(long)]
        state_dir: PathBuf,

        /// Local UDP socket address to bind.
        #[arg(short = 'l', long, default_value = "0.0.0.0:0")]
        listen: SocketAddr,

        /// Tier-2 untrusted `mesh-relay` UDP server address(es) for discovery & NAT traversal.
        #[arg(short = 'r', long = "relay")]
        relays: Vec<SocketAddr>,

        /// Tier-3 untrusted `mesh-relay` TCP fallback address(es) when outbound UDP is blocked.
        #[arg(short = 't', long = "tcp-relay")]
        tcp_relays: Vec<SocketAddr>,

        /// Pinned peer public-key file with optional direct UDP address: `<PUB_PATH>[@HOST:PORT]`.
        #[arg(short = 'p', long = "peer")]
        peers: Vec<String>,

        /// Optional UTF-8 payload (`1..=8192` B) to send periodically to connected peers.
        #[arg(long)]
        send_message: Option<String>,

        /// Interval in milliseconds for `--send-message`.
        #[arg(long, default_value_t = 500)]
        send_interval_ms: u64,

        /// Optional: exit cleanly (sending CLOSE) once at least N messages have arrived from every configured peer.
        #[arg(long)]
        exit_after_messages: Option<usize>,
    },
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
        Commands::Keygen { state_dir, out_pub } => {
            let store = DurableStore::open(&state_dir)
                .with_context(|| format!("failed to open state dir {}", state_dir.display()))?;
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
        Commands::Run {
            state_dir,
            listen,
            relays,
            tcp_relays,
            peers,
            send_message,
            send_interval_ms,
            exit_after_messages,
        } => {
            if let Some(target) = exit_after_messages
                && (target == 0 || peers.is_empty())
            {
                bail!("--exit-after-messages requires >= 1 and at least one --peer");
            }
            let mut parsed_peers = Vec::with_capacity(peers.len());
            for spec in &peers {
                parsed_peers.push(parse_peer_spec(spec)?);
            }

            let mut cfg = MeshServiceConfig::new(state_dir, listen);
            cfg.relays = relays;
            cfg.tcp_relays = tcp_relays;
            cfg.peers = parsed_peers;

            let expected_peers: Vec<NodeId> =
                cfg.peers.iter().map(|p| p.public_key.node_id()).collect();
            let mut recv_counts: HashMap<NodeId, usize> =
                expected_peers.iter().map(|&id| (id, 0usize)).collect();

            let (handle, mut events, join) = MeshService::start(cfg)
                .await
                .context("failed to start mesh-node service")?;
            info!(
                "mesh-node {} listening on {}",
                handle.local_node_id(),
                handle.local_addr()
            );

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
                                if let Some(msg) = &send_message {
                                    let _ = handle.send_message(peer_id, msg.as_bytes().to_vec()).await;
                                }
                            }
                            MeshEvent::PeerMigrated { peer_id, transport } => {
                                println!("MIGRATED peer={peer_id} transport={transport:?}");
                            }
                            MeshEvent::MessageReceived { peer_id, payload } => {
                                let text = String::from_utf8_lossy(&payload);
                                println!("MESSAGE peer={peer_id} len={} text={text:?}", payload.len());
                                if let Some(c) = recv_counts.get_mut(&peer_id) {
                                    *c += 1;
                                }
                                if let Some(goal) = exit_after_messages
                                    && recv_counts.values().all(|&c| c >= goal)
                                    && goal_met_at.is_none()
                                {
                                    // Send one final round so our peer also reaches its receive goal before we close.
                                    if let Some(msg) = &send_message {
                                        for &pid in &expected_peers {
                                            let _ = handle.send_message(pid, msg.as_bytes().to_vec()).await;
                                        }
                                    }
                                    goal_met_at = Some(tokio::time::Instant::now() + Duration::from_millis(250));
                                }
                            }
                            MeshEvent::PeerClosed { peer_id, reason } => {
                                println!("CLOSED peer={peer_id} reason={reason}");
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
    }
}
