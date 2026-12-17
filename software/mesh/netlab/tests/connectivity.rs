#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::fault::install_host_firewall;
use mesh_netlab::{Checks, Kind, Node, NodeArgs, PairOpts, Path, Plan, SiteOpts, World};
use patchbay::Ipv4Net;

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

async fn expect(plan: Plan, opts: PairOpts, want_a: Path, want_b: Path) -> Result<()> {
    let pair = plan.connect(opts).await?;
    pair.hold(want_a, want_b).await
}

async fn expect_kinds(label: &str, a: Kind, b: Kind, want_a: Path, want_b: Path) -> Result<()> {
    expect(
        Plan::new(label, a, b).await?,
        PairOpts::default(),
        want_a,
        want_b,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn easy_easy_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "easy_easy_direct",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn same_lan_local() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::same_lan("same_lan_local", Kind::Easy, SiteOpts::default()).await?,
        PairOpts::default(),
        Path::Local,
        Path::Local,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn same_lan_cgnat_range_local() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let cidr = Ipv4Net::new(Ipv4Addr::new(100, 64, 7, 0), 24)?;
    expect(
        Plan::same_lan(
            "same_lan_cgnat_range_local",
            Kind::Easy,
            SiteOpts {
                downstream_cidr: Some(cidr),
                ..Default::default()
            },
        )
        .await?,
        PairOpts::default(),
        Path::Local,
        Path::Local,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn hard_hard_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "hard_hard_relay",
        Kind::Hard,
        Kind::Hard,
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn easy_cgnat_hard_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "easy_cgnat_hard_relay",
        Kind::Easy,
        Kind::CgnatHard,
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn public_relay_peer_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "public_relay_peer_direct",
        Kind::Public,
        Kind::Easy,
        Path::Direct,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn cgnat_double_nat_direct_either_dialer() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let mut checks = Checks::new();
    checks.check(
        "cgnat listens, double-nat dials",
        expect_kinds(
            "cgnat_listens_double_nat_dials",
            Kind::Cgnat,
            Kind::DoubleNat,
            Path::Direct,
            Path::Direct,
        )
        .await,
    );
    checks.check(
        "double-nat listens, cgnat dials",
        expect_kinds(
            "double_nat_listens_cgnat_dials",
            Kind::DoubleNat,
            Kind::Cgnat,
            Path::Direct,
            Path::Direct,
        )
        .await,
    );
    checks.finish()
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_uses_tcp_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "udp_blocked_uses_tcp_relay",
        Kind::UdpBlocked,
        Kind::CgnatHard,
        Path::RelayTcp,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_easy_af_partner() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "udp_blocked_easy_af_partner",
        Kind::UdpBlocked,
        Kind::EasyAf,
        Path::RelayTcp,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_double_nat_partner() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "udp_blocked_double_nat_partner",
        Kind::UdpBlocked,
        Kind::DoubleNat,
        Path::RelayTcp,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_dialer() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "udp_blocked_dialer",
        Kind::Easy,
        Kind::UdpBlocked,
        Path::Relay,
        Path::RelayTcp,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_pair_tcp_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_kinds(
        "udp_blocked_pair_tcp_relay",
        Kind::UdpBlocked,
        Kind::UdpBlocked,
        Path::RelayTcp,
        Path::RelayTcp,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn no_direct_upgrade_stays_relayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::new("no_direct_upgrade_stays_relayed", Kind::Easy, Kind::Easy).await?,
        PairOpts {
            no_direct_upgrade: true,
            ..Default::default()
        },
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn no_direct_upgrade_same_lan_stays_relayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::same_lan(
            "no_direct_upgrade_same_lan_stays_relayed",
            Kind::Easy,
            SiteOpts::default(),
        )
        .await?,
        PairOpts {
            no_direct_upgrade: true,
            ..Default::default()
        },
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn host_firewall_pair_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("host_firewall_pair_direct", Kind::Easy, Kind::Easy).await?;
    install_host_firewall(&plan.dev_a).await?;
    install_host_firewall(&plan.dev_b).await?;
    expect(plan, PairOpts::default(), Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn host_firewall_listener_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("host_firewall_listener_direct", Kind::Easy, Kind::Easy).await?;
    install_host_firewall(&plan.dev_a).await?;
    expect(plan, PairOpts::default(), Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn host_firewall_dialer_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("host_firewall_dialer_direct", Kind::Easy, Kind::Easy).await?;
    install_host_firewall(&plan.dev_b).await?;
    expect(plan, PairOpts::default(), Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn host_firewall_public_listener_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new(
        "host_firewall_public_listener_direct",
        Kind::Public,
        Kind::Easy,
    )
    .await?;
    install_host_firewall(&plan.dev_a).await?;
    expect(plan, PairOpts::default(), Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn host_firewall_hard_nat_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = Plan::new("host_firewall_hard_nat_relay", Kind::Easy, Kind::Hard).await?;
    install_host_firewall(&plan.dev_a).await?;
    install_host_firewall(&plan.dev_b).await?;
    expect(plan, PairOpts::default(), Path::Relay, Path::Relay).await
}

#[tokio::test(flavor = "current_thread")]
async fn shared_cgnat_pair_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::shared_isp("shared_cgnat_pair_relay").await?,
        PairOpts::default(),
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn invite_across_nat_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::new("invite_across_nat_direct", Kind::Easy, Kind::Easy).await?,
        PairOpts {
            invite: true,
            ..Default::default()
        },
        Path::Direct,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn invite_over_tcp_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect(
        Plan::new("invite_over_tcp_relay", Kind::UdpBlocked, Kind::UdpBlocked).await?,
        PairOpts {
            invite: true,
            ..Default::default()
        },
        Path::RelayTcp,
        Path::RelayTcp,
    )
    .await
}

async fn large_messages(label: &str, a: Kind, b: Kind, want_a: Path, want_b: Path) -> Result<()> {
    let small = || SiteOpts {
        mtu: Some(1280),
        ..Default::default()
    };
    let plan = Plan::with_sites(label, a, small(), b, small()).await?;
    let pair = plan
        .connect(PairOpts {
            message_a: Some("a".repeat(8000)),
            message_b: Some("b".repeat(8000)),
            ..Default::default()
        })
        .await?;
    pair.hold(want_a, want_b).await?;
    let mut checks = Checks::new();
    pair.observe(
        &mut checks,
        "8000-byte messages over a 1280 MTU path",
        Instant::now(),
        Duration::from_secs(10),
        0.9,
        Duration::from_secs(1),
    )
    .await;
    checks.finish()
}

#[tokio::test(flavor = "current_thread")]
async fn large_messages_small_mtu_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    large_messages(
        "large_messages_small_mtu_direct",
        Kind::Easy,
        Kind::Easy,
        Path::Direct,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn large_messages_small_mtu_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    large_messages(
        "large_messages_small_mtu_relay",
        Kind::Hard,
        Kind::Hard,
        Path::Relay,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn large_messages_small_mtu_tcp_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    large_messages(
        "large_messages_small_mtu_tcp_relay",
        Kind::UdpBlocked,
        Kind::UdpBlocked,
        Path::RelayTcp,
        Path::RelayTcp,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn steady_traffic_has_no_gaps() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let pair = Plan::new("steady_traffic_has_no_gaps", Kind::Easy, Kind::Easy)
        .await?
        .connect(PairOpts::default())
        .await?;
    let start = Instant::now();
    let mut checks = Checks::new();
    pair.observe(
        &mut checks,
        "undisturbed easy/easy pair",
        start,
        Duration::from_secs(40),
        0.95,
        Duration::from_secs(1),
    )
    .await;
    pair.check_paths(&mut checks, "after 40s", Path::Direct, Path::Direct);
    pair.check_undisturbed(&mut checks, "after 40s");
    checks.finish()
}

#[tokio::test(flavor = "current_thread")]
async fn three_nodes_through_one_listener() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("three_nodes_through_one_listener").await?;
    let site_hub = world.add_site("site-hub", Kind::Easy).await?;
    let site_easy = world.add_site("site-easy", Kind::Easy).await?;
    let site_hard = world.add_site("site-hard", Kind::Hard).await?;
    let dev_hub = site_hub.add_peer(&world, "peer-hub").await?;
    let dev_easy = site_easy.add_peer(&world, "peer-easy").await?;
    let dev_hard = site_hard.add_peer(&world, "peer-hard").await?;
    let ip_hub = dev_hub.ip().ok_or_else(|| anyhow!("peer-hub has no ip"))?;
    let args = |name: &str, connect: Option<String>| NodeArgs {
        name: name.to_string(),
        relays: vec![world.relay.udp()],
        tcp_relays: vec![world.relay.tcp()],
        open_peers: connect.is_none(),
        connect,
        print_invite: false,
        message: format!("from-{name}"),
        send_interval_ms: 250,
        fast_keepalive: false,
        no_direct_upgrade: false,
    };
    let dir_hub = tempfile::tempdir()?;
    let dir_easy = tempfile::tempdir()?;
    let dir_hard = tempfile::tempdir()?;
    let uri = Node::address(&dev_hub, dir_hub.path(), "hub").await?;
    let hub = Node::start(&dev_hub, dir_hub.path(), args("hub", None)).await?;
    let easy = Node::start(&dev_easy, dir_easy.path(), args("easy", Some(uri.clone()))).await?;
    let hard = Node::start(&dev_hard, dir_hard.path(), args("hard", Some(uri))).await?;
    let (res_easy, res_hard) = tokio::join!(
        easy.wait_stable(Path::Direct, ip_hub),
        hard.wait_stable(Path::Relay, ip_hub)
    );
    let mut checks = Checks::new();
    checks.check("peer-easy path", res_easy);
    checks.check("peer-hard path", res_hard);
    checks.check("hub hears easy", hub.wait_message("from-easy").await);
    checks.check("hub hears hard", hub.wait_message("from-hard").await);
    checks.check("easy hears hub", easy.wait_message("from-hub").await);
    checks.check("hard hears hub", hard.wait_message("from-hub").await);
    let start = Instant::now();
    tokio::time::sleep(Duration::from_secs(10)).await;
    let end = Instant::now();
    for (node, text) in [
        (&hub, "from-easy"),
        (&hub, "from-hard"),
        (&easy, "from-hub"),
        (&hard, "from-hub"),
    ] {
        let flow = node.flow(text, start, end);
        checks.require(
            flow.count >= 36 && flow.max_gap <= Duration::from_secs(1),
            || {
                format!(
                    "{} received {} of ~40 {text:?} messages, longest silence {:?}",
                    node.dev.name(),
                    flow.count,
                    flow.max_gap
                )
            },
        );
    }
    checks.require(hub.connect_count() == 2 && hub.closed().is_empty(), || {
        format!(
            "hub connected {} time(s) for 2 peers, closed={:?}",
            hub.connect_count(),
            hub.closed()
        )
    });
    for node in [&hub, &easy, &hard] {
        checks.check("logs", node.assert_clean_logs());
    }
    if let Err(err) = checks.finish() {
        bail!(
            "{err}\n--- hub {:?} ---\n{}\n--- easy {:?} ---\n{}\n--- hard {:?} ---\n{}",
            hub.transports(),
            hub.output(),
            easy.transports(),
            easy.output(),
            hard.transports(),
            hard.output()
        );
    }
    Ok(())
}
