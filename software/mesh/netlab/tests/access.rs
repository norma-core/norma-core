#![cfg(target_os = "linux")]

use std::time::{Duration, Instant};

use anyhow::Result;
use mesh_netlab::{Checks, Kind, Node, NodeArgs, PairOpts, Path, Plan, SECOND};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Attempt {
    ReplayedInvite,
    NoInvite,
    OpenListener,
}

fn target_id(uri: &str) -> &str {
    let rest = uri.strip_prefix("mesh://").unwrap_or(uri);
    rest.split(['@', '?', '#']).next().unwrap_or(rest)
}

async fn third_node(label: &str, attempt: Attempt) -> Result<()> {
    let pair = Plan::new(label, Kind::Easy, Kind::Easy)
        .await?
        .connect(PairOpts {
            invite: attempt != Attempt::OpenListener,
            ..Default::default()
        })
        .await?;
    let mut checks = Checks::new();
    if attempt == Attempt::OpenListener {
        pair.reach(Path::Direct).await?;
    } else {
        pair.settle_on(&mut checks, Path::Direct, Path::Direct)
            .await?;
    }
    let uri = match attempt {
        Attempt::ReplayedInvite => pair.a.invite().await?,
        Attempt::NoInvite => {
            let uri = pair.a.shareable_uri()?;
            let invite = pair.a.invite().await?;
            checks.require(target_id(&uri) == target_id(&invite), || {
                "the address the third node dials does not name peer-a".to_string()
            });
            uri
        }
        Attempt::OpenListener => pair.a.shareable_uri()?,
    };
    let site_c = pair.world.add_site("site-c", Kind::Easy).await?;
    let dev_c = site_c.add_peer(&pair.world, "peer-c").await?;
    let dir_c = tempfile::tempdir()?;
    let moves = (pair.a.transport_count(), pair.b.transport_count());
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
            listen_v6: false,
            also_connect: Vec::new(),
        },
    )
    .await?;
    pair.observe(
        &mut checks,
        "enrolled pair while a third node dials the listener",
        start,
        Duration::from_secs(20),
        0.9,
        SECOND,
    )
    .await;
    checks.check("third node keeps running", node_c.check_health().await);
    checks.check("third node", node_c.assert_no_errors());
    if attempt == Attempt::OpenListener {
        checks.require(node_c.connect_count() == 1, || {
            format!(
                "the third node connected {} time(s) to an open listener, so the rejection tests prove nothing: {:?}\n{}",
                node_c.connect_count(),
                node_c.transports(),
                node_c.output()
            )
        });
        checks.require(pair.a.message_count("from-c") > 0, || {
            "peer-a heard nothing from the third node it accepted".to_string()
        });
        checks.require(node_c.message_count("from-a") > 0, || {
            "the third node heard nothing from peer-a".to_string()
        });
        checks.require(pair.a.connect_count() == 2, || {
            format!(
                "peer-a connected {} time(s) for 2 peers",
                pair.a.connect_count()
            )
        });
        checks.check("peer-b session", pair.b.assert_single_session());
    } else {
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
        checks.require(
            (pair.a.transport_count(), pair.b.transport_count()) == moves,
            || {
                format!(
                    "the enrolled pair changed path while the third node dialled: a={:?} b={:?}",
                    pair.a.transports(),
                    pair.b.transports()
                )
            },
        );
        pair.check_sessions(&mut checks, "enrolled session is not disturbed");
    }
    pair.finish(checks).await
}

#[tokio::test(flavor = "current_thread")]
async fn single_use_invite_cannot_be_replayed() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    third_node(
        "single_use_invite_cannot_be_replayed",
        Attempt::ReplayedInvite,
    )
    .await
}

#[tokio::test(flavor = "current_thread")]
async fn dialer_without_invite_is_rejected() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    third_node("dialer_without_invite_is_rejected", Attempt::NoInvite).await
}

#[tokio::test(flavor = "current_thread")]
async fn third_node_connects_to_open_listener() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    third_node(
        "third_node_connects_to_open_listener",
        Attempt::OpenListener,
    )
    .await
}
