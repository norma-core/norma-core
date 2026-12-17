#![cfg(target_os = "linux")]

use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{Kind, RELAY_UDP, SiteOpts, World};
use patchbay::{Device, LinkCondition, LinkDirection, RouterPreset};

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

fn probe_rtt(dev: &Device, reflector: SocketAddr) -> Result<Duration> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(0))?;
        sock.set_read_timeout(Some(Duration::from_secs(2)))?;
        let mut best = Duration::MAX;
        let mut buf = [0u8; 128];
        for _ in 0..3 {
            let start = Instant::now();
            sock.send_to(b"PROBE", reflector)?;
            sock.recv_from(&mut buf)?;
            best = best.min(start.elapsed());
        }
        Ok(best)
    })
}

fn require_rtt(what: &str, rtt: Duration, low_ms: u64, high_ms: u64) -> Result<()> {
    let ms = rtt.as_millis() as u64;
    if ms < low_ms || ms > high_ms {
        bail!("{what}: round trip {ms}ms, expected {low_ms}..{high_ms}ms");
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn region_links_add_latency_and_reroute() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::with_regions("sim_regions").await?;
    let regions = world
        .regions
        .as_ref()
        .ok_or_else(|| anyhow!("world has no regions"))?;
    let in_region = |region: &patchbay::Region| SiteOpts {
        region: Some(region.clone()),
        ..Default::default()
    };
    let near = world
        .add_site_with("site-us", Kind::Easy, in_region(&regions.us))
        .await?;
    let far = world
        .add_site_with("site-asia", Kind::Easy, in_region(&regions.asia))
        .await?;
    let dev_near = near.add_peer(&world, "peer-us").await?;
    let dev_far = far.add_peer(&world, "peer-asia").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    require_rtt("same region", probe_rtt(&dev_near, target)?, 0, 40)?;
    require_rtt("us to asia", probe_rtt(&dev_far, target)?, 170, 260)?;
    world
        .lab
        .break_region_link(&regions.us, &regions.asia)
        .await?;
    require_rtt(
        "us to asia through eu",
        probe_rtt(&dev_far, target)?,
        290,
        420,
    )?;
    world
        .lab
        .restore_region_link(&regions.us, &regions.asia)
        .await?;
    require_rtt(
        "us to asia restored",
        probe_rtt(&dev_far, target)?,
        170,
        260,
    )?;
    Ok(())
}

fn count_sizes(dev: Device, port: u16, window: Duration) -> Result<(usize, usize)> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(100)))?;
        let deadline = Instant::now() + window;
        let mut seen = (0, 0);
        let mut buf = [0u8; 2048];
        while Instant::now() < deadline {
            if let Ok((n, _)) = sock.recv_from(&mut buf) {
                if n > 1000 {
                    seen.1 += 1;
                } else {
                    seen.0 += 1;
                }
            }
        }
        Ok(seen)
    })
}

fn send_sizes(dev: &Device, to: SocketAddr) -> Result<()> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(0))?;
        for _ in 0..5 {
            let _ = sock.send_to(&[1u8; 400], to);
            let _ = sock.send_to(&[2u8; 1150], to);
            std::thread::sleep(Duration::from_millis(150));
        }
        Ok(())
    })
}

async fn sizes_through(
    world: &World,
    name: &str,
    port: u16,
    opts: SiteOpts,
) -> Result<(usize, usize)> {
    let site = world.add_site_with(name, Kind::Easy, opts).await?;
    let dev = site.add_peer(world, &format!("peer-{name}")).await?;
    let host = world.add_dc_host(&format!("host-{name}")).await?;
    let host_ip = host.ip().ok_or_else(|| anyhow!("dc host has no ip"))?;
    let receiver = std::thread::spawn(move || count_sizes(host, port, Duration::from_secs(2)));
    tokio::time::sleep(Duration::from_millis(300)).await;
    send_sizes(&dev, SocketAddr::from((host_ip, port)))?;
    receiver
        .join()
        .map_err(|_| anyhow!("receiver thread panicked"))?
}

