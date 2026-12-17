#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use anyhow::{Result, bail};
use mesh_netlab::{Checks, EXPECT_TIMEOUT, Kind, Node, Pair, PairOpts, Path, Plan, SETTLE_WINDOW};

const RESUME_LIMIT: Duration = Duration::from_secs(10);

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

async fn held(label: &str, a: Kind, b: Kind, want: Path) -> Result<(Pair, Checks)> {
    let pair = Plan::new(label, a, b)
        .await?
        .connect(PairOpts::default())
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, want, want).await?;
    Ok((pair, checks))
}

struct Side<'a> {
    node: &'a Node,
    peer_ip: Ipv4Addr,
    hears: &'a str,
}

async fn check_resumed(
    checks: &mut Checks,
    what: &str,
    sides: [Side<'_>; 2],
    since: Instant,
    want: Path,
) {
    let (res_0, res_1) = tokio::join!(
        sides[0]
            .node
            .wait_new_path(want, sides[0].peer_ip, since, EXPECT_TIMEOUT),
        sides[1]
            .node
            .wait_new_path(want, sides[1].peer_ip, since, EXPECT_TIMEOUT)
    );
    checks.check(what, res_0);
    checks.check(what, res_1);
    let marks = [
        sides[0].node.transport_count(),
        sides[1].node.transport_count(),
    ];
    tokio::time::sleep(SETTLE_WINDOW).await;
    let end = Instant::now();
    for (side, mark) in sides.iter().zip(marks) {
        let name = side.node.dev.name();
        let first = side.node.flow(side.hears, since, since + RESUME_LIMIT);
        checks.require(first.count > 0, || {
            format!(
                "{what}: {name} heard no {:?} within {RESUME_LIMIT:?} of the restart",
                side.hears
            )
        });
        let steady = side.node.flow(side.hears, end - SETTLE_WINDOW, end);
        checks.require(
            steady.count >= 36 && steady.max_gap <= Duration::from_secs(1),
            || {
                format!(
                    "{what}: {name} heard {} of ~40 {:?} once reconnected, longest silence {:?}",
                    steady.count, side.hears, steady.max_gap
                )
            },
        );
        let moves = side.node.transport_count().saturating_sub(mark);
        checks.require(moves == 0, || {
            format!(
                "{what}: {name} changed path {moves} more time(s) after reconnecting; transports={:?}",
                side.node.transports()
            )
        });
    }
}

fn report(checks: Checks, a: &Node, b: &Node) -> Result<()> {
    if let Err(err) = checks.finish() {
        bail!(
            "{err}\n--- peer-a transports={:?} ---\n{}\n--- peer-b transports={:?} ---\n{}",
            a.transports(),
            a.output(),
            b.transports(),
            b.output()
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn restart_dialer_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "restart_dialer_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
    )
    .await?;
    let Pair {
        a,
        b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world: _world,
        ..
    } = pair;
    let since = Instant::now();
    let b = b.restart().await?;
    check_resumed(
        &mut checks,
        "dialer restarted",
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
            },
        ],
        since,
        Path::Direct,
    )
    .await;
    report(checks, &a, &b)
}

#[tokio::test(flavor = "current_thread")]
async fn restart_listener_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "restart_listener_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
    )
    .await?;
    let Pair {
        a,
        b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world: _world,
        ..
    } = pair;
    let since = Instant::now();
    let a = a.restart().await?;
    check_resumed(
        &mut checks,
        "listener restarted",
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
            },
        ],
        since,
        Path::Direct,
    )
    .await;
    report(checks, &a, &b)
}

#[tokio::test(flavor = "current_thread")]
async fn restart_both_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "restart_both_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
    )
    .await?;
    let Pair {
        a,
        b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world: _world,
        ..
    } = pair;
    let since = Instant::now();
    let a = a.restart().await?;
    let b = b.restart().await?;
    check_resumed(
        &mut checks,
        "both restarted",
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
            },
        ],
        since,
        Path::Direct,
    )
    .await;
    report(checks, &a, &b)
}

#[tokio::test(flavor = "current_thread")]
async fn restart_relayed_dialer_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "restart_relayed_dialer_reconnects",
        Kind::Hard,
        Kind::Hard,
        Path::Relay,
    )
    .await?;
    let Pair {
        a,
        b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world: _world,
        ..
    } = pair;
    let since = Instant::now();
    let b = b.restart().await?;
    check_resumed(
        &mut checks,
        "relayed dialer restarted",
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
            },
        ],
        since,
        Path::Relay,
    )
    .await;
    report(checks, &a, &b)
}

#[tokio::test(flavor = "current_thread")]
async fn restart_dialer_with_relay_down_uses_known_address() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "restart_dialer_with_relay_down_uses_known_address",
        Kind::Public,
        Kind::Easy,
        Path::Direct,
    )
    .await?;
    let Pair {
        a,
        b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world,
        ..
    } = pair;
    world.relay.kill();
    let since = Instant::now();
    let b = b.restart().await?;
    check_resumed(
        &mut checks,
        "dialer restarted with the relay down",
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
            },
        ],
        since,
        Path::Direct,
    )
    .await;
    report(checks, &a, &b)
}

#[tokio::test(flavor = "current_thread")]
async fn graceful_shutdown_notifies_peer() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = held(
        "graceful_shutdown_notifies_peer",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
    )
    .await?;
    let stopped = Instant::now();
    match pair.b.terminate().await {
        Ok(status) => checks.require(status.success(), || {
            format!("peer-b exited with {status} after SIGTERM")
        }),
        Err(err) => checks.check("peer-b stops on SIGTERM", Err(err)),
    }
    let deadline = stopped + Duration::from_secs(2);
    while pair.a.closed().is_empty() && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    checks.require(!pair.a.closed().is_empty(), || {
        "peer-a did not report CLOSED within 2s of peer-b shutting down cleanly".to_string()
    });
    match pair.a.terminate().await {
        Ok(status) => checks.require(status.success(), || {
            format!("peer-a exited with {status} after SIGTERM")
        }),
        Err(err) => checks.check("peer-a stops on SIGTERM", Err(err)),
    }
    pair.finish(checks)
}
