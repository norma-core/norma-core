use std::net::SocketAddr;
use std::time::Duration;

use anyhow::Result;
use clap::Parser;
use mesh_relay::{RelayConfig, RelayServer};

/// Standalone NormaCore `"MRY\0"` untrusted UDP relay and reflexive endpoint discovery node.
#[derive(Debug, Parser)]
#[command(name = "mesh-relay", version, about)]
struct Cli {
    /// Tier-2 UDP socket address(es) to listen on (repeatable, e.g. -l 0.0.0.0:47620 -l 0.0.0.0:443).
    #[arg(short = 'l', long = "listen", default_value = "0.0.0.0:47620")]
    listen: Vec<SocketAddr>,

    /// Tier-3 TCP fallback listener address(es) for UDP-blocked firewalls (repeatable, e.g. -t 0.0.0.0:443).
    #[arg(short = 't', long = "tcp-listen")]
    tcp_listen: Vec<SocketAddr>,

    /// Maximum concurrent relay circuit slots (1..=65536).
    #[arg(long, default_value_t = 4096)]
    slots: u32,

    /// Maximum concurrent live circuits permitted per client IP address.
    #[arg(long, default_value_t = 8)]
    per_ip: u32,

    /// Token-bucket burst capacity for HELLO/CHALLENGE cookie issuance.
    #[arg(long, default_value_t = 256)]
    work_capacity: u32,

    /// Milliseconds between work-bucket token refills.
    #[arg(long, default_value_t = 5)]
    work_interval_ms: u64,

    /// Interval in seconds between periodic stats log lines (0 to disable).
    #[arg(long, default_value_t = 60)]
    stats_interval_secs: u64,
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
    let config = RelayConfig {
        listen_addrs: cli.listen,
        tcp_listen_addrs: cli.tcp_listen,
        slots: cli.slots,
        per_ip: cli.per_ip,
        work_capacity: cli.work_capacity,
        work_interval_ms: cli.work_interval_ms,
        stats_interval: Duration::from_secs(cli.stats_interval_secs),
    };

    let server = RelayServer::bind(config).await?;
    let _ = server.run(wait_for_shutdown_signal()).await?;
    Ok(())
}