#[tokio::test(flavor = "current_thread")]
async fn pmtu_blackhole_drops_large_datagrams_silently() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_pmtu").await?;
    let blackhole = sizes_through(
        &world,
        "blackhole",
        41101,
        SiteOpts {
            transit_mtu: Some(1100),
            pmtu_blackhole: true,
            ..Default::default()
        },
    )
    .await?;
    let reported = sizes_through(
        &world,
        "reported",
        41102,
        SiteOpts {
            transit_mtu: Some(1100),
            ..Default::default()
        },
    )
    .await?;
    let wide = sizes_through(
        &world,
        "wide",
        41103,
        SiteOpts {
            transit_mtu: Some(1280),
            pmtu_blackhole: true,
            ..Default::default()
        },
    )
    .await?;
    eprintln!(
        "(small, large) received: blackhole={blackhole:?} reported={reported:?} wide={wide:?}"
    );
    if blackhole.0 == 0 || blackhole.1 != 0 {
        bail!(
            "a 1100 MTU hop with ICMP blocked must pass 400-byte and drop 1150-byte datagrams, got {blackhole:?}"
        );
    }
    if reported.0 == 0 || reported.1 == 0 {
        bail!(
            "a 1100 MTU hop that reports its MTU must let 1150-byte datagrams through after the first, got {reported:?}"
        );
    }
    if wide.0 == 0 || wide.1 == 0 {
        bail!("a 1280 MTU hop must pass 1150-byte datagrams, got {wide:?}");
    }
    Ok(())
}

fn late_push_arrives(
    server: Device,
    client: &Device,
    addr: SocketAddr,
    idle: Duration,
) -> Result<bool> {
    let port = addr.port();
    let pusher = std::thread::spawn(move || {
        server.run_sync(move || {
            let listener = TcpListener::bind(any(port))?;
            let (mut stream, _) = listener.accept()?;
            std::thread::sleep(idle);
            let _ = stream.write_all(b"late");
            std::thread::sleep(Duration::from_secs(2));
            Ok(())
        })
    });
    let arrived = client.run_sync(move || {
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut stream = loop {
            match TcpStream::connect_timeout(&addr, Duration::from_secs(1)) {
                Ok(stream) => break stream,
                Err(err) if Instant::now() >= deadline => return Err(err.into()),
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        };
        stream.set_read_timeout(Some(idle + Duration::from_secs(2)))?;
        let mut buf = [0u8; 8];
        Ok(matches!(stream.read(&mut buf), Ok(n) if n > 0))
    })?;
    pusher
        .join()
        .map_err(|_| anyhow!("server thread panicked"))??;
    Ok(arrived)
}

#[tokio::test(flavor = "current_thread")]
async fn configured_tcp_timeout_expires_connections() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_tcp_timeout").await?;
    let short = world
        .add_site_with(
            "site-short",
            Kind::UdpBlocked,
            SiteOpts {
                tcp_timeout: Some(4),
                ..Default::default()
            },
        )
        .await?;
    let plain = world.add_site("site-plain", Kind::UdpBlocked).await?;
    let dev_short = short.add_peer(&world, "peer-short").await?;
    let dev_plain = plain.add_peer(&world, "peer-plain").await?;
    let idle = Duration::from_secs(8);
    let host_short = world.add_dc_host("host-short").await?;
    let addr_short = SocketAddr::from((host_short.ip().ok_or_else(|| anyhow!("no ip"))?, 443));
    let host_plain = world.add_dc_host("host-plain").await?;
    let addr_plain = SocketAddr::from((host_plain.ip().ok_or_else(|| anyhow!("no ip"))?, 443));
    if late_push_arrives(host_short, &dev_short, addr_short, idle)? {
        bail!("data pushed after 8s idle crossed a NAT with a 4s TCP timeout");
    }
    if !late_push_arrives(host_plain, &dev_plain, addr_plain, idle)? {
        bail!("data pushed after 8s idle did not cross a NAT with the default TCP timeout");
    }
    Ok(())
}

