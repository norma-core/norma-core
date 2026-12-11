pub(crate) mod configuration;
mod connect;
pub(crate) mod enrollment;
#[cfg(test)]
mod enrollment_tests;
mod register;

use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use fastwebsockets::OpCode;
use normfs::NormFS;
use prost::Message;
use sha2::{Digest, Sha256};
use station_iface::config::CloudConfig;
use tokio::task::JoinSet;
use uuid::Uuid;

mod proto {
    include!(concat!(env!("OUT_DIR"), "/cloud_station.rs"));
}

const MAX_CHANNELS: usize = 16;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_REQUEST: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RelayState {
    Connecting,
    Online,
    Retrying,
    Stopped,
}

pub struct Client {
    state: parking_lot::Mutex<RelayState>,
    origin: url::Url,
    authorization: hyper::header::HeaderValue,
    digest: [u8; 32],
    name: String,
    http: reqwest::Client,
    tls: tokio_rustls::TlsConnector,
}

struct Failure {
    retry: bool,
    error: anyhow::Error,
}
impl Failure {
    fn retry(error: impl Into<anyhow::Error>) -> Self {
        Self {
            retry: true,
            error: error.into(),
        }
    }
    fn stop(error: impl Into<anyhow::Error>) -> Self {
        Self {
            retry: false,
            error: error.into(),
        }
    }
}

pub(crate) async fn run_configured(
    normfs: Arc<NormFS>,
    mut clients: tokio::sync::watch::Receiver<Option<Arc<Client>>>,
) {
    loop {
        let client = clients.borrow_and_update().clone();
        if let Some(client) = client {
            tokio::select! {
                result = clients.changed() => {
                    if result.is_err() { return; }
                    continue;
                }
                () = client.run(normfs.clone()) => {}
            }
        }
        if clients.changed().await.is_err() {
            return;
        }
    }
}

impl Client {
    pub fn new(config: &CloudConfig) -> anyhow::Result<Self> {
        Self::new_inner(config, false)
    }

