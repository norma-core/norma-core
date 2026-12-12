use std::net::SocketAddr;
use std::time::{Duration, Instant};

use mesh::{
    CircuitId, EncodedPath, Hub, LinkEvent, NodeId, RECORD_MAX_PLAINTEXT, RELAY_BIND_SIZE,
    RELAY_HELLO_SIZE, RelayDatagramKind, RelayPeers, SigningSeed, UDP_CAP,
    extract_single_chunk_message, random_bytes, relay_bind_encode, relay_challenge_check,
    relay_forward_unwrap, relay_forward_wrap, relay_hello_encode, relay_peers_decode,
};
use mesh_relay::{RelayConfig, RelayServer};
use tokio::net::UdpSocket;
use tokio::sync::oneshot;

async fn bind_client_to_relay(
    sock: &UdpSocket,
    relay_addr: SocketAddr,
    self_id: &NodeId,
    peer_id: &NodeId,
) -> RelayPeers {
    let mut nonce = [0u8; 16];
    random_bytes(&mut nonce).unwrap();

    let mut hello = [0u8; RELAY_HELLO_SIZE];
    relay_hello_encode(self_id, &nonce, &mut hello);
    sock.send_to(&hello, relay_addr).await.unwrap();

    let mut rx = [0u8; UDP_CAP];
    let (clen, from) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut rx))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(from, relay_addr);
    relay_challenge_check(&rx[..clen], self_id, &nonce).unwrap();

    let mut bind = [0u8; RELAY_BIND_SIZE];
    relay_bind_encode(&rx[..clen], self_id, &nonce, peer_id, &mut bind).unwrap();
    sock.send_to(&bind, relay_addr).await.unwrap();

    let (plen, from2) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut rx))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(from2, relay_addr);
    relay_peers_decode(&rx[..plen], &nonce).unwrap()
}

async fn send_link_datagram(
    sock: &UdpSocket,
    relay_addr: SocketAddr,
    payload: &[u8],
    tx_path: &EncodedPath,
) {
    let dec = tx_path.decode().unwrap();
    if let Some(cid) = dec.relay_circuit() {
        let mut wrapped = [0u8; UDP_CAP];
        let wlen = relay_forward_wrap(&cid, payload, &mut wrapped).unwrap();
        sock.send_to(&wrapped[..wlen], relay_addr).await.unwrap();
    } else {
        sock.send_to(payload, dec.remote).await.unwrap();
    }
}

fn decode_inbound<'a>(
    sock_id: &[u8; 16],
    local_addr: SocketAddr,
    relay_addr: SocketAddr,
    from: SocketAddr,
    raw: &'a [u8],
) -> Option<(&'a [u8], EncodedPath)> {
    if from == relay_addr && RelayDatagramKind::classify(raw) == Some(RelayDatagramKind::Forward) {
        let (src_cid, inner) = relay_forward_unwrap(raw).ok()?;
        let path =
            EncodedPath::from_sockets(sock_id, 1, local_addr, relay_addr, src_cid.as_bytes())
                .ok()?;
        Some((inner, path))
    } else {
        let path = EncodedPath::from_sockets(sock_id, 1, local_addr, from, &[]).ok()?;
        Some((raw, path))
    }
}

