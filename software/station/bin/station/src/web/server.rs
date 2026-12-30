use crate::cloud::enrollment::Enrollment;
use crate::web::content_encoding;
use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full, combinators::BoxBody};
use hyper::{Request, Response, body::Incoming};
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto;
use normfs::NormFS;
use normfs::connections::{CloseReason, Connection, Service};
use rust_embed::RustEmbed;
use std::error::Error;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::net::{TcpListener, TcpStream};

#[derive(RustEmbed)]
#[folder = "../../clients/station-viewer/dist"]
struct Asset;

pub(super) fn empty() -> BoxBody<Bytes, hyper::Error> {
    Empty::<Bytes>::new()
        .map_err(|never| match never {})
        .boxed()
}

pub(super) fn full<T: Into<Bytes>>(chunk: T) -> BoxBody<Bytes, hyper::Error> {
    Full::new(chunk.into())
        .map_err(|never| match never {})
        .boxed()
}

struct WebServer {
    normfs: Arc<NormFS>,
    static_path_override: Option<PathBuf>,
    enrollment: Enrollment,
    invite: Option<ncmesh::MeshAddress>,
}

// Routes taken from `software/station/clients/station-viewer/src/App.tsx`.
const SPA_ROUTE_ALLOWLIST: [&str; 7] = [
    "/",
    "/history",
    "/connections",
    "/cloud",
    "/cloud-setup",
    "/st3215-bus-calibration",
    "/st3215-bind-motors",
];

impl WebServer {
    fn normalize_route_path(path: &str) -> &str {
        // Normalize trailing slashes (except keep "/" as-is).
        if path != "/" {
            path.trim_end_matches('/')
        } else {
            path
        }
    }

    fn is_spa_route(path: &str) -> bool {
        let normalized = Self::normalize_route_path(path);
        SPA_ROUTE_ALLOWLIST.contains(&normalized)
    }

    /// Resolves `asset_path` against the `--static-path` override directory,
    /// rejecting anything that escapes it (e.g. `../../etc/passwd`) since
    /// unlike the old single-file `--elrobot-urdf-path` override, this is a
    /// whole directory tree exposed over HTTP.
    async fn resolve_static_override(
        static_dir: &std::path::Path,
        asset_path: &str,
    ) -> Option<PathBuf> {
        let candidate = static_dir.join(asset_path);
        let canonical_dir = tokio::fs::canonicalize(static_dir).await.ok()?;
        let canonical_candidate = tokio::fs::canonicalize(&candidate).await.ok()?;
        if canonical_candidate.starts_with(&canonical_dir) {
            Some(canonical_candidate)
        } else {
            None
        }
    }

    async fn serve_socket(
        self: Arc<Self>,
        stream: TcpStream,
        peer: SocketAddr,
    ) -> Result<(), Box<dyn Error + Send + Sync>> {
        let tracking = self
            .normfs
            .track_socket(Service::Http, Some(peer), stream.local_addr().ok())
            .await?;
        // Keep one ID across keep-alive requests and transfer ownership exactly
        // once if the socket upgrades to a NormFS WebSocket.
        let owner = Arc::new(Mutex::new(Some(tracking)));
        let connection = owner.clone();
        let service = hyper::service::service_fn(move |req| {
            self.clone().handle_client(req, connection.clone())
        });
        let result = auto::Builder::new(TokioExecutor::new())
            .serve_connection_with_upgrades(TokioIo::new(stream), service)
            .await;
        if let Some(socket) = owner.lock().unwrap().take() {
            let reason = match &result {
                Ok(()) => CloseReason::EndOfStream,
                Err(err)
                    if err
                        .downcast_ref::<hyper::Error>()
                        .is_some_and(hyper::Error::is_parse) =>
                {
                    CloseReason::ProtocolError
                }
                Err(err)
                    if err
                        .downcast_ref::<hyper::Error>()
                        .is_some_and(hyper::Error::is_timeout) =>
                {
                    CloseReason::TimedOut
                }
                Err(_) => CloseReason::IoError,
            };
            socket.finish(reason);
        }
        result
    }

