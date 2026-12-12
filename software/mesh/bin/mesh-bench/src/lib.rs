pub mod stream_normfs_bench;
pub mod wg_baseline;

use std::net::SocketAddr;
use std::time::{Duration, Instant};

use anyhow::{Result, ensure};
use mesh::chunk::{MessageReassembler, record_wire_meta};
use mesh::{
    DATA_HEADER_SIZE, EncodedPath, Hub, LinkEvent, RECORD_MAX_PLAINTEXT, RELAY_BIND_SIZE,
    RELAY_HELLO_SIZE, RelayDatagramKind, RelayState, SigningSeed, UDP_CAP,
    extract_single_chunk_message, read_relay_tcp_frame, relay_bind_encode, relay_challenge_check,
    relay_forward_unwrap, relay_forward_wrap, relay_hello_encode, relay_peers_decode,
    write_relay_tcp_frame,
};
use mesh_relay::{RelayConfig, RelayServer};
use tokio::io::{AsyncWriteExt, BufReader, BufWriter};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::oneshot;

use crate::stream_normfs_bench::{
    NormFsBenchRow, StreamMuxRow, bench_normfs_transports, bench_stream_mux,
};
use crate::wg_baseline::{
    WG_HANDSHAKE_TOTAL_BYTES, WG_OVERHEAD, WgPeer, WgStaticIdentity,
    run_wireguard_noise_ik_handshake,
};

pub const MESH_RECORD_WIRE_OVERHEAD: usize = 82 + DATA_HEADER_SIZE; // 96 B
pub const MESH_RELAY_WIRE_OVERHEAD: usize = 24 + MESH_RECORD_WIRE_OVERHEAD; // 120 B

#[derive(Debug, Clone, Copy)]
pub struct BenchConfig {
    pub handshake_iters: usize,
    pub mem_packets: usize,
    pub udp_rtt_iters: usize,
    pub udp_stream_packets: usize,
}

impl BenchConfig {
    pub fn standard() -> Self {
        Self {
            handshake_iters: 200,
            mem_packets: 50_000,
            udp_rtt_iters: 1_000,
            udp_stream_packets: 16_384,
        }
    }

    pub fn quick() -> Self {
        Self {
            handshake_iters: 10,
            mem_packets: 1_000,
            udp_rtt_iters: 40,
            udp_stream_packets: 256,
        }
    }
}

#[derive(Debug, Clone)]
pub struct HandshakeRow {
    pub protocol: &'static str,
    pub pq_safe: &'static str,
    pub datagrams: usize,
    pub wire_bytes: usize,
    pub us_per_op: f64,
    pub ops_per_sec: f64,
}

#[derive(Debug, Clone)]
pub struct DataPlaneRow {
    pub engine: &'static str,
    pub payload_bytes: usize,
    pub wire_overhead_bytes: usize,
    pub kpps: f64,
    pub mib_per_sec: f64,
    pub mbps: f64,
    pub ns_per_pkt: f64,
}

#[derive(Debug, Clone)]
pub struct LiveUdpRow {
    pub transport: &'static str,
    pub payload_bytes: usize,
    pub rtt_p50_us: f64,
    pub rtt_p95_us: f64,
    pub rtt_p99_us: f64,
    pub stream_kpps: f64,
    pub stream_mib_s: f64,
    pub stream_mbps: f64,
}

#[derive(Debug, Clone)]
pub struct BenchReport {
    pub handshakes: Vec<HandshakeRow>,
    pub data_plane: Vec<DataPlaneRow>,
    pub live_udp: Vec<LiveUdpRow>,
    pub stream_mux: Vec<StreamMuxRow>,
    pub normfs: Vec<NormFsBenchRow>,
}

struct InMemoryHubPair {
    hub_a: Hub,
    idx_a: usize,
    path_ab: EncodedPath,
    hub_b: Hub,
    idx_b: usize,
    path_ba: EncodedPath,
    dgrams: usize,
    bytes: usize,
}

fn establish_in_memory_pair(now: u64) -> Result<InMemoryHubPair> {
    let s1 = SigningSeed::generate()?;
    let p1 = s1.public_key()?;
    let s2 = SigningSeed::generate()?;
    let p2 = s2.public_key()?;
    let (seed_a, pk_a, seed_b, pk_b) = if p1.node_id() < p2.node_id() {
        (s1, p1, s2, p2)
    } else {
        (s2, p2, s1, p1)
    };

    let mut hub_a = Hub::new(pk_a, 8, 2, 100_000, 1, 10_000_000, now)?;
    let mut hub_b = Hub::new(pk_b, 8, 2, 100_000, 1, 10_000_000, now)?;
    let idx_a = hub_a.add_peer(&seed_a, &pk_b, 1)?;
    let idx_b = hub_b.add_peer(&seed_b, &pk_a, 1)?;

    let addr_a: SocketAddr = "10.10.0.1:41001".parse()?;
    let addr_b: SocketAddr = "10.10.0.2:41002".parse()?;
    let path_ab = EncodedPath::from_sockets(&[1u8; 16], 1, addr_a, addr_b, &[])?;
    let path_ba = EncodedPath::from_sockets(&[2u8; 16], 1, addr_b, addr_a, &[])?;

    let (dgrams, bytes) = run_direct_handshake_on_hubs(
        &mut hub_a, idx_a, &path_ab, &mut hub_b, idx_b, &path_ba, 1, now,
    )?;
    Ok(InMemoryHubPair {
        hub_a,
        idx_a,
        path_ab,
        hub_b,
        idx_b,
        path_ba,
        dgrams,
        bytes,
    })
}

#[allow(clippy::too_many_arguments)]
fn run_direct_handshake_on_hubs(
    hub_a: &mut Hub,
    idx_a: usize,
    path_ab: &EncodedPath,
    hub_b: &mut Hub,
    idx_b: usize,
    path_ba: &EncodedPath,
    seq: u64,
    now: u64,
) -> Result<(usize, usize)> {
    hub_a.connect(idx_a, seq, path_ab, now)?;
    let mut tx = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut reply = [0u8; 160];
    let mut reply2 = [0u8; 160];
    let mut dgrams = 0usize;
    let mut bytes = 0usize;

    for _ in 0..16 {
        let mut moved = false;
        while let Some((n, _)) = hub_a.poll_to(idx_a, &mut tx, now)? {
            moved = true;
            dgrams += 1;
            bytes += n;
            let out = hub_b.receive(&tx[..n], path_ba, &mut pt, &mut reply, now)?;
            if out.reply_len > 0 {
                dgrams += 1;
                bytes += out.reply_len;
                let _ =
                    hub_a.receive(&reply[..out.reply_len], path_ab, &mut pt, &mut reply2, now)?;
            }
        }
        while let Some((n, _)) = hub_b.poll_to(idx_b, &mut tx, now)? {
            moved = true;
            dgrams += 1;
            bytes += n;
            let _ = hub_a.receive(&tx[..n], path_ab, &mut pt, &mut reply, now)?;
        }
        if !moved {
            break;
        }
    }
    ensure!(hub_a.link_is_connected(idx_a)? && hub_b.link_is_connected(idx_b)?);
    Ok((dgrams, bytes))
}

