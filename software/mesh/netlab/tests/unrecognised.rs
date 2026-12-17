#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::os::unix::fs::PermissionsExt;

use anyhow::{Result, bail};
use mesh_netlab::{Kind, Node, NodeArgs, Path, World};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

struct NodeBinary {
    previous: Option<std::ffi::OsString>,
}

impl NodeBinary {
    fn set(path: &std::path::Path) -> Self {
        let previous = std::env::var_os("MESH_NODE_BIN");
        unsafe {
            std::env::set_var("MESH_NODE_BIN", path);
        }
        Self { previous }
    }
}

impl Drop for NodeBinary {
    fn drop(&mut self) {
        unsafe {
            match &self.previous {
                Some(value) => std::env::set_var("MESH_NODE_BIN", value),
                None => std::env::remove_var("MESH_NODE_BIN"),
            }
        }
    }
}

#[tokio::test(flavor = "current_thread")]
async fn unknown_transport_line_fails_the_wait_and_names_the_line() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let world = World::new("unknown_transport_line").await?;
    let site = world.add_site("site", Kind::Public).await?;
    let dev = site.add_peer(&world, "peer").await?;
    let dir = tempfile::tempdir()?;
    let fake = dir.path().join("fake-mesh-node");
    let line = "CONNECTED peer=abc transport=Teleport(192.0.2.1:9)";
    std::fs::write(&fake, format!("#!/bin/sh\necho '{line}'\nsleep 30\n"))?;
    std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755))?;
    let _binary = NodeBinary::set(&fake);
    let node = Node::start(
        &dev,
        dir.path(),
        NodeArgs {
            name: "peer".to_string(),
            relays: vec![],
            tcp_relays: vec![],
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "hi".to_string(),
            send_interval_ms: 250,
            fast_keepalive: false,
            no_direct_upgrade: false,
            listen_v6: false,
            also_connect: Vec::new(),
        },
    )
    .await?;
    match node.wait_path(Path::Direct, Ipv4Addr::UNSPECIFIED).await {
        Ok(()) => bail!("an unknown transport was accepted as a path"),
        Err(err) => {
            let text = err.to_string();
            if !text.contains("unrecognised line") || !text.contains("Teleport(192.0.2.1:9)") {
                bail!("the failure does not name the unknown line: {text}");
            }
        }
    }
    Ok(())
}
