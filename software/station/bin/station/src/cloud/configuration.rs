use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, ensure};
use normfs::{CloudSettings, NormFS, PreparedOffload};
use serde_json::Value;
use sha2::{Digest, Sha256};
use station_iface::config::{CloudConfig, Config};
use tokio::sync::{Mutex, watch};

use super::{
    Client,
    enrollment::{Enrollment, wire, write_yaml},
    register::{Registration, StationIdentity},
};
use crate::{NormFsPersistenceMode, upload_settings};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use prost::Message;

#[derive(PartialEq, Eq)]
struct RegistrationIdentity {
    origin: String,
    token_digest: [u8; 32],
    name: String,
}

impl From<&CloudConfig> for RegistrationIdentity {
    fn from(config: &CloudConfig) -> Self {
        Self {
            origin: config.origin.clone(),
            token_digest: Sha256::digest(config.token.as_bytes()).into(),
            name: config.name.clone(),
        }
    }
}

const FIRST_RETRY_DELAY: Duration = Duration::from_secs(6);
const MAX_RETRY_DELAY: Duration = Duration::from_secs(60);

struct Rejected {
    bytes: Vec<u8>,
    delay: Duration,
    retry_at: Instant,
}

struct Applied {
    registration: Option<RegistrationIdentity>,
    uploads: Option<CloudSettings>,
    excluded: Vec<String>,
}

struct Candidate {
    applied: Applied,
    registration: Option<Option<Arc<Client>>>,
    uploads: Option<PreparedOffload>,
}

pub(crate) struct Configuration {
    path: PathBuf,
    mode: NormFsPersistenceMode,
    normfs: Arc<NormFS>,
    station: StationIdentity,
    clients: watch::Sender<Option<Arc<Client>>>,
    applied: Mutex<Applied>,
}

impl Configuration {
    pub(crate) fn new(
        path: PathBuf,
        mode: NormFsPersistenceMode,
        normfs: Arc<NormFS>,
        station: StationIdentity,
        clients: watch::Sender<Option<Arc<Client>>>,
        initial: &Config,
    ) -> Result<Self> {
        let upload = upload_settings(mode, initial).map_err(|error| anyhow!(error.to_string()))?;
        Ok(Self {
            path,
            mode,
            clients,
            applied: Mutex::new(Applied {
                registration: initial.cloud.as_ref().map(RegistrationIdentity::from),
                excluded: upload.exclude.to_vec(),
                uploads: if normfs.offload_active() {
                    upload.settings
                } else {
                    None
                },
            }),
            normfs,
            station,
        })
    }

    pub(super) fn registration(&self) -> Option<Arc<Client>> {
        self.clients.borrow().clone()
    }

    pub(crate) async fn watch(&self) {
        tokio::join!(self.watch_config(), self.watch_release());
    }

