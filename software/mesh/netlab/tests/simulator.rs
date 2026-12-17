#![cfg(target_os = "linux")]

use std::net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{Kind, RELAY_UDP, SiteOpts, World};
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
    let host = world.add_dc_host("relay-port-host").await?;
    let _relay_port_reflector = host.spawn_reflector(any(RELAY_UDP)).await?;
    let host_ip = host.ip().ok_or_else(|| anyhow!("dc host has no ip"))?;
    let relay_port = SocketAddr::from((host_ip, RELAY_UDP));
    dev_easy
        .probe_udp_mapping(relay_port)
        .map_err(|err| anyhow!("UDP to the relay port must pass from an easy site: {err}"))?;
    if let Ok(mapped) = dev_blocked.probe_udp_mapping(relay_port) {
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

fn send_from(dev: &Device, to: SocketAddr, payload: &'static [u8]) -> Result<()> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(0))?;
        for _ in 0..3 {
            sock.send_to(payload, to)?;
        }
        Ok(())
    })
}

fn listen_after_outbound(dev: Device, port: u16, contacted: SocketAddr) -> Result<(bool, bool)> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(100)))?;
        sock.send_to(b"PROBE", contacted)?;
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut seen = (false, false);
        let mut buf = [0u8; 128];
        while Instant::now() < deadline {
            if let Ok((n, _)) = sock.recv_from(&mut buf) {
                match &buf[..n] {
                    b"SAME" => seen.0 = true,
                    b"OTHER" => seen.1 = true,
                    _ => {}
                }
            }
        }
        Ok(seen)
    })
}

#[tokio::test(flavor = "current_thread")]
async fn nat_filtering_matches_kind() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_nat_filtering").await?;
    let other = world.add_dc_host("other-host").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let contacted = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let mut failures = Vec::new();
    for (kind, want) in [
        (Kind::Open, (true, true)),
        (Kind::EasyAf, (true, false)),
        (Kind::Easy, (false, false)),
        (Kind::Hard, (false, false)),
    ] {
        let site = world
            .add_site(&format!("site-{}", kind.name()), kind)
            .await?;
        let dev = site
            .add_peer(&world, &format!("peer-{}", kind.name()))
            .await?;
        let mapped = learn_mapping(&dev, 41010, contacted)?;
        let listener =
            tokio::task::spawn_blocking(move || listen_after_outbound(dev, 41010, contacted));
        tokio::time::sleep(Duration::from_millis(500)).await;
        send_from(&world.relay.dev, mapped, b"SAME")?;
        send_from(&other, mapped, b"OTHER")?;
        let got = listener.await??;
        if got != want {
            failures.push(format!(
                "{}: after one outbound packet, heard (another port on the contacted host, another host) = {got:?}, expected {want:?}",
                kind.name()
            ));
        }
    }
    if !failures.is_empty() {
        bail!(
            "simulated NAT filtering does not behave as named:\n{}",
            failures.join("\n")
        );
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn configured_udp_timeout_expires_mappings() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_udp_timeout").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let short = world
        .add_site_with(
            "site-short",
            Kind::Hard,
            SiteOpts {
                udp_timeouts: Some((2, 4)),
                ..Default::default()
            },
        )
        .await?;
    let plain = world.add_site("site-plain", Kind::Hard).await?;
    let dev_short = short.add_peer(&world, "peer-short").await?;
    let dev_plain = plain.add_peer(&world, "peer-plain").await?;
    let short_first = learn_mapping(&dev_short, 41020, target)?;
    let short_again = learn_mapping(&dev_short, 41020, target)?;
    let plain_first = learn_mapping(&dev_plain, 41020, target)?;
    tokio::time::sleep(Duration::from_secs(7)).await;
    let short_later = learn_mapping(&dev_short, 41020, target)?;
    let plain_later = learn_mapping(&dev_plain, 41020, target)?;
    if short_first != short_again {
        bail!("a live mapping changed between two probes: {short_first} then {short_again}");
    }
    if short_later == short_first {
        bail!("a 4s UDP timeout did not expire the mapping {short_first} after 7s idle");
    }
    if plain_later != plain_first {
        bail!("a default-timeout mapping changed after 7s idle: {plain_first} then {plain_later}");
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn nat_flush_changes_hard_mapping() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_nat_flush").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let site = world.add_site("site-hard", Kind::Hard).await?;
    let dev = site.add_peer(&world, "peer-hard").await?;
    let before = learn_mapping(&dev, 41030, target)?;
    site.router.flush_nat_state().await?;
    let after = learn_mapping(&dev, 41030, target)?;
    if before == after {
        bail!("flushing NAT state kept the mapping {before}, so a rebinding test proves nothing");
    }
    Ok(())
}
