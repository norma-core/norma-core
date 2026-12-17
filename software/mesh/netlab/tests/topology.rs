#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{
    Checks, EXPECT_TIMEOUT, Kind, Node, NodeArgs, Pair, PairOpts, Path, Plan, SETTLE_WINDOW,
    SiteOpts, Transport, World, watch_health,
};
use patchbay::{Region, RouterPreset};

const RETURN_LIMIT: Duration = Duration::from_secs(45);

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

#[derive(Clone, Copy)]
enum Place {
    Us,
    Eu,
    Asia,
}

fn region(world: &World, place: Place) -> Result<Region> {
    let regions = world
        .regions
        .as_ref()
        .ok_or_else(|| anyhow!("world has no regions"))?;
    Ok(match place {
        Place::Us => regions.us.clone(),
        Place::Eu => regions.eu.clone(),
        Place::Asia => regions.asia.clone(),
    })
}

async fn region_plan(
    label: &str,
    kind_a: Kind,
    place_a: Place,
    kind_b: Kind,
    place_b: Place,
) -> Result<Plan> {
    let world = World::with_regions(label).await?;
    let opts = |place| -> Result<SiteOpts> {
        Ok(SiteOpts {
            region: Some(region(&world, place)?),
            ..Default::default()
        })
    };
    let site_a = world
        .add_site_with("site-a", kind_a, opts(place_a)?)
        .await?;
    let site_b = world
        .add_site_with("site-b", kind_b, opts(place_b)?)
        .await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    Ok(Plan {
        dev_a,
        dev_b,
        site_a,
        site_b,
        world,
    })
}

#[tokio::test(flavor = "current_thread")]
async fn cross_region_pair_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = region_plan(
        "cross_region_pair_direct",
        Kind::Easy,
        Place::Us,
        Kind::Easy,
        Place::Asia,
    )
    .await?;
    let pair = plan.connect(PairOpts::default()).await?;
    pair.hold(Path::Direct, Path::Direct).await
}

#[tokio::test(flavor = "current_thread")]
async fn cross_region_pair_relayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = region_plan(
        "cross_region_pair_relayed",
        Kind::Hard,
        Place::Eu,
        Kind::Hard,
        Place::Asia,
    )
    .await?;
    let pair = plan.connect(PairOpts::default()).await?;
    pair.hold(Path::Relay, Path::Relay).await
}

#[tokio::test(flavor = "current_thread")]
async fn nearest_relay_is_chosen() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = region_plan(
        "nearest_relay_is_chosen",
        Kind::Hard,
        Place::Eu,
        Kind::Hard,
        Place::Eu,
    )
    .await?;
    let dc_eu = plan
        .world
        .add_dc("dc-eu", &region(&plan.world, Place::Eu)?)
        .await?;
    let near = plan.world.add_relay_at("relay-eu", &dc_eu).await?;
    let far_addr = plan.world.relay.udp();
    let near_addr = near.udp();
    let relays = vec![far_addr, near_addr];
    let pair = plan
        .connect(PairOpts {
            relays_a: Some(relays.clone()),
            tcp_relays_a: Some(vec![]),
            relays_b: Some(relays),
            tcp_relays_b: Some(vec![]),
            ..Default::default()
        })
        .await?;
    let mut checks = Checks::new();
    let (res_a, res_b) = tokio::join!(
        pair.a.wait_transport(Transport::Relayed(near_addr)),
        pair.b.wait_transport(Transport::Relayed(near_addr))
    );
    checks.check("peer-a uses the relay in its own region", res_a);
    checks.check("peer-b uses the relay in its own region", res_b);
    pair.hold_from(&mut checks, "on the nearest relay", SETTLE_WINDOW)
        .await;
    pair.check_logs(&mut checks, "logs");
    let near_only = vec![Transport::Relayed(near_addr)];
    let far_then_near = vec![Transport::Relayed(far_addr), Transport::Relayed(near_addr)];
    for node in [&pair.a, &pair.b] {
        let seen = node.transports();
        checks.require(
            seen == near_only || seen == far_then_near,
            || {
                format!(
                    "{} should end on the relay in its region {near_addr} after at most one move, got {seen:?}",
                    node.dev.name()
                )
            },
        );
    }
    pair.check_sessions(&mut checks, "session while choosing a relay");
    checks.check("near relay", near.check_health());
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn region_reroute_keeps_session() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let plan = region_plan(
        "region_reroute_keeps_session",
        Kind::Easy,
        Place::Us,
        Kind::Easy,
        Place::Eu,
    )
    .await?;
    let us = region(&plan.world, Place::Us)?;
    let eu = region(&plan.world, Place::Eu)?;
    let pair = plan.connect(PairOpts::default()).await?;
    let mut checks = Checks::new();
    pair.settle_on(&mut checks, Path::Direct, Path::Direct)
        .await?;
    pair.world.lab.break_region_link(&us, &eu).await?;
    let rerouted = Instant::now();
    pair.observe(
        &mut checks,
        "after the route between the regions got 350ms longer",
        rerouted,
        Duration::from_secs(15),
        0.5,
        Duration::from_secs(5),
    )
    .await;
    checks.check(
        "both sides are direct on the longer route",
        pair.reach_within(Path::Direct, RETURN_LIMIT).await,
    );
    pair.hold_from(&mut checks, "on the longer route", SETTLE_WINDOW)
        .await;
    pair.world.lab.restore_region_link(&us, &eu).await?;
    let restored = Instant::now();
    pair.observe(
        &mut checks,
        "after the short route came back",
        restored,
        Duration::from_secs(15),
        0.5,
        Duration::from_secs(5),
    )
    .await;
    checks.check(
        "both sides are direct on the short route",
        pair.reach_within(Path::Direct, RETURN_LIMIT).await,
    );
    pair.hold_from(&mut checks, "on the short route again", SETTLE_WINDOW)
        .await;
    pair.check_sessions(&mut checks, "session survives a route change");
    pair.finish(checks).await
}

