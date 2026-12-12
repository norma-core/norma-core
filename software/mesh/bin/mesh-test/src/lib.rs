use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail, ensure};
use mesh::chunk::MAX_MESSAGE_SIZE;
use mesh::service::{
    MeshEvent, MeshHandle, MeshService, MeshServiceConfig, PeerConfig, TransportKind,
};
use mesh::store::{DurableStore, SEQ_LEASE_BATCH};
use mesh::{
    CircuitId, DEFAULT_VERIFY_HORIZON, ENROLL_HELLO_SIZE, ENROLL_PUSH_SIZE, ENROLL_REPLY_SIZE,
    EncodedPath, Hub, InviteSecret, LinkEvent, MeshAddress, NodeId, PublicKey,
    RECORD_MAX_PLAINTEXT, RELAY_BIND_SIZE, RELAY_HELLO_SIZE, RelayRateLimits, RelayState,
    SigningSeed, UDP_CAP, enroll_probe_encode, enroll_push_encode, enroll_reply_decode,
    relay_bind_encode, relay_challenge_check, relay_forward_wrap, relay_hello_encode,
    relay_peers_decode,
};
use mesh_relay::{RelayConfig, RelayServer};
use tempfile::TempDir;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{mpsc, oneshot};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scenario {
    DurableStore,
    MultiChunk8k,
    RelayUpgrade,
    ThreeNodeRestart,
    SecurityRegressions,
    Tier3TcpFallback,
    DecentralizedDiscovery,
    SubprocessE2e,
}

impl Scenario {
    pub const ALL: &'static [Scenario] = &[
        Scenario::DurableStore,
        Scenario::MultiChunk8k,
        Scenario::RelayUpgrade,
        Scenario::ThreeNodeRestart,
        Scenario::SecurityRegressions,
        Scenario::Tier3TcpFallback,
        Scenario::DecentralizedDiscovery,
        Scenario::SubprocessE2e,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Scenario::DurableStore => "durable-store",
            Scenario::MultiChunk8k => "multi-chunk-8k",
            Scenario::RelayUpgrade => "relay-upgrade",
            Scenario::ThreeNodeRestart => "three-node-restart",
            Scenario::SecurityRegressions => "security-regressions",
            Scenario::Tier3TcpFallback => "tier3-tcp-fallback",
            Scenario::DecentralizedDiscovery => "decentralized-discovery",
            Scenario::SubprocessE2e => "subprocess-e2e",
        }
    }
}

pub async fn run_scenario(scenario: Scenario) -> Result<Duration> {
    let started = Instant::now();
    match scenario {
        Scenario::DurableStore => scenario_durable_store().await?,
        Scenario::MultiChunk8k => scenario_multi_chunk_8k().await?,
        Scenario::RelayUpgrade => scenario_relay_upgrade().await?,
        Scenario::ThreeNodeRestart => scenario_three_node_restart().await?,
        Scenario::SecurityRegressions => scenario_security_regressions().await?,
        Scenario::Tier3TcpFallback => scenario_tier3_tcp_fallback().await?,
        Scenario::DecentralizedDiscovery => scenario_decentralized_discovery().await?,
        Scenario::SubprocessE2e => scenario_subprocess_e2e().await?,
    }
    Ok(started.elapsed())
}