fn bench_handshakes(iters: usize) -> Result<Vec<HandshakeRow>> {
    let mut rows = Vec::with_capacity(3);

    // 1. WireGuard Noise_IKpsk2
    let wg_init = WgStaticIdentity::generate();
    let wg_resp = WgStaticIdentity::generate();
    let _ = run_wireguard_noise_ik_handshake(&wg_init, &wg_resp)?;
    let wg_iters = (iters * 10).max(50);
    let t0 = Instant::now();
    for _ in 0..wg_iters {
        let keys = run_wireguard_noise_ik_handshake(&wg_init, &wg_resp)?;
        std::hint::black_box(keys);
    }
    let wg_elapsed = t0.elapsed();
    rows.push(HandshakeRow {
        protocol: "WireGuard Noise_IK (X25519)",
        pq_safe: "No (classical)",
        datagrams: 2,
        wire_bytes: WG_HANDSHAKE_TOTAL_BYTES,
        us_per_op: wg_elapsed.as_secs_f64() * 1e6 / (wg_iters as f64),
        ops_per_sec: (wg_iters as f64) / wg_elapsed.as_secs_f64(),
    });

    // 2. mesh R1 Direct (ML-KEM-768 + ML-DSA-65 + Cookie + READY/READY_ACK)
    let InMemoryHubPair {
        mut hub_a,
        idx_a,
        path_ab,
        mut hub_b,
        idx_b,
        path_ba,
        dgrams: r1_dgrams,
        bytes: r1_bytes,
    } = establish_in_memory_pair(1_000)?;
    let mut now = 2_000u64;
    let t1 = Instant::now();
    for i in 0..iters {
        let seq = (i as u64) + 2;
        now += 10;
        let _ = run_direct_handshake_on_hubs(
            &mut hub_a, idx_a, &path_ab, &mut hub_b, idx_b, &path_ba, seq, now,
        )?;
    }
    let r1_elapsed = t1.elapsed();
    rows.push(HandshakeRow {
        protocol: "mesh R1 Direct (ML-KEM-768 + ML-DSA-65)",
        pq_safe: "Yes (PQ L3)",
        datagrams: r1_dgrams,
        wire_bytes: r1_bytes,
        us_per_op: r1_elapsed.as_secs_f64() * 1e6 / (iters as f64),
        ops_per_sec: (iters as f64) / r1_elapsed.as_secs_f64(),
    });

    // 3. mesh R1 via Relay + Discovery + PATH_CHALLENGE/PATH_RESPONSE Direct Upgrade
    let mut relay = RelayState::new(64, 8, 100_000, 1, 1_000)?;
    let relay_addr: SocketAddr = "198.51.100.1:47620".parse()?;
    let a_addr: SocketAddr = "203.0.113.10:51001".parse()?;
    let b_addr: SocketAddr = "203.0.113.20:52002".parse()?;
    let r_from_a = EncodedPath::from_sockets(&[9u8; 16], 1, relay_addr, a_addr, &[])?;
    let r_from_b = EncodedPath::from_sockets(&[9u8; 16], 1, relay_addr, b_addr, &[])?;
    let direct_ab = EncodedPath::from_sockets(&[1u8; 16], 1, a_addr, b_addr, &[])?;
    let direct_ba = EncodedPath::from_sockets(&[2u8; 16], 1, b_addr, a_addr, &[])?;

    let id_a = hub_a.local_node_id();
    let id_b = hub_b.local_node_id();
    let mut rel_dgrams = 0usize;
    let mut rel_bytes = 0usize;

    let t2 = Instant::now();
    for i in 0..iters {
        now += 20;
        let seq = (iters as u64) + (i as u64) + 10;
        let mut d_cnt = 0usize;
        let mut b_cnt = 0usize;

        let mut hello = [0u8; RELAY_HELLO_SIZE];
        let mut chal = [0u8; UDP_CAP];
        let mut bind = [0u8; RELAY_BIND_SIZE];
        let mut peers_buf = [0u8; UDP_CAP];

        let nb = [(i & 0xff) as u8; 16];
        relay_hello_encode(&id_b, &nb, &mut hello);
        d_cnt += 1;
        b_cnt += RELAY_HELLO_SIZE;
        let (clen_b, _) = relay.receive(&hello, &r_from_b, &mut chal, now)?;
        d_cnt += 1;
        b_cnt += clen_b;
        relay_challenge_check(&chal[..clen_b], &id_b, &nb)?;
        relay_bind_encode(&chal[..clen_b], &id_b, &nb, &id_a, &mut bind)?;
        d_cnt += 1;
        b_cnt += RELAY_BIND_SIZE;
        let (plen_b, _) = relay.receive(&bind, &r_from_b, &mut peers_buf, now)?;
        d_cnt += 1;
        b_cnt += plen_b;
        let _ = relay_peers_decode(&peers_buf[..plen_b], &nb)?;

        let na = [((i + 17) & 0xff) as u8; 16];
        relay_hello_encode(&id_a, &na, &mut hello);
        d_cnt += 1;
        b_cnt += RELAY_HELLO_SIZE;
        let (clen_a, _) = relay.receive(&hello, &r_from_a, &mut chal, now)?;
        d_cnt += 1;
        b_cnt += clen_a;
        relay_challenge_check(&chal[..clen_a], &id_a, &na)?;
        relay_bind_encode(&chal[..clen_a], &id_a, &na, &id_b, &mut bind)?;
        d_cnt += 1;
        b_cnt += RELAY_BIND_SIZE;
        let (plen_a, _) = relay.receive(&bind, &r_from_a, &mut peers_buf, now)?;
        d_cnt += 1;
        b_cnt += plen_a;
        let peers_a = relay_peers_decode(&peers_buf[..plen_a], &na)?;
        let cid_b = peers_a.candidates[0].circuit_id;

        let a_via_r =
            EncodedPath::from_sockets(&[1u8; 16], 1, a_addr, relay_addr, cid_b.as_bytes())?;
        hub_a.connect(idx_a, seq, &a_via_r, now)?;

        let mut tx = [0u8; UDP_CAP];
        let mut fwd = [0u8; UDP_CAP];
        let mut rout = [0u8; UDP_CAP];
        let mut rout2 = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let mut reply2 = [0u8; 160];

        for _ in 0..16 {
            let mut moved = false;
            while let Some((n, txp)) = hub_a.poll_to(idx_a, &mut tx, now)? {
                moved = true;
                if let Some(cid) = txp.decode()?.relay_circuit() {
                    let flen = relay_forward_wrap(&cid, &tx[..n], &mut fwd)?;
                    d_cnt += 1;
                    b_cnt += flen;
                    let (rlen, _) = relay.receive(&fwd[..flen], &r_from_a, &mut rout, now)?;
                    d_cnt += 1;
                    b_cnt += rlen;
                    let (scid, inner) = relay_forward_unwrap(&rout[..rlen])?;
                    let b_rx = EncodedPath::from_sockets(
                        &[2u8; 16],
                        1,
                        b_addr,
                        relay_addr,
                        scid.as_bytes(),
                    )?;
                    let out = hub_b.receive(inner, &b_rx, &mut pt, &mut reply, now)?;
                    if out.reply_len > 0 {
                        let flen2 = relay_forward_wrap(&scid, &reply[..out.reply_len], &mut fwd)?;
                        d_cnt += 1;
                        b_cnt += flen2;
                        let (rlen2, _) =
                            relay.receive(&fwd[..flen2], &r_from_b, &mut rout2, now)?;
                        d_cnt += 1;
                        b_cnt += rlen2;
                        let (scid2, inner2) = relay_forward_unwrap(&rout2[..rlen2])?;
                        let a_rx = EncodedPath::from_sockets(
                            &[1u8; 16],
                            1,
                            a_addr,
                            relay_addr,
                            scid2.as_bytes(),
                        )?;
                        let _ = hub_a.receive(inner2, &a_rx, &mut pt, &mut reply2, now)?;
                    }
                } else {
                    d_cnt += 1;
                    b_cnt += n;
                    let _ = hub_b.receive(&tx[..n], &direct_ba, &mut pt, &mut reply, now)?;
                }
            }
            while let Some((n, txp)) = hub_b.poll_to(idx_b, &mut tx, now)? {
                moved = true;
                if let Some(cid) = txp.decode()?.relay_circuit() {
                    let flen = relay_forward_wrap(&cid, &tx[..n], &mut fwd)?;
                    d_cnt += 1;
                    b_cnt += flen;
                    let (rlen, _) = relay.receive(&fwd[..flen], &r_from_b, &mut rout, now)?;
                    d_cnt += 1;
                    b_cnt += rlen;
                    let (scid, inner) = relay_forward_unwrap(&rout[..rlen])?;
                    let a_rx = EncodedPath::from_sockets(
                        &[1u8; 16],
                        1,
                        a_addr,
                        relay_addr,
                        scid.as_bytes(),
                    )?;
                    let _ = hub_a.receive(inner, &a_rx, &mut pt, &mut reply, now)?;
                } else {
                    d_cnt += 1;
                    b_cnt += n;
                    let _ = hub_a.receive(&tx[..n], &direct_ab, &mut pt, &mut reply, now)?;
                }
            }
            if !moved {
                break;
            }
        }

        // Direct upgrade PATH_CHALLENGE / PATH_RESPONSE
        hub_a.probe_path(idx_a, &direct_ab, now + 1)?;
        let (cn, _) = hub_a.poll_to(idx_a, &mut tx, now + 1)?.unwrap();
        d_cnt += 1;
        b_cnt += cn;
        let _ = hub_b.receive(&tx[..cn], &direct_ba, &mut pt, &mut reply, now + 1)?;
        let (rn, _) = hub_b.poll_to(idx_b, &mut tx, now + 1)?.unwrap();
        d_cnt += 1;
        b_cnt += rn;
        let mig = hub_a.receive(&tx[..rn], &direct_ab, &mut pt, &mut reply, now + 1)?;
        ensure!(mig.event == LinkEvent::Migrated);

        rel_dgrams = d_cnt;
        rel_bytes = b_cnt;
    }
    let rel_elapsed = t2.elapsed();
    rows.push(HandshakeRow {
        protocol: "mesh Relay Bootstrap + Direct Upgrade",
        pq_safe: "Yes (PQ L3)",
        datagrams: rel_dgrams,
        wire_bytes: rel_bytes,
        us_per_op: rel_elapsed.as_secs_f64() * 1e6 / (iters as f64),
        ops_per_sec: (iters as f64) / rel_elapsed.as_secs_f64(),
    });

    Ok(rows)
}