    async fn handle_client(
        self: Arc<Self>,
        mut req: Request<Incoming>,
        connection: Arc<Mutex<Option<Connection>>>,
    ) -> Result<Response<BoxBody<Bytes, hyper::Error>>, Box<dyn Error + Send + Sync>> {
        if req.uri().path() == "/api/cloud-setup" {
            return Ok(super::enrollment::handle(
                &self.enrollment,
                self.normfs.mesh_status(self.normfs.get_mesh_peer_id())
                    == normfs::proto::MeshStatus::Enabled,
                req,
            )
            .await);
        }
        if fastwebsockets::upgrade::is_upgrade_request(&req) {
            let (response, fut) = fastwebsockets::upgrade::upgrade(&mut req)?;
            let normfs = self.normfs.clone();
            let invite = self.invite.clone();
            let tracking = connection
                .lock()
                .unwrap()
                .take()
                .ok_or_else(|| std::io::Error::other("HTTP connection already upgraded"))?;
            tokio::spawn(async move {
                let upgraded = match fut.await {
                    Ok(upgraded) => upgraded,
                    Err(e) => {
                        tracking.finish(CloseReason::IoError);
                        log::error!("WebSocket upgrade error: {e:#}");
                        return;
                    }
                };

                static CLIENT_COUNTER: AtomicU64 = AtomicU64::new(1);
                let client_id = format!("ws-{}", CLIENT_COUNTER.fetch_add(1, Ordering::Relaxed));
                if let Err(e) = normfs::server::websocket::handle_tracked_websocket_with_invite(
                    upgraded, normfs, client_id, tracking, invite,
                )
                .await
                {
                    log::error!("NormFS WebSocket error: {e:#}");
                }
            });

            return Ok(response.map(|_| empty()));
        }

        let uri_path = req.uri().path();
        let asset_path = uri_path.trim_start_matches('/');
        let asset_path = if asset_path.is_empty() {
            "index.html"
        } else {
            asset_path
        };

        if let Some(static_dir) = &self.static_path_override
            && let Some(override_path) = Self::resolve_static_override(static_dir, asset_path).await
        {
            match tokio::fs::read(&override_path).await {
                Ok(bytes) => {
                    let mime = mime_guess::from_path(asset_path).first_or_octet_stream();
                    let mut response = Response::new(full(bytes));
                    response.headers_mut().insert(
                        hyper::header::CONTENT_TYPE,
                        hyper::header::HeaderValue::from_str(mime.as_ref())?,
                    );
                    // Deliberately not immutable/long-lived like the embedded
                    // asset's cache header: the whole point of this override
                    // is to iterate on files on disk between reloads.
                    response.headers_mut().insert(
                        hyper::header::CACHE_CONTROL,
                        hyper::header::HeaderValue::from_static(
                            "no-store, no-cache, must-revalidate",
                        ),
                    );
                    return Ok(response);
                }
                Err(e) => {
                    log::error!(
                        "Failed to read static override at {override_path:?}: {e:#}. Falling back to the embedded asset."
                    );
                }
            }
        }

        Ok(embedded_response(&req, asset_path)?)
    }
}

