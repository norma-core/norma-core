use crate::cloud::enrollment::Enrollment;
use crate::web::content_encoding;
use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full, combinators::BoxBody};
use hyper::{Request, Response, body::Incoming};
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto;
use normfs::NormFS;
use rust_embed::RustEmbed;
use std::error::Error;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tokio::net::TcpListener;

#[derive(RustEmbed)]
#[folder = "../../clients/station-viewer/dist"]
struct Asset;

pub(crate) async fn send_embedded_asset<S>(
    mut socket: fastwebsockets::WebSocket<S>,
    path: &str,
    accept_gzip: bool,
) -> anyhow::Result<()>
where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    let path = path.trim_start_matches('/');
    let asset = match path {
        "index.html" => Asset::get("index.html"),
        path if !path.ends_with(".gz")
            && ["assets/", "devices/", "libav/"]
                .iter()
                .any(|prefix| path.starts_with(prefix))
            && path
                .split('/')
                .all(|segment| !segment.is_empty() && segment != "." && segment != "..") =>
        {
            Asset::get(path)
        }
        path if [
            "favicon.svg",
            "favicon.ico",
            "logo.svg",
            "logo_with_text.svg",
        ]
        .contains(&path) =>
        {
            Asset::get(path)
        }
        _ => None,
    };
    let gzip = match asset {
        Some(_) if accept_gzip => Asset::get(&format!("{path}.gz")),
        _ => None,
    };
    let (found, data) = match (&gzip, &asset) {
        (Some(gzip), _) => (2, gzip.data.as_ref()),
        (None, Some(asset)) => (1, asset.data.as_ref()),
        (None, None) => (0, [].as_slice()),
    };
    let mut payload = Vec::with_capacity(data.len() + 1);
    payload.push(found);
    payload.extend_from_slice(data);
    tokio::time::timeout(std::time::Duration::from_secs(60), async {
        socket
            .write_frame(fastwebsockets::Frame::binary(payload.into()))
            .await?;
        socket.flush().await
    })
    .await??;
    Ok(())
}

fn empty() -> BoxBody<Bytes, hyper::Error> {
    Empty::<Bytes>::new()
        .map_err(|never| match never {})
        .boxed()
}

pub(super) fn full<T: Into<Bytes>>(chunk: T) -> BoxBody<Bytes, hyper::Error> {
    Full::new(chunk.into())
        .map_err(|never| match never {})
        .boxed()
}

pub(crate) struct WebServer {
    normfs: Arc<NormFS>,
    static_path_override: Option<PathBuf>,
    enrollment: Enrollment,
}