fn make_row(
    engine: &'static str,
    payload_bytes: usize,
    wire_overhead_bytes: usize,
    packets: usize,
    total_payload_bytes: usize,
    elapsed: Duration,
) -> DataPlaneRow {
    let secs = elapsed.as_secs_f64();
    DataPlaneRow {
        engine,
        payload_bytes,
        wire_overhead_bytes,
        kpps: (packets as f64) / secs / 1_000.0,
        mib_per_sec: (total_payload_bytes as f64) / (1024.0 * 1024.0) / secs,
        mbps: (total_payload_bytes as f64) * 8.0 / 1_000_000.0 / secs,
        ns_per_pkt: secs * 1e9 / (packets as f64),
    }
}

fn bench_data_plane(packets: usize) -> Result<Vec<DataPlaneRow>> {
    let mut rows = Vec::new();
    let InMemoryHubPair {
        mut hub_a,
        idx_a,
        mut hub_b,
        path_ba,
        ..
    } = establish_in_memory_pair(1_000)?;
    let (mut wg_a, mut wg_b) = WgPeer::pair(&[0x11u8; 32], &[0x22u8; 32])?;

    // Set up a bound 2-peer `RelayState` for benchmarking pure relay packet forwarding.
    let mut relay = RelayState::new(64, 8, 1_000, 1, 1_000)?;
    let relay_addr: SocketAddr = "198.51.100.1:47620".parse()?;
    let a_addr: SocketAddr = "203.0.113.10:51001".parse()?;
    let b_addr: SocketAddr = "203.0.113.20:52002".parse()?;
    let r_from_a = EncodedPath::from_sockets(&[9u8; 16], 1, relay_addr, a_addr, &[])?;
    let r_from_b = EncodedPath::from_sockets(&[9u8; 16], 1, relay_addr, b_addr, &[])?;
    let cid_b = {
        let id_a = hub_a.local_node_id();
        let id_b = hub_b.local_node_id();
        let mut hello = [0u8; RELAY_HELLO_SIZE];
        let mut chal = [0u8; UDP_CAP];
        let mut bind = [0u8; RELAY_BIND_SIZE];
        let mut pbuf = [0u8; UDP_CAP];

        let nb = [0x31u8; 16];
        relay_hello_encode(&id_b, &nb, &mut hello);
        let (cb, _) = relay.receive(&hello, &r_from_b, &mut chal, 1_000)?;
        relay_bind_encode(&chal[..cb], &id_b, &nb, &id_a, &mut bind)?;
        let (pb, _) = relay.receive(&bind, &r_from_b, &mut pbuf, 1_000)?;
        let peers_b = relay_peers_decode(&pbuf[..pb], &nb)?;

        let na = [0x32u8; 16];
        relay_hello_encode(&id_a, &na, &mut hello);
        let (ca, _) = relay.receive(&hello, &r_from_a, &mut chal, 1_000)?;
        relay_bind_encode(&chal[..ca], &id_a, &na, &id_b, &mut bind)?;
        let _ = relay.receive(&bind, &r_from_a, &mut pbuf, 1_000)?;
        peers_b.self_circuit
    };

    for &size in &[64usize, 512, 1024] {
        let payload = vec![0xA5u8; size];
        let mut wg_wire = [0u8; UDP_CAP];
        let mut wg_pt = [0u8; UDP_CAP];

        let t_wg = Instant::now();
        for _ in 0..packets {
            let wlen = wg_a.encapsulate(&payload, &mut wg_wire)?;
            let plen = wg_b.decapsulate(&wg_wire[..wlen], &mut wg_pt)?;
            std::hint::black_box(&wg_pt[..plen]);
        }
        rows.push(make_row(
            "WireGuard Type-4 (seal+open)",
            size,
            WG_OVERHEAD,
            packets,
            packets * size,
            t_wg.elapsed(),
        ));

        let mut mesh_wire = [0u8; UDP_CAP];
        let mut mesh_pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let t_mesh = Instant::now();
        for _ in 0..packets {
            let mlen = hub_a.send_message(idx_a, &payload, &mut mesh_wire, 1_000)?;
            let out = hub_b.receive(
                &mesh_wire[..mlen],
                &path_ba,
                &mut mesh_pt,
                &mut reply,
                1_000,
            )?;
            if let LinkEvent::Data(plen) = out.event {
                let msg = extract_single_chunk_message(&mesh_pt[..plen])?;
                std::hint::black_box(msg);
            } else {
                anyhow::bail!("unexpected mesh event");
            }
        }
        rows.push(make_row(
            "mesh R1 Session (seal+open)",
            size,
            MESH_RECORD_WIRE_OVERHEAD,
            packets,
            packets * size,
            t_mesh.elapsed(),
        ));

        // Relay forwarder switching speed on a genuine sealed MR1 record of this payload size.
        let sample_len = hub_a.send_message(idx_a, &payload, &mut mesh_wire, 1_000)?;
        let mut fwd_in = [0u8; UDP_CAP];
        let fwd_len = relay_forward_wrap(&cid_b, &mesh_wire[..sample_len], &mut fwd_in)?;
        let mut fwd_out = [0u8; UDP_CAP];
        let t_rel = Instant::now();
        for _ in 0..packets {
            let (rlen, dst) = relay.receive(&fwd_in[..fwd_len], &r_from_a, &mut fwd_out, 1_000)?;
            std::hint::black_box((rlen, dst));
        }
        rows.push(make_row(
            "mesh-relay Forwarder (switch)",
            size,
            24,
            packets,
            packets * size,
            t_rel.elapsed(),
        ));
    }

    // Also benchmark 8,192 B (8-chunk max application message) in `mesh` vs 8x1024 B in WireGuard.
    let chunk_msgs = (packets / 8).max(32);
    let big_payload = vec![0x5Au8; 8192];
    {
        let mut wg_wire = [0u8; UDP_CAP];
        let mut wg_pt = [0u8; UDP_CAP];
        let t_wg8 = Instant::now();
        for _ in 0..chunk_msgs {
            for chunk in big_payload.chunks(1024) {
                let wlen = wg_a.encapsulate(chunk, &mut wg_wire)?;
                let plen = wg_b.decapsulate(&wg_wire[..wlen], &mut wg_pt)?;
                std::hint::black_box(&wg_pt[..plen]);
            }
        }
        rows.push(make_row(
            "WireGuard Type-4 (8x1024 B)",
            8192,
            WG_OVERHEAD * 8,
            chunk_msgs * 8,
            chunk_msgs * 8192,
            t_wg8.elapsed(),
        ));
    }
    {
        let mut reasm = MessageReassembler::new(16);
        let mut mesh_pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let t_m8 = Instant::now();
        for _ in 0..chunk_msgs {
            let pkts = hub_a.seal_multi_chunk_message(idx_a, &big_payload, 1_000)?;
            let mut got_complete = false;
            for p in &pkts {
                let (sid, pnum) = record_wire_meta(p)?;
                let out = hub_b.receive(p, &path_ba, &mut mesh_pt, &mut reply, 1_000)?;
                if let LinkEvent::Data(plen) = out.event
                    && let Some(done) = reasm.push_chunk(&sid, pnum, &mesh_pt[..plen], 1_000)?
                {
                    std::hint::black_box(&done);
                    got_complete = true;
                }
            }
            ensure!(got_complete);
        }
        rows.push(make_row(
            "mesh R1 Multi-Chunk (8 KiB)",
            8192,
            MESH_RECORD_WIRE_OVERHEAD * 8,
            chunk_msgs * 8,
            chunk_msgs * 8192,
            t_m8.elapsed(),
        ));
    }

    Ok(rows)
}

