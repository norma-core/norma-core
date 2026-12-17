#![cfg(target_os = "linux")]

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::fault::{
    install_udp_block, install_udp_cut, install_udp_drop_from, remove_udp_block, remove_udp_cut,
};
use mesh_netlab::{
    Checks, Kind, Pair, PairOpts, Path, Plan, RECOVERY_DEFAULT, RECOVERY_FAST, Relay,
    SETTLE_WINDOW, SiteOpts, Transport, World, connect_pair_with, watch_health,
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
    pair.finish(checks).await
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
    pair.observe_since(
        &mut checks,
        "while returning to direct",
        restored,
        SECOND,
        0.9,
        SECOND,
    )
    .await;
    pair.hold_from(&mut checks, "after returning to direct", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives cut and restore");
    pair.finish(checks).await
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
    pair.finish(checks).await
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
    pair.finish(checks).await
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
    let new_wan = site_z
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-z has no uplink ip"))?;
    pair.check_peer_address(&mut checks, "after the roam", &pair.a, new_wan);
    pair.hold_from(&mut checks, "after the roam", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives the roam");
    pair.finish(checks).await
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
    pair.observe(
        &mut checks,
        "while moving to the remaining interface",
        roamed,
        RECOVERY_DEFAULT + Duration::from_secs(5),
        0.0,
        RECOVERY_DEFAULT,
    )
    .await;
    let mobile_wan = mobile
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-mobile has no uplink ip"))?;
    pair.check_peer_address(
        &mut checks,
        "on the remaining interface",
        &pair.a,
        mobile_wan,
    );
    pair.check_paths(
        &mut checks,
        "on the remaining interface",
        Path::Direct,
        Path::Direct,
    );
    pair.hold_from(&mut checks, "on the remaining interface", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives losing an interface");
    pair.finish(checks).await
}

fn relayed(tcp: bool, addr: SocketAddr) -> Transport {
    if tcp {
        Transport::RelayedTcp(addr)
    } else {
        Transport::Relayed(addr)
    }
}

fn relay_addr(tcp: bool, relay: &Relay) -> SocketAddr {
    if tcp { relay.tcp() } else { relay.udp() }
}

fn relay_lists(tcp: bool, a: Vec<SocketAddr>, b: Vec<SocketAddr>) -> PairOpts {
    let (udp_a, tcp_a, udp_b, tcp_b) = if tcp {
        (vec![], a, vec![], b)
    } else {
        (a, vec![], b, vec![])
    };
    PairOpts {
        relays_a: Some(udp_a),
        tcp_relays_a: Some(tcp_a),
        relays_b: Some(udp_b),
        tcp_relays_b: Some(tcp_b),
        fast_keepalive: true,
        ..Default::default()
    }
}

async fn rtt_migration(label: &str, kind_a: Kind, kind_b: Kind, tcp: bool) -> Result<()> {
    let plan = Plan::new(label, kind_a, kind_b).await?;
    let slow = plan
        .world
        .add_relay("slow", Some(LinkCondition::new().latency_ms(45)), &[])
        .await?;
    let slow_addr = relay_addr(tcp, &slow);
    let fast_addr = relay_addr(tcp, &plan.world.relay);
    let pair = plan
        .connect(relay_lists(
            tcp,
            vec![slow_addr, fast_addr],
            vec![slow_addr],
        ))
        .await?;
    let mut checks = Checks::new();
    let (res_a, res_b) = tokio::join!(
        pair.a.wait_transport(relayed(tcp, fast_addr)),
        pair.b.wait_transport(relayed(tcp, fast_addr))
    );
    checks.check("peer-a moves to the faster relay", res_a);
    checks.check("peer-b moves to the faster relay", res_b);
    for node in [&pair.a, &pair.b] {
        let seen = node.transports();
        checks.require(
            seen.first().copied() == Some(relayed(tcp, slow_addr)),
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
    pair.hold_from(&mut checks, "on the faster relay", SETTLE_WINDOW)
        .await;
    for node in [&pair.a, &pair.b] {
        let seen = node.transports();
        checks.require(
            seen.last().copied() == Some(relayed(tcp, fast_addr)),
            || format!("{} left the faster relay: {seen:?}", node.dev.name()),
        );
        checks.require(seen.len() == 2, || {
            format!(
                "{} changed relay {} time(s), expected one move from slow to fast: {seen:?}",
                node.dev.name(),
                seen.len().saturating_sub(1)
            )
        });
    }
    checks.check("slow relay", slow.check_health());
    pair.check_sessions(&mut checks, "session survives relay migration");
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn relay_rtt_migration() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    rtt_migration("relay_rtt_migration", Kind::CgnatHard, Kind::Easy, false).await
}

#[tokio::test(flavor = "current_thread")]
async fn tcp_relay_rtt_migration() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    rtt_migration(
        "tcp_relay_rtt_migration",
        Kind::UdpBlocked,
        Kind::UdpBlocked,
        true,
    )
    .await
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum RelayLoss {
    Dies,
    UnreachableForDialer,
}

async fn failover(label: &str, kind: Kind, tcp: bool, loss: RelayLoss) -> Result<()> {
    let plan = Plan::new(label, kind, kind).await?;
    let backup = plan.world.add_relay("backup", None, &[]).await?;
    let main_addr = relay_addr(tcp, &plan.world.relay);
    let backup_addr = relay_addr(tcp, &backup);
    let relays = vec![main_addr, backup_addr];
    let pair = plan
        .connect(relay_lists(tcp, relays.clone(), relays))
        .await?;
    let want = if tcp { Path::RelayTcp } else { Path::Relay };
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, want, want).await?;
    let active = match pair.a.transports().last().copied() {
        Some(Transport::Relayed(addr)) | Some(Transport::RelayedTcp(addr)) => addr,
        other => bail!("peer-a is not on a relay: {other:?}"),
    };
    let survivor = if active == backup_addr {
        main_addr
    } else {
        backup_addr
    };
    match (loss, active.ip()) {
        (RelayLoss::Dies, _) if active == backup_addr => backup.kill(),
        (RelayLoss::Dies, _) => pair.world.relay.kill(),
        (RelayLoss::UnreachableForDialer, std::net::IpAddr::V4(ip)) => {
            install_udp_cut(&pair.site_b.router, ip).await?;
        }
        (RelayLoss::UnreachableForDialer, other) => bail!("active relay {other} is not IPv4"),
    }
    let killed = Instant::now();
    let limit = RECOVERY_FAST * 2;
    let seen_until = watch_health(
        &[&pair.a, &pair.b],
        &[&pair.world.relay, &backup],
        &mut checks,
        killed + Duration::from_secs(60),
    )
    .await;
    pair.check_flows(
        &mut checks,
        "after the active relay was lost",
        killed,
        seen_until,
        0.0,
        limit,
    );
    let (to_b, to_a) = pair.flows(killed, seen_until);
    eprintln!(
        "{label}: in 60s after the relay was lost a->b delivered {} (longest silence {:?}), b->a delivered {} (longest silence {:?})",
        to_b.count, to_b.max_gap, to_a.count, to_a.max_gap
    );
    pair.hold_from(&mut checks, "on the surviving relay", SETTLE_WINDOW)
        .await;
    for node in [&pair.a, &pair.b] {
        checks.require(
            node.transports().last().copied() == Some(relayed(tcp, survivor)),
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
    checks.check("backup relay", backup.check_health());
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn relay_failover() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    failover("relay_failover", Kind::Hard, false, RelayLoss::Dies).await
}

#[tokio::test(flavor = "current_thread")]
async fn tcp_relay_failover() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    failover(
        "tcp_relay_failover",
        Kind::UdpBlocked,
        true,
        RelayLoss::Dies,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_block_then_unblock_mid_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = direct_pair("udp_block_then_unblock_mid_session", fast()).await?;
    install_udp_block(&pair.site_b.router).await?;
    let blocked = Instant::now();
    let limit = RECOVERY_FAST * 2;
    let (res_a, res_b) = tokio::join!(
        pair.a.wait_path_within(Path::Relay, pair.ip_b, limit),
        pair.b.wait_path_within(Path::RelayTcp, pair.ip_a, limit)
    );
    checks.check("peer-a falls back to the UDP relay", res_a);
    checks.check("peer-b falls back to the TCP relay", res_b);
    pair.observe(
        &mut checks,
        "after all UDP was blocked for peer-b",
        blocked,
        limit + Duration::from_secs(5),
        0.0,
        limit,
    )
    .await;
    pair.hold_from(&mut checks, "with UDP blocked", SETTLE_WINDOW)
        .await;
    pair.check_paths(&mut checks, "with UDP blocked", Path::Relay, Path::RelayTcp);
    remove_udp_block(&pair.site_b.router).await?;
    let unblocked = Instant::now();
    checks.check(
        "both sides return to direct after UDP is allowed again",
        pair.reach_within(Path::Direct, DIRECT_RETURN).await,
    );
    pair.observe_since(
        &mut checks,
        "while returning from the TCP relay",
        unblocked,
        SECOND,
        0.9,
        SECOND,
    )
    .await;
    pair.hold_from(&mut checks, "after UDP is allowed again", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives a UDP block");
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn one_way_udp_blackhole_falls_back() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let (pair, mut checks) = direct_pair("one_way_udp_blackhole_falls_back", fast()).await?;
    let a_wan = pair
        .site_a
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-a has no uplink ip"))?;
    install_udp_drop_from(&pair.site_b.router, a_wan).await?;
    let cut = Instant::now();
    checks.check(
        "both sides leave the half-dead direct path",
        pair.reach_within(Path::Relay, RECOVERY_FAST).await,
    );
    pair.observe(
        &mut checks,
        "after peer-b stopped hearing peer-a directly",
        cut,
        RECOVERY_FAST + Duration::from_secs(5),
        0.0,
        RECOVERY_FAST,
    )
    .await;
    pair.hold_from(&mut checks, "on the relay", SETTLE_WINDOW)
        .await;
    pair.check_paths(&mut checks, "on the relay", Path::Relay, Path::Relay);
    pair.check_sessions(&mut checks, "session survives a one-way blackhole");
    pair.finish(checks).await
}

async fn nat_rebinding(label: &str, kind_a: Kind, want: Path) -> Result<()> {
    let pair = Plan::new(label, kind_a, Kind::Hard)
        .await?
        .connect(fast())
        .await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, want, want).await?;
    let before = pair.a.transports().last().copied();
    pair.site_b.router.flush_nat_state().await?;
    let rebound = Instant::now();
    pair.observe(
        &mut checks,
        "after peer-b's NAT forgot its mappings",
        rebound,
        RECOVERY_FAST + Duration::from_secs(5),
        0.0,
        RECOVERY_FAST,
    )
    .await;
    checks.check(
        "both sides are on the expected path again",
        pair.reach_within(want, DIRECT_RETURN).await,
    );
    if want == Path::Direct {
        checks.require(pair.a.transports().last().copied() != before, || {
            format!(
                "peer-a still reports the address peer-b had before the NAT rebinding: {:?}",
                pair.a.transports()
            )
        });
    }
    pair.hold_from(&mut checks, "after the NAT rebinding", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives a NAT rebinding");
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn nat_rebinding_keeps_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    nat_rebinding("nat_rebinding_keeps_session", Kind::Public, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn nat_rebinding_behind_two_nats_keeps_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    nat_rebinding(
        "nat_rebinding_behind_two_nats_keeps_session",
        Kind::EasyAf,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn nat_rebinding_keeps_relayed_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    nat_rebinding(
        "nat_rebinding_keeps_relayed_session",
        Kind::Hard,
        Path::Relay,
    )
    .await
}

async fn impaired_direct_pair(label: &str, link: LinkCondition) -> Result<Pair> {
    impaired_pair(label, link, PairOpts::default()).await
}

async fn impaired_pair(label: &str, link: LinkCondition, opts: PairOpts) -> Result<Pair> {
    let plan = Plan::new(label, Kind::Easy, Kind::Easy).await?;
    for dev in [&plan.dev_a, &plan.dev_b] {
        dev.default_iface()
            .ok_or_else(|| anyhow!("{} has no default iface", dev.name()))?
            .set_condition(link, LinkDirection::Both)
            .await?;
    }
    plan.connect(opts).await
}

fn bulk() -> PairOpts {
    PairOpts {
        message_a: Some("a".repeat(8000)),
        message_b: Some("b".repeat(8000)),
        ..Default::default()
    }
}

#[tokio::test(flavor = "current_thread")]
async fn rate_capped_link_carries_traffic_below_the_cap() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let pair = impaired_pair(
        "rate_capped_link_carries_traffic_below_the_cap",
        LinkCondition::new().rate_kbit(1000),
        bulk(),
    )
    .await?;
    pair.hold(Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn saturated_link_keeps_the_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let pair = impaired_pair(
        "saturated_link_keeps_the_session",
        LinkCondition::new().rate_kbit(128),
        PairOpts {
            message_a: Some("a".repeat(1000)),
            message_b: Some("b".repeat(1000)),
            send_interval_ms: Some(20),
            ..Default::default()
        },
    )
    .await?;
    let mut checks = Checks::new();
    let start = Instant::now();
    let end = watch_health(
        &[&pair.a, &pair.b],
        &[&pair.world.relay],
        &mut checks,
        start + Duration::from_secs(40),
    )
    .await;
    let (to_b, to_a) = pair.flows((end - Duration::from_secs(10)).max(start), end);
    eprintln!(
        "saturated_link_keeps_the_session: 400 kbit/s of single-datagram messages offered over 128 kbit/s; last 10s delivered a->b {} b->a {} of ~500; paths a={:?} b={:?}",
        to_b.count,
        to_a.count,
        pair.a.transports(),
        pair.b.transports()
    );
    checks.require(to_b.count > 0 && to_a.count > 0, || {
        format!(
            "no message got through a saturated link in the last 10s (a->b {}, b->a {})",
            to_b.count, to_a.count
        )
    });
    pair.check_sessions(&mut checks, "session survives a saturated link");
    pair.finish(checks).await
}

async fn address_renewal(label: &str, plan: Plan, want: Path) -> Result<()> {
    let mut pair = plan.connect(fast()).await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, want, want).await?;
    let old = pair.b.dev.ip();
    let new = pair
        .b
        .dev
        .default_iface()
        .ok_or_else(|| anyhow!("peer-b has no default iface"))?
        .renew_ip()
        .await?;
    let renewed = Instant::now();
    if want == Path::Local {
        pair.ip_b = new;
    }
    eprintln!("{label}: peer-b address {old:?} -> {new}");
    pair.observe(
        &mut checks,
        "after peer-b got a new address on the same network",
        renewed,
        RECOVERY_FAST + Duration::from_secs(5),
        0.0,
        RECOVERY_FAST,
    )
    .await;
    checks.check(
        "both sides are on the expected path again",
        pair.reach_within(want, DIRECT_RETURN).await,
    );
    if want == Path::Local {
        pair.check_peer_address(&mut checks, "after the renewal", &pair.a, new);
    }
    pair.hold_from(&mut checks, "after the address renewal", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives an address renewal");
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn address_renewal_behind_nat_keeps_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let label = "address_renewal_behind_nat_keeps_session";
    let plan = Plan::new(label, Kind::Easy, Kind::Easy).await?;
    address_renewal(label, plan, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn address_renewal_on_same_lan_keeps_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let label = "address_renewal_on_same_lan_keeps_session";
    let plan = Plan::same_lan(label, Kind::Easy, SiteOpts::default()).await?;
    address_renewal(label, plan, Path::Local).await
}

#[tokio::test(flavor = "current_thread")]
async fn relay_unreachable_for_one_side_moves_both() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    failover(
        "relay_unreachable_for_one_side_moves_both",
        Kind::Hard,
        false,
        RelayLoss::UnreachableForDialer,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn direct_upgrade_over_slow_reordering_links() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let mut link = LinkCondition::new().latency_ms(60).jitter_ms(10);
    link.reorder_pct = 5.0;
    link.duplicate_pct = 2.0;
    let pair = impaired_direct_pair("direct_upgrade_over_slow_reordering_links", link).await?;
    pair.hold(Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn lossy_direct_path_stays_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let pair = impaired_direct_pair(
        "lossy_direct_path_stays_direct",
        LinkCondition::new().loss_pct(3.0),
    )
    .await?;
    let mut checks = Checks::new();
    let (res_a, res_b) = tokio::join!(
        pair.a.wait_stable(Path::Direct, pair.ip_b),
        pair.b.wait_stable(Path::Direct, pair.ip_a)
    );
    checks.check("peer-a path", res_a);
    checks.check("peer-b path", res_b);
    let start = Instant::now();
    let from_a = pair.a.transport_count();
    let from_b = pair.b.transport_count();
    pair.observe(
        &mut checks,
        "direct traffic over links with 3% loss each way",
        start,
        Duration::from_secs(30),
        0.7,
        Duration::from_secs(3),
    )
    .await;
    for (node, from) in [(&pair.a, from_a), (&pair.b, from_b)] {
        let moves = node.transport_count().saturating_sub(from);
        checks.require(moves == 0, || {
            format!(
                "{} left the lossy direct path {moves} time(s); transports={:?}",
                node.dev.name(),
                node.transports()
            )
        });
    }
    pair.check_sessions(&mut checks, "session survives packet loss");
    pair.finish(checks).await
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
    let end = watch_health(
        &[&node_a, &node_b],
        &[&lossy],
        &mut checks,
        start + Duration::from_secs(20),
    )
    .await;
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
    checks.check("health", node_a.check_health().await);
    checks.check("health", node_b.check_health().await);
    checks.check("health", lossy.check_health());
    checks.check("errors", node_a.assert_no_errors());
    checks.check("errors", node_b.assert_no_errors());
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
    let tight = || {
        if kind == Kind::UdpBlocked {
            SiteOpts {
                tcp_timeout: Some(30),
                ..Default::default()
            }
        } else {
            SiteOpts {
                udp_timeouts: Some((20, 30)),
                ..Default::default()
            }
        }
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
        "one message every 35s through a NAT with a 30s idle timeout",
        start,
        Duration::from_secs(78),
        0.8,
        Duration::from_secs(37),
    )
    .await;
    pair.check_paths(&mut checks, "after 78s idle", want, want);
    pair.check_undisturbed(&mut checks, "after 78s idle");
    pair.finish(checks).await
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

#[tokio::test(flavor = "current_thread")]
async fn idle_tcp_relay_survives_nat_timeout() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    idle_pair(
        "idle_tcp_relay_survives_nat_timeout",
        Kind::UdpBlocked,
        Path::RelayTcp,
    )
    .await
}