pub(super) fn embedded_response<B>(
    req: &Request<B>,
    asset_path: &str,
) -> Result<Response<BoxBody<Bytes, hyper::Error>>, hyper::header::InvalidHeaderValue> {
    let gz_path = format!("{}.gz", asset_path);

    // Determine which encodings are available for this asset
    let mut available_encodings = Vec::new();
    if Asset::get(&gz_path).is_some() {
        available_encodings.push(content_encoding::Encoding::Gzip);
    }
    if Asset::get(asset_path).is_some() {
        available_encodings.push(content_encoding::Encoding::Identity);
    }

    // Negotiate the best encoding based on client preferences
    let chosen_encoding = if !available_encodings.is_empty() {
        content_encoding::negotiate_encoding(req.headers(), &available_encodings)
    } else {
        content_encoding::Encoding::Identity
    };

    // Select the appropriate file based on negotiated encoding
    let (asset_result, encoding_used) = match chosen_encoding {
        content_encoding::Encoding::Gzip => (Asset::get(&gz_path), Some("gzip")),
        content_encoding::Encoding::Identity => (Asset::get(asset_path), None),
    };

    if let Some(content) = asset_result {
        let mime = mime_guess::from_path(asset_path).first_or_octet_stream();
        let mut response = Response::new(full(content.data.to_vec()));
        response.headers_mut().insert(
            hyper::header::CONTENT_TYPE,
            hyper::header::HeaderValue::from_str(mime.as_ref())?,
        );

        // Add Content-Encoding header if serving compressed content
        if let Some(encoding) = encoding_used {
            response.headers_mut().insert(
                hyper::header::CONTENT_ENCODING,
                hyper::header::HeaderValue::from_static(encoding),
            );
        }

        // Add Vary header for proper cache behavior
        response.headers_mut().insert(
            hyper::header::VARY,
            hyper::header::HeaderValue::from_static("Accept-Encoding"),
        );

        let has_js_hash = asset_path
            .matches(r"-[a-zA-Z0-9]{8,}\.js(\.gz)?$")
            .next()
            .is_some();

        let is_static_asset = asset_path.ends_with(".stl")
            || asset_path.ends_with(".stl.gz")
            || asset_path.ends_with(".urdf")
            || asset_path.ends_with(".urdf.gz")
            || asset_path == "logo.svg";

        // libav.js files carry their version in the name; its loader does not.
        let is_versioned_libav = asset_path
            .strip_prefix("libav/libav-")
            .is_some_and(|rest| rest.starts_with(|c: char| c.is_ascii_digit()));

        let cache_header = if has_js_hash || is_static_asset || is_versioned_libav {
            "public, max-age=31536000, immutable"
        } else {
            "no-store, no-cache, must-revalidate"
        };
        response.headers_mut().insert(
            hyper::header::CACHE_CONTROL,
            hyper::header::HeaderValue::from_static(cache_header),
        );
        return Ok(response);
    }

    let is_get_or_head = req.method() == hyper::Method::GET || req.method() == hyper::Method::HEAD;
    if is_get_or_head
        && WebServer::is_spa_route(req.uri().path())
        && let Some(content) = Asset::get("index.html")
    {
        // The Viewer also runs under Cloud grant paths and in Electron, so
        // its bundle URLs are relative. A local /cloud/ reload would otherwise
        // request /cloud/assets/ instead of /assets/.
        let route = WebServer::normalize_route_path(req.uri().path());
        if route != req.uri().path() {
            let location = match req.uri().query() {
                Some(query) => format!("{route}?{query}"),
                None => route.to_owned(),
            };
            let mut response = Response::new(empty());
            *response.status_mut() = hyper::StatusCode::TEMPORARY_REDIRECT;
            response
                .headers_mut()
                .insert(hyper::header::LOCATION, location.parse()?);
            return Ok(response);
        }
        let mime = mime_guess::from_path("index.html").first_or_octet_stream();
        let mut response = Response::new(full(content.data.to_vec()));
        response.headers_mut().insert(
            hyper::header::CONTENT_TYPE,
            hyper::header::HeaderValue::from_str(mime.as_ref())?,
        );
        response.headers_mut().insert(
            hyper::header::CACHE_CONTROL,
            hyper::header::HeaderValue::from_static("no-store, no-cache, must-revalidate"),
        );
        return Ok(response);
    }

    let mut response = Response::new(empty());
    *response.status_mut() = hyper::StatusCode::NOT_FOUND;
    Ok(response)
}

