use normfs::NormFS;
use normfs::server::mesh::{MeshAccess, MeshConfig, NodeId};
use station_iface::config::MeshConfig as FileConfig;
use std::io;
use std::net::{AddrParseError, SocketAddr};
use std::sync::Arc;

mod viewer;

const DEFAULT_RELAY: &str = "mesh.normacore.dev:443";

fn mesh_address(value: &str) -> Result<SocketAddr, AddrParseError> {
    match value.parse::<u16>() {
        Ok(port) => Ok(SocketAddr::from(([0; 4], port))),
        Err(_) => value.parse(),
    }
}

#[derive(Debug, clap::Args)]
pub(super) struct MeshArgs {
    /// Serve NormFS queues and the embedded Viewer over Mesh. Defaults to 0.0.0.0:0 and mesh.normacore.dev:443 over UDP and TCP.
    #[arg(long, value_name = "IP:PORT|PORT", num_args = 0..=1, value_parser = mesh_address, conflicts_with = "mesh_listen")]
    mesh: Option<Option<SocketAddr>>,

    /// Serve Mesh on this UDP socket without adding default relays.
    #[arg(long, value_name = "IP:PORT")]
    mesh_listen: Option<SocketAddr>,

    /// Restrict Mesh queue and Viewer access to these Mesh IDs (repeatable). By default or with '*', all authenticated peers can read all queues and write application queues.
    #[arg(long, value_name = "MESH_ID|*", allow_hyphen_values = true)]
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
    #[arg(long, conflicts_with_all = ["mesh", "mesh_listen", "mesh_allow_peer", "mesh_relay", "mesh_tcp_relay", "mesh_self_relay"])]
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
        let listen = self
            .mesh
            .flatten()
            .or(self.mesh_listen)
            .or_else(|| file.map(|cfg| cfg.listen))
            .or_else(|| self.mesh.map(|_| SocketAddr::from(([0; 4], 0))));
        let Some(listen) = listen else {
            if self.mesh_allow_peer.is_empty()
                && self.mesh_relay.is_empty()
                && self.mesh_tcp_relay.is_empty()
                && self.mesh_self_relay.is_none()
            {
                return Ok(None);
            }
            return Err(
                "Mesh settings require --mesh, --mesh-listen or mesh.listen in station.yaml",
            );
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
        if self.mesh.is_some()
            && config.relays.is_empty()
            && config.tcp_relays.is_empty()
            && config.self_relay.is_none()
        {
            config.relays.push(DEFAULT_RELAY.into());
            config.tcp_relays.push(DEFAULT_RELAY.into());
        }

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
    ready: Option<tokio::sync::oneshot::Sender<ncmesh::MeshAddress>>,
    registrations: crate::cloud::Registrations,
    stop: impl Future<Output = io::Result<()>>,
) -> io::Result<()> {
    let Some(config) = config else {
        return stop.await;
    };
    let mesh_id = fs.get_mesh_peer_id();
    let access = config.access.clone();
    let endpoint = config.clone().bind(fs.clone()).await?;
    let relay = endpoint.relay_addr()?;
    let mux = endpoint.mux().clone();
    let invite = endpoint.invite().clone();
    endpoint
        .run_until(async {
            if mux.handle().local_node_id() != mesh_id {
                return Err(io::Error::other(
                    "Mesh endpoint identity differs from Station's Mesh ID",
                ));
            }
            let listener = mux
                .listen(ncmesh::stream::PORT_WEB)
                .await
                .map_err(io::Error::other)?;
            let leases = mux.listen(viewer::PORT).await.map_err(io::Error::other)?;
            log::info!("Station Mesh ID ncmesh://{}", mesh_id.to_b64url());
            if let Some(ready) = ready {
                let _ = ready.send(invite.clone());
            }
            tokio::select! {
                result = stop => result,
                result = viewer::serve(leases, fs.clone(), config, relay, registrations) => result,
                result = crate::web::mesh::serve(listener, fs.clone(), access, mux.handle(), Some(invite)) => result,
            }
        })
        .await
}

#[cfg(test)]
mod tests;