    async fn watch_release(&self) {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            if let Err(error) = self.check_release().await {
                log::warn!("Could not check Cloud station release: {error}");
            }
        }
    }

    async fn watch_config(&self) {
        let mut interval = tokio::time::interval(Duration::from_secs(3));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut last_error = None;
        let mut rejected: Option<Rejected> = None;
        loop {
            interval.tick().await;
            let bytes = match self.read().await {
                Ok(bytes) => bytes,
                Err(error) => {
                    let error = error.to_string();
                    if last_error.as_ref() != Some(&error) {
                        log::warn!("Could not apply saved Cloud settings: {error}");
                    }
                    last_error = Some(error);
                    continue;
                }
            };
            // Rejected settings are checked again with backoff; an edit is checked at once.
            if rejected
                .as_ref()
                .is_some_and(|failed| failed.bytes == bytes && Instant::now() < failed.retry_at)
            {
                continue;
            }
            match self.reload_from(&bytes).await {
                Ok(()) => {
                    last_error = None;
                    rejected = None;
                }
                Err(error) => {
                    let error = error.to_string();
                    if last_error.as_ref() != Some(&error) {
                        log::warn!("Could not apply saved Cloud settings: {error}");
                    }
                    last_error = Some(error);
                    let delay = match rejected {
                        Some(failed) if failed.bytes == bytes => {
                            (failed.delay * 2).min(MAX_RETRY_DELAY)
                        }
                        _ => FIRST_RETRY_DELAY,
                    };
                    rejected = Some(Rejected {
                        bytes,
                        delay,
                        retry_at: Instant::now() + delay,
                    });
                }
            }
        }
    }

    async fn check_release(&self) -> Result<()> {
        let Some(client) = self.registration() else {
            return Ok(());
        };
        // A release no longer has a persistent transport to disconnect.
        // Confirm it with the original HTTPS issuer even after a successful registration.
        let bytes = self.read().await?;
        let config: Config = parse(&bytes)?;
        let Some(cloud) = config.cloud else {
            return Ok(());
        };
        let identity = RegistrationIdentity::from(&cloud);
        if self.applied.lock().await.registration.as_ref() != Some(&identity) {
            return Ok(());
        }
        let id = bytes::Bytes::copy_from_slice(self.station.mesh_id.as_bytes());
        let trx = bytes::Bytes::copy_from_slice(uuid::Uuid::new_v4().as_bytes());
        let request = wire::ClientRequest {
            trx: trx.clone(),
            user: Some(wire::UserRequest {
                station_pair: Some(wire::StationPairRequest {
                    action: wire::StationPairAction::SpaCheck as i32,
                    station_id: id.clone(),
                    device_secret: URL_SAFE_NO_PAD.decode(&cloud.token)?.into(),
                    ..Default::default()
                }),
                ..Default::default()
            }),
        };
        // Check the credential only with the HTTPS origin that issued it.
        if super::parse_origin(&cloud.origin, false)? != client.origin {
            return Ok(());
        }
        let response = Enrollment::send_to(
            &client.http,
            &client.origin,
            &request.encode_to_vec(),
            &trx,
            &[],
        )
        .await?;
        let released = response.station_pair.is_some_and(|r| {
            r.result == wire::StationPairResult::SprReleased as i32 && r.station_id == id
        });
        if !released {
            return Ok(());
        }
        let mut applied = self.applied.lock().await;
        if applied.registration.as_ref() != Some(&identity) || self.read().await? != bytes {
            return Ok(());
        }
        let mut yaml: Value = parse(&bytes)?;
        yaml.as_object_mut()
            .context("station configuration must be a mapping")?
            .shift_remove("cloud");
        let config =
            typed(&yaml).map_err(|_| anyhow!("invalid Station configuration after release"))?;
        let candidate = self.prepare(config, &applied).await?;
        if self.read().await? != bytes {
            return Ok(());
        }
        let stops_uploads = applied.uploads.is_some() && candidate.applied.uploads.is_none();
        write_yaml(&self.path, &yaml, true)?;
        self.publish(candidate, &mut applied);
        log::info!("Cloud released this station; ready to pair");
        if stops_uploads && matches!(self.mode, NormFsPersistenceMode::Durable) {
            log::warn!(
                "Cloud uploads stopped with the release. Queues that uploaded keep their pending \
                 files on disk beyond --max-queue-disk-size until an upload destination is set again"
            );
        }
        Ok(())
    }

    #[cfg(test)]
    async fn reload(&self) -> Result<()> {
        let bytes = self.read().await?;
        self.reload_from(&bytes).await
    }

    async fn reload_from(&self, bytes: &[u8]) -> Result<()> {
        let mut applied = self.applied.lock().await;
        let config = parse(bytes)?;
        let candidate = self.prepare(config, &applied).await?;
        if (candidate.registration.is_some() || candidate.uploads.is_some())
            && self.read().await? != bytes
        {
            return Ok(());
        }
        self.publish(candidate, &mut applied);
        Ok(())
    }

    pub(super) async fn enroll(&self, mut cloud: CloudConfig) -> Result<()> {
        let mut applied = self.applied.lock().await;
        let bytes = self.read().await?;
        let mut yaml: Value = parse(&bytes)?;
        let mapping = yaml
            .as_object_mut()
            .context("station configuration must be a mapping")?;
        ensure!(
            !mapping.get("cloud").is_some_and(|value| !value.is_null()),
            "cloud configuration already exists"
        );
        if cloud.upload {
            cloud.exclude.clone_from(&applied.excluded);
        }
        mapping.insert("cloud".into(), serde_json::to_value(cloud)?);
        let config =
            typed(&yaml).map_err(|_| anyhow!("Station configuration has invalid settings"))?;
        let candidate = self.prepare(config, &applied).await?;
        ensure!(
            bytes == self.read().await?,
            "Station configuration changed during enrollment"
        );
        write_yaml(&self.path, &yaml, true).context("cannot save cloud configuration")?;
        self.publish(candidate, &mut applied);
        Ok(())
    }

    async fn read(&self) -> Result<Vec<u8>> {
        tokio::fs::read(&self.path)
            .await
            .context("cannot read station configuration")
    }

    async fn prepare(&self, config: Config, current: &Applied) -> Result<Candidate> {
        let selected =
            upload_settings(self.mode, &config).map_err(|error| anyhow!(error.to_string()))?;
        let mut uploads = None;
        let next_excluded = selected.exclude.to_vec();
        let exclusions_changed = next_excluded != current.excluded;
        if selected.settings != current.uploads || exclusions_changed && selected.settings.is_some()
        {
            let filter =
                crate::upload_filter(&next_excluded).map_err(|error| anyhow!(error.to_string()))?;
            uploads = Some(
                self.normfs
                    .prepare_offload_excluding(selected.settings.as_ref(), &filter)
                    .await?,
            );
        }
        let identity = config.cloud.as_ref().map(RegistrationIdentity::from);
        let registration = if identity == current.registration {
            None
        } else {
            let client = config.cloud.as_ref().map(Client::new).transpose()?;
            if let Some(client) = &client {
                let registration = Registration::new(client, &self.station)?;
                client
                    .register(&registration)
                    .await
                    .map_err(|failure| failure.error)?;
            }
            Some(client.map(Arc::new))
        };
        Ok(Candidate {
            applied: Applied {
                registration: identity,
                uploads: selected.settings,
                excluded: next_excluded,
            },
            registration,
            uploads,
        })
    }

    fn publish(&self, candidate: Candidate, current: &mut Applied) {
        if let Some(uploads) = candidate.uploads {
            uploads.apply();
            log::info!("Applied station upload settings");
        }
        if let Some(client) = candidate.registration {
            self.clients.send_replace(client);
        }
        *current = candidate.applied;
    }
}