// Routes taken from `software/station/clients/station-viewer/src/App.tsx`.
const SPA_ROUTE_ALLOWLIST: [&str; 6] = [
    "/",
    "/history",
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

    async fn handle_client(
        self: Arc<Self>,
        mut req: Request<Incoming>,
    ) -> Result<Response<BoxBody<Bytes, hyper::Error>>, Box<dyn Error + Send + Sync>> {
        if req.uri().path() == "/api/cloud-setup" {
            return Ok(super::enrollment::handle(&self.enrollment, req).await);
        }
        if fastwebsockets::upgrade::is_upgrade_request(&req) {
            let (response, fut) = fastwebsockets::upgrade::upgrade(&mut req)?;
            let normfs = self.normfs.clone();

            tokio::spawn(async move {
                let upgraded = match fut.await {
                    Ok(upgraded) => upgraded,
                    Err(e) => {
                        log::error!("WebSocket upgrade error: {e:#}");
                        return;
                    }
                };

                static CLIENT_COUNTER: AtomicU64 = AtomicU64::new(1);
                let client_id = format!("ws-{}", CLIENT_COUNTER.fetch_add(1, Ordering::Relaxed));
                if let Err(e) =
                    normfs::server::websocket::handle_websocket(upgraded, normfs, client_id).await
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

        let is_get_or_head =
            req.method() == hyper::Method::GET || req.method() == hyper::Method::HEAD;
        if is_get_or_head
            && Self::is_spa_route(uri_path)
            && let Some(content) = Asset::get("index.html")
        {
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

    pub(crate) fn new(
        normfs: Arc<NormFS>,
        static_path_override: Option<PathBuf>,
        enrollment: Enrollment,
    ) -> Arc<Self> {
        Arc::new(Self {
            normfs,
            static_path_override,
            enrollment,
        })
    }

    pub(crate) fn spawn_pairing_worker(
        self: &Arc<Self>,
        stopping: Arc<AtomicBool>,
    ) -> tokio::task::JoinHandle<()> {
        let worker = self.clone();
        tokio::spawn(async move {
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
        })
    }

    pub(crate) async fn serve_stream<S>(self: Arc<Self>, stream: S)
    where
        S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static,
    {
        let hyper_service = hyper::service::service_fn(move |req: Request<Incoming>| {
            self.clone().handle_client(req)
        });
        if let Err(e) = auto::Builder::new(TokioExecutor::new())
            .serve_connection_with_upgrades(TokioIo::new(stream), hyper_service)
            .await
        {
            log::debug!("HTTP/WebSocket stream closed: {e:#}");
        }
    }
}

pub(crate) async fn run_tcp_listener(
    listener: TcpListener,
    server: Arc<WebServer>,
    shutdown: Arc<AtomicBool>,
) -> Result<(), Box<dyn Error + Send + Sync>> {
    log::info!("WebSocket server listening on {}", listener.local_addr()?);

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
                if let Ok((stream, _)) = res {
                    // Replies are small and back to back; Nagle would hold each one
                    // until the previous one is ACKed.
                    if let Err(e) = stream.set_nodelay(true) {
                        log::warn!("failed to set TCP_NODELAY: {e}");
                    }
                    let server = server.clone();
                    tokio::spawn(async move {
                        server.serve_stream(stream).await;
                    });
                }
            }
        }
    }

    Ok(())
}

#[allow(dead_code)]
pub async fn start_server(
    listener: TcpListener,
    normfs: Arc<NormFS>,
    shutdown: Arc<AtomicBool>,
    static_path_override: Option<PathBuf>,
    enrollment: Enrollment,
) -> Result<(), Box<dyn Error + Send + Sync>> {
    let server = WebServer::new(normfs, static_path_override, enrollment);
    let pairing = server.spawn_pairing_worker(shutdown.clone());
    let res = run_tcp_listener(listener, server, shutdown).await;
    pairing.abort();
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use fastwebsockets::{OpCode, Role, WebSocket};

    #[tokio::test]
    async fn embedded_asset_reaches_the_cloud_through_a_buffered_transport() {
        let (station, cloud) = tokio::io::duplex(1 << 20);
        let station = tokio::io::BufWriter::with_capacity(1 << 20, station);
        send_embedded_asset(
            WebSocket::after_handshake(station, Role::Client),
            "index.html",
            false,
        )
        .await
        .unwrap();

        let mut cloud = WebSocket::after_handshake(cloud, Role::Server);
        let frame = cloud.read_frame().await.unwrap();
        let asset = Asset::get("index.html").unwrap();
        assert_eq!(frame.opcode, OpCode::Binary);
        assert!(frame.fin);
        assert_eq!(frame.payload[0], 1);
        assert_eq!(&frame.payload[1..], asset.data.as_ref());
    }

    #[tokio::test(start_paused = true)]
    async fn a_cloud_reader_slower_than_ten_seconds_still_receives_the_whole_asset() {
        use tokio::io::AsyncReadExt;
        let asset = Asset::get("index.html").unwrap();
        let chunk = asset.data.len() / 20 + 1;
        let (station, mut cloud) = tokio::io::duplex(chunk);
        let sent = tokio::spawn(async move {
            send_embedded_asset(
                WebSocket::after_handshake(station, Role::Client),
                "index.html",
                false,
            )
            .await
        });
        let mut received = Vec::new();
        let mut buffer = vec![0; chunk];
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            match cloud.read(&mut buffer).await.unwrap() {
                0 => break,
                n => received.extend_from_slice(&buffer[..n]),
            }
        }
        sent.await.unwrap().unwrap();
        let mut cloud = WebSocket::after_handshake(std::io::Cursor::new(received), Role::Server);
        let frame = cloud.read_frame().await.unwrap();
        assert_eq!(frame.payload[0], 1);
        assert_eq!(&frame.payload[1..], asset.data.as_ref());
    }
}