fn percentile_us(sorted_ns: &[u128], p: f64) -> f64 {
    if sorted_ns.is_empty() {
        return 0.0;
    }
    let idx = (((sorted_ns.len() - 1) as f64) * p).round() as usize;
    (sorted_ns[idx.min(sorted_ns.len() - 1)] as f64) / 1_000.0
}

async fn bench_raw_udp_live(rtt_iters: usize, stream_pkts: usize) -> Result<LiveUdpRow> {
    let payload_len = 1024usize;
    let sock_a = UdpSocket::bind("127.0.0.1:0").await?;
    let sock_b = UdpSocket::bind("127.0.0.1:0").await?;
    let addr_a = sock_a.local_addr()?;
    let addr_b = sock_b.local_addr()?;

    // 1. Ping-pong RTT
    let echo_task = tokio::spawn(async move {
        let mut buf = [0u8; UDP_CAP];
        for _ in 0..rtt_iters {
            let (n, from) = sock_b.recv_from(&mut buf).await.unwrap();
            sock_b.send_to(&buf[..n], from).await.unwrap();
        }
        sock_b
    });

    let payload = [0x42u8; 1024];
    let mut rx = [0u8; UDP_CAP];
    let mut rtts = Vec::with_capacity(rtt_iters);
    for _ in 0..rtt_iters {
        let t0 = Instant::now();
        sock_a.send_to(&payload, addr_b).await?;
        let (n, _) = sock_a.recv_from(&mut rx).await?;
        ensure!(n == payload_len);
        rtts.push(t0.elapsed().as_nanos());
    }
    let sock_b = echo_task.await?;
    rtts.sort_unstable();

    // 2. Windowed streaming goodput (credit ACK every 16 packets, max 32 in flight => zero kernel drops)
    const WINDOW: usize = 32;
    const ACK_BATCH: usize = 16;
    let sink_task = tokio::spawn(async move {
        let mut buf = [0u8; UDP_CAP];
        let mut got = 0usize;
        while got < stream_pkts {
            let (n, _) = sock_b.recv_from(&mut buf).await.unwrap();
            assert_eq!(n, 1024);
            got += 1;
            if got.is_multiple_of(ACK_BATCH) || got == stream_pkts {
                sock_b
                    .send_to(&(got as u64).to_be_bytes(), addr_a)
                    .await
                    .unwrap();
            }
        }
    });

    let mut sent = 0usize;
    let mut acked = 0usize;
    let mut ack_buf = [0u8; 16];
    let t_stream = Instant::now();
    while acked < stream_pkts {
        while sent < stream_pkts && sent - acked < WINDOW {
            sock_a.send_to(&payload, addr_b).await?;
            sent += 1;
        }
        let (n, _) = sock_a.recv_from(&mut ack_buf).await?;
        ensure!(n == 8);
        acked = u64::from_be_bytes(ack_buf[..8].try_into().unwrap()) as usize;
    }
    let stream_elapsed = t_stream.elapsed();
    sink_task.await?;

    let secs = stream_elapsed.as_secs_f64();
    let total_bytes = (stream_pkts * payload_len) as f64;
    Ok(LiveUdpRow {
        transport: "Raw Plaintext UDP (kernel baseline)",
        payload_bytes: payload_len,
        rtt_p50_us: percentile_us(&rtts, 0.50),
        rtt_p95_us: percentile_us(&rtts, 0.95),
        rtt_p99_us: percentile_us(&rtts, 0.99),
        stream_kpps: (stream_pkts as f64) / secs / 1_000.0,
        stream_mib_s: total_bytes / (1024.0 * 1024.0) / secs,
        stream_mbps: total_bytes * 8.0 / 1_000_000.0 / secs,
    })
}

async fn bench_wireguard_udp_live(rtt_iters: usize, stream_pkts: usize) -> Result<LiveUdpRow> {
    let payload_len = 1024usize;
    let sock_a = UdpSocket::bind("127.0.0.1:0").await?;
    let sock_b = UdpSocket::bind("127.0.0.1:0").await?;
    let addr_a = sock_a.local_addr()?;
    let addr_b = sock_b.local_addr()?;
    let (mut wg_a, mut wg_b) = WgPeer::pair(&[0x33u8; 32], &[0x44u8; 32])?;

    let echo_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; UDP_CAP];
        let mut tx = [0u8; UDP_CAP];
        for _ in 0..rtt_iters {
            let (n, from) = sock_b.recv_from(&mut rx).await.unwrap();
            let plen = wg_b.decapsulate(&rx[..n], &mut pt).unwrap();
            let wlen = wg_b.encapsulate(&pt[..plen], &mut tx).unwrap();
            sock_b.send_to(&tx[..wlen], from).await.unwrap();
        }
        (sock_b, wg_b)
    });

    let payload = [0x42u8; 1024];
    let mut tx = [0u8; UDP_CAP];
    let mut rx = [0u8; UDP_CAP];
    let mut pt = [0u8; UDP_CAP];
    let mut rtts = Vec::with_capacity(rtt_iters);
    for _ in 0..rtt_iters {
        let t0 = Instant::now();
        let wlen = wg_a.encapsulate(&payload, &mut tx)?;
        sock_a.send_to(&tx[..wlen], addr_b).await?;
        let (n, _) = sock_a.recv_from(&mut rx).await?;
        let plen = wg_a.decapsulate(&rx[..n], &mut pt)?;
        ensure!(plen == payload_len);
        rtts.push(t0.elapsed().as_nanos());
    }
    let (sock_b, mut wg_b) = echo_task.await?;
    rtts.sort_unstable();

    const WINDOW: usize = 32;
    const ACK_BATCH: usize = 16;
    let sink_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; UDP_CAP];
        let mut got = 0usize;
        while got < stream_pkts {
            let (n, _) = sock_b.recv_from(&mut rx).await.unwrap();
            let plen = wg_b.decapsulate(&rx[..n], &mut pt).unwrap();
            assert_eq!(plen, 1024);
            got += 1;
            if got.is_multiple_of(ACK_BATCH) || got == stream_pkts {
                sock_b
                    .send_to(&(got as u64).to_be_bytes(), addr_a)
                    .await
                    .unwrap();
            }
        }
    });

    let mut sent = 0usize;
    let mut acked = 0usize;
    let mut ack_buf = [0u8; 16];
    let t_stream = Instant::now();
    while acked < stream_pkts {
        while sent < stream_pkts && sent - acked < WINDOW {
            let wlen = wg_a.encapsulate(&payload, &mut tx)?;
            sock_a.send_to(&tx[..wlen], addr_b).await?;
            sent += 1;
        }
        let (n, _) = sock_a.recv_from(&mut ack_buf).await?;
        ensure!(n == 8);
        acked = u64::from_be_bytes(ack_buf[..8].try_into().unwrap()) as usize;
    }
    let stream_elapsed = t_stream.elapsed();
    sink_task.await?;

    let secs = stream_elapsed.as_secs_f64();
    let total_bytes = (stream_pkts * payload_len) as f64;
    Ok(LiveUdpRow {
        transport: "WireGuard Type-4 UDP",
        payload_bytes: payload_len,
        rtt_p50_us: percentile_us(&rtts, 0.50),
        rtt_p95_us: percentile_us(&rtts, 0.95),
        rtt_p99_us: percentile_us(&rtts, 0.99),
        stream_kpps: (stream_pkts as f64) / secs / 1_000.0,
        stream_mib_s: total_bytes / (1024.0 * 1024.0) / secs,
        stream_mbps: total_bytes * 8.0 / 1_000_000.0 / secs,
    })
}