fn parse<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T> {
    serde_saphyr::from_slice(bytes).map_err(|error| match error.location() {
        Some(at) => anyhow!("Invalid Station configuration on line {}", at.line()),
        None => anyhow!("Invalid Station configuration"),
    })
}

/// Reads the edited document the way the next load will: from the YAML it is saved as.
fn typed(yaml: &Value) -> Result<Config> {
    Ok(serde_saphyr::from_str(&serde_saphyr::to_string(yaml)?)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reload_rejects_http_before_contacting_the_upload_endpoint() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("station.yaml");
        let fs = NormFS::new(
            dir.path().join("data"),
            normfs::NormFsSettings {
                live_offload: true,
                ..Default::default()
            },
        )
        .await
        .unwrap();
        let (clients, _) = watch::channel(None);
        let mut config = Config::default();
        let station = StationIdentity::new(&fs, &dir.path().join("data"));
        let configuration = Configuration::new(
            path.clone(),
            NormFsPersistenceMode::Durable,
            Arc::new(fs),
            station,
            clients,
            &config,
        )
        .unwrap();
        config.cloud = Some(CloudConfig {
            origin: format!("http://{}", listener.local_addr().unwrap()),
            token: "fixture-token".into(),
            name: "Test station".into(),
            upload: true,
            exclude: Vec::new(),
        });
        write_yaml(&path, &config, false).unwrap();
        tokio::select! {
            result = configuration.reload() => {
                let error = result.unwrap_err();
                assert!(error.to_string().contains("HTTPS"));
            }
            result = listener.accept() => panic!("rejected config contacted HTTP listener: {result:?}"),
        }
        assert!(
            tokio::time::timeout(Duration::from_millis(50), listener.accept())
                .await
                .is_err()
        );
    }
}
