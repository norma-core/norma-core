#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use anyhow::{Result, bail};
use mesh_netlab::{
    Checks, EXPECT_TIMEOUT, Kind, Node, Pair, PairOpts, Path, Plan, SETTLE_WINDOW, World,
    watch_health,
};

const RESUME_LIMIT: Duration = Duration::from_secs(10);

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Who {
    Dialer,
    Listener,
    Both,
}

struct Case {
    label: &'static str,
    a: Kind,
    b: Kind,
    want: Path,
    who: Who,
    graceful: bool,
    relay_down: bool,
    invite: bool,
    forget_invite: bool,
}

impl Case {
    fn new(label: &'static str, a: Kind, b: Kind, want: Path, who: Who) -> Self {
        Self {
            label,
            a,
            b,
            want,
            who,
            graceful: false,
            relay_down: false,
            invite: false,
            forget_invite: false,
        }
    }
}

struct Side<'a> {
    node: &'a Node,
    peer_ip: Ipv4Addr,
    hears: &'a str,
    restarted: bool,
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
    let end = watch_health(
        &[sides[0].node, sides[1].node],
        &[],
        checks,
        Instant::now() + SETTLE_WINDOW,
    )
    .await;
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
        if side.restarted {
            checks.check(what, side.node.assert_no_downgrades(side.peer_ip));
            checks.check(what, side.node.assert_no_churn(side.peer_ip));
            if want != Path::RelayTcp {
                checks.check(what, side.node.assert_no_tcp_relay());
            }
        } else {
            let steps = side.node.steps_since(since, side.peer_ip);
            checks.require(steps.downgrades <= 1, || {
                format!(
                    "{what}: {name} downgraded its path {} time(s) while its peer restarted (one fallback is expected); transports={:?}",
                    steps.downgrades,
                    side.node.transports()
                )
            });
            checks.require(steps.churn == 0, || {
                format!(
                    "{what}: {name} migrated {} time(s) within the same tier while its peer restarted; transports={:?}",
                    steps.churn,
                    side.node.transports()
                )
            });
            checks.require(want == Path::RelayTcp || !steps.tcp_relay, || {
                format!(
                    "{what}: {name} used the TCP relay while its peer restarted although its network does not block UDP; transports={:?}",
                    side.node.transports()
                )
            });
        }
        checks.check(what, side.node.check_health().await);
        checks.check(what, side.node.assert_no_errors());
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

fn without_invite(uri: &str) -> String {
    let (rest, fragment) = match uri.split_once('#') {
        Some((rest, fragment)) => (rest, Some(fragment)),
        None => (uri, None),
    };
    let (base, query) = rest.split_once('?').unwrap_or((rest, ""));
    let kept: Vec<&str> = query
        .split('&')
        .filter(|param| !param.is_empty() && !param.starts_with("invite="))
        .collect();
    let mut out = base.to_string();
    if !kept.is_empty() {
        out.push('?');
        out.push_str(&kept.join("&"));
    }
    if let Some(fragment) = fragment {
        out.push('#');
        out.push_str(fragment);
    }
    out
}

async fn stop_and_restart(node: Node, case: &Case, checks: &mut Checks) -> Result<Node> {
    if case.graceful {
        let name = node.dev.name().to_string();
        match node.terminate().await {
            Ok(status) => checks.require(status.success(), || {
                format!("{name} exited with {status} after SIGTERM")
            }),
            Err(err) => checks.check("stops on SIGTERM", Err(err)),
        }
    }
    if !case.forget_invite {
        return node.restart().await;
    }
    let name = node.dev.name().to_string();
    let mut stripped = false;
    let node = node
        .restart_with(|args| {
            if let Some(uri) = &args.connect {
                let plain = without_invite(uri);
                stripped = plain != *uri;
                args.connect = Some(plain);
            }
        })
        .await?;
    checks.require(stripped, || {
        format!("{name} had no invite in its dial address, so nothing was forgotten")
    });
    Ok(node)
}