fn count_bytes(dev: Device, port: u16, window: Duration) -> Result<usize> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(100)))?;
        let deadline = Instant::now() + window;
        let mut total = 0;
        let mut buf = [0u8; 2048];
        while Instant::now() < deadline {
            if let Ok((n, _)) = sock.recv_from(&mut buf) {
                total += n;
            }
        }
        Ok(total)
    })
}

async fn bytes_through(
    world: &World,
    name: &str,
    port: u16,
    cap_kbit: Option<u32>,
) -> Result<usize> {
    let site = world.add_site(name, Kind::Easy).await?;
    let dev = site.add_peer(world, &format!("peer-{name}")).await?;
    if let Some(kbit) = cap_kbit {
        dev.default_iface()
            .ok_or_else(|| anyhow!("no default iface"))?
            .set_condition(LinkCondition::new().rate_kbit(kbit), LinkDirection::Both)
            .await?;
    }
    let host = world.add_dc_host(&format!("host-{name}")).await?;
    let to = SocketAddr::from((host.ip().ok_or_else(|| anyhow!("no ip"))?, port));
    let receiver = std::thread::spawn(move || count_bytes(host, port, Duration::from_secs(4)));
    tokio::time::sleep(Duration::from_millis(300)).await;
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any(0))?;
        for _ in 0..300 {
            let _ = sock.send_to(&[7u8; 1000], to);
            std::thread::sleep(Duration::from_millis(5));
        }
        Ok(())
    })?;
    receiver
        .join()
        .map_err(|_| anyhow!("receiver thread panicked"))?
}

#[tokio::test(flavor = "current_thread")]
async fn rate_cap_limits_throughput() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_rate").await?;
    let capped = bytes_through(&world, "capped", 41201, Some(256)).await?;
    let open = bytes_through(&world, "open", 41202, None).await?;
    eprintln!("of 300000 bytes sent in 1.5s: capped at 256 kbit={capped} uncapped={open}");
    if open < 280_000 {
        bail!("an uncapped link delivered only {open} of 300000 bytes");
    }
    if !(20_000..=180_000).contains(&capped) {
        bail!("a 256 kbit link delivered {capped} bytes in 4s, expected roughly 128000");
    }
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn address_renewal_changes_the_lan_address() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("sim_renew").await?;
    let _reflector = world.relay.dev.spawn_reflector(any(REFLECT)).await?;
    let target = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let site = world.add_site("site", Kind::Easy).await?;
    let dev = site.add_peer(&world, "peer").await?;
    let old = dev.ip().ok_or_else(|| anyhow!("no ip"))?;
    learn_mapping(&dev, 41301, target)?;
    let new = dev
        .default_iface()
        .ok_or_else(|| anyhow!("no default iface"))?
        .renew_ip()
        .await?;
    if new == old || dev.ip() != Some(new) {
        bail!(
            "renewal left the address at {old} (returned {new}, device reports {:?})",
            dev.ip()
        );
    }
    learn_mapping(&dev, 41301, target).map_err(|err| {
        anyhow!("the device cannot reach the internet from its new address: {err}")
    })?;
    Ok(())
}

fn any6(port: u16) -> SocketAddr {
    SocketAddr::from((Ipv6Addr::UNSPECIFIED, port))
}

fn learn_mapping_v6(dev: &Device, port: u16, reflector: SocketAddr) -> Result<SocketAddr> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any6(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(800)))?;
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

