use normfs::NormFS;
use normfs::server::mesh::{MeshAccess, MeshConfig, NodeId};
use station_iface::config::MeshConfig as FileConfig;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;

#[derive(Debug, clap::Args)]
pub(super) struct MeshArgs {
    /// Serve NormFS queues over Mesh on this UDP socket. Use port 0 for an automatic port.
    #[arg(long, value_name = "IP:PORT")]
    mesh_listen: Option<SocketAddr>,

    /// Restrict queue access to these IDs (repeatable). '*' allows every authenticated peer.
    #[arg(long, value_name = "NODE_ID|*", allow_hyphen_values = true)]
    mesh_allow_peer: Vec<String>,

    /// Add a UDP relay for discovery and fallback (repeatable).
    #[arg(long, value_name = "HOST:PORT")]
    mesh_relay: Vec<String>,

    /// Add a TCP fallback relay (repeatable).
    #[arg(long, value_name = "HOST:PORT")]
    mesh_tcp_relay: Vec<String>,

    /// Run an open UDP relay on a separate socket.
    #[arg(long, value_name = "IP:PORT")]
    mesh_self_relay: Option<SocketAddr>,

    /// Disable Mesh for this run, even if configured in station.yaml.
    #[arg(long, conflicts_with_all = ["mesh_listen", "mesh_allow_peer", "mesh_relay", "mesh_tcp_relay", "mesh_self_relay"])]
    no_mesh: bool,
}

impl MeshArgs {
    pub(super) fn resolve(
        &self,
        file: Option<&FileConfig>,
    ) -> Result<Option<MeshConfig>, &'static str> {
        if self.no_mesh {
            return Ok(None);
        }
        let Some(listen) = self.mesh_listen.or_else(|| file.map(|cfg| cfg.listen)) else {
            if self.mesh_allow_peer.is_empty()
                && self.mesh_relay.is_empty()
                && self.mesh_tcp_relay.is_empty()
                && self.mesh_self_relay.is_none()
            {
                return Ok(None);
            }
            return Err("Mesh settings require --mesh-listen or mesh.listen in station.yaml");
        };

        let mut config = MeshConfig::new(listen);
        if let Some(file) = file {
            config.relays.clone_from(&file.relays);
            config.tcp_relays.clone_from(&file.tcp_relays);
            config.self_relay = file.self_relay;
        }
        config.relays.extend_from_slice(&self.mesh_relay);
        config.tcp_relays.extend_from_slice(&self.mesh_tcp_relay);
        config.self_relay = self.mesh_self_relay.or(config.self_relay);

        let peers = if self.mesh_allow_peer.is_empty() {
            file.and_then(|file| file.allow_peers.as_deref())
        } else {
            Some(self.mesh_allow_peer.as_slice())
        };
        if let Some(peers) = peers {
            config.access = access(peers)?;
        }
        Ok(Some(config))
    }
}

fn access(peers: &[String]) -> Result<MeshAccess, &'static str> {
    if peers.iter().any(|id| id == "*") {
        if peers.iter().any(|id| id != "*") {
            return Err("cannot mix '*' with specific Mesh peer IDs");
        }
        return Ok(MeshAccess::All);
    }
    let ids = peers
        .iter()
        .map(|text| {
            NodeId::from_b64url_or_hex(text)
                .ok()
                .filter(|id| *id != NodeId::ZERO)
                .ok_or("expected '*' or a nonzero Mesh peer ID in hex or base64url")
        })
        .collect::<Result<_, _>>()?;
    Ok(MeshAccess::Only(ids))
}

pub(super) async fn run(
    config: Option<MeshConfig>,
    fs: Arc<NormFS>,
    stop: impl Future<Output = io::Result<()>>,
) -> io::Result<()> {
    let Some(config) = config else {
        return stop.await;
    };
    let endpoint = config.bind(fs).await?;
    endpoint.run_until(stop).await
}

#[cfg(test)]
mod tests;
