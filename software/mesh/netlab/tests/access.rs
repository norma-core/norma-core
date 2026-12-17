#![cfg(target_os = "linux")]

use std::time::{Duration, Instant};

use anyhow::Result;
use mesh_netlab::{Checks, Kind, Node, NodeArgs, PairOpts, Plan, SECOND};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

async fn intruder(label: &str, replay_invite: bool) -> Result<()> {
    let pair = Plan::new(label, Kind::Easy, Kind::Easy)
        .await?
        .connect(PairOpts {
            invite: true,
            ..Default::default()
        })
        .await?;
    let uri = if replay_invite {
        pair.a.invite().await?
    } else {
        pair.a.shareable_uri()?
    };
    let site_c = pair.world.add_site("site-c", Kind::Easy).await?;
    let dev_c = site_c.add_peer(&pair.world, "peer-c").await?;
    let dir_c = tempfile::tempdir()?;
    let start = Instant::now();
    let node_c = Node::start(
        &dev_c,
        dir_c.path(),
        NodeArgs {
            name: "peer-c".to_string(),
            relays: vec![pair.world.relay.udp()],
            tcp_relays: vec![pair.world.relay.tcp()],
            connect: Some(uri),
            open_peers: false,
            print_invite: false,
            message: "from-c".to_string(),
            send_interval_ms: 250,
            fast_keepalive: false,
            no_direct_upgrade: false,
        },
    )
    .await?;
    let mut checks = Checks::new();
    pair.observe(
        &mut checks,
        "enrolled pair while a third node tries to join",
        start,
        Duration::from_secs(20),
        0.9,
        SECOND,
    )
    .await;
    checks.require(node_c.connect_count() == 0, || {
        format!(
            "the third node connected without a valid invite: {:?}",
            node_c.transports()
        )
    });
    checks.require(pair.a.message_count("from-c") == 0, || {
        format!(
            "peer-a accepted {} message(s) from the third node",
            pair.a.message_count("from-c")
        )
    });
    checks.require(node_c.message_count("from-a") == 0, || {
        format!(
            "the third node received {} message(s) from peer-a",
            node_c.message_count("from-a")
        )
    });
    pair.check_sessions(&mut checks, "enrolled session is not disturbed");
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn single_use_invite_cannot_be_replayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    intruder("single_use_invite_cannot_be_replayed", true).await
}

#[tokio::test(flavor = "current_thread")]
async fn dialer_without_invite_is_rejected() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    intruder("dialer_without_invite_is_rejected", false).await
}