const MESH_SIZE: usize = 8;

fn tiers(seen: &[Transport]) -> Vec<u8> {
    seen.iter()
        .map(|t| t.path(Ipv4Addr::UNSPECIFIED).tier())
        .collect()
}

#[tokio::test(flavor = "current_thread")]
async fn full_mesh_of_eight_nodes() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("full_mesh_of_eight_nodes").await?;
    let backup = world.add_relay("backup", None, &[]).await?;
    let relays = vec![world.relay.udp(), backup.udp()];
    let tcp_relays = vec![world.relay.tcp(), backup.tcp()];
    let mut nodes: Vec<Node> = Vec::new();
    let mut uris: Vec<String> = Vec::new();
    let mut dirs = Vec::new();
    for index in 0..MESH_SIZE {
        let name = format!("n{index}");
        let site = world.add_site(&format!("site-{name}"), Kind::Easy).await?;
        let dev = site.add_peer(&world, &format!("peer-{name}")).await?;
        let dir = tempfile::tempdir()?;
        let uri = Node::address(&dev, dir.path(), &name).await?;
        let node = Node::start(
            &dev,
            dir.path(),
            NodeArgs {
                name: name.clone(),
                relays: relays.clone(),
                tcp_relays: tcp_relays.clone(),
                connect: uris.first().cloned(),
                open_peers: true,
                print_invite: false,
                message: format!("from-{name}"),
                send_interval_ms: 250,
                fast_keepalive: false,
                no_direct_upgrade: false,
                listen_v6: false,
                also_connect: uris.iter().skip(1).cloned().collect(),
            },
        )
        .await?;
        nodes.push(node);
        uris.push(uri);
        dirs.push(dir);
    }
    let mut checks = Checks::new();
    let refs: Vec<&Node> = nodes.iter().collect();
    let mut ids = Vec::new();
    let id_deadline = Instant::now() + Duration::from_secs(5);
    for node in &nodes {
        let id = loop {
            match node.node_id() {
                Ok(id) => break id,
                Err(err) if Instant::now() >= id_deadline => return Err(err),
                Err(_) => {
                    node.check_health().await?;
                    tokio::time::sleep(Duration::from_millis(50)).await;
                }
            }
        };
        ids.push(id);
    }
    let all_direct = || {
        nodes.iter().enumerate().all(|(i, node)| {
            ids.iter().enumerate().all(|(j, id)| {
                i == j
                    || node
                        .peer_history(id)
                        .last()
                        .is_some_and(|t| t.path(Ipv4Addr::UNSPECIFIED) == Path::Direct)
            })
        })
    };
    let deadline = Instant::now() + EXPECT_TIMEOUT + EXPECT_TIMEOUT;
    while !all_direct() && Instant::now() < deadline {
        watch_health(
            &refs,
            &[&world.relay, &backup],
            &mut checks,
            Instant::now() + Duration::from_millis(250),
        )
        .await;
        if !checks.is_clean() {
            break;
        }
    }
    let start = Instant::now();
    let end = watch_health(
        &refs,
        &[&world.relay, &backup],
        &mut checks,
        start + SETTLE_WINDOW,
    )
    .await;
    if !checks.is_clean() {
        return mesh_report(checks, &nodes);
    }
    for (i, node) in nodes.iter().enumerate() {
        for (j, id) in ids.iter().enumerate() {
            if i == j {
                continue;
            }
            let seen = node.peer_history(id);
            let steps = tiers(&seen);
            let last = seen.last().map(|t| t.path(Ipv4Addr::UNSPECIFIED));
            checks.require(last == Some(Path::Direct), || {
                format!("n{i}'s path to n{j} is {last:?}, expected direct: {seen:?}")
            });
            let downgrades = steps.windows(2).filter(|s| s[1] > s[0]).count();
            let churn = steps.windows(2).filter(|s| s[1] == s[0]).count();
            checks.require(downgrades == 0 && churn == 0, || {
                format!(
                    "n{i}'s path to n{j} had {downgrades} downgrade(s) and {churn} same-tier move(s) with no network change: {seen:?}"
                )
            });
            let text = format!("from-n{j}");
            let flow = node.flow(&text, start, end);
            checks.require(
                flow.count >= 36 && flow.max_gap <= Duration::from_secs(1),
                || {
                    format!(
                        "n{i} heard {} of ~40 {text:?} in 10s, longest silence {:?}",
                        flow.count, flow.max_gap
                    )
                },
            );
        }
        checks.require(
            node.connect_count() == MESH_SIZE - 1 && node.closed().is_empty(),
            || {
                format!(
                    "n{i} connected {} time(s) for {} peers, closed={:?}",
                    node.connect_count(),
                    MESH_SIZE - 1,
                    node.closed()
                )
            },
        );
        checks.check("tcp relay", node.assert_no_tcp_relay());
        checks.check("errors", node.assert_no_errors());
        checks.check("logs", node.assert_clean_logs());
    }
    mesh_report(checks, &nodes)
}

