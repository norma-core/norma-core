//! HTTP/1.1 and NormFS WebSockets on the Station's existing encrypted Mesh session.
use super::server::{embedded_response, empty};
use bytes::Bytes;
use fastwebsockets::upgrade::{UpgradeFut, is_upgrade_request, upgrade};
use http_body_util::combinators::BoxBody;
use hyper::{
    Method, Request, Response, StatusCode, body::Incoming, server::conn::http1, service::service_fn,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use ncmesh::service::MeshHandle;
use ncmesh::stream::{MeshStream, MeshStreamListener, PORT_WEB};
use normfs::connections::{CloseReason, Service};
use normfs::{NormFS, server::mesh::MeshAccess};
use std::io;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tokio::task::JoinSet;

const MAX_CONNECTIONS: usize = 16;
type Error = Box<dyn std::error::Error + Send + Sync>;
type Reply = Response<BoxBody<Bytes, hyper::Error>>;

pub(crate) async fn serve(
    mut listener: MeshStreamListener,
    fs: Arc<NormFS>,
    access: MeshAccess,
    handle: &MeshHandle,
    invite: Option<ncmesh::MeshAddress>,
) -> io::Result<()> {
    let mut connections = JoinSet::new();
    loop {
        tokio::select! {
            biased;
            Some(done) = connections.join_next(), if !connections.is_empty() => {
                match done {
                    Ok(Ok(())) => {}
                    Ok(Err(err)) => log::debug!("Mesh web stream closed: {err}"),
                    Err(err) => log::warn!("Mesh web task failed: {err}"),
                }
            }
            accepted = listener.accept() => {
                let Some((peer, stream)) = accepted else {
                    return Err(io::Error::new(io::ErrorKind::BrokenPipe, "Mesh web listener closed"));
                };
                // A saved session may belong to a peer removed from the current allow list.
                if !access.allows(peer) || connections.len() >= MAX_CONNECTIONS
                {
                    continue;
                }
                connections.spawn(connection(stream, fs.clone(), handle.clone(), invite.clone()));
            }
        }
    }
}

async fn connection(
    stream: MeshStream,
    fs: Arc<NormFS>,
    mesh: MeshHandle,
    invite: Option<ncmesh::MeshAddress>,
) -> Result<(), Error> {
    let tracking = fs
        .track_mesh_stream(&mesh, &stream, PORT_WEB, Service::Http)
        .await?;
    let client = format!("mesh-web-{}-{}", stream.peer_id(), stream.stream_id());
    // Keep an upgraded WebSocket in the same bounded task until it closes.
    let pending = OnceLock::new();
    let service = service_fn(|req| std::future::ready(handle(req, &pending, invite.is_none())));
    let http = http1::Builder::new()
        .timer(TokioTimer::new())
        .header_read_timeout(Duration::from_secs(10))
        .max_buf_size(32 * 1024)
        .serve_connection(TokioIo::new(stream), service)
        .with_upgrades();
    match tokio::time::timeout(Duration::from_secs(120), http).await {
        Err(err) => {
            tracking.finish(CloseReason::TimedOut);
            return Err(err.into());
        }
        Ok(Err(err)) => {
            let reason = if err.is_timeout() {
                CloseReason::TimedOut
            } else if err.is_parse() {
                CloseReason::ProtocolError
            } else if err.is_incomplete_message() {
                CloseReason::EndOfStream
            } else {
                CloseReason::IoError
            };
            tracking.finish(reason);
            return Err(err.into());
        }
        Ok(Ok(())) => {}
    }
    if let Some(upgraded) = pending.into_inner() {
        let mut ws = match upgraded.await {
            Ok(ws) => ws,
            Err(err) => {
                tracking.finish(CloseReason::IoError);
                return Err(err.into());
            }
        };
        ws.set_max_message_size(16 * 1024 * 1024);
        normfs::server::websocket::handle_tracked_websocket_with_invite(
            ws, fs, client, tracking, invite,
        )
        .await?;
    } else {
        tracking.finish(CloseReason::EndOfStream);
    }
    Ok(())
}

fn status(code: StatusCode) -> Reply {
    let mut response = Response::new(empty());
    *response.status_mut() = code;
    response
}

fn handle(
    mut req: Request<Incoming>,
    pending: &OnceLock<UpgradeFut>,
    files_only: bool,
) -> Result<Reply, hyper::header::InvalidHeaderValue> {
    let path = req.uri().path();
    if !files_only && path == "/api" && req.method() == Method::GET && is_upgrade_request(&req) {
        let Ok((response, upgraded)) = upgrade(&mut req) else {
            return Ok(status(StatusCode::BAD_REQUEST));
        };
        if pending.set(upgraded).is_err() {
            return Ok(status(StatusCode::BAD_REQUEST));
        }
        return Ok(response.map(|_| empty()));
    }
    if is_upgrade_request(&req) || !matches!(*req.method(), Method::GET | Method::HEAD) {
        return Ok(status(StatusCode::NOT_FOUND));
    }

    // Both listeners serve only embedded files. The local Cloud setup API and
    // --static-path files never enter this request handler.
    let asset = match path {
        // Preserve the route for the shared redirect. Serving index.html
        // at /connections/ would resolve the Viewer's relative assets under /connections/.
        "/connections/" | "/history/" => &path[1..],
        "/" | "/history" | "/connections" | "/st3215-bus-calibration" | "/st3215-bind-motors" => {
            "index.html"
        }
        "/index.html" | "/favicon.svg" | "/favicon.ico" | "/logo.svg" | "/logo_with_text.svg" => {
            &path[1..]
        }
        _ if ["/assets/", "/devices/", "/libav/"]
            .iter()
            .any(|prefix| path.starts_with(prefix))
            && !path.ends_with(".gz")
            && !path.contains(['\\', '%'])
            && path[1..]
                .split('/')
                .all(|part| !matches!(part, "" | "." | "..")) =>
        {
            &path[1..]
        }
        _ => return Ok(status(StatusCode::NOT_FOUND)),
    };
    // The browser loads this build from blobs in a sandbox. Its JavaScript
    // and CSS have no external chunk imports. Large device files stay lazy.
    if files_only && (asset == "index.html" || asset.starts_with("assets/")) {
        return embedded_response(&req, &format!("mesh/{asset}"));
    }
    embedded_response(&req, asset)
}

#[cfg(test)]
mod tests;
