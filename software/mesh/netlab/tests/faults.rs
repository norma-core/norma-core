#![cfg(target_os = "linux")]

use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::fault::{install_udp_cut, remove_udp_cut};
use mesh_netlab::{
    Checks, Kind, Pair, PairOpts, Path, Plan, RECOVERY_DEFAULT, RECOVERY_FAST, SETTLE_WINDOW,
    SiteOpts, Transport, World, connect_pair_with,
};
use patchbay::{IfaceConfig, LinkCondition, LinkDirection};

const DIRECT_RETURN: Duration = Duration::from_secs(45);
const SECOND: Duration = Duration::from_secs(1);

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

fn fast() -> PairOpts {
    PairOpts {
        fast_keepalive: true,
        ..Default::default()
    }
}

async fn direct_pair(label: &str, opts: PairOpts) -> Result<(Pair, Checks)> {
    let pair = Plan::new(label, Kind::Easy, Kind::Easy)
        .await?
        .connect(opts)
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Direct, Path::Direct)
        .await?;
    Ok((pair, checks))
}

async fn cut_direct(pair: &Pair) -> Result<Instant> {
    let a_wan = pair
        .site_a
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-a has no uplink ip"))?;
    install_udp_cut(&pair.site_b.router, a_wan).await?;
    Ok(Instant::now())
}