async fn restart_case(case: Case) -> Result<()> {
    let pair = Plan::new(case.label, case.a, case.b)
        .await?
        .connect(PairOpts {
            invite: case.invite,
            ..Default::default()
        })
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, case.want, case.want).await?;
    let Pair {
        mut a,
        mut b,
        ip_a,
        ip_b,
        site_a: _site_a,
        site_b: _site_b,
        world,
        ..
    } = pair;
    if case.relay_down {
        world.relay.kill();
    }
    let restart_a = case.who != Who::Dialer;
    let restart_b = case.who != Who::Listener;
    if restart_a {
        a = stop_and_restart(a, &case, &mut checks).await?;
    }
    if restart_b {
        b = stop_and_restart(b, &case, &mut checks).await?;
    }
    let since = if restart_a {
        a.started_at()
    } else {
        b.started_at()
    };
    check_resumed(
        &mut checks,
        case.label,
        [
            Side {
                node: &a,
                peer_ip: ip_b,
                hears: "from-b",
                restarted: restart_a,
            },
            Side {
                node: &b,
                peer_ip: ip_a,
                hears: "from-a",
                restarted: restart_b,
            },
        ],
        since,
        case.want,
    )
    .await;
    finish(checks, &world, &a, &b)
}

fn finish(mut checks: Checks, world: &World, a: &Node, b: &Node) -> Result<()> {
    checks.check("relay", world.relay.check_health());
    report(checks, a, b)
}

#[tokio::test(flavor = "current_thread")]
async fn restart_dialer_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case::new(
        "restart_dialer_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
        Who::Dialer,
    ))
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_listener_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case::new(
        "restart_listener_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
        Who::Listener,
    ))
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_both_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case::new(
        "restart_both_reconnects",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
        Who::Both,
    ))
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_relayed_dialer_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case::new(
        "restart_relayed_dialer_reconnects",
        Kind::Hard,
        Kind::Hard,
        Path::Relay,
        Who::Dialer,
    ))
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_dialer_with_relay_down_uses_known_address() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case {
        relay_down: true,
        ..Case::new(
            "restart_dialer_with_relay_down_uses_known_address",
            Kind::Public,
            Kind::Easy,
            Path::Direct,
            Who::Dialer,
        )
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn graceful_restart_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case {
        graceful: true,
        ..Case::new(
            "graceful_restart_reconnects",
            Kind::Easy,
            Kind::Easy,
            Path::Direct,
            Who::Dialer,
        )
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_after_invite_enrolment_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case {
        invite: true,
        ..Case::new(
            "restart_after_invite_enrolment_reconnects",
            Kind::Easy,
            Kind::Easy,
            Path::Direct,
            Who::Dialer,
        )
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_without_invite_reconnects_from_stored_keys() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case {
        invite: true,
        forget_invite: true,
        ..Case::new(
            "restart_without_invite_reconnects_from_stored_keys",
            Kind::Easy,
            Kind::Easy,
            Path::Direct,
            Who::Dialer,
        )
    })
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn restart_tcp_relayed_dialer_reconnects() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    restart_case(Case::new(
        "restart_tcp_relayed_dialer_reconnects",
        Kind::UdpBlocked,
        Kind::UdpBlocked,
        Path::RelayTcp,
        Who::Dialer,
    ))
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn graceful_shutdown_notifies_peer() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let pair = Plan::new("graceful_shutdown_notifies_peer", Kind::Easy, Kind::Easy)
        .await?
        .connect(PairOpts::default())
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Direct, Path::Direct)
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
    let closed = pair.a.closed();
    checks.require(closed == ["0"], || {
        format!(
            "peer-a should report exactly one CLOSED with reason 0 within 2s of peer-b shutting down cleanly, got {closed:?}"
        )
    });
    match pair.a.terminate().await {
        Ok(status) => checks.require(status.success(), || {
            format!("peer-a exited with {status} after SIGTERM")
        }),
        Err(err) => checks.check("peer-a stops on SIGTERM", Err(err)),
    }
    pair.finish(checks).await
}