async fn bench_mesh_udp_live(
    via_relay: bool,
    rtt_iters: usize,
    stream_pkts: usize,
) -> Result<LiveUdpRow> {
    let payload_len = 1024usize;
    let sock_a = UdpSocket::bind("127.0.0.1:0").await?;
    let sock_b = UdpSocket::bind("127.0.0.1:0").await?;
    let addr_a = sock_a.local_addr()?;
    let addr_b = sock_b.local_addr()?;

    let mut relay_stop: Option<(oneshot::Sender<()>, tokio::task::JoinHandle<_>)> = None;
    let mut relay_addr_opt: Option<SocketAddr> = None;

    if via_relay {
        let server = RelayServer::bind(RelayConfig {
            listen_addrs: vec!["127.0.0.1:0".parse()?],
            tcp_listen_addrs: Vec::new(),
            slots: 64,
            per_ip: 8,
            work_capacity: 256,
            work_interval_ms: 1,
            stats_interval: Duration::ZERO,
            ..RelayConfig::default()
        })
        .await?;
        relay_addr_opt = Some(server.local_addrs()[0]);
        let (tx, rx) = oneshot::channel();
        let handle = tokio::spawn(async move {
            server
                .run(async {
                    let _ = rx.await;
                })
                .await
        });
        relay_stop = Some((tx, handle));
    }

    let s1 = SigningSeed::generate()?;
    let p1 = s1.public_key()?;
    let s2 = SigningSeed::generate()?;
    let p2 = s2.public_key()?;
    let (seed_a, pk_a, seed_b, pk_b) = if p1.node_id() < p2.node_id() {
        (s1, p1, s2, p2)
    } else {
        (s2, p2, s1, p1)
    };

    let mut hub_a = Hub::new(pk_a, 8, 2, 1_000, 1, 10_000_000, 1_000)?;
    let mut hub_b = Hub::new(pk_b, 8, 2, 1_000, 1, 10_000_000, 1_000)?;
    let idx_a = hub_a.add_peer(&seed_a, &pk_b, 1)?;
    let idx_b = hub_b.add_peer(&seed_b, &pk_a, 1)?;

    let (path_ab, path_ba, cid_ab_opt, cid_ba_opt) = if let Some(r_addr) = relay_addr_opt {
        async fn bind_one(
            sock: &UdpSocket,
            r_addr: SocketAddr,
            self_id: mesh::NodeId,
            peer_id: mesh::NodeId,
        ) -> mesh::RelayPeers {
            let nonce = [0x55u8; 16];
            let mut hello = [0u8; RELAY_HELLO_SIZE];
            relay_hello_encode(&self_id, &nonce, &mut hello);
            sock.send_to(&hello, r_addr).await.unwrap();
            let mut rx = [0u8; UDP_CAP];
            let (clen, _) = sock.recv_from(&mut rx).await.unwrap();
            let mut bind = [0u8; RELAY_BIND_SIZE];
            relay_bind_encode(&rx[..clen], &self_id, &nonce, &peer_id, &mut bind).unwrap();
            sock.send_to(&bind, r_addr).await.unwrap();
            let (plen, _) = sock.recv_from(&mut rx).await.unwrap();
            relay_peers_decode(&rx[..plen], &nonce).unwrap()
        }
        let peers_b = bind_one(&sock_b, r_addr, pk_b.node_id(), pk_a.node_id()).await;
        let peers_a = bind_one(&sock_a, r_addr, pk_a.node_id(), pk_b.node_id()).await;
        let pab = EncodedPath::from_sockets(
            &[1u8; 16],
            1,
            addr_a,
            r_addr,
            peers_b.self_circuit.as_bytes(),
        )?;
        let pba = EncodedPath::from_sockets(
            &[2u8; 16],
            1,
            addr_b,
            r_addr,
            peers_a.self_circuit.as_bytes(),
        )?;
        (
            pab,
            pba,
            Some((r_addr, peers_b.self_circuit)),
            Some((r_addr, peers_a.self_circuit)),
        )
    } else {
        let pab = EncodedPath::from_sockets(&[1u8; 16], 1, addr_a, addr_b, &[])?;
        let pba = EncodedPath::from_sockets(&[2u8; 16], 1, addr_b, addr_a, &[])?;
        (pab, pba, None, None)
    };

    // Complete R1 handshake quickly in-memory using the exact route encodings so the live
    // UDP phase measures steady-state encrypted transport RTT & goodput cleanly.
    let _ = run_direct_handshake_on_hubs(
        &mut hub_a, idx_a, &path_ab, &mut hub_b, idx_b, &path_ba, 1, 1_000,
    )?;

    let echo_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let mut tx = [0u8; UDP_CAP];
        let mut fwd = [0u8; UDP_CAP];
        for _ in 0..rtt_iters {
            let (n, _) = sock_b.recv_from(&mut rx).await.unwrap();
            let inner = if RelayDatagramKind::classify(&rx[..n]) == Some(RelayDatagramKind::Forward)
            {
                relay_forward_unwrap(&rx[..n]).unwrap().1
            } else {
                &rx[..n]
            };
            let out = hub_b
                .receive(inner, &path_ba, &mut pt, &mut reply, 1_000)
                .unwrap();
            let plen = match out.event {
                LinkEvent::Data(plen) => plen,
                other => panic!("unexpected event {other:?}"),
            };
            let msg = extract_single_chunk_message(&pt[..plen]).unwrap();
            let slen = hub_b.send_message(idx_b, msg, &mut tx, 1_000).unwrap();
            if let Some((r_addr, cid_a)) = cid_ba_opt {
                let flen = relay_forward_wrap(&cid_a, &tx[..slen], &mut fwd).unwrap();
                sock_b.send_to(&fwd[..flen], r_addr).await.unwrap();
            } else {
                sock_b.send_to(&tx[..slen], addr_a).await.unwrap();
            }
        }
        (sock_b, hub_b, path_ba)
    });

    let payload = [0x42u8; 1024];
    let mut tx = [0u8; UDP_CAP];
    let mut fwd = [0u8; UDP_CAP];
    let mut rx = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut reply = [0u8; 160];
    let mut rtts = Vec::with_capacity(rtt_iters);

    for _ in 0..rtt_iters {
        let t0 = Instant::now();
        let slen = hub_a.send_message(idx_a, &payload, &mut tx, 1_000)?;
        if let Some((r_addr, cid_b)) = cid_ab_opt {
            let flen = relay_forward_wrap(&cid_b, &tx[..slen], &mut fwd)?;
            sock_a.send_to(&fwd[..flen], r_addr).await?;
        } else {
            sock_a.send_to(&tx[..slen], addr_b).await?;
        }
        let (n, _) = sock_a.recv_from(&mut rx).await?;
        let inner = if RelayDatagramKind::classify(&rx[..n]) == Some(RelayDatagramKind::Forward) {
            relay_forward_unwrap(&rx[..n])?.1
        } else {
            &rx[..n]
        };
        let out = hub_a.receive(inner, &path_ab, &mut pt, &mut reply, 1_000)?;
        match out.event {
            LinkEvent::Data(plen) => {
                ensure!(extract_single_chunk_message(&pt[..plen])?.len() == payload_len);
            }
            other => anyhow::bail!("unexpected echo event {other:?}"),
        }
        rtts.push(t0.elapsed().as_nanos());
    }
    let (sock_b, mut hub_b, path_ba) = echo_task.await?;
    rtts.sort_unstable();

    // Windowed streaming goodput (credit ACK sent directly on loopback control channel every 16 packets)
    const WINDOW: usize = 32;
    const ACK_BATCH: usize = 16;
    let sink_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let mut got = 0usize;
        while got < stream_pkts {
            let (n, _) = sock_b.recv_from(&mut rx).await.unwrap();
            let inner = if RelayDatagramKind::classify(&rx[..n]) == Some(RelayDatagramKind::Forward)
            {
                relay_forward_unwrap(&rx[..n]).unwrap().1
            } else {
                &rx[..n]
            };
            let out = hub_b
                .receive(inner, &path_ba, &mut pt, &mut reply, 1_000)
                .unwrap();
            if let LinkEvent::Data(plen) = out.event {
                assert_eq!(
                    extract_single_chunk_message(&pt[..plen]).unwrap().len(),
                    1024
                );
                got += 1;
                if got.is_multiple_of(ACK_BATCH) || got == stream_pkts {
                    sock_b
                        .send_to(&(got as u64).to_be_bytes(), addr_a)
                        .await
                        .unwrap();
                }
            }
        }
    });

    let mut sent = 0usize;
    let mut acked = 0usize;
    let mut ack_buf = [0u8; 16];
    let t_stream = Instant::now();
    while acked < stream_pkts {
        while sent < stream_pkts && sent - acked < WINDOW {
            let slen = hub_a.send_message(idx_a, &payload, &mut tx, 1_000)?;
            if let Some((r_addr, cid_b)) = cid_ab_opt {
                let flen = relay_forward_wrap(&cid_b, &tx[..slen], &mut fwd)?;
                sock_a.send_to(&fwd[..flen], r_addr).await?;
            } else {
                sock_a.send_to(&tx[..slen], addr_b).await?;
            }
            sent += 1;
        }
        let (n, _) = sock_a.recv_from(&mut ack_buf).await?;
        ensure!(n == 8);
        acked = u64::from_be_bytes(ack_buf[..8].try_into().unwrap()) as usize;
    }
    let stream_elapsed = t_stream.elapsed();
    sink_task.await?;

    if let Some((stop_tx, jh)) = relay_stop {
        let _ = stop_tx.send(());
        let _ = jh.await?;
    }

    let secs = stream_elapsed.as_secs_f64();
    let total_bytes = (stream_pkts * payload_len) as f64;
    Ok(LiveUdpRow {
        transport: if via_relay {
            "mesh R1 via Live mesh-relay (2 UDP hops)"
        } else {
            "mesh R1 Direct UDP"
        },
        payload_bytes: payload_len,
        rtt_p50_us: percentile_us(&rtts, 0.50),
        rtt_p95_us: percentile_us(&rtts, 0.95),
        rtt_p99_us: percentile_us(&rtts, 0.99),
        stream_kpps: (stream_pkts as f64) / secs / 1_000.0,
        stream_mib_s: total_bytes / (1024.0 * 1024.0) / secs,
        stream_mbps: total_bytes * 8.0 / 1_000_000.0 / secs,
    })
}