pub async fn start_server(
    listener: TcpListener,
    normfs: Arc<NormFS>,
    shutdown: Arc<AtomicBool>,
    static_path_override: Option<PathBuf>,
    enrollment: Enrollment,
    invite: Option<ncmesh::MeshAddress>,
) -> Result<(), Box<dyn Error + Send + Sync>> {
    log::info!("WebSocket server listening on {}", listener.local_addr()?);
    let server = Arc::new(WebServer {
        normfs,
        static_path_override,
        enrollment,
        invite,
    });

    let worker = server.clone();
    let stopping = shutdown.clone();
    let pairing = tokio::spawn(async move {
        while !stopping.load(Ordering::Relaxed) {
            let delay = match worker.enrollment.advance_pairing().await {
                Ok(()) => 5,
                Err(error) => {
                    log::warn!("Station pairing could not finish: {error}");
                    30
                }
            };
            tokio::time::sleep(std::time::Duration::from_secs(delay)).await;
        }
    });

    loop {
        tokio::select! {
            biased;
            _ = async {
                while !shutdown.load(Ordering::Relaxed) {
                    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                }
            } => {
                log::info!("Web server shutting down.");
                break;
            }
            res = listener.accept() => {
                if let Ok((stream, peer)) = res {
                    // Replies are small and back to back; Nagle would hold each one
                    // until the previous one is ACKed.
                    if let Err(e) = stream.set_nodelay(true) {
                        log::warn!("failed to set TCP_NODELAY: {e}");
                    }
                    let server = server.clone();
                    tokio::spawn(async move {
                        if let Err(e) = server.serve_socket(stream, peer).await {
                            log::error!("failed to serve connection: {e:#}");
                        }
                    });
                }
            }
        }
    }

    pairing.abort();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::web::test_support::{
        PRIVATE_CLOSE, connection_events, fs_request, fs_response, upgrade_request,
    };
    use fastwebsockets::{Frame, OpCode, Role, WebSocket};
    use normfs::{
        NormFsSettings,
        proto::{
            self,
            connections::{Kind, Transport},
        },
    };
    use std::time::Duration;

    #[tokio::test]
    async fn local_http_upgrade_preserves_the_socket_id_and_count() {
        tokio::time::timeout(Duration::from_secs(10), async {
            let dir = tempfile::tempdir().unwrap();
            let fs = Arc::new(
                NormFS::new(dir.path().join("data"), NormFsSettings::all_active())
                    .await
                    .unwrap(),
            );
            fs.start_connection_log().await.unwrap();
            let config = dir.path().join("station.yaml");
            std::fs::write(&config, "{}\n").unwrap();
            let server = Arc::new(WebServer {
                normfs: fs.clone(),
                enrollment: Enrollment::new(config, "https://cloud.example.test", &fs).unwrap(),
                invite: None,
                static_path_override: None,
            });
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let local = listener.local_addr().unwrap();
            let client = TcpStream::connect(local).await.unwrap();
            let remote = client.local_addr().unwrap();
            let (socket, peer) = listener.accept().await.unwrap();
            let task = tokio::spawn(server.serve_socket(socket, peer));
            let (mut http, driver) = hyper::client::conn::http1::handshake(TokioIo::new(client))
                .await
                .unwrap();
            tokio::spawn(driver.with_upgrades());

            // HTTP keep-alive and the subsequent upgrade share one TCP socket.
            for path in ["/connections", "/connections?inspect=1"] {
                let request = Request::get(path)
                    .header("host", "station")
                    .body(Empty::new())
                    .unwrap();
                let page = http.send_request(request).await.unwrap();
                assert_eq!(page.status(), hyper::StatusCode::OK);
                page.collect().await.unwrap();
            }
            let response = http.send_request(upgrade_request("/api")).await.unwrap();
            assert_eq!(response.status(), hyper::StatusCode::SWITCHING_PROTOCOLS);
            let stream = hyper::upgrade::on(response).await.unwrap();
            let mut ws = WebSocket::after_handshake(TokioIo::new(stream), Role::Client);
            ws.write_frame(fs_request(proto::Request::Setup {
                version: 1,
                mesh_share: proto::MeshShare::Invite,
            }))
            .await
            .unwrap();
            let setup = fs_response(&mut ws).await;
            assert_eq!(
                setup.setup().unwrap().mesh_status(),
                proto::MeshStatus::Disabled
            );
            ws.write_frame(Frame::close(1000, PRIVATE_CLOSE))
                .await
                .unwrap();
            assert_eq!(ws.read_frame().await.unwrap().opcode, OpCode::Close);
            task.await.unwrap().unwrap();
            while fs
                .get_last_id(&fs.resolve(normfs::CONNECTIONS_QUEUE))
                .unwrap()
                .to_u64()
                .unwrap()
                < 3
            {
                tokio::task::yield_now().await;
            }
            let events = connection_events(&fs).await;
            let [started, http, upgraded, closed] = &events[..] else {
                panic!("expected exactly four events");
            };
            assert_eq!(started.active_count(), 0);
            assert_eq!(http.kind(), Kind::Connected);
            assert_eq!(http.service(), Service::Http);
            assert_eq!(http.active_count(), 1);
            assert_eq!(upgraded.kind(), Kind::Upgraded);
            assert_eq!(upgraded.service(), Service::WebSocket);
            assert_eq!(upgraded.active_count(), 1);
            assert_eq!(closed.kind(), Kind::Disconnected);
            assert_eq!(closed.service(), Service::WebSocket);
            assert_eq!(closed.close_reason(), CloseReason::WebSocketClose);
            assert_eq!(closed.active_count(), 0);
            assert_eq!(started.app_start_id(), normfs_time::app_start_id());
            for event in [http, upgraded, closed] {
                assert_eq!(event.startup_offset(), started.startup_offset());
                assert_eq!(event.app_start_id(), started.app_start_id());
                assert!(event.monotonic_stamp_ns() >= started.monotonic_stamp_ns());
                assert_eq!(event.connection_id(), http.connection_id());
                assert_eq!(event.transport(), Transport::Tcp);
                assert_eq!(event.remote(), remote.to_string());
                assert_eq!(event.local(), local.to_string());
                assert!(event.peer_id().is_empty());
            }
            fs.close().await.unwrap();
        })
        .await
        .unwrap();
    }

    #[test]
    fn deep_links_keep_the_viewer_assets_at_the_site_root() {
        for (requested, expected) in [
            ("/connections/", "/connections"),
            ("/connections/?inspect=1", "/connections?inspect=1"),
            ("/cloud/", "/cloud"),
            ("/cloud/?resume=1", "/cloud?resume=1"),
            ("/cloud-setup/", "/cloud-setup"),
            ("/cloud-setup/?resume=1", "/cloud-setup?resume=1"),
        ] {
            let request = Request::get(requested).body(()).unwrap();
            let response = embedded_response(&request, &request.uri().path()[1..]).unwrap();
            assert_eq!(response.status(), hyper::StatusCode::TEMPORARY_REDIRECT);
            let location = response.headers()[hyper::header::LOCATION]
                .to_str()
                .unwrap();
            assert_eq!(location, expected);

            let request = Request::get(location).body(()).unwrap();
            let response = embedded_response(&request, &request.uri().path()[1..]).unwrap();
            assert_eq!(response.status(), hyper::StatusCode::OK);
            assert_eq!(response.headers()[hyper::header::CONTENT_TYPE], "text/html");
        }
        let request = Request::get("//external.example/").body(()).unwrap();
        let response = embedded_response(&request, "external.example/").unwrap();
        assert_eq!(response.status(), hyper::StatusCode::NOT_FOUND);
    }
}
