use crate::cloud::enrollment::Enrollment;
use crate::web::content_encoding;
use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Full, combinators::BoxBody};
use hyper::{Method, Request, Response, StatusCode, body::Incoming, header};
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

pub(crate) async fn send_embedded_asset(
    mut socket: fastwebsockets::WebSocket<hyper_util::rt::TokioIo<hyper::upgrade::Upgraded>>,
    path: &str,
) -> anyhow::Result<()> {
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
    let data = asset
        .as_ref()
        .map(|asset| asset.data.as_ref())
        .unwrap_or_default();
    let mut payload = Vec::with_capacity(data.len() + 1);
    payload.push(u8::from(asset.is_some()));
    payload.extend_from_slice(data);
    tokio::time::timeout(
        std::time::Duration::from_secs(10),
        socket.write_frame(fastwebsockets::Frame::binary(payload.into())),
    )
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

fn viewer_page_request<B>(req: &Request<B>) -> bool {
    req.uri().path() == "/" && matches!(*req.method(), Method::GET | Method::HEAD)
}

fn allow_cloud_viewer_check<B>(
    response: &mut Response<B>,
    caller: Option<&header::HeaderValue>,
    identity: Option<(String, String)>,
) {
    if response.status() != StatusCode::OK {
        return;
    }
    let headers = response.headers_mut();
    headers.append(header::VARY, header::HeaderValue::from_static("Origin"));
    let Some((origin, id)) = identity else { return };
    let Some(allowed) = caller.filter(|value| value.as_bytes() == origin.as_bytes()) else {
        return;
    };
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed.clone());
    headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        header::HeaderValue::from_static("X-Station-Id"),
    );
    headers.insert(
        "x-station-id",
        header::HeaderValue::from_str(&id).expect("hex station ID"),
    );
}

struct WebServer {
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
        req: Request<Incoming>,
    ) -> Result<Response<BoxBody<Bytes, hyper::Error>>, Box<dyn Error + Send + Sync>> {
        if viewer_page_request(&req) && !fastwebsockets::upgrade::is_upgrade_request(&req) {
            let origin = req.headers().get(header::ORIGIN).cloned();
            let identity = origin
                .as_ref()
                .and_then(|_| self.enrollment.direct_viewer_identity());
            let mut response = self.serve_request(req).await?;
            allow_cloud_viewer_check(&mut response, origin.as_ref(), identity);
            return Ok(response);
        }
        self.serve_request(req).await
    }

    async fn serve_request(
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
}

pub async fn start_server(
    listener: TcpListener,
    normfs: Arc<NormFS>,
    shutdown: Arc<AtomicBool>,
    static_path_override: Option<PathBuf>,
    enrollment: Enrollment,
) -> Result<(), Box<dyn Error + Send + Sync>> {
    log::info!("WebSocket server listening on {}", listener.local_addr()?);
    let server = Arc::new(WebServer {
        normfs,
        static_path_override,
        enrollment,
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
                if let Ok((stream, _)) = res {
                    // Replies are small and back to back; Nagle would hold each one
                    // until the previous one is ACKed.
                    if let Err(e) = stream.set_nodelay(true) {
                        log::warn!("failed to set TCP_NODELAY: {e}");
                    }
                    let server = server.clone();
                    let hyper_service =
                        hyper::service::service_fn(move |req: Request<Incoming>| server.clone().handle_client(req));

                    tokio::spawn(async move {
                        if let Err(e) = auto::Builder::new(TokioExecutor::new())
                            .serve_connection_with_upgrades(TokioIo::new(stream), hyper_service)
                            .await
                        {
                            log::error!("failed to serve connection: {e:#}");
                        }
                    });
                }
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_configured_cloud_can_read_the_viewer_page_identity() {
        let origin = "https://cloud.example";
        let id = "11".repeat(32);
        for (caller, configured, status, allowed) in [
            (Some(origin), true, StatusCode::OK, true),
            (Some(origin), true, StatusCode::NOT_FOUND, false),
            (Some(origin), false, StatusCode::OK, false),
            (
                Some("https://cloud.example.invalid"),
                true,
                StatusCode::OK,
                false,
            ),
            (None, true, StatusCode::OK, false),
        ] {
            let mut response = Response::builder()
                .status(status)
                .header(header::VARY, "Accept-Encoding")
                .body(())
                .unwrap();
            let caller = caller.map(header::HeaderValue::from_static);
            allow_cloud_viewer_check(
                &mut response,
                caller.as_ref(),
                configured.then(|| (origin.to_owned(), id.clone())),
            );
            let headers = response.headers();
            assert!(
                headers
                    .get_all(header::VARY)
                    .iter()
                    .any(|value| value == "Accept-Encoding")
            );
            if allowed {
                assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], origin);
                assert_eq!(
                    headers[header::ACCESS_CONTROL_EXPOSE_HEADERS],
                    "X-Station-Id"
                );
                assert_eq!(headers["x-station-id"], id.as_str());
            } else {
                assert!(!headers.contains_key("x-station-id"));
                assert!(!headers.contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));
            }
        }
        for (method, path, eligible) in [
            (Method::HEAD, "/", true),
            (Method::GET, "/", true),
            (Method::POST, "/", false),
            (Method::GET, "/api/cloud-setup", false),
            (Method::HEAD, "/logo.svg", false),
        ] {
            let request = Request::builder()
                .method(method)
                .uri(path)
                .body(())
                .unwrap();
            assert_eq!(viewer_page_request(&request), eligible);
        }
    }
}