fn punch_v6(dev: Device, port: u16, peer: SocketAddr, send: bool) -> Result<bool> {
    dev.run_sync(move || {
        let sock = UdpSocket::bind(any6(port))?;
        sock.set_read_timeout(Some(Duration::from_millis(100)))?;
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut heard = false;
        let mut buf = [0u8; 16];
        while Instant::now() < deadline {
            if send {
                let _ = sock.send_to(b"PUNCH", peer);
            }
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
async fn ipv6_sites_route_filter_and_punch() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::dual_stack("sim_ipv6").await?;
    let home_a = world.add_v6_site("home-a", RouterPreset::Home).await?;
    let home_b = world.add_v6_site("home-b", RouterPreset::Home).await?;
    let mobile = world.add_v6_site("mobile", RouterPreset::IspV6).await?;
    let dev_a = home_a.add_peer(&world, "peer-a").await?;
    let dev_b = home_b.add_peer(&world, "peer-b").await?;
    let dev_m = mobile.add_peer(&world, "peer-m").await?;
    let relay6 = world
        .relay
        .dev
        .ip6()
        .ok_or_else(|| anyhow!("relay host has no IPv6 address"))?;
    let _reflector = world.relay.dev.spawn_reflector(any6(REFLECT)).await?;
    let target6 = SocketAddr::new(IpAddr::V6(relay6), REFLECT);
    let target4 = SocketAddr::new(world.relay.udp().ip(), REFLECT);
    let a6 = dev_a
        .ip6()
        .ok_or_else(|| anyhow!("home device has no IPv6 address"))?;
    let b6 = dev_b
        .ip6()
        .ok_or_else(|| anyhow!("home device has no IPv6 address"))?;
    let m6 = dev_m
        .ip6()
        .ok_or_else(|| anyhow!("mobile device has no IPv6 address"))?;
    if dev_a.ip().is_none() {
        bail!("a dual-stack home device has no IPv4 address");
    }
    if dev_m.ip().is_some() {
        bail!("an IPv6-only device has the IPv4 address {:?}", dev_m.ip());
    }
    let seen_a6 = learn_mapping_v6(&dev_a, 41401, target6)?;
    let seen_a4 = learn_mapping(&dev_a, 41402, target4)?;
    let seen_m6 = learn_mapping_v6(&dev_m, 41403, target6)?;
    eprintln!(
        "home-a v6 {a6} seen as {seen_a6}, v4 seen as {seen_a4}; mobile v6 {m6} seen as {seen_m6}"
    );
    if seen_a6.ip() != IpAddr::V6(a6) {
        bail!("home IPv6 traffic is translated: {a6} seen as {seen_a6}");
    }
    if seen_m6.ip() != IpAddr::V6(m6) {
        bail!("mobile IPv6 traffic is translated: {m6} seen as {seen_m6}");
    }
    let quiet = std::thread::spawn({
        let dev = dev_b.clone();
        move || punch_v6(dev, 41410, SocketAddr::new(IpAddr::V6(a6), 41410), false)
    });
    let knocked = punch_v6(
        dev_a.clone(),
        41410,
        SocketAddr::new(IpAddr::V6(b6), 41410),
        true,
    )?;
    let unsolicited = quiet.join().map_err(|_| anyhow!("thread panicked"))??;
    if unsolicited || knocked {
        bail!(
            "unsolicited inbound IPv6 UDP passed a home firewall (b heard={unsolicited}, a heard={knocked})"
        );
    }
    let other = std::thread::spawn({
        let dev = dev_b.clone();
        move || punch_v6(dev, 41420, SocketAddr::new(IpAddr::V6(a6), 41420), true)
    });
    let a_heard = punch_v6(
        dev_a.clone(),
        41420,
        SocketAddr::new(IpAddr::V6(b6), 41420),
        true,
    )?;
    let b_heard = other.join().map_err(|_| anyhow!("thread panicked"))??;
    if !a_heard || !b_heard {
        bail!(
            "simultaneous IPv6 sends did not open both home firewalls (a heard={a_heard}, b heard={b_heard})"
        );
    }
    let far = std::thread::spawn({
        let dev = dev_m.clone();
        move || punch_v6(dev, 41430, SocketAddr::new(IpAddr::V6(a6), 41430), true)
    });
    let a_heard = punch_v6(dev_a, 41430, SocketAddr::new(IpAddr::V6(m6), 41430), true)?;
    let m_heard = far.join().map_err(|_| anyhow!("thread panicked"))??;
    if !a_heard || !m_heard {
        bail!(
            "simultaneous IPv6 sends did not connect a home and a mobile device (a heard={a_heard}, mobile heard={m_heard})"
        );
    }
    Ok(())
}