async fn bind_relay_over_udp(
    sock: &UdpSocket,
    r_addr: SocketAddr,
    self_id: mesh::NodeId,
    peer_id: mesh::NodeId,
) -> Result<mesh::RelayPeers> {
    let nonce = [0x55u8; 16];
    let mut hello = [0u8; RELAY_HELLO_SIZE];
    relay_hello_encode(&self_id, &nonce, &mut hello);
    sock.send_to(&hello, r_addr).await?;
    let mut rx = [0u8; UDP_CAP];
    let (clen, _) = sock.recv_from(&mut rx).await?;
    let mut bind = [0u8; RELAY_BIND_SIZE];
    relay_bind_encode(&rx[..clen], &self_id, &nonce, &peer_id, &mut bind)?;
    sock.send_to(&bind, r_addr).await?;
    let (plen, _) = sock.recv_from(&mut rx).await?;
    Ok(relay_peers_decode(&rx[..plen], &nonce)?)
}

async fn bind_relay_over_tcp<R, W>(
    reader: &mut R,
    writer: &mut W,
    self_id: mesh::NodeId,
    peer_id: mesh::NodeId,
) -> Result<mesh::RelayPeers>
where
    R: tokio::io::AsyncRead + Unpin,
    W: tokio::io::AsyncWrite + Unpin,
{
    let nonce = [0x66u8; 16];
    let mut hello = [0u8; RELAY_HELLO_SIZE];
    relay_hello_encode(&self_id, &nonce, &mut hello);
    write_relay_tcp_frame(writer, &hello).await?;
    writer.flush().await?;
    let mut rx = [0u8; UDP_CAP];
    let clen = read_relay_tcp_frame(reader, &mut rx)
        .await?
        .ok_or_else(|| anyhow::anyhow!("unexpected EOF waiting for TCP relay CHALLENGE"))?;
    let mut bind = [0u8; RELAY_BIND_SIZE];
    relay_bind_encode(&rx[..clen], &self_id, &nonce, &peer_id, &mut bind)?;
    write_relay_tcp_frame(writer, &bind).await?;
    writer.flush().await?;
    let plen = read_relay_tcp_frame(reader, &mut rx)
        .await?
        .ok_or_else(|| anyhow::anyhow!("unexpected EOF waiting for TCP relay PEERS"))?;
    Ok(relay_peers_decode(&rx[..plen], &nonce)?)
}

enum PeerBEndpoint {
    Udp {
        sock: UdpSocket,
        relay_udp_addr: SocketAddr,
    },
    Tcp {
        reader: BufReader<tokio::net::tcp::OwnedReadHalf>,
        writer: BufWriter<tokio::net::tcp::OwnedWriteHalf>,
    },
}

impl PeerBEndpoint {
    async fn recv_frame(&mut self, buf: &mut [u8; UDP_CAP]) -> Result<usize> {
        match self {
            Self::Udp { sock, .. } => {
                let (n, _) = sock.recv_from(buf).await?;
                Ok(n)
            }
            Self::Tcp { reader, .. } => read_relay_tcp_frame(reader, buf)
                .await?
                .ok_or_else(|| anyhow::anyhow!("unexpected EOF on Peer B TCP relay stream")),
        }
    }