    fn new_inner(config: &CloudConfig, allow_plaintext: bool) -> anyhow::Result<Self> {
        let origin = parse_origin(&config.origin, allow_plaintext)?;
        anyhow::ensure!(
            !config.name.is_empty()
                && config.name.trim() == config.name
                && config.name.len() <= 160
                && !config.name.chars().any(char::is_control),
            "cloud.name must be 1–160 UTF-8 bytes without surrounding whitespace or control characters"
        );
        let token = URL_SAFE_NO_PAD
            .decode(&config.token)
            .map_err(|_| anyhow::anyhow!("cloud.token must be a cloud API token"))?;
        anyhow::ensure!(
            token.len() == 64 && URL_SAFE_NO_PAD.encode(&token) == config.token,
            "cloud.token must be a cloud API token"
        );
        let mut authorization =
            hyper::header::HeaderValue::from_str(&format!("Bearer {}", config.token))?;
        authorization.set_sensitive(true);
        let mut roots = tokio_rustls::rustls::RootCertStore::from_iter(
            webpki_roots::TLS_SERVER_ROOTS.iter().cloned(),
        );
        roots.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
        let tls = tokio_rustls::rustls::ClientConfig::builder_with_provider(Arc::new(
            tokio_rustls::rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()?
        .with_root_certificates(roots)
        .with_no_client_auth();
        Ok(Self {
            state: parking_lot::Mutex::new(RelayState::Connecting),
            origin,
            authorization,
            digest: Sha256::digest(&token).into(),
            name: config.name.clone(),
            http: reqwest::Client::builder()
                .https_only(!allow_plaintext)
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(CONNECT_TIMEOUT)
                .timeout(Duration::from_secs(30))
                .build()?,
            tls: tokio_rustls::TlsConnector::from(Arc::new(tls)),
        })
    }

    pub async fn run(self: Arc<Self>, normfs: Arc<NormFS>) {
        let mut registration = match register::Registration::new(&self, &normfs) {
            Ok(registration) => registration,
            Err(error) => {
                *self.state.lock() = RelayState::Stopped;
                log::error!("Cloud station could not sign registration: {error}");
                return;
            }
        };
        let mut delay = Duration::from_secs(1);
        loop {
            if let Err(error) = registration.refresh_if_expired(&self, &normfs, Instant::now()) {
                *self.state.lock() = RelayState::Stopped;
                log::error!("Cloud station could not renew registration: {error}");
                return;
            }
            match self.register(&registration).await {
                Ok(()) => break,
                Err(failure) if !failure.retry => {
                    *self.state.lock() = RelayState::Stopped;
                    log::error!(
                        "Cloud registration stopped; check the saved configuration: {}",
                        failure.error
                    );
                    return;
                }
                Err(failure) => {
                    *self.state.lock() = RelayState::Retrying;
                    log::warn!(
                        "Cloud registration failed; retry in {} seconds: {}",
                        delay.as_secs(),
                        failure.error
                    );
                    tokio::time::sleep(delay).await;
                    delay = (delay * 2).min(Duration::from_secs(30));
                }
            }
        }
        delay = Duration::from_secs(1);
        loop {
            let started = Instant::now();
            let failure = self.control(normfs.clone(), &registration.path).await;
            if !failure.retry {
                *self.state.lock() = RelayState::Stopped;
                log::error!(
                    "Cloud connection stopped; check access and restart: {}",
                    failure.error
                );
                return;
            }
            *self.state.lock() = RelayState::Retrying;
            if started.elapsed() > Duration::from_secs(60) {
                delay = Duration::from_secs(1);
            }
            log::warn!(
                "Cloud station disconnected; reconnect in {} seconds: {}",
                delay.as_secs(),
                failure.error
            );
            tokio::time::sleep(delay).await;
            delay = (delay * 2).min(Duration::from_secs(30));
        }
    }

    async fn control(self: &Arc<Self>, normfs: Arc<NormFS>, path: &str) -> Failure {
        let mut control = match self.connect(&format!("{path}/connect")).await {
            Ok(control) => control,
            Err(failure) => return failure,
        };
        control.set_max_message_size(1024);
        *self.state.lock() = RelayState::Online;
        log::info!("Cloud station connected (path: {path})");
        let mut channels = JoinSet::new();
        loop {
            let frame = match tokio::time::timeout(READ_TIMEOUT, control.read_frame()).await {
                Ok(Ok(frame)) => frame,
                Ok(Err(error)) => return Failure::retry(error),
                Err(error) => return Failure::retry(error),
            };
            while let Some(done) = channels.try_join_next() {
                match done {
                    Ok(Ok(())) => {}
                    Ok(Err(error)) => log::warn!("Cloud data channel ended: {error}"),
                    Err(error) => log::warn!("Cloud data channel task failed: {error}"),
                }
            }
            match frame.opcode {
                OpCode::Ping | OpCode::Pong => continue,
                OpCode::Close => {
                    return Failure::retry(anyhow::anyhow!("control connection closed"));
                }
                OpCode::Binary if frame.fin => {}
                _ => return Failure::stop(anyhow::anyhow!("invalid cloud control frame")),
            }
            let open = match proto::CloudMessage::decode(frame.payload.as_ref())
                .ok()
                .and_then(|message| message.open)
            {
                Some(open) => open,
                None => return Failure::stop(anyhow::anyhow!("invalid cloud open message")),
            };
            let id = match Uuid::from_slice(&open.id) {
                Ok(id) if valid_uuid(id) => id,
                _ => return Failure::stop(anyhow::anyhow!("invalid cloud connection UUID")),
            };
            if channels.len() >= MAX_CHANNELS {
                log::warn!("Cloud data channel {id} skipped: {MAX_CHANNELS} channels already open");
                continue;
            }
            let client = self.clone();
            let normfs = normfs.clone();
            let path = format!("{path}/channels/{id}");
            channels.spawn(async move {
                let ws = client
                    .connect(&path)
                    .await
                    .map_err(|failure| failure.error)?;
                if !open.asset_path.is_empty() {
                    return crate::web::server::send_embedded_asset(
                        ws,
                        &open.asset_path,
                        open.accept_gzip,
                    )
                    .await;
                }
                // Cloud enforces token access on every raw request; the same handler
                // serves local sockets and carries the original NormFS protocol.
                normfs::server::websocket::handle_websocket(ws, normfs, format!("cloud:{id}"))
                    .await
                    .map_err(anyhow::Error::from_boxed)
            });
        }
    }
}

pub(crate) fn parse_origin(raw: &str, allow_plaintext: bool) -> anyhow::Result<url::Url> {
    let origin = url::Url::parse(raw)
        .map_err(|_| anyhow::anyhow!("cloud.origin must be an HTTPS origin"))?;
    anyhow::ensure!(
        (origin.scheme() == "https" || (allow_plaintext && origin.scheme() == "http"))
            && origin.host_str().is_some()
            && origin.path() == "/"
            && origin.query().is_none()
            && origin.fragment().is_none()
            && origin.username().is_empty()
            && origin.password().is_none(),
        "cloud.origin must contain only an HTTPS scheme, host and optional port"
    );
    Ok(origin)
}

fn valid_uuid(id: Uuid) -> bool {
    !id.is_nil()
        && id.get_variant() == uuid::Variant::RFC4122
        && (1..=8).contains(&id.get_version_num())
}

#[cfg(test)]
mod tests;
