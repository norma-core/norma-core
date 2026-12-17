#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::process::Stdio;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{EXPECT_TIMEOUT, Kind, Node, NodeArgs, Path, Transport, World, connect_pair};
use patchbay::{LinkCondition, Router};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

async fn install_udp_cut(router: &Router, target_ip: Ipv4Addr) -> Result<()> {
    let script = format!(
        "table ip cut {{\n    chain forward {{\n        type filter hook forward priority -10; policy accept;\n        ip daddr {target_ip} ip protocol udp drop\n        ip saddr {target_ip} ip protocol udp drop\n    }}\n}}\n"
    );
    let mut cmd = Command::new("nft");
    cmd.arg("-f")
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = router.as_root().spawn_command(cmd)?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(script.as_bytes()).await?;
    }
    let out = child.wait_with_output().await?;
    if !out.status.success() {
        bail!(
            "nft cut failed on {} ({}): {}",
            router.name(),
            out.status,
            String::from_utf8_lossy(&out.stderr)
        );
    }
    Ok(())
}

async fn wait_message_growth(
    node: &Node,
    text: &str,
    baseline: usize,
    timeout: Duration,
) -> Result<()> {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        if node.message_count(text) > baseline {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    bail!(
        "{} did not receive new {text:?} messages beyond {baseline}\n{}",
        node.dev.name(),
        node.output()
    );
}

#[tokio::test(flavor = "current_thread")]
async fn direct_cut_falls_back_to_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("direct_cut_falls_back_to_relay").await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::Easy).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let ip_a = dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?;
    let ip_b = dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?;
    let dir_a = tempfile::tempdir()?;
    let dir_b = tempfile::tempdir()?;
    let uri_a = Node::address(&dev_a, dir_a.path(), "peer-a").await?;
    let node_a = Node::start(
        &dev_a,
        dir_a.path(),
        NodeArgs {
            name: "peer-a".into(),
            relays: vec![world.relay.udp()],
            tcp_relays: vec![world.relay.tcp()],
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "from-a".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;
    let node_b = Node::start(
        &dev_b,
        dir_b.path(),
        NodeArgs {
            name: "peer-b".into(),
            relays: vec![world.relay.udp()],
            tcp_relays: vec![world.relay.tcp()],
            connect: Some(uri_a),
            open_peers: false,
            print_invite: false,
            message: "from-b".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;
    tokio::try_join!(
        node_a.wait_path(Path::Direct, ip_b),
        node_b.wait_path(Path::Direct, ip_a)
    )?;

    let a_wan = site_a
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-a has no uplink_ip"))?;
    install_udp_cut(&site_b.router, a_wan).await?;
    node_b.wait_path(Path::Relay, ip_a).await?;

    let before = node_a.message_count("from-b");
    tokio::time::sleep(Duration::from_secs(1)).await;
    let after = node_a.message_count("from-b");
    if after <= before {
        bail!(
            "messages from-b stopped after direct cut ({before} -> {after})\n--- peer-a ---\n{}\n--- peer-b ---\n{}",
            node_a.output(),
            node_b.output()
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn relay_rtt_migration() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("relay_rtt_migration").await?;
    let slow = world
        .add_relay("slow", Some(LinkCondition::new().latency_ms(45)), &[])
        .await?;
    let site_lte = world.add_site("site-lte", Kind::CgnatHard).await?;
    let site_easy = world.add_site("site-easy", Kind::Easy).await?;
    let dev_lte = site_lte.add_peer(&world, "peer-lte").await?;
    let dev_easy = site_easy.add_peer(&world, "peer-easy").await?;
    let ip_lte = dev_lte.ip().ok_or_else(|| anyhow!("peer-lte has no ip"))?;
    let dir_lte = tempfile::tempdir()?;
    let dir_easy = tempfile::tempdir()?;
    let uri_lte = Node::address(&dev_lte, dir_lte.path(), "peer-lte").await?;
    let node_lte = Node::start(
        &dev_lte,
        dir_lte.path(),
        NodeArgs {
            name: "peer-lte".into(),
            relays: vec![slow.udp(), world.relay.udp()],
            tcp_relays: vec![],
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "from-lte".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;
    let node_easy = Node::start(
        &dev_easy,
        dir_easy.path(),
        NodeArgs {
            name: "peer-easy".into(),
            relays: vec![slow.udp()],
            tcp_relays: vec![],
            connect: Some(uri_lte),
            open_peers: false,
            print_invite: false,
            message: "from-easy".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;

    node_easy
        .wait_transport(Transport::Relayed(world.relay.udp()))
        .await
        .map_err(|err| {
            anyhow!(
                "{err}\n--- peer-easy ---\n{}\n--- peer-lte ---\n{}",
                node_easy.output(),
                node_lte.output()
            )
        })?;
    let seen = node_easy.transports();
    if seen.first().copied() != Some(Transport::Relayed(slow.udp())) {
        bail!(
            "expected first transport Relayed({}), got {seen:?}\n--- peer-easy ---\n{}\n--- peer-lte ---\n{}",
            slow.udp(),
            node_easy.output(),
            node_lte.output()
        );
    }
    if node_easy.saw(Path::Direct, ip_lte) {
        bail!(
            "peer-easy unexpectedly saw Direct path\n--- peer-easy ---\n{}\n--- peer-lte ---\n{}",
            node_easy.output(),
            node_lte.output()
        );
    }
    node_lte.wait_message("from-easy").await?;
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn lossy_relay_handshake() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("lossy_relay_handshake").await?;
    let lossy = world
        .add_relay(
            "lossy",
            Some(
                LinkCondition::new()
                    .latency_ms(15)
                    .jitter_ms(5)
                    .loss_pct(10.0),
            ),
            &[],
        )
        .await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::CgnatHard).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let dir_a = tempfile::tempdir()?;
    let dir_b = tempfile::tempdir()?;
    let uri_a = Node::address(&dev_a, dir_a.path(), "peer-a").await?;
    let node_a = Node::start(
        &dev_a,
        dir_a.path(),
        NodeArgs {
            name: "peer-a".into(),
            relays: vec![lossy.udp()],
            tcp_relays: vec![],
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "from-a".into(),
            fast_keepalive: false,
            no_direct_upgrade: true,
        },
    )
    .await?;
    let node_b = Node::start(
        &dev_b,
        dir_b.path(),
        NodeArgs {
            name: "peer-b".into(),
            relays: vec![lossy.udp()],
            tcp_relays: vec![],
            connect: Some(uri_a),
            open_peers: false,
            print_invite: false,
            message: "from-b".into(),
            fast_keepalive: false,
            no_direct_upgrade: true,
        },
    )
    .await?;
    let (res_a, res_b) = tokio::join!(node_a.wait_message("from-b"), node_b.wait_message("from-a"));
    if let Err(err) = res_a.and(res_b) {
        bail!(
            "{err}\n--- peer-a ---\n{}\n--- peer-b ---\n{}",
            node_a.output(),
            node_b.output()
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn link_flap_recovers() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("link_flap_recovers").await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::Easy).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let ip_a = dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?;
    let ip_b = dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?;
    let dir_a = tempfile::tempdir()?;
    let dir_b = tempfile::tempdir()?;
    let uri_a = Node::address(&dev_a, dir_a.path(), "peer-a").await?;
    let node_a = Node::start(
        &dev_a,
        dir_a.path(),
        NodeArgs {
            name: "peer-a".into(),
            relays: vec![world.relay.udp()],
            tcp_relays: vec![world.relay.tcp()],
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "from-a".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;
    let node_b = Node::start(
        &dev_b,
        dir_b.path(),
        NodeArgs {
            name: "peer-b".into(),
            relays: vec![world.relay.udp()],
            tcp_relays: vec![world.relay.tcp()],
            connect: Some(uri_a),
            open_peers: false,
            print_invite: false,
            message: "from-b".into(),
            fast_keepalive: true,
            no_direct_upgrade: false,
        },
    )
    .await?;
    tokio::try_join!(
        node_a.wait_path(Path::Direct, ip_b),
        node_b.wait_path(Path::Direct, ip_a)
    )?;

    let iface_b = node_b
        .dev
        .default_iface()
        .ok_or_else(|| anyhow!("peer-b has no default iface"))?;
    iface_b.link_down().await?;
    tokio::time::sleep(Duration::from_secs(3)).await;
    let before = node_a.message_count("from-b");
    iface_b.link_up().await?;
    wait_message_growth(&node_a, "from-b", before, EXPECT_TIMEOUT).await?;
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn roam_to_other_network() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("roam_to_other_network").await?;
    let site_x = world.add_site("site-x", Kind::Easy).await?;
    let site_y = world.add_site("site-y", Kind::Easy).await?;
    let site_z = world.add_site("site-z", Kind::Easy).await?;
    let dev_a = site_x.add_peer(&world, "peer-a").await?;
    let dev_b = site_y.add_peer(&world, "peer-b").await?;
    let ip_a = dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?;
    let ip_b = dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?;
    let (node_a, node_b) = connect_pair(&world, &dev_a, &dev_b).await?;
    tokio::try_join!(
        node_a.wait_path(Path::Direct, ip_b),
        node_b.wait_path(Path::Direct, ip_a)
    )?;

    let iface_b = node_b
        .dev
        .default_iface()
        .ok_or_else(|| anyhow!("peer-b has no default iface"))?;
    iface_b.replug(site_z.router.id()).await?;
    let before = node_a.message_count("from-b");
    wait_message_growth(&node_a, "from-b", before, EXPECT_TIMEOUT).await?;
    let new_ip_b = node_b
        .dev
        .ip()
        .ok_or_else(|| anyhow!("peer-b has no ip after replug"))?;
    let (settled_a, settled_b) = tokio::try_join!(node_a.settle(new_ip_b), node_b.settle(ip_a))?;
    eprintln!("roam_to_other_network settled: a={settled_a} b={settled_b}");
    Ok(())
}