    async fn send_frame(&mut self, frame: &[u8]) -> Result<()> {
        match self {
            Self::Udp {
                sock,
                relay_udp_addr,
            } => {
                sock.send_to(frame, *relay_udp_addr).await?;
                Ok(())
            }
            Self::Tcp { writer, .. } => {
                write_relay_tcp_frame(writer, frame).await?;
                writer.flush().await?;
                Ok(())
            }
        }
    }
}

async fn bench_mesh_tcp_relay_live(
    both_tcp: bool,
    rtt_iters: usize,
    stream_pkts: usize,
) -> Result<LiveUdpRow> {
    let payload_len = 1024usize;
    let server = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse()?],
        tcp_listen_addrs: vec!["127.0.0.1:0".parse()?],
        slots: 64,
        per_ip: 8,
        work_capacity: 256,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let r_udp_addr = server.local_addrs()[0];
    let r_tcp_addr = server.tcp_local_addrs()[0];
    let (stop_tx, stop_rx) = oneshot::channel();
    let relay_handle = tokio::spawn(async move {
        server
            .run(async {
                let _ = stop_rx.await;
            })
            .await
    });

    let tcp_a = TcpStream::connect(r_tcp_addr).await?;
    tcp_a.set_nodelay(true)?;
    let addr_a = tcp_a.local_addr()?;
    let (raw_ra, raw_wa) = tcp_a.into_split();
    let mut reader_a = BufReader::with_capacity(32 * 1024, raw_ra);
    let mut writer_a = BufWriter::with_capacity(32 * 1024, raw_wa);

    let ack_sock_a = UdpSocket::bind("127.0.0.1:0").await?;
    let ack_addr_a = ack_sock_a.local_addr()?;
    let ack_sock_b = UdpSocket::bind("127.0.0.1:0").await?;

    let s1 = SigningSeed::generate()?;
    let p1 = s1.public_key()?;
    let s2 = SigningSeed::generate()?;
    let p2 = s2.public_key()?;
    let (seed_a, pk_a, seed_b, pk_b) = if p1.node_id() < p2.node_id() {
        (s1, p1, s2, p2)
    } else {
        (s2, p2, s1, p1)
    };

    let mut hub_a = Hub::new(pk_a, 8, 2, 1_000, 1, 10_000_000, 1_000)?;
    let mut hub_b = Hub::new(pk_b, 8, 2, 1_000, 1, 10_000_000, 1_000)?;
    let idx_a = hub_a.add_peer(&seed_a, &pk_b, 1)?;
    let idx_b = hub_b.add_peer(&seed_b, &pk_a, 1)?;

    let (mut ep_b, addr_b, r_b_addr, peers_b) = if both_tcp {
        let tcp_b = TcpStream::connect(r_tcp_addr).await?;
        tcp_b.set_nodelay(true)?;
        let addr_b = tcp_b.local_addr()?;
        let (raw_rb, raw_wb) = tcp_b.into_split();
        let mut reader_b = BufReader::with_capacity(32 * 1024, raw_rb);
        let mut writer_b = BufWriter::with_capacity(32 * 1024, raw_wb);
        let peers_b =
            bind_relay_over_tcp(&mut reader_b, &mut writer_b, pk_b.node_id(), pk_a.node_id())
                .await?;
        (
            PeerBEndpoint::Tcp {
                reader: reader_b,
                writer: writer_b,
            },
            addr_b,
            r_tcp_addr,
            peers_b,
        )
    } else {
        let sock_b = UdpSocket::bind("127.0.0.1:0").await?;
        let addr_b = sock_b.local_addr()?;
        let peers_b =
            bind_relay_over_udp(&sock_b, r_udp_addr, pk_b.node_id(), pk_a.node_id()).await?;
        (
            PeerBEndpoint::Udp {
                sock: sock_b,
                relay_udp_addr: r_udp_addr,
            },
            addr_b,
            r_udp_addr,
            peers_b,
        )
    };

    let peers_a =
        bind_relay_over_tcp(&mut reader_a, &mut writer_a, pk_a.node_id(), pk_b.node_id()).await?;

    let cid_b = peers_b.self_circuit;
    let cid_a = peers_a.self_circuit;
    let path_ab = EncodedPath::from_sockets(&[1u8; 16], 2, addr_a, r_tcp_addr, cid_b.as_bytes())?;
    let path_ba = EncodedPath::from_sockets(
        &[2u8; 16],
        if both_tcp { 2 } else { 1 },
        addr_b,
        r_b_addr,
        cid_a.as_bytes(),
    )?;

    let _ = run_direct_handshake_on_hubs(
        &mut hub_a, idx_a, &path_ab, &mut hub_b, idx_b, &path_ba, 1, 1_000,
    )?;

    let echo_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let mut tx = [0u8; UDP_CAP];
        let mut fwd = [0u8; UDP_CAP];
        for _ in 0..rtt_iters {
            let n = ep_b.recv_frame(&mut rx).await.unwrap();
            let inner = relay_forward_unwrap(&rx[..n]).unwrap().1;
            let out = hub_b
                .receive(inner, &path_ba, &mut pt, &mut reply, 1_000)
                .unwrap();
            let plen = match out.event {
                LinkEvent::Data(plen) => plen,
                other => panic!("unexpected event {other:?}"),
            };
            let msg = extract_single_chunk_message(&pt[..plen]).unwrap();
            let slen = hub_b.send_message(idx_b, msg, &mut tx, 1_000).unwrap();
            let flen = relay_forward_wrap(&cid_a, &tx[..slen], &mut fwd).unwrap();
            ep_b.send_frame(&fwd[..flen]).await.unwrap();
        }
        (ep_b, hub_b, path_ba)
    });

    let payload = [0x42u8; 1024];
    let mut tx = [0u8; UDP_CAP];
    let mut fwd = [0u8; UDP_CAP];
    let mut rx = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut reply = [0u8; 160];
    let mut rtts = Vec::with_capacity(rtt_iters);

    for _ in 0..rtt_iters {
        let t0 = Instant::now();
        let slen = hub_a.send_message(idx_a, &payload, &mut tx, 1_000)?;
        let flen = relay_forward_wrap(&cid_b, &tx[..slen], &mut fwd)?;
        write_relay_tcp_frame(&mut writer_a, &fwd[..flen]).await?;
        writer_a.flush().await?;

        let n = read_relay_tcp_frame(&mut reader_a, &mut rx)
            .await?
            .ok_or_else(|| anyhow::anyhow!("unexpected EOF on Peer A TCP relay stream"))?;
        let inner = relay_forward_unwrap(&rx[..n])?.1;
        let out = hub_a.receive(inner, &path_ab, &mut pt, &mut reply, 1_000)?;
        match out.event {
            LinkEvent::Data(plen) => {
                ensure!(extract_single_chunk_message(&pt[..plen])?.len() == payload_len);
            }
            other => anyhow::bail!("unexpected echo event {other:?}"),
        }
        rtts.push(t0.elapsed().as_nanos());
    }
    let (mut ep_b, mut hub_b, path_ba) = echo_task.await?;
    rtts.sort_unstable();

    const WINDOW: usize = 32;
    const ACK_BATCH: usize = 16;
    let sink_task = tokio::spawn(async move {
        let mut rx = [0u8; UDP_CAP];
        let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
        let mut reply = [0u8; 160];
        let mut got = 0usize;
        while got < stream_pkts {
            let n = ep_b.recv_frame(&mut rx).await.unwrap();
            let inner = relay_forward_unwrap(&rx[..n]).unwrap().1;
            let out = hub_b
                .receive(inner, &path_ba, &mut pt, &mut reply, 1_000)
                .unwrap();
            if let LinkEvent::Data(plen) = out.event {
                assert_eq!(
                    extract_single_chunk_message(&pt[..plen]).unwrap().len(),
                    1024
                );
                got += 1;
                if got.is_multiple_of(ACK_BATCH) || got == stream_pkts {
                    ack_sock_b
                        .send_to(&(got as u64).to_be_bytes(), ack_addr_a)
                        .await
                        .unwrap();
                }
            }
        }
    });

    let mut sent = 0usize;
    let mut acked = 0usize;
    let mut ack_buf = [0u8; 16];
    let t_stream = Instant::now();
    while acked < stream_pkts {
        let mut burst = 0usize;
        while sent < stream_pkts && sent - acked < WINDOW {
            let slen = hub_a.send_message(idx_a, &payload, &mut tx, 1_000)?;
            let flen = relay_forward_wrap(&cid_b, &tx[..slen], &mut fwd)?;
            write_relay_tcp_frame(&mut writer_a, &fwd[..flen]).await?;
            sent += 1;
            burst += 1;
        }
        if burst > 0 {
            writer_a.flush().await?;
        }
        let (n, _) = ack_sock_a.recv_from(&mut ack_buf).await?;
        ensure!(n == 8);
        acked = u64::from_be_bytes(ack_buf[..8].try_into().unwrap()) as usize;
    }
    let stream_elapsed = t_stream.elapsed();
    sink_task.await?;

    drop(writer_a);
    drop(reader_a);
    let _ = stop_tx.send(());
    let _ = relay_handle.await?;

    let secs = stream_elapsed.as_secs_f64();
    let total_bytes = (stream_pkts * payload_len) as f64;
    Ok(LiveUdpRow {
        transport: if both_tcp {
            "mesh R1 via Live mesh-relay (Tier-3 TCP, 2 TCP hops)"
        } else {
            "mesh R1 via Live mesh-relay (Tier-3 TCP <-> UDP)"
        },
        payload_bytes: payload_len,
        rtt_p50_us: percentile_us(&rtts, 0.50),
        rtt_p95_us: percentile_us(&rtts, 0.95),
        rtt_p99_us: percentile_us(&rtts, 0.99),
        stream_kpps: (stream_pkts as f64) / secs / 1_000.0,
        stream_mib_s: total_bytes / (1024.0 * 1024.0) / secs,
        stream_mbps: total_bytes * 8.0 / 1_000_000.0 / secs,
    })
}

