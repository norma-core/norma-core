use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail, ensure};
use mesh::NodeId;
use mesh::chunk::MAX_MESSAGE_SIZE;
use mesh::service::{
    MeshEvent, MeshHandle, MeshService, MeshServiceConfig, PeerConfig, TransportKind,
};
use mesh::store::DurableStore;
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
    SubprocessE2e,
}

impl Scenario {
    pub const ALL: &'static [Scenario] = &[
        Scenario::DurableStore,
        Scenario::MultiChunk8k,
        Scenario::RelayUpgrade,
        Scenario::ThreeNodeRestart,
        Scenario::SubprocessE2e,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Scenario::DurableStore => "durable-store",
            Scenario::MultiChunk8k => "multi-chunk-8k",
            Scenario::RelayUpgrade => "relay-upgrade",
            Scenario::ThreeNodeRestart => "three-node-restart",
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
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(store.seed_path())?.permissions().mode() & 0o777;
            ensure!(
                mode == 0o600,
                "identity.seed mode was {mode:o}, expected 0600"
            );
        }
        ensure!(store.load_floor(&peer)? == 1);
        ensure!(store.reserve_next_seq(&peer)? == 1);
        ensure!(store.reserve_next_seq(&peer)? == 2);
        store.raise_floor(&peer, 5)?;
        store.raise_floor(&peer, 3)?; // must never decrease
        ensure!(store.load_floor(&peer)? == 5);
        pk.node_id()
    };

    // Reopen from disk and verify continuity.
    let store2 = DurableStore::open(dir.path())?;
    let (_seed2, pk2) = store2.load_or_generate_identity()?;
    ensure!(
        pk2.node_id() == expected_id,
        "identity changed across reopen"
    );
    ensure!(store2.reserve_next_seq(&peer)? == 3, "seq did not persist");
    ensure!(store2.load_floor(&peer)? == 5, "floor did not persist");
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
        slots: 128,
        per_ip: 8,
        work_capacity: 128,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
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
        slots: 256,
        per_ip: 16,
        work_capacity: 256,
        work_interval_ms: 1,
        stats_interval: Duration::ZERO,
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
    let _ = relay_child.kill().await;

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
