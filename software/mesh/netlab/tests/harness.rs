#![cfg(target_os = "linux")]

use std::time::{Duration, Instant};

use mesh_netlab::{Kind, Node, NodeArgs, World, connect_pair};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

#[tokio::test(flavor = "current_thread")]
async fn public_pair_exchanges_messages() -> anyhow::Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("public_pair_exchanges_messages").await?;
    let site_a = world.add_site("a", Kind::Public).await?;
    let site_b = world.add_site("b", Kind::Public).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let (a, b) = connect_pair(&world, &dev_a, &dev_b).await?;
    a.wait_message("from-b").await?;
    b.wait_message("from-a").await?;
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn early_exit_fails_fast() -> anyhow::Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("early_exit_fails_fast").await?;
    let site = world.add_site("a", Kind::Public).await?;
    let dev = site.add_peer(&world, "peer-a").await?;
    let state = tempfile::tempdir()?;
    let node = Node::start(
        &dev,
        state.path(),
        NodeArgs {
            name: "peer-a".into(),
            relays: vec!["203.0.113.1:1".parse()?],
            tcp_relays: vec![],
            connect: Some("not-a-uri".into()),
            open_peers: false,
            print_invite: false,
            message: "hi".into(),
            send_interval_ms: 250,
            fast_keepalive: false,
            no_direct_upgrade: false,
            listen_v6: false,
            also_connect: Vec::new(),
        },
    )
    .await?;
    let t = Instant::now();
    let err = node.wait_message("x").await.unwrap_err();
    assert!(
        t.elapsed() < Duration::from_secs(5),
        "expected fast failure, took {:?}",
        t.elapsed()
    );
    let msg = err.to_string();
    assert!(
        msg.contains("not-a-uri") || msg.contains("exited"),
        "unexpected error: {msg}"
    );
    Ok(())
}

#[tokio::test(flavor = "current_thread")]
async fn drop_kills_child() -> anyhow::Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("drop_kills_child").await?;
    let relay = world.add_relay("extra-relay", None, &[]).await?;
    let pid = relay.pid();
    assert!(std::path::Path::new(&format!("/proc/{pid}")).exists());
    drop(relay);
    assert!(!std::path::Path::new(&format!("/proc/{pid}")).exists());
    Ok(())
}