#[tokio::test]
async fn live_udp_relay_discovery_handshake_direct_upgrade_and_close() {
    let server = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        tcp_listen_addrs: Vec::new(),
        slots: 64,
        per_ip: 4,
        work_capacity: 64,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await
    .unwrap();
    let relay_addr = server.local_addrs()[0];
    let stats = server.stats();

    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let server_task = tokio::spawn(async move {
        server
            .run(async {
                let _ = stop_rx.await;
            })
            .await
            .unwrap()
    });

    // Verify an unbound FORWARD is rejected cleanly by the relay.
    {
        let probe_sock = UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let mut bogus_fwd = [0u8; UDP_CAP];
        let bogus_inner = b"MR1\0\x010123456789";
        let flen = relay_forward_wrap(&CircuitId([0x77; 16]), bogus_inner, &mut bogus_fwd).unwrap();
        probe_sock
            .send_to(&bogus_fwd[..flen], relay_addr)
            .await
            .unwrap();
    }

    let s1 = SigningSeed::generate().unwrap();
    let p1 = s1.public_key().unwrap();
    let s2 = SigningSeed::generate().unwrap();
    let p2 = s2.public_key().unwrap();
    let (seed_a, pk_a, seed_b, pk_b) = if p1.node_id() < p2.node_id() {
        (s1, p1, s2, p2)
    } else {
        (s2, p2, s1, p1)
    };

    let sock_a = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let sock_b = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let addr_a = sock_a.local_addr().unwrap();
    let addr_b = sock_b.local_addr().unwrap();
    let sid_a = [0xA5u8; 16];
    let sid_b = [0xB5u8; 16];

    // Zero initial peer addresses: B binds first, then A binds & discovers B!
    let peers_b = bind_client_to_relay(&sock_b, relay_addr, &pk_b.node_id(), &pk_a.node_id()).await;
    assert_eq!(peers_b.self_addr, addr_b);
    let peers_a = bind_client_to_relay(&sock_a, relay_addr, &pk_a.node_id(), &pk_b.node_id()).await;
    assert_eq!(peers_a.self_addr, addr_a);
    assert_eq!(peers_a.candidates.len(), 1);
    assert_eq!(peers_a.candidates[0].direct_addr, addr_b);
    assert_eq!(peers_a.candidates[0].circuit_id, peers_b.self_circuit);

    let epoch = Instant::now();
    let now_ms = || (epoch.elapsed().as_millis() as u64).saturating_add(1);

    let mut hub_a = Hub::new(pk_a, 8, 2, 64, 1, 1024, now_ms()).unwrap();
    let mut hub_b = Hub::new(pk_b, 8, 2, 64, 1, 1024, now_ms()).unwrap();
    let idx_ab = hub_a.add_peer(&seed_a, &pk_b, 1).unwrap();
    let idx_ba = hub_b.add_peer(&seed_b, &pk_a, 1).unwrap();

    let relay_path_ab = EncodedPath::from_sockets(
        &sid_a,
        1,
        addr_a,
        relay_addr,
        peers_a.candidates[0].circuit_id.as_bytes(),
    )
    .unwrap();
    hub_a.connect(idx_ab, 1, &relay_path_ab, now_ms()).unwrap();

    let mut tx = [0u8; UDP_CAP];
    let mut rx_a = [0u8; UDP_CAP];
    let mut rx_b = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut reply = [0u8; 160];

    // Drive both UDP peers until both sessions are established via the live RelayServer.
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut a_ready_for_data = false;
    while !(hub_a.link_is_connected(idx_ab).unwrap()
        && hub_b.link_is_connected(idx_ba).unwrap()
        && a_ready_for_data)
    {
        assert!(
            Instant::now() < deadline,
            "timed out establishing relayed R1 session"
        );
        let t = now_ms();
        while let Some((n, path)) = hub_a.poll_to(idx_ab, &mut tx, t).unwrap() {
            send_link_datagram(&sock_a, relay_addr, &tx[..n], &path).await;
            a_ready_for_data = hub_a.link_is_connected(idx_ab).unwrap();
        }
        while let Some((n, path)) = hub_b.poll_to(idx_ba, &mut tx, t).unwrap() {
            send_link_datagram(&sock_b, relay_addr, &tx[..n], &path).await;
        }

        tokio::select! {
            Ok((len, from)) = sock_a.recv_from(&mut rx_a) => {
                if let Some((inner, in_path)) = decode_inbound(&sid_a, addr_a, relay_addr, from, &rx_a[..len])
                    && let Ok(out) = hub_a.receive(inner, &in_path, &mut pt, &mut reply, now_ms())
                    && out.reply_len > 0
                {
                    send_link_datagram(&sock_a, relay_addr, &reply[..out.reply_len], &in_path).await;
                }
            }
            Ok((len, from)) = sock_b.recv_from(&mut rx_b) => {
                if let Some((inner, in_path)) = decode_inbound(&sid_b, addr_b, relay_addr, from, &rx_b[..len])
                    && let Ok(out) = hub_b.receive(inner, &in_path, &mut pt, &mut reply, now_ms())
                    && out.reply_len > 0
                {
                    send_link_datagram(&sock_b, relay_addr, &reply[..out.reply_len], &in_path).await;
                }
            }
            _ = tokio::time::sleep(Duration::from_millis(10)) => {}
        }
    }

    // Exchange an encrypted message over the relay first.
    let route_ab = hub_a.route(idx_ab).unwrap().unwrap();
    assert!(route_ab.decode().unwrap().relay_circuit().is_some());
    let mlen = hub_a
        .send_message(idx_ab, b"hello via rust relay", &mut tx, now_ms())
        .unwrap();
    send_link_datagram(&sock_a, relay_addr, &tx[..mlen], &route_ab).await;

    let mut received_via_relay = false;
    while !received_via_relay {
        assert!(
            Instant::now() < deadline,
            "timed out receiving relayed message"
        );
        let (len, from) = tokio::time::timeout(Duration::from_secs(1), sock_b.recv_from(&mut rx_b))
            .await
            .unwrap()
            .unwrap();
        if let Some((inner, in_path)) =
            decode_inbound(&sid_b, addr_b, relay_addr, from, &rx_b[..len])
            && let Ok(out) = hub_b.receive(inner, &in_path, &mut pt, &mut reply, now_ms())
            && let LinkEvent::Data(plen) = out.event
        {
            assert_eq!(
                extract_single_chunk_message(&pt[..plen]).unwrap(),
                b"hello via rust relay"
            );
            received_via_relay = true;
        }
    }

    // Now probe B's discovered direct UDP route and migrate off the relay!
    let direct_ab =
        EncodedPath::from_sockets(&sid_a, 1, addr_a, peers_a.candidates[0].direct_addr, &[])
            .unwrap();
    hub_a.probe_path(idx_ab, &direct_ab, now_ms()).unwrap();

    let mut migrated_a = false;
    while !migrated_a {
        assert!(
            Instant::now() < deadline,
            "timed out migrating to direct UDP"
        );
        let t = now_ms();
        while let Some((n, path)) = hub_a.poll_to(idx_ab, &mut tx, t).unwrap() {
            send_link_datagram(&sock_a, relay_addr, &tx[..n], &path).await;
        }
        while let Some((n, path)) = hub_b.poll_to(idx_ba, &mut tx, t).unwrap() {
            send_link_datagram(&sock_b, relay_addr, &tx[..n], &path).await;
        }
        tokio::select! {
            Ok((len, from)) = sock_a.recv_from(&mut rx_a) => {
                if let Some((inner, in_path)) = decode_inbound(&sid_a, addr_a, relay_addr, from, &rx_a[..len])
                    && let Ok(out) = hub_a.receive(inner, &in_path, &mut pt, &mut reply, now_ms())
                    && out.event == LinkEvent::Migrated
                {
                    migrated_a = true;
                }
            }
            Ok((len, from)) = sock_b.recv_from(&mut rx_b) => {
                if let Some((inner, in_path)) = decode_inbound(&sid_b, addr_b, relay_addr, from, &rx_b[..len]) {
                    let _ = hub_b.receive(inner, &in_path, &mut pt, &mut reply, now_ms());
                }
            }
            _ = tokio::time::sleep(Duration::from_millis(10)) => {}
        }
    }

    let new_route = hub_a.route(idx_ab).unwrap().unwrap();
    assert_eq!(new_route, direct_ab);
    assert!(new_route.decode().unwrap().relay_circuit().is_none());

    // Let any already-queued relay control datagrams settle, and drain any
    // pending control packets (such as B's reciprocal PATH_CHALLENGE) on sock_a/sock_b.
    tokio::time::sleep(Duration::from_millis(20)).await;
    while let Ok(Ok((len, from))) =
        tokio::time::timeout(Duration::from_millis(5), sock_a.recv_from(&mut rx_a)).await
    {
        if let Some((inner, in_path)) =
            decode_inbound(&sid_a, addr_a, relay_addr, from, &rx_a[..len])
        {
            let _ = hub_a.receive(inner, &in_path, &mut pt, &mut reply, now_ms());
        }
    }
    while let Ok(Ok((len, from))) =
        tokio::time::timeout(Duration::from_millis(5), sock_b.recv_from(&mut rx_b)).await
    {
        if let Some((inner, in_path)) =
            decode_inbound(&sid_b, addr_b, relay_addr, from, &rx_b[..len])
        {
            let _ = hub_b.receive(inner, &in_path, &mut pt, &mut reply, now_ms());
        }
    }

    // Send direct UDP message (relay receives 0 more forwards!) and close cleanly.
    let forwards_before_direct = stats.snapshot().forwards_sent;
    let dlen = hub_a
        .send_message(idx_ab, b"now direct peer-to-peer!", &mut tx, now_ms())
        .unwrap();
    send_link_datagram(&sock_a, relay_addr, &tx[..dlen], &new_route).await;

    let mut got_direct_data = false;
    while !got_direct_data {
        assert!(
            Instant::now() < deadline,
            "timed out waiting for direct DATA"
        );
        let (len, from) = tokio::time::timeout(Duration::from_secs(2), sock_b.recv_from(&mut rx_b))
            .await
            .unwrap()
            .unwrap();
        let (inner, in_path) =
            decode_inbound(&sid_b, addr_b, relay_addr, from, &rx_b[..len]).unwrap();
        let got = hub_b
            .receive(inner, &in_path, &mut pt, &mut reply, now_ms())
            .unwrap();
        if let LinkEvent::Data(plen) = got.event {
            assert_eq!(from, addr_a);
            assert_eq!(
                extract_single_chunk_message(&pt[..plen]).unwrap(),
                b"now direct peer-to-peer!"
            );
            got_direct_data = true;
        }
    }
    assert_eq!(stats.snapshot().forwards_sent, forwards_before_direct);

    // Authenticated CLOSE from A -> B over direct UDP.
    let clen = hub_a.close(idx_ab, 55, &mut tx, now_ms()).unwrap();
    send_link_datagram(&sock_a, relay_addr, &tx[..clen], &new_route).await;
    let (len2, from2) = tokio::time::timeout(Duration::from_secs(2), sock_b.recv_from(&mut rx_b))
        .await
        .unwrap()
        .unwrap();
    let (inner2, in_path2) =
        decode_inbound(&sid_b, addr_b, relay_addr, from2, &rx_b[..len2]).unwrap();
    let closed = hub_b
        .receive(inner2, &in_path2, &mut pt, &mut reply, now_ms())
        .unwrap();
    assert_eq!(closed.event, LinkEvent::Closed(55));
    assert!(!hub_b.link_is_connected(idx_ba).unwrap());

    let _ = stop_tx.send(());
    let final_stats = server_task.await.unwrap();
    assert!(final_stats.challenges_sent >= 2);
    assert!(final_stats.peers_sent >= 2);
    assert!(final_stats.forwards_sent > 0);
    assert!(final_stats.rejected >= 1);
    assert_eq!(final_stats.send_errors, 0);
    assert_eq!(final_stats.active_circuits, 2);
}