fn mesh_report(checks: Checks, nodes: &[Node]) -> Result<()> {
    if let Err(err) = checks.finish() {
        let mut report = err.to_string();
        for (i, node) in nodes.iter().enumerate() {
            report.push_str(&format!("\n--- n{i} {:?} ---", node.peer_transports()));
        }
        bail!("{report}");
    }
    Ok(())
}

async fn v6_plan(label: &str, preset_a: RouterPreset, preset_b: RouterPreset) -> Result<Plan> {
    let world = World::dual_stack(label).await?;
    let site_a = world.add_v6_site("site-a", preset_a).await?;
    let site_b = world.add_v6_site("site-b", preset_b).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    Ok(Plan {
        dev_a,
        dev_b,
        site_a,
        site_b,
        world,
    })
}

fn v6_relays(world: &World, opts: PairOpts) -> Result<PairOpts> {
    let udp = vec![world.relay.udp_v6()?];
    let tcp = vec![world.relay.tcp_v6()?];
    Ok(PairOpts {
        relays_a: Some(udp.clone()),
        tcp_relays_a: Some(tcp.clone()),
        relays_b: Some(udp),
        tcp_relays_b: Some(tcp),
        ..opts
    })
}

fn direct_family(pair: &Pair) -> Vec<Option<bool>> {
    [&pair.a, &pair.b]
        .iter()
        .map(|node| match node.transports().last() {
            Some(Transport::Direct(addr)) => Some(addr.is_ipv6()),
            _ => None,
        })
        .collect()
}

async fn v6_pair(
    label: &str,
    preset_a: RouterPreset,
    preset_b: RouterPreset,
    relay_over_v6: bool,
    must_be_v6: bool,
) -> Result<()> {
    let plan = v6_plan(label, preset_a, preset_b).await?;
    let opts = PairOpts {
        listen_v6: true,
        ..Default::default()
    };
    let opts = if relay_over_v6 {
        v6_relays(&plan.world, opts)?
    } else {
        opts
    };
    let pair = plan.connect(opts).await?;
    let mut checks = Checks::new();
    pair.check_held(&mut checks, Path::Direct, Path::Direct)
        .await;
    let family = direct_family(&pair);
    eprintln!("{label}: direct path over IPv6 per side: {family:?}");
    if must_be_v6 {
        checks.require(family.iter().all(|side| *side == Some(true)), || {
            format!(
                "a pair that can only learn IPv6 addresses is not on a direct IPv6 path: a={:?} b={:?}",
                pair.a.transports(),
                pair.b.transports()
            )
        });
    }
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn dual_stack_homes_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    v6_pair(
        "dual_stack_homes_direct",
        RouterPreset::Home,
        RouterPreset::Home,
        false,
        false,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn dual_stack_homes_with_ipv6_relay_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    v6_pair(
        "dual_stack_homes_with_ipv6_relay_direct",
        RouterPreset::Home,
        RouterPreset::Home,
        true,
        true,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn ipv6_only_node_and_dual_stack_home_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    v6_pair(
        "ipv6_only_node_and_dual_stack_home_direct",
        RouterPreset::Home,
        RouterPreset::IspV6,
        true,
        true,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn ipv6_only_pair_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    v6_pair(
        "ipv6_only_pair_direct",
        RouterPreset::IspV6,
        RouterPreset::IspV6,
        true,
        true,
    )
    .await
}
