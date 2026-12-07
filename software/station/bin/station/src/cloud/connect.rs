use super::{CONNECT_TIMEOUT, Client, Failure, MAX_REQUEST};
use base64::{Engine, engine::general_purpose::STANDARD};
use bytes::Bytes;
use fastwebsockets::{WebSocket, WebSocketError};
use http_body_util::Empty;
use hyper::{Request, upgrade::Upgraded};
use hyper_util::rt::{TokioExecutor, TokioIo};
use sha1::{Digest, Sha1};
use tokio::net::TcpStream;

impl Client {
    pub(super) async fn connect(
        &self,
        path: &str,
    ) -> Result<WebSocket<TokioIo<Upgraded>>, Failure> {
        match tokio::time::timeout(CONNECT_TIMEOUT, self.upgrade(path)).await {
            Ok(result) => result.map_err(|error| {
                if matches!(
                    error.downcast_ref::<WebSocketError>(),
                    Some(WebSocketError::InvalidStatusCode(401 | 403))
                ) {
                    Failure::stop(error)
                } else {
                    Failure::retry(error)
                }
            }),
            Err(error) => Err(Failure::retry(error)),
        }
    }

    async fn upgrade(&self, path: &str) -> anyhow::Result<WebSocket<TokioIo<Upgraded>>> {
        let url = self.origin.join(path)?;
        let host = url
            .host_str()
            .unwrap()
            .trim_start_matches('[')
            .trim_end_matches(']');
        let stream = TcpStream::connect((host, url.port_or_known_default().unwrap())).await?;
        stream.set_nodelay(true)?;
        let key = fastwebsockets::handshake::generate_key();
        let expected = STANDARD.encode(Sha1::digest(format!(
            "{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        )));
        let mut request = Request::builder()
            .method("GET")
            .uri(url.as_str())
            .header(
                "Host",
                &url[url::Position::BeforeHost..url::Position::AfterPort],
            )
            .header("Upgrade", "websocket")
            .header("Connection", "Upgrade")
            .header("Sec-WebSocket-Key", key)
            .header("Sec-WebSocket-Version", "13")
            .header("Authorization", self.authorization.clone())
            .body(Empty::<Bytes>::new())?;
        if path.ends_with("/connect") {
            request.headers_mut().insert(
                "x-norm-station-viewer",
                hyper::header::HeaderValue::from_static("3"),
            );
        }
        let (mut ws, response) = if url.scheme() == "https" {
            let name = tokio_rustls::rustls::pki_types::ServerName::try_from(host.to_owned())?;
            let stream = self.tls.connect(name, stream).await?;
            fastwebsockets::handshake::client(&TokioExecutor::new(), request, stream).await?
        } else {
            fastwebsockets::handshake::client(&TokioExecutor::new(), request, stream).await?
        };
        anyhow::ensure!(
            response
                .headers()
                .get("Sec-WebSocket-Accept")
                .and_then(|v| v.to_str().ok())
                == Some(expected.as_str()),
            "invalid cloud WebSocket accept key"
        );
        ws.set_max_message_size(MAX_REQUEST);
        Ok(ws)
    }
}
