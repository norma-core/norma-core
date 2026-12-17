#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::process::Stdio;

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{Kind, Node, NodeArgs, Path, World, connect_pair};
use patchbay::Device;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

async fn assert_side(node: &Node, peer_ip: Ipv4Addr, want: Path) -> Result<()> {
    match want {
        Path::Relay | Path::RelayTcp => {
            let settled = node.settle(peer_ip).await?;
            if settled != want {
                bail!(
                    "{} settled on {settled}, expected {want}\n{}",
                    node.dev.name(),
                    node.output()
                );
            }
            if node.saw(Path::Direct, peer_ip) {
                bail!(
                    "{} unexpectedly saw Direct path when expecting {want}\n{}",
                    node.dev.name(),
                    node.output()
                );
            }
            Ok(())
        }
        Path::Local | Path::Direct => node.wait_path(want, peer_ip).await,
    }
}

async fn expect_pair(label: &str, a: Kind, b: Kind, want_a: Path, want_b: Path) -> Result<()> {
    let world = World::new(label).await?;
    let site_a = world.add_site("site-a", a).await?;
    let site_b = world.add_site("site-b", b).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let ip_a = if site_a.router.nat_config().is_some() {
        dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let ip_b = if site_b.router.nat_config().is_some() {
        dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let (node_a, node_b) = connect_pair(&world, &dev_a, &dev_b).await?;
    let (res_a, res_b) = tokio::join!(
        assert_side(&node_a, ip_b, want_a),
        assert_side(&node_b, ip_a, want_b)
    );
    if let Err(err) = res_a.and(res_b) {
        bail!(
            "{err}\n--- peer-a ---\n{}\n--- peer-b ---\n{}",
            node_a.output(),
            node_b.output()
        );
    }
    Ok(())
}

async fn install_host_firewall(dev: &Device) -> Result<()> {
    let script = "\
table inet hostfw {
    chain input {
        type filter hook input priority 0; policy drop;
        iif \"lo\" accept
        ct state established,related accept
    }
}
";
    let mut cmd = Command::new("nft");
    cmd.arg("-f")
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = dev.as_root().spawn_command(cmd)?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(script.as_bytes()).await?;
    }
    let out = child.wait_with_output().await?;
    if !out.status.success() {
        bail!(
            "nft failed on {} ({}): {}",
            dev.name(),
            out.status,
            String::from_utf8_lossy(&out.stderr)
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn easy_easy_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_pair(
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
    let world = World::new("same_lan_local").await?;
    let site = world.add_site("lan", Kind::Easy).await?;
    let dev_a = site.add_peer(&world, "peer-a").await?;
    let dev_b = site.add_peer(&world, "peer-b").await?;
    let ip_a = dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?;
    let ip_b = dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?;
    let (node_a, node_b) = connect_pair(&world, &dev_a, &dev_b).await?;
    let (res_a, res_b) = tokio::join!(
        assert_side(&node_a, ip_b, Path::Local),
        assert_side(&node_b, ip_a, Path::Local)
    );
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
async fn hard_hard_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_pair(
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
    expect_pair(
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
    expect_pair(
        "public_relay_peer_direct",
        Kind::Public,
        Kind::Easy,
        Path::Direct,
        Path::Direct,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_uses_tcp_relay() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    expect_pair(
        "udp_blocked_uses_tcp_relay",
        Kind::UdpBlocked,
        Kind::CgnatHard,
        Path::RelayTcp,
        Path::Relay,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn no_direct_upgrade_stays_relayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("no_direct_upgrade_stays_relayed").await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::Easy).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let ip_a = if site_a.router.nat_config().is_some() {
        dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let ip_b = if site_b.router.nat_config().is_some() {
        dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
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
            relays: vec![world.relay.udp()],
            tcp_relays: vec![world.relay.tcp()],
            connect: Some(uri_a),
            open_peers: false,
            print_invite: false,
            message: "from-b".into(),
            fast_keepalive: false,
            no_direct_upgrade: true,
        },
    )
    .await?;
    node_a.wait_message("from-b").await?;
    node_b.wait_message("from-a").await?;
    let (res_a, res_b) = tokio::join!(
        assert_side(&node_a, ip_b, Path::Relay),
        assert_side(&node_b, ip_a, Path::Relay)
    );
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
async fn host_firewall_pair_direct() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("host_firewall_pair_direct").await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::Easy).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    install_host_firewall(&dev_a).await?;
    install_host_firewall(&dev_b).await?;
    let ip_a = if site_a.router.nat_config().is_some() {
        dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let ip_b = if site_b.router.nat_config().is_some() {
        dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let (node_a, node_b) = connect_pair(&world, &dev_a, &dev_b).await?;
    let (res_a, res_b) = tokio::join!(
        assert_side(&node_a, ip_b, Path::Direct),
        assert_side(&node_b, ip_a, Path::Direct)
    );
    if let Err(err) = res_a.and(res_b) {
        bail!(
            "{err}\n--- peer-a ---\n{}\n--- peer-b ---\n{}",
            node_a.output(),
            node_b.output()
        );
    }
    Ok(())
}
