pub(crate) mod configuration;
pub(crate) mod enrollment;
#[cfg(test)]
mod enrollment_tests;
mod register;

use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
pub(crate) use register::StationIdentity;
use sha2::{Digest, Sha256};
use station_iface::config::CloudConfig;
use uuid::Uuid;

mod proto {
    include!(concat!(env!("OUT_DIR"), "/cloud_station.rs"));
}

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum RegistrationState {
    Registering,
    Registered,
    Retrying,
    Stopped,
}

pub(crate) type Registrations = tokio::sync::watch::Receiver<Option<Arc<Client>>>;

pub struct Client {
    viewer_peer: std::sync::OnceLock<ncmesh::NodeId>,
    state: parking_lot::Mutex<RegistrationState>,
    origin: url::Url,
    authorization: hyper::header::HeaderValue,
    digest: [u8; 32],
    name: String,
    http: reqwest::Client,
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

pub(crate) async fn run_configured(identity: StationIdentity, mut clients: Registrations) {
    loop {
        let client = clients.borrow_and_update().clone();
        if let Some(client) = client {
            if !identity.mesh_enabled {
                log::warn!(
                    "Mesh is off. Cloud registration and uploads use HTTPS. For remote Viewer \
                     and queue access, start Station with --mesh or set mesh.listen in YAML."
                );
            }
            tokio::select! {
                result = clients.changed() => {
                    if result.is_err() { return; }
                    continue;
                }
                () = client.run(&identity) => {}
            }
        }
        if clients.changed().await.is_err() {
            return;
        }
    }
}

impl Client {
    pub(crate) fn viewer_peer(&self) -> Option<ncmesh::NodeId> {
        self.viewer_peer.get().copied()
    }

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
        Ok(Self {
            viewer_peer: std::sync::OnceLock::new(),
            state: parking_lot::Mutex::new(RegistrationState::Registering),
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
        })
    }

    async fn run(&self, identity: &StationIdentity) {
        // A live configuration change has already registered before publication.
        if *self.state.lock() == RegistrationState::Registered {
            return;
        }
        let mut registration = match register::Registration::new(self, identity) {
            Ok(registration) => registration,
            Err(error) => {
                *self.state.lock() = RegistrationState::Stopped;
                log::error!("Cloud station could not sign registration: {error}");
                return;
            }
        };
        let mut delay = Duration::from_secs(1);
        loop {
            if let Err(error) = registration.refresh_if_expired(self, identity, Instant::now()) {
                *self.state.lock() = RegistrationState::Stopped;
                log::error!("Cloud station could not renew registration: {error}");
                return;
            }
            match self.register(&registration).await {
                Ok(()) => break,
                Err(failure) if !failure.retry => {
                    *self.state.lock() = RegistrationState::Stopped;
                    log::error!(
                        "Cloud registration stopped; check the saved configuration: {}",
                        failure.error
                    );
                    return;
                }
                Err(failure) => {
                    *self.state.lock() = RegistrationState::Retrying;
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

fn station_path(id: &[u8]) -> String {
    format!("/stations/{}", URL_SAFE_NO_PAD.encode(id))
}

fn valid_uuid(id: Uuid) -> bool {
    !id.is_nil()
        && id.get_variant() == uuid::Variant::RFC4122
        && (1..=8).contains(&id.get_version_num())
}

#[cfg(test)]
mod tests;