pub async fn run_benchmarks(cfg: BenchConfig) -> Result<BenchReport> {
    let handshakes = bench_handshakes(cfg.handshake_iters)?;
    let data_plane = bench_data_plane(cfg.mem_packets)?;
    let live_udp = vec![
        bench_raw_udp_live(cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
        bench_wireguard_udp_live(cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
        bench_mesh_udp_live(false, cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
        bench_mesh_udp_live(true, cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
        bench_mesh_tcp_relay_live(false, cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
        bench_mesh_tcp_relay_live(true, cfg.udp_rtt_iters, cfg.udp_stream_packets).await?,
    ];
    let is_quick = cfg.handshake_iters <= 20;
    let stream_mux = bench_stream_mux(is_quick).await?;
    let normfs = bench_normfs_transports(is_quick).await?;
    Ok(BenchReport {
        handshakes,
        data_plane,
        live_udp,
        stream_mux,
        normfs,
    })
}

pub fn format_markdown_report(report: &BenchReport) -> String {
    use std::fmt::Write;
    let mut out = String::new();

    writeln!(
        out,
        "### 1. Handshake & Relay Admission (Single-Core CPU & Wire Cost)\n"
    )
    .unwrap();
    writeln!(
        out,
        "| Protocol | Post-Quantum | Datagrams | Wire Bytes | Latency (µs/op) | Rate (ops/s) |"
    )
    .unwrap();
    writeln!(out, "|---|---|---:|---:|---:|---:|").unwrap();
    for r in &report.handshakes {
        writeln!(
            out,
            "| {} | {} | {} | {} B | {:.1} µs | {:.0} /s |",
            r.protocol, r.pq_safe, r.datagrams, r.wire_bytes, r.us_per_op, r.ops_per_sec
        )
        .unwrap();
    }

    writeln!(
        out,
        "\n### 2. Single-Core Data-Plane Engine (In-Memory, Zero Socket Syscall Noise)\n"
    )
    .unwrap();
    writeln!(
        out,
        "| Engine | Payload | Wire Overhead | Packet Rate | Goodput (MiB/s) | Goodput (Mbps) | CPU / Packet |"
    )
    .unwrap();
    writeln!(out, "|---|---:|---:|---:|---:|---:|---:|").unwrap();
    for r in &report.data_plane {
        writeln!(
            out,
            "| {} | {} B | +{} B | {:.1} kpps | {:.1} MiB/s | {:.1} Mbps | {:.0} ns |",
            r.engine,
            r.payload_bytes,
            r.wire_overhead_bytes,
            r.kpps,
            r.mib_per_sec,
            r.mbps,
            r.ns_per_pkt
        )
        .unwrap();
    }

    writeln!(
        out,
        "\n### 3. Live Socket (`UDP` & Tier-3 `TCP`) End-to-End RTT & Goodput (1,024 B Payload)\n"
    )
    .unwrap();
    writeln!(
        out,
        "| Transport | RTT p50 | RTT p95 | RTT p99 | Stream Rate | Goodput (MiB/s) | Goodput (Mbps) |"
    )
    .unwrap();
    writeln!(out, "|---|---:|---:|---:|---:|---:|---:|").unwrap();
    for r in &report.live_udp {
        writeln!(
            out,
            "| {} | {:.1} µs | {:.1} µs | {:.1} µs | {:.1} kpps | {:.1} MiB/s | {:.1} Mbps |",
            r.transport,
            r.rtt_p50_us,
            r.rtt_p95_us,
            r.rtt_p99_us,
            r.stream_kpps,
            r.stream_mib_s,
            r.stream_mbps
        )
        .unwrap();
    }

    writeln!(
        out,
        "\n### 4. `\"MST1\"` Multiplexed Reliable Stream Layer (`MeshStreamMux`: SACK + AIMD)\n"
    )
    .unwrap();
    writeln!(
        out,
        "| Profile | Streams | Stream Open | 64 B Echo p50 | p95 | p99 | Goodput (MiB/s) | Goodput (Mbps) |"
    )
    .unwrap();
    writeln!(out, "|---|---:|---:|---:|---:|---:|---:|---:|").unwrap();
    for r in &report.stream_mux {
        writeln!(
            out,
            "| {} | {} | {:.1} µs | {:.1} µs | {:.1} µs | {:.1} µs | {:.1} MiB/s | {:.1} Mbps |",
            r.profile,
            r.streams,
            r.open_us,
            r.rtt_p50_us,
            r.rtt_p95_us,
            r.rtt_p99_us,
            r.mib_per_sec,
            r.mbps
        )
        .unwrap();
    }

    writeln!(
        out,
        "\n### 5. Station `NormFS` Server (`PORT_NORMFS = 1`) vs. Native Local TCP `NormFS`\n"
    )
    .unwrap();
    writeln!(
        out,
        "| Transport | Ping RTT p50 | p95 | p99 | 128 B Teleop Writes | 64 KiB Frame Write | 64 KiB Frame Read |"
    )
    .unwrap();
    writeln!(out, "|---|---:|---:|---:|---:|---:|---:|").unwrap();
    for r in &report.normfs {
        writeln!(
            out,
            "| {} | {:.1} µs | {:.1} µs | {:.1} µs | {:.0} ops/s | {:.1} MiB/s | {:.1} MiB/s |",
            r.transport,
            r.ping_p50_us,
            r.ping_p95_us,
            r.ping_p99_us,
            r.small_write_ops_s,
            r.frame_write_mib_s,
            r.frame_read_mib_s
        )
        .unwrap();
    }

    out
}