#[tokio::test]
async fn multi_listener_ipv4_and_ipv6_relay_bridge() {
    let Ok(v6_probe) = UdpSocket::bind("[::1]:0").await else {
        // Skip only on environments where IPv6 loopback is disabled in kernel.
        return;
    };
    drop(v6_probe);

    let server = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap(), "[::1]:0".parse().unwrap()],
        tcp_listen_addrs: Vec::new(),
        slots: 32,
        per_ip: 4,
        work_capacity: 64,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await
    .unwrap();
    let addrs = server.local_addrs();
    let relay_v4 = addrs[0];
    let relay_v6 = addrs[1];

    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let server_task = tokio::spawn(async move {
        server
            .run(async {
                let _ = stop_rx.await;
            })
            .await
            .unwrap()
    });

    let id_v4 = SigningSeed::generate()
        .unwrap()
        .public_key()
        .unwrap()
        .node_id();
    let id_v6 = SigningSeed::generate()
        .unwrap()
        .public_key()
        .unwrap()
        .node_id();

    let sock_v4 = UdpSocket::bind("127.0.0.1:0").await.unwrap();
    let sock_v6 = UdpSocket::bind("[::1]:0").await.unwrap();

    let peers_6 = bind_client_to_relay(&sock_v6, relay_v6, &id_v6, &id_v4).await;
    let peers_4 = bind_client_to_relay(&sock_v4, relay_v4, &id_v4, &id_v6).await;
    assert_eq!(peers_4.candidates.len(), 1);
    assert_eq!(peers_4.candidates[0].circuit_id, peers_6.self_circuit);

    // Forward an MR1 probe from the IPv4 peer to the IPv6 peer across the two relay listeners!
    let mut fwd = [0u8; UDP_CAP];
    let sample_mr1 = b"MR1\0\x01cross-family-relay-forward";
    let flen = relay_forward_wrap(&peers_6.self_circuit, sample_mr1, &mut fwd).unwrap();
    sock_v4.send_to(&fwd[..flen], relay_v4).await.unwrap();

    let mut rx = [0u8; UDP_CAP];
    let (rlen, from) = tokio::time::timeout(Duration::from_secs(2), sock_v6.recv_from(&mut rx))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(from, relay_v6);
    let (rewritten_cid, inner) = relay_forward_unwrap(&rx[..rlen]).unwrap();
    assert_eq!(rewritten_cid, peers_4.self_circuit);
    assert_eq!(inner, sample_mr1);

    let _ = stop_tx.send(());
    let final_stats = server_task.await.unwrap();
    assert_eq!(final_stats.forwards_sent, 1);
    assert_eq!(final_stats.send_errors, 0);
}
