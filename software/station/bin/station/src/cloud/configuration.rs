use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result, anyhow, ensure};
use normfs::{CloudSettings, NormFS, PreparedOffload};
use serde_yaml::Value;
use sha2::{Digest, Sha256};
use station_iface::config::{CloudConfig, Config};
use tokio::sync::{Mutex, watch};

use super::{Client, enrollment::write_yaml, register::Registration};
use crate::{NormFsPersistenceMode, upload_settings};

#[derive(PartialEq, Eq)]
struct RelayIdentity {
    origin: String,
    token_digest: [u8; 32],
    name: String,
}

impl From<&CloudConfig> for RelayIdentity {
    fn from(config: &CloudConfig) -> Self {
        Self {
            origin: config.origin.clone(),
            token_digest: Sha256::digest(config.token.as_bytes()).into(),
            name: config.name.clone(),
        }
    }
}

struct Applied {
    relay: Option<RelayIdentity>,
    uploads: Option<CloudSettings>,
    excluded: Vec<String>,
}

struct Candidate {
    applied: Applied,
    relay: Option<Option<Arc<Client>>>,
    uploads: Option<PreparedOffload>,
}

pub(crate) struct Configuration {
    path: PathBuf,
    mode: NormFsPersistenceMode,
    normfs: Arc<NormFS>,
    connector: watch::Sender<Option<Arc<Client>>>,
    applied: Mutex<Applied>,
}

impl Configuration {
    pub(crate) fn new(
        path: PathBuf,
        mode: NormFsPersistenceMode,
        normfs: Arc<NormFS>,
        connector: watch::Sender<Option<Arc<Client>>>,
        initial: &Config,
    ) -> Result<Self> {
        let upload = upload_settings(mode, initial).map_err(|error| anyhow!(error.to_string()))?;
        Ok(Self {
            path,
            mode,
            connector,
            applied: Mutex::new(Applied {
                relay: initial.cloud.as_ref().map(RelayIdentity::from),
                excluded: upload.exclude.to_vec(),
                uploads: if normfs.offload_active() {
                    upload.settings
                } else {
                    None
                },
            }),
            normfs,
        })
    }

    pub(super) fn relay(&self) -> Option<Arc<Client>> {
        self.connector.borrow().clone()
    }

    pub(crate) async fn watch(&self) {
        let mut interval = tokio::time::interval(Duration::from_secs(3));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut last_error = None;
        loop {
            interval.tick().await;
            match self.reload().await {
                Ok(()) => last_error = None,
                Err(error) => {
                    let error = error.to_string();
                    if last_error.as_ref() != Some(&error) {
                        log::warn!("Could not apply saved Cloud settings: {error}");
                    }
                    last_error = Some(error);
                }
            }
        }
    }

    async fn reload(&self) -> Result<()> {
        let mut applied = self.applied.lock().await;
        let bytes = self.read().await?;
        let config = parse(&bytes)?;
        let candidate = self.prepare(config, &applied).await?;
        if (candidate.relay.is_some() || candidate.uploads.is_some()) && self.read().await? != bytes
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
            .as_mapping_mut()
            .context("station configuration must be a mapping")?;
        let field = Value::String("cloud".into());
        ensure!(
            !mapping.get(&field).is_some_and(|value| !value.is_null()),
            "cloud configuration already exists"
        );
        if cloud.upload {
            cloud.exclude.clone_from(&applied.excluded);
        }
        mapping.insert(field, serde_yaml::to_value(cloud)?);
        let config = serde_yaml::from_value(yaml.clone())
            .map_err(|_| anyhow!("Station configuration has invalid settings"))?;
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
        let identity = config.cloud.as_ref().map(RelayIdentity::from);
        let relay = if identity == current.relay {
            None
        } else {
            let client = config.cloud.as_ref().map(Client::new).transpose()?;
            if let Some(client) = &client {
                let registration = Registration::new(client, &self.normfs)?;
                client
                    .register(&registration)
                    .await
                    .map_err(|failure| failure.error)?;
            }
            Some(client.map(Arc::new))
        };
        Ok(Candidate {
            applied: Applied {
                relay: identity,
                uploads: selected.settings,
                excluded: next_excluded,
            },
            relay,
            uploads,
        })
    }

    fn publish(&self, candidate: Candidate, current: &mut Applied) {
        if let Some(uploads) = candidate.uploads {
            uploads.apply();
            log::info!("Applied station upload settings");
        }
        if let Some(client) = candidate.relay {
            self.connector.send_replace(client);
        }
        *current = candidate.applied;
    }
}

fn parse<T: serde::de::DeserializeOwned>(bytes: &[u8]) -> Result<T> {
    serde_yaml::from_slice(bytes).map_err(|error| match error.location() {
        Some(at) => anyhow!("Invalid Station configuration on line {}", at.line()),
        None => anyhow!("Invalid Station configuration"),
    })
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
        let (connector, _) = watch::channel(None);
        let mut config = Config::default();
        let configuration = Configuration::new(
            path.clone(),
            NormFsPersistenceMode::Durable,
            Arc::new(fs),
            connector,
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
