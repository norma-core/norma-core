//! Cloud can grant a sandboxed browser temporary access without disclosing
//! Station's permanent pairing keys. A separate identity keeps even an already
//! paired browser out of the regular listener after its grant is revoked.
use crate::cloud::Registrations;
use ncmesh::service::{MeshHandle, MeshService, MeshServiceConfig};
use ncmesh::stream::{MeshStream, MeshStreamListener, MeshStreamMux, PORT_WEB};
use normfs::NormFS;
use normfs::server::mesh::{MeshAccess, MeshConfig, MeshServer, NodeId};
use prost::Message;
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::task::JoinSet;
use tokio::time::{Instant, timeout};

mod wire {
    include!(concat!(env!("OUT_DIR"), "/viewer.rs"));
}

pub(super) const PORT: u16 = 3;
const MAX_LEASES: usize = 8;
const LEASE_TIMEOUT: Duration = Duration::from_secs(10);
const LIFETIME: Duration = Duration::from_secs(30 * 60);

pub(super) async fn serve(
    mut listener: MeshStreamListener,
    fs: Arc<NormFS>,
    mut config: MeshConfig,
    relay: Option<SocketAddr>,
    mut registrations: Registrations,
) -> io::Result<()> {
    config.listen.set_port(0);
    if let Some(mut local) = relay {
        if local.ip().is_unspecified() {
            local.set_ip(if !config.listen.ip().is_unspecified() {
                config.listen.ip()
            } else if local.is_ipv4() {
                std::net::Ipv4Addr::LOCALHOST.into()
            } else {
                std::net::Ipv6Addr::LOCALHOST.into()
            });
        }
        config.relays.push(local.to_string());
    }
    let mut tasks = JoinSet::new();
    loop {
        tokio::select! {
            biased;
            Some(done) = tasks.join_next() => match done {
                Ok(Ok(())) => {}
                Ok(Err(err)) => log::debug!("Viewer lease ended: {err}"),
                Err(err) => log::warn!("Viewer lease task failed: {err}"),
            },
            accepted = listener.accept() => {
                let Some((peer, stream)) = accepted else {
                    return Err(io::ErrorKind::BrokenPipe.into());
                };
                let cloud = registrations.borrow_and_update().as_ref().and_then(|c| c.viewer_peer());
                if !config.access.allows(peer) || cloud != Some(peer) || tasks.len() >= MAX_LEASES {
                    continue;
                }
                tasks.spawn(lease(stream, fs.clone(), config.clone(), registrations.clone()));
            }
        }
    }
}

async fn read_lease(reader: &mut (impl AsyncRead + Unpin)) -> io::Result<NodeId> {
    let len = reader.read_u32_le().await? as usize;
    let mut buf = [0; 128];
    let payload = buf.get_mut(..len).ok_or(io::ErrorKind::InvalidData)?;
    reader.read_exact(payload).await?;
    let request = wire::Lease::decode(&*payload)?;
    let id = NodeId(
        request
            .browser_id
            .as_ref()
            .try_into()
            .map_err(|_| io::ErrorKind::InvalidData)?,
    );
    if id == NodeId::ZERO {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(id)
}

async fn lease(
    mut stream: MeshStream,
    fs: Arc<NormFS>,
    config: MeshConfig,
    mut registrations: Registrations,
) -> io::Result<()> {
    let browser = timeout(LEASE_TIMEOUT, read_lease(&mut stream)).await??;
    // ncmesh persists pairing state. Use an isolated, automatically removed
    // directory and never load the Station seed or its saved peers.
    let state = tempfile::Builder::new()
        .prefix("station-viewer-")
        .tempdir()?;
    let mut settings = MeshServiceConfig::new(state.path(), config.listen);
    settings.set_relays(&config.relays, &config.tcp_relays)?;
    settings.enable_community_relays = true;
    settings.max_peers = 1;
    settings.relay_only = true;
    settings.auto_upgrade_direct = false;
    let (handle, events, peers, worker) = MeshService::start_observed(settings).await?;
    let (mux, _) = MeshStreamMux::new(handle, events);
    let access = MeshAccess::Only(vec![browser]);
    let run = async {
        let queues = MeshServer::new(&mux, fs.clone(), access.clone())
            .await?
            .with_peer_events(peers);
        let files = mux.listen(PORT_WEB).await.map_err(io::Error::other)?;
        let invite = mux
            .handle()
            .private_address(false)
            .await
            .map_err(io::Error::other)?;
        let reply = wire::Endpoint {
            session_address: invite.to_uri(),
        }
        .encode_to_vec();
        stream.write_u32_le(reply.len() as u32).await?;
        stream.write_all(&reply).await?;
        stream.flush().await?;
        tokio::select! {
            result = queues.run() => result,
            result = crate::web::mesh::serve(files, fs, access, mux.handle(), None) => result,
            result = renew(&mut stream, mux.handle(), browser) => result,
        }
    };
    let result = tokio::select! {
        biased;
        _ = registrations.changed() => Ok(()),
        _ = tokio::time::sleep(LIFETIME) => Ok(()),
        result = run => result,
    };
    mux.shutdown().await;
    mux.handle().shutdown().await;
    worker.await.map_err(io::Error::other)?;
    result
}

async fn renew(stream: &mut MeshStream, handle: &MeshHandle, browser: NodeId) -> io::Result<()> {
    let mut deadline = Instant::now() + Duration::from_secs(30);
    loop {
        if timeout(LEASE_TIMEOUT, read_lease(stream)).await?? != browser {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        if handle
            .peer_status(browser)
            .await
            .is_some_and(|p| p.connected)
        {
            deadline = Instant::now() + LEASE_TIMEOUT;
        } else if Instant::now() >= deadline {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn a_lease_requires_a_complete_bounded_nonzero_browser_id() {
        let request = |id: &[u8]| {
            let body = wire::Lease {
                browser_id: id.to_vec().into(),
            }
            .encode_to_vec();
            let mut frame = (body.len() as u32).to_le_bytes().to_vec();
            frame.extend(body);
            frame
        };
        let valid = request(&[7; 48]);
        let mut stream = &valid[..];
        assert_eq!(read_lease(&mut stream).await.unwrap(), NodeId([7; 48]));
        for invalid in [
            request(&[0; 48]),
            request(&[9; 47]),
            valid[0..valid.len() - 1].to_vec(),
            u32::MAX.to_le_bytes().to_vec(),
        ] {
            assert!(read_lease(&mut invalid.as_slice()).await.is_err());
        }
    }
}