async fn cut_falls_back(label: &str, opts: PairOpts, recovery: Duration) -> Result<()> {
    let (pair, mut checks) = direct_pair(label, opts).await?;
    let cut = cut_direct(&pair).await?;
    checks.check(
        "both sides fall back to the relay",
        pair.reach_within(Path::Relay, recovery).await,
    );
    let window = recovery + Duration::from_secs(5);
    pair.observe(
        &mut checks,
        "while falling back",
        cut,
        window,
        0.0,
        recovery,
    )
    .await;
    pair.observe(
        &mut checks,
        "after fallback",
        cut + window,
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    pair.check_paths(&mut checks, "after fallback", Path::Relay, Path::Relay);
    pair.check_sessions(&mut checks, "session survives the cut");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn direct_cut_falls_back_to_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    cut_falls_back("direct_cut_falls_back_to_relay", fast(), RECOVERY_FAST).await
}

#[tokio::test(flavor = "current_thread")]
async fn direct_cut_default_timers() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    cut_falls_back(
        "direct_cut_default_timers",
        PairOpts::default(),
        RECOVERY_DEFAULT,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn cut_then_restore_returns_to_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = direct_pair("cut_then_restore_returns_to_direct", fast()).await?;
    cut_direct(&pair).await?;
    pair.reach_within(Path::Relay, RECOVERY_FAST * 2).await?;
    tokio::time::sleep(Duration::from_secs(3)).await;
    remove_udp_cut(&pair.site_b.router).await?;
    let restored = Instant::now();
    checks.check(
        "both sides return to direct after the cut is lifted",
        pair.reach_within(Path::Direct, DIRECT_RETURN).await,
    );
    pair.check_flows(
        &mut checks,
        "while returning to direct",
        restored,
        Instant::now(),
        0.9,
        SECOND,
    );
    pair.hold_from(&mut checks, "after returning to direct", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives cut and restore");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn relay_loss_keeps_direct_path() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) =
        direct_pair("relay_loss_keeps_direct_path", PairOpts::default()).await?;
    let moves_a = pair.a.transport_count();
    let moves_b = pair.b.transport_count();
    pair.world.relay.kill();
    let killed = Instant::now();
    pair.observe(
        &mut checks,
        "direct traffic with the relay gone",
        killed,
        Duration::from_secs(40),
        0.95,
        SECOND,
    )
    .await;
    pair.check_paths(
        &mut checks,
        "with the relay gone",
        Path::Direct,
        Path::Direct,
    );
    pair.check_sessions(&mut checks, "session survives relay loss");
    for (node, mark) in [(&pair.a, moves_a), (&pair.b, moves_b)] {
        let moves = node.transport_count().saturating_sub(mark);
        checks.require(moves == 0, || {
            format!(
                "{} changed path {moves} time(s) after the relay died; transports={:?}",
                node.dev.name(),
                node.transports()
            )
        });
    }
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn link_flap_recovers() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = direct_pair("link_flap_recovers", fast()).await?;
    let iface_b = pair
        .b
        .dev
        .default_iface()
        .ok_or_else(|| anyhow!("peer-b has no default iface"))?;
    iface_b.link_down().await?;
    tokio::time::sleep(Duration::from_secs(3)).await;
    iface_b.link_up().await?;
    let up = Instant::now();
    pair.observe(
        &mut checks,
        "after the link returns",
        up,
        Duration::from_secs(10),
        0.0,
        RECOVERY_FAST,
    )
    .await;
    pair.observe(
        &mut checks,
        "once recovered",
        up + Duration::from_secs(10),
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    checks.check(
        "both sides are direct again",
        pair.reach_within(Path::Direct, DIRECT_RETURN).await,
    );
    pair.hold_from(&mut checks, "after the flap", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives a 3s link flap");
    pair.finish(checks)
}

async fn roam(label: &str, opts: PairOpts, recovery: Duration) -> Result<()> {
    let plan = Plan::new(label, Kind::Easy, Kind::Easy).await?;
    let site_z = plan.world.add_site("site-z", Kind::Easy).await?;
    let pair = plan.connect(opts).await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Direct, Path::Direct)
        .await?;
    let iface_b = pair
        .b
        .dev
        .default_iface()
        .ok_or_else(|| anyhow!("peer-b has no default iface"))?;
    let before = pair.a.transports().last().copied();
    iface_b.replug(site_z.router.id()).await?;
    let roamed = Instant::now();
    let window = recovery + Duration::from_secs(5);
    pair.observe(&mut checks, "while roaming", roamed, window, 0.0, recovery)
        .await;
    pair.observe(
        &mut checks,
        "after roaming",
        roamed + window,
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    let (to_b, to_a) = pair.flows(roamed, roamed + window);
    eprintln!(
        "{label}: longest silence after roam a->b {:?}, b->a {:?}",
        to_b.max_gap, to_a.max_gap
    );
    checks.check(
        "both sides are direct on the new network",
        pair.reach_within(Path::Direct, DIRECT_RETURN).await,
    );
    checks.require(pair.a.transports().last().copied() != before, || {
        format!(
            "peer-a still reports the address peer-b had before the roam: {:?}",
            pair.a.transports()
        )
    });
    pair.hold_from(&mut checks, "after the roam", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives the roam");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn roam_to_other_network() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    roam(
        "roam_to_other_network",
        PairOpts::default(),
        RECOVERY_DEFAULT,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn roam_fast_keepalive() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    roam("roam_fast_keepalive", fast(), RECOVERY_FAST).await
}

#[tokio::test(flavor = "current_thread")]
async fn roam_between_two_interfaces() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("roam_between_two_interfaces", Kind::Easy, Kind::Easy).await?;
    let mobile = plan.world.add_site("site-mobile", Kind::Easy).await?;
    plan.dev_b
        .add_iface(
            "eth1",
            IfaceConfig::routed(mobile.router.id())
                .condition(LinkCondition::new().latency_ms(50), LinkDirection::Both),
        )
        .await?;
    let pair = plan.connect(PairOpts::default()).await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Direct, Path::Direct)
        .await?;
    let wifi = pair
        .b
        .dev
        .iface("eth0")
        .ok_or_else(|| anyhow!("peer-b has no eth0"))?;
    wifi.link_down().await?;
    pair.b.dev.set_default_route("eth1").await?;
    let roamed = Instant::now();
    let (res_a, res_b) = tokio::join!(
        pair.a
            .wait_new_path(Path::Direct, pair.ip_b, roamed, Duration::from_secs(30)),
        pair.b
            .wait_path_within(Path::Direct, pair.ip_a, Duration::from_secs(30))
    );
    checks.check("peer-a is direct to the remaining interface", res_a);
    checks.check("peer-b is direct over the remaining interface", res_b);
    let settled = Instant::now();
    pair.check_flows(
        &mut checks,
        "while moving to the remaining interface",
        roamed,
        settled.max(roamed + RECOVERY_DEFAULT),
        0.0,
        RECOVERY_DEFAULT,
    );
    pair.observe(
        &mut checks,
        "on the remaining interface",
        Instant::now(),
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    pair.check_sessions(&mut checks, "session survives losing an interface");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn relay_rtt_migration() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("relay_rtt_migration", Kind::CgnatHard, Kind::Easy).await?;
    let slow = plan
        .world
        .add_relay("slow", Some(LinkCondition::new().latency_ms(45)), &[])
        .await?;
    let fast_relay = plan.world.relay.udp();
    let pair = plan
        .connect(PairOpts {
            relays_a: Some(vec![slow.udp(), fast_relay]),
            tcp_relays_a: Some(vec![]),
            relays_b: Some(vec![slow.udp()]),
            tcp_relays_b: Some(vec![]),
            fast_keepalive: true,
            ..Default::default()
        })
        .await?;
    let mut checks = Checks::new();
    let (res_a, res_b) = tokio::join!(
        pair.a.wait_transport(Transport::Relayed(fast_relay)),
        pair.b.wait_transport(Transport::Relayed(fast_relay))
    );
    checks.check("peer-a moves to the faster relay", res_a);
    checks.check("peer-b moves to the faster relay", res_b);
    for node in [&pair.a, &pair.b] {
        let seen = node.transports();
        checks.require(
            seen.first().copied() == Some(Transport::Relayed(slow.udp())),
            || {
                format!(
                    "{} did not start on the slow relay: {seen:?}",
                    node.dev.name()
                )
            },
        );
        checks.require(
            !seen.iter().any(|t| matches!(t, Transport::Direct(_))),
            || format!("{} unexpectedly went direct: {seen:?}", node.dev.name()),
        );
    }
    pair.observe(
        &mut checks,
        "after moving to the faster relay",
        Instant::now(),
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    for (node, peer_ip) in [(&pair.a, pair.ip_b), (&pair.b, pair.ip_a)] {
        checks.require(
            node.transports().last().copied() == Some(Transport::Relayed(fast_relay)),
            || {
                format!(
                    "{} left the faster relay: {:?}",
                    node.dev.name(),
                    node.transports()
                )
            },
        );
        checks.check("no downgrade", node.assert_no_downgrades(peer_ip));
    }
    pair.check_sessions(&mut checks, "session survives relay migration");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn relay_failover() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("relay_failover", Kind::Hard, Kind::Hard).await?;
    let backup = plan.world.add_relay("backup", None, &[]).await?;
    let relays = vec![plan.world.relay.udp(), backup.udp()];
    let pair = plan
        .connect(PairOpts {
            relays_a: Some(relays.clone()),
            tcp_relays_a: Some(vec![]),
            relays_b: Some(relays.clone()),
            tcp_relays_b: Some(vec![]),
            fast_keepalive: true,
            ..Default::default()
        })
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Relay, Path::Relay)
        .await?;
    let active = match pair.a.transports().last().copied() {
        Some(Transport::Relayed(addr)) => addr,
        other => bail!("peer-a is not on a UDP relay: {other:?}"),
    };
    let survivor = if active == backup.udp() {
        backup.kill();
        pair.world.relay.udp()
    } else {
        pair.world.relay.kill();
        backup.udp()
    };
    let killed = Instant::now();
    let limit = RECOVERY_FAST * 2;
    pair.observe(
        &mut checks,
        "after the active relay died",
        killed,
        Duration::from_secs(60),
        0.0,
        limit,
    )
    .await;
    let (to_b, to_a) = pair.flows(killed, killed + Duration::from_secs(60));
    eprintln!(
        "relay_failover: in 60s after the relay died a->b delivered {} (longest silence {:?}), b->a delivered {} (longest silence {:?})",
        to_b.count, to_b.max_gap, to_a.count, to_a.max_gap
    );
    pair.observe(
        &mut checks,
        "on the surviving relay",
        Instant::now(),
        Duration::from_secs(10),
        0.9,
        SECOND,
    )
    .await;
    for node in [&pair.a, &pair.b] {
        checks.require(
            node.transports().last().copied() == Some(Transport::Relayed(survivor)),
            || {
                format!(
                    "{} is not on the surviving relay {survivor}: {:?}",
                    node.dev.name(),
                    node.transports()
                )
            },
        );
    }
    pair.check_sessions(&mut checks, "session survives relay failover");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn lossy_relay_carries_traffic() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("lossy_relay_carries_traffic").await?;
    let lossy = world
        .add_relay_with(
            "lossy",
            Some(
                LinkCondition::new()
                    .latency_ms(15)
                    .jitter_ms(5)
                    .loss_pct(10.0),
            ),
            LinkDirection::Both,
            &[],
        )
        .await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::CgnatHard).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let connected = Instant::now();
    let (node_a, node_b) = connect_pair_with(
        &world,
        &dev_a,
        &dev_b,
        PairOpts {
            relays_a: Some(vec![lossy.udp()]),
            tcp_relays_a: Some(vec![]),
            relays_b: Some(vec![lossy.udp()]),
            tcp_relays_b: Some(vec![]),
            no_direct_upgrade: true,
            ..Default::default()
        },
    )
    .await?;
    let mut checks = Checks::new();
    let handshake = connected.elapsed();
    checks.require(handshake <= Duration::from_secs(10), || {
        format!("first messages took {handshake:?} over a 10% loss relay (limit 10s)")
    });
    let start = Instant::now();
    tokio::time::sleep(Duration::from_secs(20)).await;
    let end = Instant::now();
    for (node, text) in [(&node_a, "from-b"), (&node_b, "from-a")] {
        let flow = node.flow(text, start, end);
        checks.require(
            flow.count >= 48 && flow.max_gap <= Duration::from_secs(3),
            || {
                format!(
                    "{} received {} of ~80 {text:?} messages over a 10% loss relay (minimum 48), longest silence {:?} (limit 3s)",
                    node.dev.name(),
                    flow.count,
                    flow.max_gap
                )
            },
        );
        checks.check("session", node.assert_single_session());
        checks.require(
            node.transports()
                .iter()
                .all(|t| *t == Transport::Relayed(lossy.udp())),
            || {
                format!(
                    "{} left the only relay: {:?}",
                    node.dev.name(),
                    node.transports()
                )
            },
        );
    }
    if let Err(err) = checks.finish() {
        bail!(
            "{err}\n--- peer-a ---\n{}\n--- peer-b ---\n{}",
            node_a.output(),
            node_b.output()
        );
    }
    Ok(())
}

async fn idle_pair(label: &str, kind: Kind, want: Path) -> Result<()> {
    let tight = || SiteOpts {
        udp_timeouts: Some((20, 30)),
        ..Default::default()
    };
    let plan = Plan::with_sites(label, kind, tight(), kind, tight()).await?;
    let pair = plan
        .connect(PairOpts {
            send_interval_ms: Some(35_000),
            ..Default::default()
        })
        .await?;
    let start = Instant::now();
    pair.hold(want, want).await?;
    let mut checks = Checks::new();
    pair.observe(
        &mut checks,
        "one message every 35s through a NAT with a 30s UDP timeout",
        start,
        Duration::from_secs(78),
        0.8,
        Duration::from_secs(37),
    )
    .await;
    pair.check_paths(&mut checks, "after 78s idle", want, want);
    pair.check_undisturbed(&mut checks, "after 78s idle");
    pair.finish(checks)
}

#[tokio::test(flavor = "current_thread")]
async fn idle_direct_survives_nat_timeout() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    idle_pair("idle_direct_survives_nat_timeout", Kind::Easy, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn idle_relay_survives_nat_timeout() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    idle_pair("idle_relay_survives_nat_timeout", Kind::Hard, Path::Relay).await
}