async fn wait_for_connected(
    handle: &MeshHandle,
    peer_id: NodeId,
    timeout: Duration,
) -> Result<TransportKind> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(st) = handle.peer_status(peer_id).await
            && st.connected
            && let Some(t) = st.transport
        {
            return Ok(t);
        }
        if Instant::now() >= deadline {
            bail!(
                "timed out waiting for {} -> {} connection",
                handle.local_node_id(),
                peer_id
            );
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

async fn wait_for_direct(
    handle: &MeshHandle,
    peer_id: NodeId,
    timeout: Duration,
) -> Result<SocketAddr> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(st) = handle.peer_status(peer_id).await
            && st.connected
            && let Some(TransportKind::Direct(addr)) = st.transport
        {
            return Ok(addr);
        }
        if Instant::now() >= deadline {
            bail!(
                "timed out waiting for {} -> {} direct UDP upgrade",
                handle.local_node_id(),
                peer_id
            );
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

async fn recv_message_from(
    events: &mut mpsc::Receiver<MeshEvent>,
    expected_peer: NodeId,
    timeout: Duration,
) -> Result<Vec<u8>> {
    let deadline = Instant::now() + timeout;
    loop {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            bail!("timed out waiting for MessageReceived from {expected_peer}");
        }
        let ev = tokio::time::timeout(rem, events.recv())
            .await
            .context("timeout waiting on event channel")?
            .ok_or_else(|| anyhow!("event channel closed unexpectedly"))?;
        if let MeshEvent::MessageReceived { peer_id, payload } = ev
            && peer_id == expected_peer
        {
            return Ok(payload);
        }
    }
}

async fn wait_for_closed(
    events: &mut mpsc::Receiver<MeshEvent>,
    expected_peer: NodeId,
    timeout: Duration,
) -> Result<u8> {
    let deadline = Instant::now() + timeout;
    loop {
        let rem = deadline.saturating_duration_since(Instant::now());
        if rem.is_zero() {
            bail!("timed out waiting for PeerClosed from {expected_peer}");
        }
        let ev = tokio::time::timeout(rem, events.recv())
            .await
            .context("timeout waiting on event channel")?
            .ok_or_else(|| anyhow!("event channel closed unexpectedly"))?;
        if let MeshEvent::PeerClosed { peer_id, reason } = ev
            && peer_id == expected_peer
        {
            return Ok(reason);
        }
    }
}

/// 1. Verifies atomic ML-DSA-65 seed persistence (`0600` on Unix) and monotonic
///    per-peer `seq` and `floor` durability across store re-opens.
async fn scenario_durable_store() -> Result<()> {
    let dir = TempDir::new()?;
    let peer = NodeId([0x42; 48]);

    let expected_id = {
        let store = DurableStore::open(dir.path())?;
        let (_seed, pk) = store.load_or_generate_identity()?;
        let raw_root = std::fs::read(store.seed_path())?;
        ensure!(
            raw_root.len() == 32 && _seed.as_bytes() != raw_root.as_slice(),
            "derived mesh ML-DSA-65 subkey must be domain-isolated from raw .crypto_seed"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(store.seed_path())?.permissions().mode() & 0o777;
            ensure!(
                mode == 0o600,
                ".crypto_seed mode was {mode:o}, expected 0600"
            );
        }
        ensure!(store.load_floor(&peer)? == 1);
        ensure!(store.reserve_next_seq(&peer)? == 1);
        ensure!(store.reserve_next_seq(&peer)? == 2);
        ensure!(
            store.seq_disk_writes() == 1,
            "expected single batched fsync for 2 reservations"
        );
        store.raise_floor(&peer, 5)?;
        store.raise_floor(&peer, 3)?; // must never decrease
        ensure!(store.load_floor(&peer)? == 5);
        store.flush_leases()?;
        pk.node_id()
    };

    // Reopen after graceful flush_leases() and verify exact continuity (3).
    {
        let store2 = DurableStore::open(dir.path())?;
        let (_seed2, pk2) = store2.load_or_generate_identity()?;
        ensure!(
            pk2.node_id() == expected_id,
            "identity changed across reopen"
        );
        ensure!(store2.reserve_next_seq(&peer)? == 3, "seq did not persist");
        ensure!(store2.load_floor(&peer)? == 5, "floor did not persist");
        // Drop `store2` WITHOUT calling `flush_leases()` to simulate sudden SIGKILL!
    }

    // Reopen after simulated SIGKILL: next seq must jump strictly past the 2+64=66 lease ceiling!
    let store3 = DurableStore::open(dir.path())?;
    let post_crash_seq = store3.reserve_next_seq(&peer)?;
    ensure!(
        post_crash_seq == 2 + SEQ_LEASE_BATCH + 1,
        "expected crash-safe jump to {}, got {post_crash_seq}",
        2 + SEQ_LEASE_BATCH + 1
    );
    Ok(())
}

/// 2. Connects two async `MeshService` nodes directly over UDP and exchanges
///    1 B, 1024 B (1 chunk), 1025 B (2 chunks), 4096 B (4 chunks), and 8192 B
///    (8-chunk R1 maximum) messages in both directions.
async fn scenario_multi_chunk_8k() -> Result<()> {
    let dir_a = TempDir::new()?;
    let dir_b = TempDir::new()?;
    let (_, pk_a) = DurableStore::open(dir_a.path())?.load_or_generate_identity()?;
    let (_, pk_b) = DurableStore::open(dir_b.path())?.load_or_generate_identity()?;

    // Start node B first so we know its ephemeral UDP port, then start node A pointing at B,
    // or bind a relay — even simpler: bind an ephemeral relay OR pre-bind B's port?
    // Actually only side A needs the peer's address, so bind a single ephemeral relay OR
    // start both pointing via a local relay? Wait: let's test pure direct static UDP here!
    // Whoever is side B starts first on `127.0.0.1:0`, then side A gets B's `local_addr()`!
    let (dir_init, pk_init, dir_resp, pk_resp) = if pk_a.node_id() < pk_b.node_id() {
        (dir_a, pk_a, dir_b, pk_b)
    } else {
        (dir_b, pk_b, dir_a, pk_a)
    };

    let mut cfg_resp = MeshServiceConfig::new(dir_resp.path(), "127.0.0.1:0".parse().unwrap());
    cfg_resp.peers.push(PeerConfig {
        public_key: pk_init,
        direct_addr: None,
        name: Some("initiator".into()),
    });
    let (h_resp, mut ev_resp, j_resp) = MeshService::start(cfg_resp).await?;

    let mut cfg_init = MeshServiceConfig::new(dir_init.path(), "127.0.0.1:0".parse().unwrap());
    cfg_init.peers.push(PeerConfig {
        public_key: pk_resp,
        direct_addr: Some(h_resp.local_addr()),
        name: Some("responder".into()),
    });
    let (h_init, mut ev_init, j_init) = MeshService::start(cfg_init).await?;

    let _ = wait_for_connected(&h_init, pk_resp.node_id(), Duration::from_secs(5)).await?;
    let _ = wait_for_connected(&h_resp, pk_init.node_id(), Duration::from_secs(5)).await?;

    for &size in &[1usize, 1024, 1025, 4096, MAX_MESSAGE_SIZE] {
        let mut msg_ab = vec![0u8; size];
        for (i, b) in msg_ab.iter_mut().enumerate() {
            *b = ((i * 131 + size) & 0xff) as u8;
        }
        h_init
            .send_message(pk_resp.node_id(), msg_ab.clone())
            .await?;
        let got_ab =
            recv_message_from(&mut ev_resp, pk_init.node_id(), Duration::from_secs(3)).await?;
        ensure!(
            got_ab == msg_ab,
            "A->B multi-chunk payload mismatch for size={size}"
        );

        let mut msg_ba = vec![0u8; size];
        for (i, b) in msg_ba.iter_mut().enumerate() {
            *b = ((i * 73 + 19 + size) & 0xff) as u8;
        }
        h_resp
            .send_message(pk_init.node_id(), msg_ba.clone())
            .await?;
        let got_ba =
            recv_message_from(&mut ev_init, pk_resp.node_id(), Duration::from_secs(3)).await?;
        ensure!(
            got_ba == msg_ba,
            "B->A multi-chunk payload mismatch for size={size}"
        );
    }

    h_init.shutdown().await;
    h_resp.shutdown().await;
    let _ = j_init.await;
    let _ = j_resp.await;
    Ok(())
}

/// 3. Zero-initial-address bootstrap through `RelayServer`, automatic direct-UDP
///    migration (`PATH_CHALLENGE` / `PATH_RESPONSE`), zero-relay-forward check for
///    8 KiB messages after upgrade, live rekey over direct route, and `CLOSE`.
async fn scenario_relay_upgrade() -> Result<()> {
    let relay = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        tcp_listen_addrs: Vec::new(),
        slots: 128,
        per_ip: 8,
        work_capacity: 128,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_addr = relay.local_addrs()[0];
    let relay_stats = relay.stats();
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let relay_task = tokio::spawn(async move {
        relay
            .run(async {
                let _ = stop_rx.await;
            })
            .await
    });

    let dir_1 = TempDir::new()?;
    let dir_2 = TempDir::new()?;
    let (_, pk_1) = DurableStore::open(dir_1.path())?.load_or_generate_identity()?;
    let (_, pk_2) = DurableStore::open(dir_2.path())?.load_or_generate_identity()?;

    let mut cfg_1 = MeshServiceConfig::new(dir_1.path(), "127.0.0.1:0".parse().unwrap());
    cfg_1.relays = vec![relay_addr];
    cfg_1.peers.push(PeerConfig {
        public_key: pk_2,
        direct_addr: None,
        name: Some("node-2".into()),
    });

    let mut cfg_2 = MeshServiceConfig::new(dir_2.path(), "127.0.0.1:0".parse().unwrap());
    cfg_2.relays = vec![relay_addr];
    cfg_2.peers.push(PeerConfig {
        public_key: pk_1,
        direct_addr: None,
        name: Some("node-1".into()),
    });

    let (h1, mut ev1, j1) = MeshService::start(cfg_1).await?;
    let (h2, mut ev2, j2) = MeshService::start(cfg_2).await?;

    // Both nodes must connect via relay AND automatically upgrade to direct UDP!
    let direct_on_1 = wait_for_direct(&h1, pk_2.node_id(), Duration::from_secs(8)).await?;
    let direct_on_2 = wait_for_direct(&h2, pk_1.node_id(), Duration::from_secs(8)).await?;
    ensure!(direct_on_1 == h2.local_addr());
    ensure!(direct_on_2 == h1.local_addr());

    tokio::time::sleep(Duration::from_millis(50)).await;
    let forwards_before = relay_stats.snapshot().forwards_sent;
    ensure!(
        forwards_before > 0,
        "handshake should have traversed relay initially"
    );

    // Exchange 8,192-byte messages directly off-relay!
    let big_msg: Vec<u8> = (0..MAX_MESSAGE_SIZE).map(|i| (i % 251) as u8).collect();
    h1.send_message(pk_2.node_id(), big_msg.clone()).await?;
    let got = recv_message_from(&mut ev2, pk_1.node_id(), Duration::from_secs(3)).await?;
    ensure!(got == big_msg);
    ensure!(
        relay_stats.snapshot().forwards_sent == forwards_before,
        "direct messages must not traverse relay after PATH_RESPONSE upgrade"
    );

    // Trigger live rekey from side A over the migrated direct route!
    if h1.local_node_id() < h2.local_node_id() {
        h1.rekey_peer(pk_2.node_id()).await?;
    } else {
        h2.rekey_peer(pk_1.node_id()).await?;
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    let _ = wait_for_direct(&h1, pk_2.node_id(), Duration::from_secs(5)).await?;
    let _ = wait_for_direct(&h2, pk_1.node_id(), Duration::from_secs(5)).await?;

    h2.send_message(pk_1.node_id(), b"post-rekey direct payload".to_vec())
        .await?;
    let post_rekey = recv_message_from(&mut ev1, pk_2.node_id(), Duration::from_secs(3)).await?;
    ensure!(post_rekey == b"post-rekey direct payload");

    // Explicit authenticated CLOSE with custom reason code.
    h1.close_peer(pk_2.node_id(), 77).await?;
    let reason = wait_for_closed(&mut ev2, pk_1.node_id(), Duration::from_secs(3)).await?;
    ensure!(reason == 77, "expected close reason 77, got {reason}");

    h1.shutdown().await;
    h2.shutdown().await;
    let _ = j1.await;
    let _ = j2.await;
    let _ = stop_tx.send(());
    let _ = relay_task.await??;
    Ok(())
}

/// 4. Three-node full triangle mesh (`alpha`, `beta`, `gamma`) with zero static
///    addresses, followed by shutting down the smallest-ID node (`side A` for both
///    peers!) and restarting it from its durable state directory to verify `seq`/`floor`
///    anti-rollback continuity across process restarts.
async fn scenario_three_node_restart() -> Result<()> {
    let relay = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        tcp_listen_addrs: Vec::new(),
        slots: 256,
        per_ip: 16,
        work_capacity: 256,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_addr = relay.local_addrs()[0];
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let relay_task = tokio::spawn(async move {
        relay
            .run(async {
                let _ = stop_rx.await;
            })
            .await
    });

    let mut dirs = vec![TempDir::new()?, TempDir::new()?, TempDir::new()?];
    let mut pks = Vec::with_capacity(3);
    for d in &dirs {
        let (_, pk) = DurableStore::open(d.path())?.load_or_generate_identity()?;
        pks.push(pk);
    }
    // Sort by NodeId so index 0 is guaranteed to be Side A (initiator) for both 1 and 2!
    let mut order = [0usize, 1, 2];
    order.sort_by_key(|&i| pks[i].node_id());
    let mut sorted_dirs = Vec::with_capacity(3);
    let mut sorted_pks = Vec::with_capacity(3);
    let mut opt_dirs: Vec<Option<TempDir>> = dirs.drain(..).map(Some).collect();
    for idx in order {
        sorted_dirs.push(opt_dirs[idx].take().unwrap());
        sorted_pks.push(pks[idx]);
    }

    let make_cfg = |i: usize, dirs: &[TempDir], pks: &[mesh::PublicKey]| {
        let mut cfg = MeshServiceConfig::new(dirs[i].path(), "127.0.0.1:0".parse().unwrap());
        cfg.relays = vec![relay_addr];
        for (j, &pk) in pks.iter().enumerate() {
            if i != j {
                cfg.peers.push(PeerConfig {
                    public_key: pk,
                    direct_addr: None,
                    name: Some(format!("node-{j}")),
                });
            }
        }
        cfg
    };

    let (h0, _ev0, j0) = MeshService::start(make_cfg(0, &sorted_dirs, &sorted_pks)).await?;
    let (h1, mut ev1, j1) = MeshService::start(make_cfg(1, &sorted_dirs, &sorted_pks)).await?;
    let (h2, mut ev2, j2) = MeshService::start(make_cfg(2, &sorted_dirs, &sorted_pks)).await?;

    // Wait for all 3 pairs to connect.
    let _ = wait_for_connected(&h0, sorted_pks[1].node_id(), Duration::from_secs(8)).await?;
    let _ = wait_for_connected(&h0, sorted_pks[2].node_id(), Duration::from_secs(8)).await?;
    let _ = wait_for_connected(&h1, sorted_pks[2].node_id(), Duration::from_secs(8)).await?;

    h0.send_message(sorted_pks[1].node_id(), b"before-restart-0-to-1".to_vec())
        .await?;
    h0.send_message(sorted_pks[2].node_id(), b"before-restart-0-to-2".to_vec())
        .await?;
    ensure!(
        recv_message_from(&mut ev1, sorted_pks[0].node_id(), Duration::from_secs(3)).await?
            == b"before-restart-0-to-1"
    );
    ensure!(
        recv_message_from(&mut ev2, sorted_pks[0].node_id(), Duration::from_secs(3)).await?
            == b"before-restart-0-to-2"
    );

    // Shut down node 0 (sends CLOSE to nodes 1 & 2) and restart it from `sorted_dirs[0]`.
    h0.shutdown().await;
    let _ = j0.await;
    let _ = wait_for_closed(&mut ev1, sorted_pks[0].node_id(), Duration::from_secs(3)).await?;
    let _ = wait_for_closed(&mut ev2, sorted_pks[0].node_id(), Duration::from_secs(3)).await?;

    let (h0_restarted, _ev0_r, j0_r) =
        MeshService::start(make_cfg(0, &sorted_dirs, &sorted_pks)).await?;
    let _ = wait_for_connected(
        &h0_restarted,
        sorted_pks[1].node_id(),
        Duration::from_secs(8),
    )
    .await?;
    let _ = wait_for_connected(
        &h0_restarted,
        sorted_pks[2].node_id(),
        Duration::from_secs(8),
    )
    .await?;
    let _ = wait_for_connected(&h1, sorted_pks[0].node_id(), Duration::from_secs(8)).await?;
    let _ = wait_for_connected(&h2, sorted_pks[0].node_id(), Duration::from_secs(8)).await?;

    h0_restarted
        .send_message(sorted_pks[1].node_id(), b"after-restart-0-to-1".to_vec())
        .await?;
    ensure!(
        recv_message_from(&mut ev1, sorted_pks[0].node_id(), Duration::from_secs(3)).await?
            == b"after-restart-0-to-1"
    );

    h0_restarted.shutdown().await;
    h1.shutdown().await;
    h2.shutdown().await;
    let _ = j0_r.await;
    let _ = j1.await;
    let _ = j2.await;
    let _ = stop_tx.send(());
    let _ = relay_task.await??;
    Ok(())
}

fn find_sibling_binary(name: &str) -> Option<PathBuf> {
    let exe_name = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    let current = std::env::current_exe().ok()?;
    let dir = current.parent()?;
    let direct = dir.join(&exe_name);
    if direct.is_file() {
        return Some(direct);
    }
    let parent_bin = dir.parent()?.join(&exe_name);
    if parent_bin.is_file() {
        return Some(parent_bin);
    }
    None
}

async fn pick_free_udp_port() -> io::Result<u16> {
    let s = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    Ok(s.local_addr()?.port())
}

use std::io;

/// 5. Spawns the real compiled `mesh-relay` and `mesh-node` OS binaries as
///    separate processes, runs `keygen`, bootstraps two `mesh-node run` processes
///    through the `mesh-relay` process with zero static addresses, verifies
///    direct UDP migration + bidirectional message delivery, and checks exit code 0.
async fn scenario_subprocess_e2e() -> Result<()> {
    let (Some(relay_bin), Some(node_bin)) = (
        find_sibling_binary("mesh-relay"),
        find_sibling_binary("mesh-node"),
    ) else {
        // If `cargo test -p mesh-test` was invoked without building sibling binaries first,
        // inspect workspace target profile directory; if still absent, fail informatively
        // when invoked from `mesh-test` CLI or skip only if running isolated unit test.
        bail!(
            "sibling binaries `mesh-relay` and `mesh-node` not found next to {}; build with `cargo build -p mesh-relay -p mesh-node -p mesh-test`",
            std::env::current_exe()
                .unwrap_or_else(|_| PathBuf::from("<exe>"))
                .display()
        );
    };

    let tmp = TempDir::new()?;
    let dir_a = tmp.path().join("node-a");
    let dir_b = tmp.path().join("node-b");
    let pub_a = tmp.path().join("a.pub");
    let pub_b = tmp.path().join("b.pub");

    run_keygen(&node_bin, &dir_a, &pub_a).await?;
    run_keygen(&node_bin, &dir_b, &pub_b).await?;

    let relay_port = pick_free_udp_port().await?;
    let relay_addr = format!("127.0.0.1:{relay_port}");

    let mut relay_child = Command::new(&relay_bin)
        .args([
            "--listen",
            &relay_addr,
            "--slots",
            "64",
            "--per-ip",
            "8",
            "--max-circuit-mbps",
            "100",
            "--max-total-mbps",
            "200",
            "--stats-interval-secs",
            "0",
        ])
        .env("RUST_LOG", "info")
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .with_context(|| format!("failed to spawn {}", relay_bin.display()))?;

    // Wait for `mesh-relay listening on` on stderr so there is no startup race.
    let stderr = relay_child.stderr.take().unwrap();
    let mut stderr_lines = BufReader::new(stderr).lines();
    tokio::time::timeout(Duration::from_secs(5), async {
        while let Ok(Some(line)) = stderr_lines.next_line().await {
            if line.contains("mesh-relay listening on") {
                break;
            }
        }
    })
    .await
    .context("timed out waiting for mesh-relay process startup")?;
    // Keep draining stderr in background so pipe never blocks.
    tokio::spawn(async move { while let Ok(Some(_)) = stderr_lines.next_line().await {} });

    let spawn_node = |state_dir: &Path, peer_pub: &Path, msg: &str| {
        Command::new(&node_bin)
            .args([
                "run",
                "--state-dir",
                state_dir.to_str().unwrap(),
                "--listen",
                "127.0.0.1:0",
                "--relay",
                &relay_addr,
                "--peer",
                peer_pub.to_str().unwrap(),
                "--send-message",
                msg,
                "--send-interval-ms",
                "150",
                "--exit-after-messages",
                "2",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .output()
    };

    let (out_a, out_b) = tokio::time::timeout(Duration::from_secs(15), async {
        tokio::join!(
            spawn_node(&dir_a, &pub_b, "hello-from-proc-a"),
            spawn_node(&dir_b, &pub_a, "hello-from-proc-b"),
        )
    })
    .await
    .context("timed out running mesh-node subprocesses")?;

    let out_a = out_a?;
    let out_b = out_b?;

    // Second subprocess pair: zero `.pub` files! Node C prints its bare `mesh://` URI
    // via `mesh-node address` (derived from `.crypto_seed`) and runs `--open-peers`,
    // while Node D dials `--connect <bare_uri>` dynamically over the open relay.
    let dir_c = tmp.path().join("node-c");
    let dir_d = tmp.path().join("node-d");
    let addr_out = Command::new(&node_bin)
        .args([
            "address",
            "--state-dir",
            dir_c.to_str().unwrap(),
            "--name",
            "station-proc",
        ])
        .output()
        .await?;
    ensure!(
        addr_out.status.success(),
        "mesh-node address failed: {}",
        String::from_utf8_lossy(&addr_out.stderr)
    );
    let bare_c_uri = String::from_utf8_lossy(&addr_out.stdout).trim().to_string();
    ensure!(
        bare_c_uri.starts_with("mesh://") && bare_c_uri.ends_with("#station-proc"),
        "unexpected `mesh-node address` URI: {bare_c_uri}"
    );

    let spawn_open_c = Command::new(&node_bin)
        .args([
            "run",
            "--state-dir",
            dir_c.to_str().unwrap(),
            "--listen",
            "127.0.0.1:0",
            "--relay",
            &relay_addr,
            "--open-peers",
            "--send-message",
            "hello-from-open-c",
            "--send-interval-ms",
            "150",
            "--exit-after-messages",
            "2",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();

    let spawn_dial_d = Command::new(&node_bin)
        .args([
            "run",
            "--state-dir",
            dir_d.to_str().unwrap(),
            "--listen",
            "127.0.0.1:0",
            "--relay",
            &relay_addr,
            "--connect",
            &bare_c_uri,
            "--send-message",
            "hello-from-dial-d",
            "--send-interval-ms",
            "150",
            "--exit-after-messages",
            "2",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();

    let (out_c, out_d) = tokio::time::timeout(Duration::from_secs(15), async {
        tokio::join!(spawn_open_c, spawn_dial_d)
    })
    .await
    .context("timed out running decentralized mesh-node subprocesses")?;
    let out_c = out_c?;
    let out_d = out_d?;
    let _ = relay_child.kill().await;

    let stdout_c = String::from_utf8_lossy(&out_c.stdout);
    let stdout_d = String::from_utf8_lossy(&out_d.stdout);
    ensure!(
        out_c.status.success()
            && stdout_c.contains("CONNECTED")
            && stdout_c.contains("hello-from-dial-d"),
        "mesh-node C failed:\nstdout: {stdout_c}\nstderr: {}",
        String::from_utf8_lossy(&out_c.stderr)
    );
    ensure!(
        out_d.status.success()
            && stdout_d.contains("CONNECTED")
            && stdout_d.contains("hello-from-open-c"),
        "mesh-node D failed:\nstdout: {stdout_d}\nstderr: {}",
        String::from_utf8_lossy(&out_d.stderr)
    );

    let stdout_a = String::from_utf8_lossy(&out_a.stdout);
    let stdout_b = String::from_utf8_lossy(&out_b.stdout);
    ensure!(
        out_a.status.success(),
        "mesh-node A failed: {}\nstderr: {}",
        stdout_a,
        String::from_utf8_lossy(&out_a.stderr)
    );
    ensure!(
        out_b.status.success(),
        "mesh-node B failed: {}\nstderr: {}",
        stdout_b,
        String::from_utf8_lossy(&out_b.stderr)
    );
    ensure!(
        stdout_a.contains("CONNECTED") && stdout_a.contains("hello-from-proc-b"),
        "unexpected node A output:\n{stdout_a}"
    );
    ensure!(
        stdout_b.contains("CONNECTED") && stdout_b.contains("hello-from-proc-a"),
        "unexpected node B output:\n{stdout_b}"
    );

    let saw_direct = HashSet::from([stdout_a.contains("Direct(") || stdout_b.contains("Direct(")]);
    ensure!(
        saw_direct.contains(&true),
        "expected at least one subprocess to upgrade to Direct UDP:\nA:\n{stdout_a}\nB:\n{stdout_b}"
    );

    // Other-4: Malformed `--connect` URI diagnostics must redact `?invite=<secret>` query parameters.
    let dir_redact = tmp.path().join("node-redact");
    let secret_marker = "SUPER_SECRET_INVITE_TOKEN_DO_NOT_LEAK";
    let bad_out = Command::new(&node_bin)
        .args([
            "run",
            "--state-dir",
            dir_redact.to_str().unwrap(),
            "--listen",
            "127.0.0.1:0",
            "--connect",
            &format!("mesh://invalid_short_id@999.999.999.999:9999?invite={secret_marker}"),
        ])
        .output()
        .await?;
    let combined_diag = format!(
        "{}\n{}",
        String::from_utf8_lossy(&bad_out.stdout),
        String::from_utf8_lossy(&bad_out.stderr)
    );
    ensure!(
        !bad_out.status.success()
            && !combined_diag.contains(secret_marker)
            && combined_diag.contains("?[REDACTED]"),
        "Other-4: CLI leaked invite token on parse error:\n{combined_diag}"
    );

    Ok(())
}

/// 5. Security regressions verifying F1 (`DEFAULT_VERIFY_HORIZON`), F2 (relay `node_id`
///    squatting resistance + candidate rotation + authenticated-circuit direct upgrade),
///    F4 (`CLOCK_BOOTTIME` suspend-aware session hard-deadline enforcement), and F6
///    (`SEQ_LEASE_BATCH = 64` amortized `fsync` writes).
async fn scenario_security_regressions() -> Result<()> {
    // --- F6: 64 reservations consume 1 fsync; 65th consumes 2nd fsync ---
    {
        let dir = TempDir::new()?;
        let store = DurableStore::open(dir.path())?;
        let peer = NodeId([0x7a; 48]);
        for expected in 1..=SEQ_LEASE_BATCH {
            ensure!(store.reserve_next_seq(&peer)? == expected);
        }
        ensure!(
            store.seq_disk_writes() == 1,
            "expected 1 disk write for {SEQ_LEASE_BATCH} reservations, got {}",
            store.seq_disk_writes()
        );
        ensure!(store.reserve_next_seq(&peer)? == SEQ_LEASE_BATCH + 1);
        ensure!(store.seq_disk_writes() == 2);
    }

    // --- F1 + F2 + F4: Live relay squatting attack + suspend clock expiry ---
    // Bind both IPv4 (`127.0.0.1`) and IPv6 (`[::1]`) on the relay so squatters on
    // `127.0.0.1` have a distinct client IP from honest peers on `[::1]` across both
    // Linux and macOS CI runners (where `127.0.0.2` is not assigned to `lo0` by default).
    let relay_cfg = RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap(), "[::1]:0".parse().unwrap()],
        tcp_listen_addrs: Vec::new(),
        slots: 64,
        per_ip: 16,
        work_capacity: 512,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    };
    let relay_srv = RelayServer::bind(relay_cfg).await?;
    let relay_v4 = relay_srv.local_addrs()[0];
    let relay_v6 = relay_srv.local_addrs()[1];
    let (relay_stop_tx, relay_stop_rx) = oneshot::channel::<()>();
    let relay_task = tokio::spawn(async move {
        relay_srv
            .run(async move {
                let _ = relay_stop_rx.await;
            })
            .await
    });

    let dir_a = TempDir::new()?;
    let dir_b = TempDir::new()?;
    let (_, pk_a) = DurableStore::open(dir_a.path())?.load_or_generate_identity()?;
    let (_, pk_b) = DurableStore::open(dir_b.path())?.load_or_generate_identity()?;

    // Ensure `init` is Side A (`node_id < resp.node_id`) and `resp` is Side B so the
    // squatter squats `resp`'s `node_id` in early relay slots 0 and 1 BEFORE `resp` starts!
    let (dir_init, pk_init, dir_resp, pk_resp) = if pk_a.node_id() < pk_b.node_id() {
        (dir_a, pk_a, dir_b, pk_b)
    } else {
        (dir_b, pk_b, dir_a, pk_a)
    };
    let id_init = pk_init.node_id();
    let id_resp = pk_resp.node_id();

    // Attacker squats `id_resp` into relay slots 0 and 1 from two IPv4 UDP sockets
    // (which blackhole all forwarded packets), and verifies the 3rd squat from
    // `127.0.0.1` is rejected by `mesh-relay` even with `per_ip = 16`!
    let squatter1 = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let squatter2 = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let squatter3 = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    ensure!(
        squat_node_id(&squatter1, relay_v4, &id_resp, 1).await?,
        "squatter 1 bind unexpectedly failed"
    );
    ensure!(
        squat_node_id(&squatter2, relay_v4, &id_resp, 2).await?,
        "squatter 2 bind unexpectedly failed"
    );
    ensure!(
        !squat_node_id(&squatter3, relay_v4, &id_resp, 3).await?,
        "3rd same-IP squat for same node_id should have been rejected by relay"
    );

    let mut cfg_resp = MeshServiceConfig::new(dir_resp.path(), "[::1]:0".parse().unwrap());
    ensure!(
        cfg_resp.verify_horizon == DEFAULT_VERIFY_HORIZON,
        "F1: expected DEFAULT_VERIFY_HORIZON"
    );
    cfg_resp.auto_connect = false; // disable auto-reconnect so we can test F4 suspend expiry cleanly
    cfg_resp.relays = vec![relay_v6];
    cfg_resp.tick_interval = Duration::from_millis(25);
    cfg_resp.discovery_fast_interval = Duration::from_millis(100);
    cfg_resp.peers.push(PeerConfig {
        public_key: pk_init,
        direct_addr: None,
        name: Some("init".into()),
    });

    let mut cfg_init = MeshServiceConfig::new(dir_init.path(), "[::1]:0".parse().unwrap());
    cfg_init.relays = vec![relay_v6];
    cfg_init.tick_interval = Duration::from_millis(25);
    cfg_init.discovery_fast_interval = Duration::from_millis(100);
    cfg_init.peers.push(PeerConfig {
        public_key: pk_resp,
        direct_addr: None,
        name: Some("resp".into()),
    });

    let (h_resp, mut ev_resp, j_resp) = MeshService::start(cfg_resp).await?;
    let (h_init, ev_init, j_init) = MeshService::start(cfg_init).await?;

    // Despite relay slots 0 & 1 being squatted by blackhole sockets for `id_resp`,
    // `h_init` must deprioritize the dead squatted circuits, connect to honest `h_resp`,
    // and upgrade to `h_resp`'s true direct UDP address (`127.0.0.2:*`)!
    let direct_peer = wait_for_direct(&h_init, id_resp, Duration::from_secs(12)).await?;
    ensure!(
        direct_peer == h_resp.local_addr(),
        "F2: expected direct upgrade to honest resp {}, got {direct_peer}",
        h_resp.local_addr()
    );

    h_init
        .send_message(id_resp, b"defeated-relay-squatter".to_vec())
        .await?;
    let got = recv_message_from(&mut ev_resp, id_init, Duration::from_secs(5)).await?;
    ensure!(got == b"defeated-relay-squatter");

    // --- F4: Simulate a 185-second OS suspend (> 180s MESH_SESSION_HARD_MS) on `h_resp` ---
    h_resp.clock().advance_by_ms(185_000);
    let post_suspend = h_resp
        .peer_status(id_init)
        .await
        .ok_or_else(|| anyhow!("missing peer status"))?;
    ensure!(
        !post_suspend.connected,
        "F4: session remained active after 185s simulated OS suspend!"
    );
    ensure!(
        h_resp
            .send_message(id_init, b"must-not-send-on-expired-key".to_vec())
            .await
            .is_err(),
        "F4: send_message succeeded on an expired post-suspend session!"
    );

    drop(squatter1);
    drop(squatter2);
    drop(squatter3);
    let _ = ev_init;
    h_init.shutdown().await;
    h_resp.shutdown().await;
    let _ = j_init.await;
    let _ = j_resp.await;
    let _ = relay_stop_tx.send(());
    let _ = relay_task.await??;

    // --- P1-5 & Other-5: Single-writer DurableStore lock + preserve external --seed-dir mode ---
    {
        let state_dir = TempDir::new()?;
        let ext_seed_dir = TempDir::new()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(ext_seed_dir.path(), std::fs::Permissions::from_mode(0o750))?;
        }
        std::fs::write(ext_seed_dir.path().join(".crypto_seed"), [0x42u8; 32])?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(
                ext_seed_dir.path().join(".crypto_seed"),
                std::fs::Permissions::from_mode(0o600),
            )?;
        }

        let store1 = DurableStore::open_with_seed_dir(state_dir.path(), ext_seed_dir.path())?;
        let _ = store1.load_or_generate_identity()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let ext_mode = std::fs::metadata(ext_seed_dir.path())?.permissions().mode() & 0o777;
            let own_mode = std::fs::metadata(state_dir.path())?.permissions().mode() & 0o777;
            ensure!(
                ext_mode == 0o750 && own_mode == 0o700,
                "Other-5: expected ext_seed_dir=0750 & state_dir=0700, got {:o} & {:o}",
                ext_mode,
                own_mode
            );
        }

        let second = DurableStore::open_with_seed_dir(state_dir.path(), ext_seed_dir.path());
        ensure!(
            matches!(second, Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock),
            "P1-5: second concurrent DurableStore writer on same state_dir must fail with WouldBlock"
        );
        // Non-mutating read-only inspection must still work while locked!
        let ro_pk = DurableStore::read_only_identity(state_dir.path(), Some(ext_seed_dir.path()))?
            .ok_or_else(|| anyhow!("expected read_only_identity to find identity"))?;
        ensure!(ro_pk.node_id() != NodeId::ZERO);

        drop(store1);
        let reopened = DurableStore::open_with_seed_dir(state_dir.path(), ext_seed_dir.path())?;
        drop(reopened);
    }

    // --- P1-1: Overlapping single-use invite enrollment race admits at most ONE peer ---
    {
        let inviter_dir = TempDir::new()?;
        let mut cfg_inv =
            MeshServiceConfig::new(inviter_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_inv.tick_interval = Duration::from_millis(20);
        let (h_inv, _ev_inv, j_inv) = MeshService::start(cfg_inv).await?;
        let inv_id = h_inv.local_node_id();
        let inv_pk = *h_inv.local_public_key();
        let inv_addr_sock = h_inv.local_addr();

        let single_inv = h_inv
            .create_invite(Duration::from_secs(60), true, false)
            .await?;
        let inv_secret = single_inv
            .invite
            .clone()
            .ok_or_else(|| anyhow!("missing invite secret"))?;

        let seed_r1 = SigningSeed::generate()?;
        let pk_r1 = seed_r1.public_key()?;
        let seed_r2 = SigningSeed::generate()?;
        let pk_r2 = seed_r2.public_key()?;
        let sock_r1 = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let sock_r2 = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;

        // Deterministically complete `"MRP\0"` Push/Reply for BOTH racers BEFORE either
        // finishes R1 so both hold live provisional slots referencing the same invite ID!
        ensure!(
            raw_enroll_push_over_udp(
                &sock_r1,
                inv_addr_sock,
                &inv_id,
                &pk_r1,
                Some(&inv_secret),
                0xa1
            )
            .await?,
            "P1-1: racer 1 initial MRP push failed"
        );
        ensure!(
            raw_enroll_push_over_udp(
                &sock_r2,
                inv_addr_sock,
                &inv_id,
                &pk_r2,
                Some(&inv_secret),
                0xa2
            )
            .await?,
            "P1-1: racer 2 overlapping MRP push should reach provisional state before burn"
        );

        // Drive racer 1 through 4-flight R1 -> succeeds and burns the single-use invite!
        let r1_ok = drive_raw_hub_handshake(&sock_r1, inv_addr_sock, &seed_r1, pk_r1, &inv_pk, 1)
            .await?
            .is_some();
        ensure!(r1_ok, "P1-1: racer 1 R1 handshake should succeed");

        // Now drive racer 2 (already enrolled provisionally!) through R1 -> must be rejected/closed!
        let _ = drive_raw_hub_handshake(&sock_r2, inv_addr_sock, &seed_r2, pk_r2, &inv_pk, 1).await;
        tokio::time::sleep(Duration::from_millis(80)).await;

        let st1 = h_inv.peer_status(pk_r1.node_id()).await;
        let st2 = h_inv.peer_status(pk_r2.node_id()).await;
        let saved = DurableStore::inspect_saved_peers(inviter_dir.path())?;
        ensure!(
            st1.as_ref().is_some_and(|s| s.connected)
                && st2.is_none()
                && saved
                    .iter()
                    .any(|p| p.public_key.node_id() == pk_r1.node_id())
                && !saved
                    .iter()
                    .any(|p| p.public_key.node_id() == pk_r2.node_id()),
            "P1-1: overlapping single-use invite admitted second peer! st1={st1:?}, st2={st2:?}, saved_len={}",
            saved.len()
        );

        h_inv.shutdown().await;
        let _ = j_inv.await;
    }

    // --- P1-2: Unauthenticated `"MRP\0"` Push spoofing a known peer's ID/key cannot hijack route ---
    {
        let mut dir_honest_a = TempDir::new()?;
        let mut dir_victim_b = TempDir::new()?;
        let store_a = DurableStore::open(dir_honest_a.path())?;
        let (_, mut pk_a) = store_a.load_or_generate_identity()?;
        drop(store_a);
        let store_b = DurableStore::open(dir_victim_b.path())?;
        let (_, mut pk_b) = store_b.load_or_generate_identity()?;
        drop(store_b);
        if pk_b.node_id().as_bytes() > pk_a.node_id().as_bytes() {
            std::mem::swap(&mut dir_honest_a, &mut dir_victim_b);
            std::mem::swap(&mut pk_a, &mut pk_b);
        }

        // Bind honest A's port ahead of time, then rebind MeshService to it after the spoof attempt.
        let reserved_a = std::net::UdpSocket::bind("127.0.0.1:0")?;
        let honest_addr_a = reserved_a.local_addr()?;

        let mut cfg_b = MeshServiceConfig::new(dir_victim_b.path(), "127.0.0.1:0".parse().unwrap());
        cfg_b.auto_connect = true;
        cfg_b.tick_interval = Duration::from_millis(20);
        cfg_b.peers = vec![PeerConfig {
            public_key: pk_a,
            direct_addr: Some(honest_addr_a),
            name: Some("honest-a".into()),
        }];
        let (h_b, mut ev_b, j_b) = MeshService::start(cfg_b).await?;

        // Attacker knows `pk_a` (public!) and completes `"MRP\0"` Push from `attacker_sock`!
        let attacker_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let _ = raw_enroll_push_over_udp(
            &attacker_sock,
            h_b.local_addr(),
            &pk_b.node_id(),
            &pk_a,
            None,
            0xb4,
        )
        .await?;

        // Start honest A on `honest_addr_a` and verify direct connection uses `honest_addr_a`,
        // while `attacker_sock` never hijacked B's route!
        drop(reserved_a);
        let mut cfg_a = MeshServiceConfig::new(dir_honest_a.path(), honest_addr_a);
        cfg_a.tick_interval = Duration::from_millis(20);
        cfg_a.peers = vec![PeerConfig {
            public_key: pk_b,
            direct_addr: Some(h_b.local_addr()),
            name: Some("victim-b".into()),
        }];
        let (h_a, _ev_a, j_a) = MeshService::start(cfg_a).await?;

        let b_direct = wait_for_direct(&h_b, pk_a.node_id(), Duration::from_secs(5)).await?;
        ensure!(
            b_direct == honest_addr_a,
            "P1-2: route hijacked to {b_direct} instead of honest {honest_addr_a}"
        );
        h_a.send_message(pk_b.node_id(), b"route-intact".to_vec())
            .await?;
        ensure!(
            recv_message_from(&mut ev_b, pk_a.node_id(), Duration::from_secs(3)).await?
                == b"route-intact"
        );

        h_a.shutdown().await;
        h_b.shutdown().await;
        let _ = j_a.await;
        let _ = j_b.await;
    }

    // --- P1-3: Peer-scoped EndpointHints relays never receive queries for unrelated peers ---
    {
        use std::sync::{Arc, Mutex};

        let queried_targets: Arc<Mutex<Vec<NodeId>>> = Arc::new(Mutex::new(Vec::new()));
        let queried_clone = Arc::clone(&queried_targets);
        let spy_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let spy_relay_addr = spy_sock.local_addr()?;
        let (spy_stop_tx, mut spy_stop_rx) = oneshot::channel::<()>();
        let spy_task = tokio::spawn(async move {
            let mut rstate = RelayState::new(64, 8, 512, 100, 1).unwrap();
            let mut buf = [0u8; UDP_CAP];
            let mut out = [0u8; UDP_CAP];
            let start = Instant::now();
            loop {
                tokio::select! {
                    _ = &mut spy_stop_rx => break,
                    res = spy_sock.recv_from(&mut buf) => {
                        let Ok((n, from)) = res else { break; };
                        // Record `peer_id` at offset 128..176 of every MRY BIND packet!
                        if n == RELAY_BIND_SIZE && &buf[..4] == b"MRY\0" && buf[4] == 3 {
                            let mut tid = [0u8; 48];
                            tid.copy_from_slice(&buf[128..176]);
                            queried_clone.lock().unwrap().push(NodeId(tid));
                        }
                        let now_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(1).max(1);
                        if let Ok(cpath) = EncodedPath::from_sockets(
                            &[0x77; 16],
                            1,
                            spy_relay_addr,
                            from,
                            &[],
                        )
                            && let Ok((len, dst_path)) =
                                rstate.receive(&buf[..n], &cpath, &mut out, now_ms)
                            && let Ok(dec) = dst_path.decode()
                        {
                            let _ = spy_sock.send_to(&out[..len], dec.remote).await;
                        }
                    }
                }
            }
        });

        let hub_dir = TempDir::new()?;
        let victim_dir = TempDir::new()?;
        let adv_dir = TempDir::new()?;

        let mut cfg_hub = MeshServiceConfig::new(hub_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_hub.open_peers = true;
        cfg_hub.tick_interval = Duration::from_millis(20);
        cfg_hub.discovery_fast_interval = Duration::from_millis(100);
        cfg_hub.discovery_keepalive_interval = Duration::from_millis(150);
        let (h_hub, _ev_hub, j_hub) = MeshService::start(cfg_hub).await?;
        let hub_direct_uri = MeshAddress::new(h_hub.local_node_id())
            .with_direct_addrs([h_hub.local_addr()])
            .to_uri();

        let mut cfg_victim =
            MeshServiceConfig::new(victim_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_victim.peer_addresses = vec![MeshAddress::parse(&hub_direct_uri)?];
        cfg_victim.tick_interval = Duration::from_millis(20);
        let (h_victim, _ev_victim, j_victim) = MeshService::start(cfg_victim).await?;
        let victim_id = h_victim.local_node_id();
        let _ =
            wait_for_connected(&h_victim, h_hub.local_node_id(), Duration::from_secs(5)).await?;

        // Peer X (`advertiser`) configures `spy_relay_addr` and connects to `hub`, sending
        // `EndpointHints` that advertise `spy_relay_addr` to `hub`.
        let mut cfg_adv = MeshServiceConfig::new(adv_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_adv.relays = vec![spy_relay_addr];
        cfg_adv.peer_addresses = vec![MeshAddress::parse(&hub_direct_uri)?];
        cfg_adv.tick_interval = Duration::from_millis(20);
        cfg_adv.discovery_fast_interval = Duration::from_millis(100);
        let (h_adv, _ev_adv, j_adv) = MeshService::start(cfg_adv).await?;
        let adv_id = h_adv.local_node_id();
        let _ = wait_for_connected(&h_adv, h_hub.local_node_id(), Duration::from_secs(5)).await?;

        // Let several discovery cycles run so `hub` queries `spy_relay_addr`.
        tokio::time::sleep(Duration::from_millis(450)).await;

        let hub_shared = h_hub.shareable_address(true).await?;
        ensure!(
            !hub_shared.relays.contains(&spy_relay_addr),
            "P1-3: peer-advertised relay leaked into global shareable_address!"
        );
        let seen_targets = queried_targets.lock().unwrap().clone();
        ensure!(
            seen_targets.contains(&adv_id),
            "P1-3: expected hub to query spy_relay for advertising peer {adv_id}"
        );
        ensure!(
            !seen_targets.contains(&victim_id),
            "P1-3: spy_relay received BIND query for unrelated victim peer {victim_id}!"
        );

        h_adv.shutdown().await;
        h_victim.shutdown().await;
        h_hub.shutdown().await;
        let _ = j_adv.await;
        let _ = j_victim.await;
        let _ = j_hub.await;
        let _ = spy_stop_tx.send(());
        let _ = spy_task.await;
    }

    // --- P1-4: Retired session keys retain zero routing authority during rekey grace period ---
    {
        // Generate two keypairs such that `raw_pk.node_id() < svc_pk.node_id()` so raw Hub is
        // Side A (able to initiate R1 rekeys directly!).
        let svc_dir = TempDir::new()?;
        let store_svc = DurableStore::open(svc_dir.path())?;
        let (_, svc_pk) = store_svc.load_or_generate_identity()?;
        drop(store_svc);

        let (raw_seed, raw_pk) = loop {
            let s = SigningSeed::generate()?;
            let pk = s.public_key()?;
            if pk.node_id().as_bytes() < svc_pk.node_id().as_bytes() {
                break (s, pk);
            }
        };

        let mut cfg_svc = MeshServiceConfig::new(svc_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_svc.auto_connect = false;
        cfg_svc.tick_interval = Duration::from_millis(20);
        cfg_svc.peers = vec![PeerConfig {
            public_key: raw_pk,
            direct_addr: None,
            name: Some("raw-side-a".into()),
        }];
        let (h_svc, _ev_svc, j_svc) = MeshService::start(cfg_svc).await?;
        let svc_addr = h_svc.local_addr();

        let raw_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let mut hub_a = drive_raw_hub_handshake(&raw_sock, svc_addr, &raw_seed, raw_pk, &svc_pk, 1)
            .await?
            .ok_or_else(|| anyhow!("P1-4: initial raw Hub R1 handshake failed"))?;
        let _ = wait_for_connected(&h_svc, raw_pk.node_id(), Duration::from_secs(3)).await?;

        // Bind a dummy UDP listener representing an attacker relay injected under Session #1.
        let retired_relay_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let retired_relay_addr = retired_relay_sock.local_addr()?;

        // Craft an `EndpointHints` control frame advertising `retired_relay_addr` and seal it
        // under Session #1 BEFORE rekeying (holding the ciphertext until after rekey!).
        let mut hints_frame = vec![0u8; 16 + 19];
        hints_frame[0] = 1; // CHANNEL_CTRL_VERSION
        hints_frame[1] = 2; // CHANNEL_ENDPOINT_HINTS
        hints_frame[2] = 0; // lan count
        hints_frame[3] = 1; // udp_relays count = 1
        hints_frame[4] = 0; // tcp_relays count
        hints_frame[5] = 0; // ping = false
        hints_frame[16] = 4; // IPv4
        hints_frame[17..19].copy_from_slice(&retired_relay_addr.port().to_be_bytes());
        if let std::net::IpAddr::V4(v4) = retired_relay_addr.ip() {
            hints_frame[19..23].copy_from_slice(&v4.octets());
        }
        let mut delayed_old_pkt = [0u8; UDP_CAP];
        let delayed_len = hub_a
            .send_raw_data(0, &hints_frame, &mut delayed_old_pkt, 50)
            .map_err(|e| anyhow!("seal old hints failed: {e}"))?;

        // Rekey to Session #2 (`seq = 2`), retiring Session #1 into `session.previous`!
        rekey_raw_hub(&mut hub_a, &raw_sock, svc_addr, 2, 200).await?;

        // Now deliver the delayed Session #1 `EndpointHints` packet during the grace window!
        raw_sock
            .send_to(&delayed_old_pkt[..delayed_len], svc_addr)
            .await?;

        let mut probe_rx = [0u8; UDP_CAP];
        let got_evil_query = tokio::time::timeout(
            Duration::from_millis(250),
            retired_relay_sock.recv_from(&mut probe_rx),
        )
        .await
        .is_ok();
        ensure!(
            !got_evil_query,
            "P1-4: retired previous session EndpointHints triggered relay query after rekey!"
        );

        h_svc.shutdown().await;
        let _ = j_svc.await;
    }

    // --- P1-6: Expired provisional peers release C & Rust capacity so new peers can enroll ---
    {
        let cap_dir = TempDir::new()?;
        let mut cfg_cap = MeshServiceConfig::new(cap_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_cap.open_peers = true;
        cfg_cap.max_peers = 2;
        cfg_cap.tick_interval = Duration::from_millis(20);
        let (h_cap, mut ev_cap, j_cap) = MeshService::start(cfg_cap).await?;
        let cap_id = h_cap.local_node_id();
        let cap_addr = h_cap.local_addr();

        // Fill 2/2 slots with interrupted provisional `"MRP\0"` enrollments (never send R1).
        for byte in [0xc1u8, 0xc2u8] {
            let stale_seed = SigningSeed::generate()?;
            let stale_pk = stale_seed.public_key()?;
            let stale_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
            ensure!(
                raw_enroll_push_over_udp(&stale_sock, cap_addr, &cap_id, &stale_pk, None, byte)
                    .await?,
                "P1-6: expected provisional enrollment {byte:#x} to allocate slot"
            );
        }
        // While < 15s, capacity 2/2 is full so a 3rd raw enrollment is refused.
        {
            let blocked_seed = SigningSeed::generate()?;
            let blocked_pk = blocked_seed.public_key()?;
            let blocked_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
            let admitted_early =
                raw_enroll_push_over_udp(&blocked_sock, cap_addr, &cap_id, &blocked_pk, None, 0xc3)
                    .await?;
            ensure!(
                !admitted_early,
                "P1-6: expected 3rd peer to be blocked before 15s provisional expiry"
            );
        }

        // Advance clock past 15s (`PROVISIONAL_PEER_TTL_MS`): both stale slots must be reclaimed!
        h_cap.clock().advance_by_ms(16_000);

        let honest_dir = TempDir::new()?;
        let mut cfg_honest =
            MeshServiceConfig::new(honest_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_honest.tick_interval = Duration::from_millis(20);
        cfg_honest.peer_addresses = vec![MeshAddress::new(cap_id).with_direct_addrs([cap_addr])];
        let (h_honest, _ev_honest, j_honest) = MeshService::start(cfg_honest).await?;
        let honest_id = h_honest.local_node_id();

        let _ = wait_for_connected(&h_honest, cap_id, Duration::from_secs(5)).await?;
        h_honest
            .send_message(cap_id, b"enrolled-after-provisional-reap".to_vec())
            .await?;
        ensure!(
            recv_message_from(&mut ev_cap, honest_id, Duration::from_secs(3)).await?
                == b"enrolled-after-provisional-reap"
        );

        h_honest.shutdown().await;
        h_cap.shutdown().await;
        let _ = j_honest.await;
        let _ = j_cap.await;
    }

    // --- Review #1 + #11c: Live spoofed PROBE + forged-M1 flood cannot starve responder rekey,
    //     and misconfigured low `verify_horizon = 1` is clamped to `MIN_VERIFY_HORIZON` ---
    {
        let mut dir_a = TempDir::new()?;
        let mut dir_b = TempDir::new()?;
        let sa = DurableStore::open(dir_a.path())?;
        let (_, mut pk_a) = sa.load_or_generate_identity()?;
        drop(sa);
        let sb = DurableStore::open(dir_b.path())?;
        let (_, mut pk_b) = sb.load_or_generate_identity()?;
        drop(sb);
        // Ensure `a` is Side A (initiator) and `b` is Side B (responder under spoofed flood!).
        if pk_a.node_id().as_bytes() > pk_b.node_id().as_bytes() {
            std::mem::swap(&mut dir_a, &mut dir_b);
            std::mem::swap(&mut pk_a, &mut pk_b);
        }

        let mut cfg_b = MeshServiceConfig::new(dir_b.path(), "127.0.0.1:0".parse().unwrap());
        cfg_b.verify_horizon = 1; // #11c: must be clamped >= MIN_VERIFY_HORIZON, never self-DoS!
        cfg_b.tick_interval = Duration::from_millis(15);
        cfg_b.peers = vec![PeerConfig {
            public_key: pk_a,
            direct_addr: None,
            name: Some("init-a".into()),
        }];
        let (h_b, mut ev_b, j_b) = MeshService::start(cfg_b).await?;
        let addr_b = h_b.local_addr();

        let mut cfg_a = MeshServiceConfig::new(dir_a.path(), "127.0.0.1:0".parse().unwrap());
        cfg_a.verify_horizon = 1;
        cfg_a.tick_interval = Duration::from_millis(15);
        cfg_a.peers = vec![PeerConfig {
            public_key: pk_b,
            direct_addr: Some(addr_b),
            name: Some("resp-b".into()),
        }];
        let (h_a, _ev_a, j_a) = MeshService::start(cfg_a).await?;

        let _ = wait_for_connected(&h_a, pk_b.node_id(), Duration::from_secs(5)).await?;
        let floor_before = h_b
            .peer_status(pk_a.node_id())
            .await
            .ok_or_else(|| anyhow!("missing status"))?
            .floor;

        // Launch a background spoofed MR1 PROBE + forged-cookie M1 flood (~2,000 pps!) at `h_b`!
        let flood_stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flood_stop_bg = std::sync::Arc::clone(&flood_stop);
        let flood_task = tokio::spawn(async move {
            let fsock = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
            let mut spoof_probe = [0u8; 160];
            spoof_probe[..5].copy_from_slice(&[b'M', b'R', b'1', 0, 1]);
            spoof_probe[8..40].fill(0x5a);
            spoof_probe[40..88].fill(0xa5);

            // Syntactically valid M1 fragment 0/5 (`total=4749`, `len=1024`) with forged cookie tag!
            let mut forged_m1 = [0u8; 148 + 1024];
            forged_m1[..8].copy_from_slice(&[b'M', b'R', b'1', 0, 3, 1, 0, 5]);
            forged_m1[8..10].copy_from_slice(&4749u16.to_be_bytes());
            forged_m1[10..12].copy_from_slice(&1024u16.to_be_bytes());
            forged_m1[12..44].fill(0x33);
            forged_m1[44..92].fill(0x44);

            while !flood_stop_bg.load(std::sync::atomic::Ordering::Relaxed) {
                for _ in 0..20 {
                    let _ = fsock.send_to(&spoof_probe, addr_b).await;
                    let _ = fsock.send_to(&forged_m1, addr_b).await;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        });

        // Let the flood saturate `h_b` for 60ms, then cross the 120s soft-rekey threshold!
        tokio::time::sleep(Duration::from_millis(60)).await;
        h_a.clock().advance_by_ms(125_000);
        h_b.clock().advance_by_ms(125_000);

        // Wait for live rekey to complete RIGHT THROUGH the continuous spoofed flood!
        let rekey_deadline = Instant::now() + Duration::from_secs(4);
        loop {
            let cur_floor = h_b
                .peer_status(pk_a.node_id())
                .await
                .map(|s| s.floor)
                .unwrap_or(0);
            if cur_floor > floor_before {
                break;
            }
            if Instant::now() >= rekey_deadline {
                flood_stop.store(true, std::sync::atomic::Ordering::Relaxed);
                bail!(
                    "Review #1: responder rekey starved under spoofed PROBE/M1 flood (floor stuck at {cur_floor})"
                );
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }

        // Advance past the 180s hard deadline of the original session: because rekey succeeded,
        // the session MUST remain live and carry messages!
        h_a.clock().advance_by_ms(65_000);
        h_b.clock().advance_by_ms(65_000);
        flood_stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = flood_task.await;

        for seq_i in 0..8u8 {
            let msg = vec![b'A' + seq_i; 32];
            h_a.send_message(pk_b.node_id(), msg.clone()).await?;
            ensure!(
                recv_message_from(&mut ev_b, pk_a.node_id(), Duration::from_secs(3)).await? == msg
            );
        }

        h_a.shutdown().await;
        h_b.shutdown().await;
        let _ = j_a.await;
        let _ = j_b.await;
    }

    // --- Review #2: Tier-3 TCP relay enforces per-IP / per-prefix connection cap ---
    {
        use tokio::io::AsyncReadExt;

        let tcp_relay = RelayServer::bind(RelayConfig {
            listen_addrs: Vec::new(),
            tcp_listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
            per_ip: 2,
            stats_interval: Duration::ZERO,
            ..RelayConfig::default()
        })
        .await?;
        let tcp_addr = tcp_relay.tcp_local_addrs()[0];
        let stats = tcp_relay.stats();
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let srv_task = tokio::spawn(async move {
            tcp_relay
                .run(async move {
                    let _ = stop_rx.await;
                })
                .await
        });

        let c1 = tokio::net::TcpStream::connect(tcp_addr).await?;
        let c2 = tokio::net::TcpStream::connect(tcp_addr).await?;
        tokio::time::sleep(Duration::from_millis(40)).await;

        // 3rd concurrent TCP connection from the same IP (`per_ip = 2`) must be dropped immediately!
        let mut c3 = tokio::net::TcpStream::connect(tcp_addr).await?;
        let mut probe_byte = [0u8; 1];
        let c3_res =
            tokio::time::timeout(Duration::from_millis(500), c3.read(&mut probe_byte)).await?;
        ensure!(
            matches!(c3_res, Ok(0) | Err(_)) && stats.snapshot().rejected >= 1,
            "Review #2: expected 3rd TCP connection from same IP to be dropped (res={c3_res:?}, rejected={})",
            stats.snapshot().rejected
        );

        // Dropping `c1` frees 1 per-IP slot so a fresh connection stays open.
        drop(c1);
        tokio::time::sleep(Duration::from_millis(40)).await;
        let _c4 = tokio::net::TcpStream::connect(tcp_addr).await?;
        tokio::time::sleep(Duration::from_millis(40)).await;
        ensure!(
            stats.snapshot().active_tcp_conns == 2,
            "Review #2: expected 2 active TCP conns after slot release, got {}",
            stats.snapshot().active_tcp_conns
        );
        drop(c2);

        let _ = stop_tx.send(());
        let _ = srv_task.await??;
    }

    // --- Review #8: `.crypto_seed` refuses symlinks (`O_NOFOLLOW`) ---
    #[cfg(unix)]
    {
        let sym_state = TempDir::new()?;
        let target_file = sym_state.path().join("target_seed");
        std::fs::write(&target_file, [0x77u8; 32])?;
        std::os::unix::fs::symlink(&target_file, sym_state.path().join(".crypto_seed"))?;
        let store = DurableStore::open(sym_state.path())?;
        ensure!(
            store.load_or_generate_identity().is_err(),
            "Review #8: DurableStore unexpectedly followed a symlinked .crypto_seed!"
        );
    }

    // --- Review #5′: Rapid 8-address EndpointHints rotation caps TCP connector spawns & churn ---
    {
        let svc_dir = TempDir::new()?;
        let svc_pk = {
            let svc_store = DurableStore::open(svc_dir.path())?;
            let (_svc_seed, svc_pk) = svc_store.load_or_generate_identity()?;
            svc_pk
        };

        let (raw_seed, raw_pk) = loop {
            let s = SigningSeed::generate()?;
            let pk = s.public_key()?;
            if pk.node_id().as_bytes() < svc_pk.node_id().as_bytes() {
                break (s, pk);
            }
        };

        let mut cfg_svc = MeshServiceConfig::new(svc_dir.path(), "127.0.0.1:0".parse().unwrap());
        cfg_svc.auto_connect = false;
        cfg_svc.tick_interval = Duration::from_millis(20);
        cfg_svc.peers = vec![PeerConfig {
            public_key: raw_pk,
            direct_addr: None,
            name: Some("churn-peer".into()),
        }];
        let (h_svc, _ev_svc, j_svc) = MeshService::start(cfg_svc).await?;
        let svc_addr = h_svc.local_addr();

        let raw_sock = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
        let mut hub_a = drive_raw_hub_handshake(&raw_sock, svc_addr, &raw_seed, raw_pk, &svc_pk, 1)
            .await?
            .ok_or_else(|| anyhow!("Review #5′: initial raw Hub R1 handshake failed"))?;
        let _ = wait_for_connected(&h_svc, raw_pk.node_id(), Duration::from_secs(3)).await?;

        // Bind 10 dummy TCP listeners: L0..L7 go in Frame #1 (8 wire hints, only L6 & L7 survive
        // the `MAX_PEER_EXTRA_TCP_RELAYS = 2` ring cap), and L8..L9 go in Frames #2..#20 (burst churn).
        let mut listeners = Vec::with_capacity(10);
        let mut addrs = Vec::with_capacity(10);
        for _ in 0..10 {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
            addrs.push(l.local_addr()?);
            listeners.push(l);
        }

        let encode_tcp_hints = |slice: &[SocketAddr]| -> Vec<u8> {
            let mut frame = vec![0u8; 16 + slice.len() * 19];
            frame[0] = 1; // CHANNEL_CTRL_VERSION
            frame[1] = 2; // CHANNEL_ENDPOINT_HINTS
            frame[2] = 0; // lan count
            frame[3] = 0; // udp_relays count
            frame[4] = u8::try_from(slice.len()).unwrap();
            frame[5] = 1; // ping = true
            for (k, a) in slice.iter().enumerate() {
                let off = 16 + k * 19;
                frame[off] = 4;
                frame[off + 1..off + 3].copy_from_slice(&a.port().to_be_bytes());
                if let std::net::IpAddr::V4(v4) = a.ip() {
                    frame[off + 3..off + 7].copy_from_slice(&v4.octets());
                }
            }
            frame
        };

        // Frame #1: 8 TCP relay hints `[L0..L7]`.
        let frame1 = encode_tcp_hints(&addrs[0..8]);
        let mut pkt = [0u8; UDP_CAP];
        let n1 = hub_a
            .send_raw_data(0, &frame1, &mut pkt, 60)
            .map_err(|e| anyhow!("seal frame1 failed: {e}"))?;
        raw_sock.send_to(&pkt[..n1], svc_addr).await?;

        // Frames #2..#20: rapid burst attempting to rotate in `L8`, `L9`, and `L0..L5`.
        let rotate_slice = [
            addrs[2], addrs[3], addrs[4], addrs[5], addrs[0], addrs[1], addrs[8], addrs[9],
        ];
        for step in 0..19u64 {
            let frame_n = encode_tcp_hints(&rotate_slice);
            let nn = hub_a
                .send_raw_data(0, &frame_n, &mut pkt, 61 + step)
                .map_err(|e| anyhow!("seal churn frame failed: {e}"))?;
            raw_sock.send_to(&pkt[..nn], svc_addr).await?;
        }

        tokio::time::sleep(Duration::from_millis(200)).await;

        for (idx, listener) in listeners.iter().enumerate() {
            let accepted = tokio::time::timeout(Duration::from_millis(20), listener.accept())
                .await
                .is_ok();
            if idx == 6 || idx == 7 {
                ensure!(
                    accepted,
                    "Review #5′: expected surviving capped TCP hint L{idx} to connect"
                );
            } else {
                ensure!(
                    !accepted,
                    "Review #5′: evicted or cooldown-throttled TCP hint L{idx} unexpectedly spawned an outbound TCP connection!"
                );
            }
        }

        h_svc.shutdown().await;
        let _ = j_svc.await;
    }

    Ok(())
}

async fn raw_enroll_push_over_udp(
    sock: &tokio::net::UdpSocket,
    target_addr: SocketAddr,
    target_id: &NodeId,
    sender_pk: &PublicKey,
    invite: Option<&InviteSecret>,
    nonce_byte: u8,
) -> Result<bool> {
    let sender_id = sender_pk.node_id();
    let nonce = [nonce_byte; 16];
    let mut probe = [0u8; ENROLL_HELLO_SIZE];
    enroll_probe_encode(&nonce, &sender_id, target_id, &mut probe);
    sock.send_to(&probe, target_addr).await?;

    let mut cookie = [0u8; UDP_CAP];
    let (clen, _) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut cookie))
        .await
        .context("raw_enroll cookie timeout")??;
    if clen != ENROLL_HELLO_SIZE {
        return Ok(false);
    }

    let mut push0 = [0u8; ENROLL_PUSH_SIZE];
    let mut push1 = [0u8; ENROLL_PUSH_SIZE];
    enroll_push_encode(
        0,
        &cookie[..clen],
        &sender_id,
        target_id,
        &nonce,
        sender_pk,
        invite,
        &mut push0,
    )
    .map_err(|e| anyhow!("push0 encode: {e}"))?;
    enroll_push_encode(
        1,
        &cookie[..clen],
        &sender_id,
        target_id,
        &nonce,
        sender_pk,
        invite,
        &mut push1,
    )
    .map_err(|e| anyhow!("push1 encode: {e}"))?;
    sock.send_to(&push0, target_addr).await?;
    sock.send_to(&push1, target_addr).await?;

    let mut got = [false, false];
    let mut rbuf = [0u8; UDP_CAP];
    let deadline = Instant::now() + Duration::from_millis(250);
    while !(got[0] && got[1]) && Instant::now() < deadline {
        match tokio::time::timeout(Duration::from_millis(120), sock.recv_from(&mut rbuf)).await {
            Ok(Ok((rlen, _))) if rlen == ENROLL_REPLY_SIZE => {
                if let Ok((part, _)) =
                    enroll_reply_decode(&rbuf[..rlen], &nonce, target_id, &sender_id)
                {
                    got[usize::from(part)] = true;
                }
            }
            Ok(Ok(_)) => continue,
            _ => break,
        }
    }
    Ok(got[0] && got[1])
}

async fn drive_raw_hub_handshake(
    sock: &tokio::net::UdpSocket,
    peer_addr: SocketAddr,
    local_seed: &SigningSeed,
    local_pk: PublicKey,
    peer_pk: &PublicKey,
    seq: u64,
) -> Result<Option<Hub>> {
    let mut hub = Hub::new(local_pk, 16, 2, 128, 5, DEFAULT_VERIFY_HORIZON, 1)
        .map_err(|e| anyhow!("Hub::new: {e}"))?;
    let _ = hub
        .add_peer(local_seed, peer_pk, 1)
        .map_err(|e| anyhow!("add_peer: {e}"))?;
    let path = EncodedPath::from_sockets(&[0x55; 16], 1, sock.local_addr()?, peer_addr, &[])
        .map_err(|e| anyhow!("EncodedPath: {e}"))?;
    if hub.link_is_a(0).unwrap_or(false) {
        hub.connect(0, seq, &path, 1)
            .map_err(|e| anyhow!("connect: {e}"))?;
    }

    let mut tx = [0u8; UDP_CAP];
    let mut rx = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut rep = [0u8; 160];
    let started = Instant::now();
    while started.elapsed() < Duration::from_millis(800) {
        let now_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(1) + 1;
        while let Ok(Some((n, _))) = hub.poll_to(0, &mut tx, now_ms) {
            sock.send_to(&tx[..n], peer_addr).await?;
        }
        if let Ok(Ok((n, _))) =
            tokio::time::timeout(Duration::from_millis(40), sock.recv_from(&mut rx)).await
            && let Ok(out) = hub.receive(&rx[..n], &path, &mut pt, &mut rep, now_ms)
        {
            if out.reply_len > 0 {
                sock.send_to(&rep[..out.reply_len], peer_addr).await?;
            }
            if matches!(out.event, LinkEvent::Closed(_)) {
                return Ok(None);
            }
        }
        while let Ok(Some((n, _))) = hub.poll_to(0, &mut tx, now_ms) {
            sock.send_to(&tx[..n], peer_addr).await?;
        }
        if hub.link_is_connected(0).unwrap_or(false) {
            return Ok(Some(hub));
        }
    }
    Ok(None)
}

async fn rekey_raw_hub(
    hub: &mut Hub,
    sock: &tokio::net::UdpSocket,
    peer_addr: SocketAddr,
    seq: u64,
    base_ms: u64,
) -> Result<()> {
    let path = EncodedPath::from_sockets(&[0x55; 16], 1, sock.local_addr()?, peer_addr, &[])
        .map_err(|e| anyhow!("EncodedPath: {e}"))?;
    hub.connect(0, seq, &path, base_ms)
        .map_err(|e| anyhow!("rekey connect: {e}"))?;

    let mut tx = [0u8; UDP_CAP];
    let mut rx = [0u8; UDP_CAP];
    let mut pt = [0u8; RECORD_MAX_PLAINTEXT];
    let mut rep = [0u8; 160];
    let started = Instant::now();
    let mut saw_rekey_connected = false;
    while started.elapsed() < Duration::from_secs(2) {
        let now_ms = base_ms + u64::try_from(started.elapsed().as_millis()).unwrap_or(1) + 1;
        while let Ok(Some((n, _))) = hub.poll_to(0, &mut tx, now_ms) {
            sock.send_to(&tx[..n], peer_addr).await?;
        }
        if let Ok(Ok((n, _))) =
            tokio::time::timeout(Duration::from_millis(40), sock.recv_from(&mut rx)).await
            && let Ok(out) = hub.receive(&rx[..n], &path, &mut pt, &mut rep, now_ms)
        {
            if out.reply_len > 0 {
                sock.send_to(&rep[..out.reply_len], peer_addr).await?;
            }
            if matches!(out.event, LinkEvent::Connected) {
                saw_rekey_connected = true;
            }
        }
        while let Ok(Some((n, _))) = hub.poll_to(0, &mut tx, now_ms) {
            sock.send_to(&tx[..n], peer_addr).await?;
        }
        if saw_rekey_connected {
            return Ok(());
        }
    }
    bail!("timed out waiting for raw Hub rekey seq={seq}")
}

async fn squat_node_id(
    sock: &tokio::net::UdpSocket,
    relay_addr: SocketAddr,
    target_id: &NodeId,
    seed_byte: u8,
) -> Result<bool> {
    let nonce = [seed_byte; 16];
    let mut hello = [0u8; RELAY_HELLO_SIZE];
    relay_hello_encode(target_id, &nonce, &mut hello);
    sock.send_to(&hello, relay_addr).await?;

    let mut rx = [0u8; UDP_CAP];
    let (clen, _) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut rx))
        .await
        .context("squatter challenge timeout")??;
    relay_challenge_check(&rx[..clen], target_id, &nonce)
        .map_err(|e| anyhow!("challenge check failed: {e}"))?;

    let mut bind = [0u8; RELAY_BIND_SIZE];
    relay_bind_encode(&rx[..clen], target_id, &nonce, &NodeId::ZERO, &mut bind)
        .map_err(|e| anyhow!("bind encode failed: {e}"))?;
    sock.send_to(&bind, relay_addr).await?;

    match tokio::time::timeout(Duration::from_millis(150), sock.recv_from(&mut rx)).await {
        Ok(Ok((plen, _))) => Ok(relay_peers_decode(&rx[..plen], &nonce).is_ok()),
        _ => Ok(false),
    }
}

/// 6. Tier-2 / Tier-3 UDP-blocked firewall fallback & asymmetric `TCP <-> Relay <-> UDP`
///    bridge:
///    - `RelayServer` binds both Tier-2 UDP and Tier-3 TCP listeners.
///    - Node A sits behind a simulated UDP-blocking firewall (`relays` points to a dead
///      blackhole UDP socket, `tcp_relays` points to the relay's Tier-3 TCP port, and
///      `auto_upgrade_direct = false` to model 100% blocked direct UDP).
///    - Node B (e.g. a Station on LTE) connects over Tier-2 UDP (`relays = [relay_udp]`).
///    - Verifies Node A connects via `TransportKind::RelayedTcp`, Node B connects via
///      `TransportKind::Relayed`, both exchange bidirectional 8 KiB (8-chunk) post-quantum
///      encrypted messages across the asymmetric `TCP <-> Relay <-> UDP` bridge, and
///      Node A cleanly sends `CLOSE(reason=42)` over TCP to Node B over UDP.
async fn scenario_tier3_tcp_fallback() -> Result<()> {
    let blackhole_udp = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let dead_udp_addr = blackhole_udp.local_addr()?;

    let relay_srv = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        tcp_listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        slots: 64,
        per_ip: 16,
        work_capacity: 512,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_udp_addr = relay_srv.local_addrs()[0];
    let relay_tcp_addr = relay_srv.tcp_local_addrs()[0];
    let relay_stats = relay_srv.stats();

    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let relay_task = tokio::spawn(async move {
        relay_srv
            .run(async move {
                let _ = stop_rx.await;
            })
            .await
    });

    let dir_a = TempDir::new()?;
    let dir_b = TempDir::new()?;
    let (_, pk_a) = DurableStore::open(dir_a.path())?.load_or_generate_identity()?;
    let (_, pk_b) = DurableStore::open(dir_b.path())?.load_or_generate_identity()?;
    let id_a = pk_a.node_id();
    let id_b = pk_b.node_id();

    // Node A: all IPv4 UDP blocked (binds IPv6-only `[::1]:0` UDP socket so even
    // in-band IPv4 `EndpointHints` from Node B cannot send UDP to `relay_udp_addr`),
    // forcing Node A to connect and stay on Tier-3 `RelayedTcp`!
    let mut cfg_a = MeshServiceConfig::new(dir_a.path(), "[::1]:0".parse().unwrap());
    cfg_a.relays = vec![dead_udp_addr];
    cfg_a.tcp_relays = vec![relay_tcp_addr];
    cfg_a.auto_upgrade_direct = false;
    cfg_a.tick_interval = Duration::from_millis(25);
    cfg_a.discovery_fast_interval = Duration::from_millis(100);
    cfg_a.peers.push(PeerConfig {
        public_key: pk_b,
        direct_addr: None,
        name: Some("station-udp".into()),
    });

    // Node B: LTE/NAT peer using Tier-2 UDP relay (`auto_upgrade_direct = false` since A's UDP is blocked).
    let mut cfg_b = MeshServiceConfig::new(dir_b.path(), "127.0.0.1:0".parse().unwrap());
    cfg_b.relays = vec![relay_udp_addr];
    cfg_b.auto_upgrade_direct = false;
    cfg_b.tick_interval = Duration::from_millis(25);
    cfg_b.discovery_fast_interval = Duration::from_millis(100);
    cfg_b.peers.push(PeerConfig {
        public_key: pk_a,
        direct_addr: None,
        name: Some("client-tcp".into()),
    });

    let (h_a, mut ev_a, j_a) = MeshService::start(cfg_a).await?;
    let (h_b, mut ev_b, j_b) = MeshService::start(cfg_b).await?;

    let transport_a = wait_for_connected(&h_a, id_b, Duration::from_secs(8)).await?;
    let transport_b = wait_for_connected(&h_b, id_a, Duration::from_secs(8)).await?;

    ensure!(
        matches!(transport_a, TransportKind::RelayedTcp { relay, .. } if relay == relay_tcp_addr),
        "expected Node A to connect via Tier-3 RelayedTcp({relay_tcp_addr}), got {transport_a:?}"
    );
    ensure!(
        matches!(transport_b, TransportKind::Relayed { relay, .. } if relay == relay_udp_addr),
        "expected Node B to connect via Tier-2 Relayed({relay_udp_addr}), got {transport_b:?}"
    );
    ensure!(
        relay_stats.snapshot().active_tcp_conns >= 1,
        "expected active_tcp_conns >= 1 on RelayServer"
    );

    // Exchange full 8 KiB (8-chunk) messages in both directions across TCP <-> Relay <-> UDP!
    let msg_ab: Vec<u8> = (0..MAX_MESSAGE_SIZE)
        .map(|i| ((i * 7 + 3) & 0xff) as u8)
        .collect();
    let msg_ba: Vec<u8> = (0..MAX_MESSAGE_SIZE)
        .map(|i| ((i * 13 + 9) & 0xff) as u8)
        .collect();

    h_a.send_message(id_b, msg_ab.clone()).await?;
    let rx_b = recv_message_from(&mut ev_b, id_a, Duration::from_secs(5)).await?;
    ensure!(rx_b == msg_ab, "8 KiB TCP->UDP payload mismatch");

    h_b.send_message(id_a, msg_ba.clone()).await?;
    let rx_a = recv_message_from(&mut ev_a, id_b, Duration::from_secs(5)).await?;
    ensure!(rx_a == msg_ba, "8 KiB UDP->TCP payload mismatch");

    // Node A sends authenticated CLOSE(42) over TCP -> Relay -> UDP Node B.
    h_a.close_peer(id_b, 42).await?;
    let reason = wait_for_closed(&mut ev_b, id_a, Duration::from_secs(5)).await?;
    ensure!(reason == 42, "expected CLOSE reason 42, got {reason}");

    drop(blackhole_udp);
    h_a.shutdown().await;
    h_b.shutdown().await;
    let _ = j_a.await;
    let _ = j_b.await;
    let _ = stop_tx.send(());
    let _ = relay_task.await??;
    Ok(())
}

async fn run_keygen(node_bin: &Path, state_dir: &Path, out_pub: &Path) -> Result<()> {
    let out = Command::new(node_bin)
        .args([
            "keygen",
            "--state-dir",
            state_dir.to_str().unwrap(),
            "--out-pub",
            out_pub.to_str().unwrap(),
        ])
        .output()
        .await
        .with_context(|| format!("failed to run keygen via {}", node_bin.display()))?;
    ensure!(
        out.status.success(),
        "mesh-node keygen failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    ensure!(
        out_pub.is_file(),
        "keygen did not create {}",
        out_pub.display()
    );
    Ok(())
}

async fn wait_for_relayed_on(
    handle: &MeshHandle,
    peer_id: NodeId,
    expected_relay: SocketAddr,
    timeout: Duration,
) -> Result<()> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(st) = handle.peer_status(peer_id).await
            && st.connected
            && matches!(st.transport, Some(TransportKind::Relayed { relay, .. }) if relay == expected_relay)
        {
            return Ok(());
        }
        if Instant::now() >= deadline {
            let cur = handle.peer_status(peer_id).await.and_then(|s| s.transport);
            bail!(
                "timed out waiting for {} -> {} to use relay {expected_relay} (current={cur:?})",
                handle.local_node_id(),
                peer_id
            );
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

/// Spawns a local UDP proxy forwarding between multiple clients and a single `target`
/// (`RelayServer` or peer UDP socket), optionally injecting `one_way_delay` or dropping
/// all packets when `drop_flag` is set.
async fn spawn_udp_proxy(
    target: SocketAddr,
    one_way_delay: Duration,
    drop_flag: std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> Result<(SocketAddr, oneshot::Sender<()>, tokio::task::JoinHandle<()>)> {
    use std::collections::HashMap;
    use std::sync::Arc;
    use std::sync::atomic::Ordering;

    let front = Arc::new(tokio::net::UdpSocket::bind("127.0.0.1:0").await?);
    let proxy_addr = front.local_addr()?;
    let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

    let handle = tokio::spawn(async move {
        let mut back_by_client: HashMap<SocketAddr, Arc<tokio::net::UdpSocket>> = HashMap::new();
        let mut buf = [0u8; UDP_CAP + 64];
        loop {
            tokio::select! {
                _ = &mut stop_rx => break,
                res = front.recv_from(&mut buf) => {
                    let Ok((n, client_addr)) = res else { break; };
                    if drop_flag.load(Ordering::Relaxed) {
                        continue;
                    }
                    let pkt = buf[..n].to_vec();
                    let back = if let Some(existing) = back_by_client.get(&client_addr) {
                        Arc::clone(existing)
                    } else {
                        let Ok(sock) = tokio::net::UdpSocket::bind("127.0.0.1:0").await else {
                            continue;
                        };
                        let sock = Arc::new(sock);
                        let back_rx = Arc::clone(&sock);
                        let front_tx = Arc::clone(&front);
                        let drop_rx = Arc::clone(&drop_flag);
                        tokio::spawn(async move {
                            let mut rbuf = [0u8; UDP_CAP + 64];
                            while let Ok((rn, from)) = back_rx.recv_from(&mut rbuf).await {
                                if from != target || drop_rx.load(Ordering::Relaxed) {
                                    continue;
                                }
                                let rpkt = rbuf[..rn].to_vec();
                                let front_send = Arc::clone(&front_tx);
                                if one_way_delay.is_zero() {
                                    let _ = front_send.send_to(&rpkt, client_addr).await;
                                } else {
                                    tokio::spawn(async move {
                                        tokio::time::sleep(one_way_delay).await;
                                        let _ = front_send.send_to(&rpkt, client_addr).await;
                                    });
                                }
                            }
                        });
                        back_by_client.insert(client_addr, Arc::clone(&sock));
                        sock
                    };

                    if one_way_delay.is_zero() {
                        let _ = back.send_to(&pkt, target).await;
                    } else {
                        tokio::spawn(async move {
                            tokio::time::sleep(one_way_delay).await;
                            let _ = back.send_to(&pkt, target).await;
                        });
                    }
                }
            }
        }
    });

    Ok((proxy_addr, stop_tx, handle))
}

async fn bind_raw_relay_circuit(
    sock: &tokio::net::UdpSocket,
    relay_addr: SocketAddr,
    local_id: &NodeId,
    nonce_byte: u8,
) -> Result<CircuitId> {
    let nonce = [nonce_byte; 16];
    let mut hello = [0u8; RELAY_HELLO_SIZE];
    relay_hello_encode(local_id, &nonce, &mut hello);
    sock.send_to(&hello, relay_addr).await?;

    let mut rx = [0u8; UDP_CAP];
    let (clen, _) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut rx))
        .await
        .context("raw relay challenge timeout")??;
    relay_challenge_check(&rx[..clen], local_id, &nonce)
        .map_err(|e| anyhow!("challenge check failed: {e}"))?;

    let mut bind = [0u8; RELAY_BIND_SIZE];
    relay_bind_encode(&rx[..clen], local_id, &nonce, &NodeId::ZERO, &mut bind)
        .map_err(|e| anyhow!("bind encode failed: {e}"))?;
    sock.send_to(&bind, relay_addr).await?;

    let (plen, _) = tokio::time::timeout(Duration::from_secs(2), sock.recv_from(&mut rx))
        .await
        .context("raw relay peers timeout")??;
    let peers =
        relay_peers_decode(&rx[..plen], &nonce).map_err(|e| anyhow!("peers decode failed: {e}"))?;
    Ok(peers.self_circuit)
}

/// 7. Dynamic decentralized `"MRP\0"` public-key exchange, `.crypto_seed` isolated
///    subkey derivation, shareable `mesh://` addresses (optional relay list & single-use
///    invites), open-relay `FORWARD` rate-limit enforcement, RTT-based best-relay
///    migration, and dead-direct-path seamless fallback back to relay.
async fn scenario_decentralized_discovery() -> Result<()> {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    // --- Part A: External `.crypto_seed` sharing & domain-isolated subkey derivation ---
    let ext_seed_dir = TempDir::new()?;
    let station_dir = TempDir::new()?;
    let raw_root_seed = [0xa5u8; 32];
    let ext_seed_path = ext_seed_dir.path().join(".crypto_seed");
    std::fs::write(&ext_seed_path, raw_root_seed)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&ext_seed_path, std::fs::Permissions::from_mode(0o600))?;
    }

    let station_id = {
        let store = DurableStore::open_with_seed_dir(station_dir.path(), ext_seed_dir.path())?;
        let (derived_seed, pk) = store.load_or_generate_identity()?;
        ensure!(
            std::fs::read(&ext_seed_path)?.as_slice() == raw_root_seed,
            "DurableStore must preserve existing Station .crypto_seed untouched"
        );
        let expected_subkey = SigningSeed::derive_from_root(&raw_root_seed);
        ensure!(
            derived_seed.as_bytes() == expected_subkey.as_bytes()
                && derived_seed.as_bytes() != &raw_root_seed,
            "mesh signing subkey must match HKDF(\"mesh.signing.mldsa65.v1\") and differ from root seed"
        );
        pk.node_id()
    };

    // --- Part B: Zero-peer presence broadcast, out-of-list relay in `mesh://` invite,
    //             dynamic 1,952 B ML-DSA-65 key exchange, and single-use invite burn ---
    let relay_public = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        rate_limits: RelayRateLimits::from_mbps_and_pps(50, 5_000, 100, 10_000),
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_public_addr = relay_public.local_addrs()[0];
    let (pub_stop_tx, pub_stop_rx) = oneshot::channel::<()>();
    let pub_relay_task = tokio::spawn(async move {
        relay_public
            .run(async move {
                let _ = pub_stop_rx.await;
            })
            .await
    });

    let relay_private = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        rate_limits: RelayRateLimits::from_mbps_and_pps(50, 5_000, 100, 10_000),
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_private_addr = relay_private.local_addrs()[0];
    let (priv_stop_tx, priv_stop_rx) = oneshot::channel::<()>();
    let priv_relay_task = tokio::spawn(async move {
        relay_private
            .run(async move {
                let _ = priv_stop_rx.await;
            })
            .await
    });

    // Station knows ONLY `relay_private_addr` (an out-of-list relay!) and starts with 0 peers.
    let mut cfg_station =
        MeshServiceConfig::new(station_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_station.root_seed_dir = Some(ext_seed_dir.path().to_path_buf());
    cfg_station.node_name = Some("station-alpha".into());
    cfg_station.relays = vec![relay_private_addr];
    cfg_station.tick_interval = Duration::from_millis(25);
    cfg_station.discovery_fast_interval = Duration::from_millis(120);
    let (h_station, mut ev_station, j_station) = MeshService::start(cfg_station).await?;
    ensure!(h_station.local_node_id() == station_id);

    // Optional relay list: `shareable_address(false)` omits relays cleanly.
    let bare_station_addr = h_station.shareable_address(false).await?;
    ensure!(
        bare_station_addr.relays.is_empty()
            && !bare_station_addr.to_uri().contains('@')
            && bare_station_addr.to_uri().ends_with("#station-alpha"),
        "expected bare mesh:// URI without relays, got {}",
        bare_station_addr.to_uri()
    );

    // Single-use invite embedding Station's out-of-list `relay_private_addr`.
    let invite_addr = h_station
        .create_invite(Duration::from_secs(60), true, true)
        .await?;
    let invite_uri = invite_addr.to_uri();
    let parsed_invite = MeshAddress::parse(&invite_uri)?;
    ensure!(
        parsed_invite.node_id == station_id
            && parsed_invite.relays == vec![relay_private_addr]
            && parsed_invite.invite.is_some(),
        "parsed invite URI lost fields: {invite_uri}"
    );

    // Cockpit starts with ZERO `.pub` files and knows only `relay_public_addr` initially.
    let cockpit_dir = TempDir::new()?;
    let mut cfg_cockpit =
        MeshServiceConfig::new(cockpit_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_cockpit.relays = vec![relay_public_addr];
    cfg_cockpit.tick_interval = Duration::from_millis(25);
    cfg_cockpit.discovery_fast_interval = Duration::from_millis(120);
    let (h_cockpit, mut ev_cockpit, j_cockpit) = MeshService::start(cfg_cockpit).await?;
    let cockpit_id = h_cockpit.local_node_id();

    let dialed_id = h_cockpit.connect_address(parsed_invite.clone()).await?;
    ensure!(dialed_id == station_id);

    let _ = wait_for_direct(&h_cockpit, station_id, Duration::from_secs(8)).await?;
    let _ = wait_for_direct(&h_station, cockpit_id, Duration::from_secs(8)).await?;

    let big_payload: Vec<u8> = (0..MAX_MESSAGE_SIZE)
        .map(|i| ((i * 37 + 11) & 0xff) as u8)
        .collect();
    h_cockpit
        .send_message(station_id, big_payload.clone())
        .await?;
    let got_on_station =
        recv_message_from(&mut ev_station, cockpit_id, Duration::from_secs(4)).await?;
    ensure!(got_on_station == big_payload);

    h_station
        .send_message(cockpit_id, b"enrolled-without-pub-files".to_vec())
        .await?;
    let got_on_cockpit =
        recv_message_from(&mut ev_cockpit, station_id, Duration::from_secs(4)).await?;
    ensure!(got_on_cockpit == b"enrolled-without-pub-files");

    // Both stores must have durably persisted each other's verified 1,952 B public key!
    let saved_on_station = DurableStore::inspect_saved_peers(station_dir.path())?;
    let saved_on_cockpit = DurableStore::inspect_saved_peers(cockpit_dir.path())?;
    ensure!(
        saved_on_station
            .iter()
            .any(|p| p.public_key.node_id() == cockpit_id),
        "Station did not persist Cockpit's dynamically enrolled public key"
    );
    ensure!(
        saved_on_cockpit
            .iter()
            .any(|p| p.public_key.node_id() == station_id && p.relays.contains(&relay_private_addr)),
        "Cockpit did not persist Station's public key and out-of-list relay hint"
    );

    // Single-use invite must now be BURNED: a 3rd node reusing `parsed_invite` is rejected!
    let intruder_dir = TempDir::new()?;
    let mut cfg_intruder =
        MeshServiceConfig::new(intruder_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_intruder.relays = vec![relay_private_addr];
    cfg_intruder.peer_addresses = vec![parsed_invite];
    cfg_intruder.tick_interval = Duration::from_millis(25);
    cfg_intruder.discovery_fast_interval = Duration::from_millis(100);
    let (h_intruder, _ev_intruder, j_intruder) = MeshService::start(cfg_intruder).await?;
    let intruder_id = h_intruder.local_node_id();
    ensure!(
        wait_for_connected(&h_intruder, station_id, Duration::from_millis(900))
            .await
            .is_err(),
        "burned single-use invite unexpectedly allowed a second peer to enroll!"
    );
    ensure!(
        h_station.peer_status(intruder_id).await.is_none(),
        "Station unexpectedly installed intruder from burned invite"
    );

    h_intruder.shutdown().await;
    h_cockpit.shutdown().await;
    h_station.shutdown().await;
    let _ = j_intruder.await;
    let _ = j_cockpit.await;
    let _ = j_station.await;
    let _ = pub_stop_tx.send(());
    let _ = priv_stop_tx.send(());
    let _ = pub_relay_task.await??;
    let _ = priv_relay_task.await??;

    // --- Part C: `--open-peers` bare `mesh://<id>` discovery on known relays,
    //             RTT-based relay migration (slow relay -> fast relay), and
    //             dead-direct-path seamless fallback back to relay ---
    let relay_fast = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_fast_addr = relay_fast.local_addrs()[0];
    let (fast_stop_tx, fast_stop_rx) = oneshot::channel::<()>();
    let fast_relay_task = tokio::spawn(async move {
        relay_fast
            .run(async move {
                let _ = fast_stop_rx.await;
            })
            .await
    });

    let relay_slow_real = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let relay_slow_real_addr = relay_slow_real.local_addrs()[0];
    let (slow_stop_tx, slow_stop_rx) = oneshot::channel::<()>();
    let slow_relay_task = tokio::spawn(async move {
        relay_slow_real
            .run(async move {
                let _ = slow_stop_rx.await;
            })
            .await
    });

    // Add 35 ms one-way latency (~70 ms RTT) to `relay_slow` so `relay_fast` (~1 ms RTT)
    // decisively beats the 15 ms & 25% hysteresis threshold!
    let (relay_slow_addr, slow_proxy_stop, slow_proxy_task) = spawn_udp_proxy(
        relay_slow_real_addr,
        Duration::from_millis(35),
        Arc::new(AtomicBool::new(false)),
    )
    .await?;

    let open_dir = TempDir::new()?;
    let mut cfg_open = MeshServiceConfig::new(open_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_open.open_peers = true;
    cfg_open.auto_upgrade_direct = false;
    cfg_open.node_name = Some("open-hub".into());
    cfg_open.relays = vec![relay_slow_addr, relay_fast_addr];
    cfg_open.tick_interval = Duration::from_millis(25);
    cfg_open.discovery_fast_interval = Duration::from_millis(120);
    cfg_open.discovery_keepalive_interval = Duration::from_millis(400);
    let (h_open, mut ev_open, j_open) = MeshService::start(cfg_open).await?;
    let open_id = h_open.local_node_id();

    // Bare shareable `mesh://<id>#open-hub` with NO relays embedded!
    let bare_open_uri = h_open.shareable_address(false).await?.to_uri();
    ensure!(!bare_open_uri.contains('@') && !bare_open_uri.contains("relay="));

    // Traveler initially knows ONLY `relay_slow_addr` (~70 ms RTT) and dials by bare ID;
    // upon connecting, OpenHub's encrypted in-band `EndpointHints` teaches Traveler about
    // out-of-list `relay_fast_addr` (~1 ms RTT), and Traveler automatically measures RTT
    // and migrates its live R1 session from `relay_slow_addr` to `relay_fast_addr`!
    let traveler_dir = TempDir::new()?;
    let mut cfg_traveler =
        MeshServiceConfig::new(traveler_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_traveler.auto_upgrade_direct = false;
    cfg_traveler.relays = vec![relay_slow_addr];
    cfg_traveler.peer_addresses = vec![MeshAddress::parse(&bare_open_uri)?];
    cfg_traveler.tick_interval = Duration::from_millis(25);
    cfg_traveler.discovery_fast_interval = Duration::from_millis(120);
    cfg_traveler.discovery_keepalive_interval = Duration::from_millis(400);
    let (h_traveler, _ev_traveler, j_traveler) = MeshService::start(cfg_traveler).await?;
    let traveler_id = h_traveler.local_node_id();

    wait_for_relayed_on(
        &h_traveler,
        open_id,
        relay_fast_addr,
        Duration::from_secs(8),
    )
    .await?;

    h_traveler
        .send_message(open_id, b"migrated-to-fastest-relay".to_vec())
        .await?;
    ensure!(
        recv_message_from(&mut ev_open, traveler_id, Duration::from_secs(3)).await?
            == b"migrated-to-fastest-relay"
    );

    // Dead-direct-path seamless fallback back to `relay_fast_addr`:
    let drop_direct = Arc::new(AtomicBool::new(false));
    let (direct_proxy_addr, direct_proxy_stop, direct_proxy_task) = spawn_udp_proxy(
        h_open.local_addr(),
        Duration::ZERO,
        Arc::clone(&drop_direct),
    )
    .await?;

    let roamer_dir = TempDir::new()?;
    let mut cfg_roamer = MeshServiceConfig::new(roamer_dir.path(), "127.0.0.1:0".parse().unwrap());
    cfg_roamer.auto_upgrade_direct = false;
    cfg_roamer.peer_addresses =
        vec![MeshAddress::new(open_id).with_direct_addrs([direct_proxy_addr])];
    cfg_roamer.tick_interval = Duration::from_millis(25);
    cfg_roamer.discovery_fast_interval = Duration::from_millis(120);
    cfg_roamer.discovery_keepalive_interval = Duration::from_millis(250);
    cfg_roamer.direct_keepalive_interval = Duration::from_millis(150);
    cfg_roamer.direct_dead_timeout = Duration::from_millis(450);
    let (h_roamer, _ev_roamer, j_roamer) = MeshService::start(cfg_roamer).await?;
    let roamer_id = h_roamer.local_node_id();

    let roamer_direct = wait_for_direct(&h_roamer, open_id, Duration::from_secs(6)).await?;
    ensure!(roamer_direct == direct_proxy_addr);
    // Give Roamer one keepalive cycle so `relay_fast_addr` circuit is warm before cutting direct UDP.
    tokio::time::sleep(Duration::from_millis(350)).await;

    // Cut the direct UDP path! Roamer must seamlessly fall back to `relay_fast_addr`.
    drop_direct.store(true, Ordering::Relaxed);
    wait_for_relayed_on(&h_roamer, open_id, relay_fast_addr, Duration::from_secs(6)).await?;

    h_roamer
        .send_message(open_id, b"survived-direct-blackout".to_vec())
        .await?;
    ensure!(
        recv_message_from(&mut ev_open, roamer_id, Duration::from_secs(3)).await?
            == b"survived-direct-blackout"
    );

    h_roamer.shutdown().await;
    h_traveler.shutdown().await;
    h_open.shutdown().await;
    let _ = j_roamer.await;
    let _ = j_traveler.await;
    let _ = j_open.await;
    let _ = direct_proxy_stop.send(());
    let _ = slow_proxy_stop.send(());
    let _ = fast_stop_tx.send(());
    let _ = slow_stop_tx.send(());
    let _ = direct_proxy_task.await;
    let _ = slow_proxy_task.await;
    let _ = fast_relay_task.await??;
    let _ = slow_relay_task.await??;

    // --- Part D: Open-relay `FORWARD` sub-1000 pps (`10 pps`) token-bucket enforcement ---
    let limited_relay = RelayServer::bind(RelayConfig {
        listen_addrs: vec!["127.0.0.1:0".parse().unwrap()],
        rate_limits: RelayRateLimits::from_mbps_and_pps(0, 10, 0, 0),
        stats_interval: Duration::ZERO,
        ..RelayConfig::default()
    })
    .await?;
    let limited_addr = limited_relay.local_addrs()[0];
    let limited_stats = limited_relay.stats();
    let (lim_stop_tx, lim_stop_rx) = oneshot::channel::<()>();
    let lim_task = tokio::spawn(async move {
        limited_relay
            .run(async move {
                let _ = lim_stop_rx.await;
            })
            .await
    });

    let sock_a = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let sock_b = tokio::net::UdpSocket::bind("127.0.0.1:0").await?;
    let raw_id_a = NodeId([0x31; 48]);
    let raw_id_b = NodeId([0x32; 48]);
    let _cid_a = bind_raw_relay_circuit(&sock_a, limited_addr, &raw_id_a, 0x11).await?;
    let cid_b = bind_raw_relay_circuit(&sock_b, limited_addr, &raw_id_b, 0x22).await?;

    let mut inner_probe = [0u8; ENROLL_HELLO_SIZE];
    enroll_probe_encode(&[0x55; 16], &raw_id_a, &raw_id_b, &mut inner_probe);
    let mut fwd_pkt = [0u8; UDP_CAP];
    let fwd_len = relay_forward_wrap(&cid_b, &inner_probe, &mut fwd_pkt)?;

    // Send 24 packets in a tight burst against a 10 pps (8-packet initial burst) bucket!
    for _ in 0..24 {
        sock_a.send_to(&fwd_pkt[..fwd_len], limited_addr).await?;
    }
    tokio::time::sleep(Duration::from_millis(80)).await;
    let snap = limited_stats.snapshot();
    ensure!(
        snap.forwards_sent >= 1 && snap.forwards_sent <= 10 && snap.rejected >= 14,
        "expected open-relay token bucket to throttle burst (forwards_sent={}, rejected={})",
        snap.forwards_sent,
        snap.rejected
    );

    let _ = lim_stop_tx.send(());
    let _ = lim_task.await??;
    Ok(())
}
