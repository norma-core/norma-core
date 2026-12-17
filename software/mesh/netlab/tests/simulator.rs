#![cfg(target_os = "linux")]

use std::net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{Kind, World};
use patchbay::Device;

const REFLECT: u16 = 3478;

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

fn any(port: u16) -> SocketAddr {
    SocketAddr::from((Ipv4Addr::UNSPECIFIED, port))
}

#[tokio::test(flavor = "current_thread")]
async fn udp_blocked_site_blocks_udp_and_allows_tcp_443() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_udp_blocked").await?;
    let blocked = world.add_site("site-blocked", Kind::UdpBlocked).await?;
    let easy = world.add_site("site-easy", Kind::Easy).await?;
    let dev_blocked = blocked.add_peer(&world, "peer-blocked").await?;
    let dev_easy = easy.add_peer(&world, "peer-easy").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    dev_easy
        .probe_udp_mapping(target)
        .map_err(|err| anyhow!("UDP from an easy site must reach the relay host: {err}"))?;
    if let Ok(mapped) = dev_blocked.probe_udp_mapping(target) {
        bail!("UDP left the udp-blocked site (seen as {mapped})");
    }
    if let Ok(mapped) = dev_blocked.probe_udp_mapping(world.relay.udp()) {
        bail!("UDP to the relay port left the udp-blocked site (seen as {mapped})");
    }
    let tcp = world.relay.tcp();
    dev_blocked
        .run_sync(move || Ok(TcpStream::connect_timeout(&tcp, Duration::from_secs(2))?))
        .map_err(|err| anyhow!("TCP 443 from the udp-blocked site must reach the relay: {err}"))?;
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn nat_mapping_matches_kind() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_nat_mapping").await?;
    let second = world.add_relay("second", None, &[]).await?;
    let _reflector_1 = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let _reflector_2 = second.dev.spawn_reflector(any(REFLECT)).await?;
    let target_1 = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let target_2 = SocketAddr::new(second.udp().ip(), REFLECT);
    let mut failures = Vec::new();
    for kind in Kind::ALL {
        if kind == Kind::UdpBlocked {
            continue;
        }
        let site = world
            .add_site(&format!("site-{}", kind.name()), kind)
            .await?;
        let dev = site
            .add_peer(&world, &format!("peer-{}", kind.name()))
            .await?;
        let own = dev.ip().ok_or_else(|| anyhow!("peer has no ip"))?;
        let seen_1 = dev.probe_udp_mapping(target_1)?;
        let seen_2 = dev.probe_udp_mapping(target_2)?;
        let stable = seen_1 == seen_2;
        let translated = seen_1.ip() != std::net::IpAddr::V4(own);
        let (want_stable, want_translated) = match kind {
            Kind::Public => (true, false),
            Kind::Hard | Kind::CgnatHard => (false, true),
            _ => (true, true),
        };
        if stable != want_stable || translated != want_translated {
            failures.push(format!(
                "{}: own {own}, seen as {seen_1} and {seen_2}; expected stable={want_stable} translated={want_translated}",
                kind.name()
            ));
        }
    }
    if !failures.is_empty() {
        bail!(
            "simulated NAT kinds do not behave as named:\n{}",
            failures.join("\n")
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn easy_nat_drops_unsolicited_inbound() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_filtering").await?;
    let easy = world.add_site("site-easy", Kind::Easy).await?;
    let public = world.add_site("site-public", Kind::Public).await?;
    let dev_easy = easy.add_peer(&world, "peer-easy").await?;
    let dev_public = public.add_peer(&world, "peer-public").await?;
    let _reflector_easy = dev_easy.spawn_reflector(any(REFLECT)).await?;
    let _reflector_public = dev_public.spawn_reflector(any(REFLECT)).await?;
    let wan = easy
        .router
        .uplink_ip()
        .ok_or_else(|| anyhow!("site-easy has no uplink ip"))?;
    if let Ok(mapped) = world
        .relay
        .dev
        .probe_udp_mapping(SocketAddr::from((wan, REFLECT)))
    {
        bail!("unsolicited UDP crossed the easy NAT (seen as {mapped})");
    }
    let public_ip = dev_public
        .ip()
        .ok_or_else(|| anyhow!("peer-public has no ip"))?;
    world
        .relay
        .dev
        .probe_udp_mapping(SocketAddr::from((public_ip, REFLECT)))
        .map_err(|err| anyhow!("a public peer must be reachable from outside: {err}"))?;
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn private_lans_are_isolated() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_isolation").await?;
    let site_a = world.add_site("site-a", Kind::Easy).await?;
    let site_b = world.add_site("site-b", Kind::Easy).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_a2 = site_a.add_peer(&world, "peer-a2").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let _reflector_a2 = dev_a2.spawn_reflector(any(REFLECT)).await?;
    let _reflector_b = dev_b.spawn_reflector(any(REFLECT)).await?;
    let ip_a2 = dev_a2.ip().ok_or_else(|| anyhow!("peer-a2 has no ip"))?;
    let ip_b = dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?;
    dev_a
        .probe_udp_mapping(SocketAddr::from((ip_a2, REFLECT)))
        .map_err(|err| anyhow!("peers on one LAN must reach each other: {err}"))?;
    if let Ok(mapped) = dev_a.probe_udp_mapping(SocketAddr::from((ip_b, REFLECT))) {
        bail!("peer-a reached peer-b's private address {ip_b} across sites (seen as {mapped})");
    }
    Ok(())
}

fn learn_mapping(dev: &Device, port: u16, reflector: SocketAddr) -> Result<SocketAddr> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(500)))?;
        sock.send_to(b"PROBE", reflector)?;
        let mut buf = [0u8; 128];
        let (n, _) = sock.recv_from(&mut buf)?;
        let reply = std::str::from_utf8(&buf[..n])?;
        let observed = reply
            .strip_prefix("OBSERVED ")
            .ok_or_else(|| anyhow!("unexpected reflector reply {reply:?}"))?;
        Ok(observed.parse()?)
    })
}

fn punch(dev: Device, port: u16, peer: SocketAddr) -> Result<bool> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(100)))?;
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut heard = false;
        let mut buf = [0u8; 16];
        while Instant::now() < deadline {
            sock.send_to(b"PUNCH", peer)?;
            if let Ok((n, _)) = sock.recv_from(&mut buf)
                && &buf[..n] == b"PUNCH"
            {
                heard = true;
            }
        }
        Ok(heard)
    })
}

#[tokio::test(flavor = "current_thread")]
async fn shared_carrier_nat_cannot_be_punched() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_shared_carrier").await?;
    let isp = world.add_isp("isp").await?;
    let home_a = world.add_home_behind("home-a", &isp).await?;
    let home_b = world.add_home_behind("home-b", &isp).await?;
    let dev_a = home_a.add_peer(&world, "peer-a").await?;
    let dev_b = home_b.add_peer(&world, "peer-b").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let seen_a = learn_mapping(&dev_a, 41001, target)?;
    let seen_b = learn_mapping(&dev_b, 41002, target)?;
    if seen_a.ip() != seen_b.ip() {
        bail!("the two homes do not share one carrier address: {seen_a} and {seen_b}");
    }
    let task_a = tokio::task::spawn_blocking(move || punch(dev_a, 41001, seen_b));
    let task_b = tokio::task::spawn_blocking(move || punch(dev_b, 41002, seen_a));
    let heard = (task_a.await??, task_b.await??);
    if heard != (false, false) {
        bail!("hole punch crossed a carrier NAT that does not hairpin: heard {heard:?}");
    }
    Ok(())
}
