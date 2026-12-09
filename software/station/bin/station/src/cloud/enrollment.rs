use anyhow::{Context, Result, ensure};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use bytes::Bytes;
use prost::Message;
use serde::{Deserialize, Serialize};
use station_iface::config::CloudConfig;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex;
use uuid::Uuid;

mod pairing;

pub(super) mod wire {
    include!(concat!(env!("OUT_DIR"), "/cloud_onboarding.rs"));
}

pub(crate) const CLOUD_ORIGIN: &str = "https://cloud.normacore.dev";
const RECOVERY_MS: u64 = 23 * 60 * 60 * 1000;

pub(crate) struct Enrollment {
    config_path: PathBuf,
    pending_path: PathBuf,
    origin: url::Url,
    existing_cloud: bool,
    configuration: Option<std::sync::Arc<super::configuration::Configuration>>,
    station_id: Bytes,
    http: reqwest::Client,
    lock: Mutex<()>,
    selection: Mutex<Option<Selection>>,
}

#[derive(Serialize, Deserialize)]
struct Pending {
    origin: String,
    name: String,
    upload: bool,
    session: Vec<u8>,
    team_id: Vec<u8>,
    request: Vec<u8>,
    started_at_ms: u64,
}

#[derive(Serialize)]
pub(crate) struct Challenge {
    pub id: String,
    pub expires_at_ms: u64,
    pub next_try_at_ms: u64,
}

#[derive(Clone, Serialize)]
pub(crate) struct Workspace {
    pub id: String,
    pub name: String,
}

struct Flow {
    session: Bytes,
    workspaces: Vec<Workspace>,
}

struct Selection {
    id: Uuid,
    name: String,
    upload: bool,
    flow: Flow,
    expires_at_ms: u64,
}

#[derive(Serialize)]
pub(crate) struct ConnectionDetails {
    station_url: String,
    relay: super::RelayState,
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub(crate) enum Status {
    Ready,
    Pairing {
        code: String,
        verification_url: String,
        expires_at_ms: u64,
    },
    Recover,
    Expired {
        station_name: String,
    },
    Configured(ConnectionDetails),
    Saved(ConnectionDetails),
    Select {
        flow_id: String,
        workspaces: Vec<Workspace>,
    },
    NoWorkspaces,
}

impl Enrollment {
    pub(crate) fn new(config_path: PathBuf, origin: &str, fs: &normfs::NormFS) -> Result<Self> {
        let origin = url::Url::parse(origin).context("invalid Cloud origin")?;
        ensure!(origin.scheme() == "https", "Cloud origin must use HTTPS");
        Self::with_origin(
            config_path,
            origin,
            super::register::station_id(
                &fs.get_instance_signing_key().bytes,
                super::proto::StationKeyType::SktMlDsa65,
            ),
        )
    }

    pub(super) fn with_origin(
        config_path: PathBuf,
        origin: url::Url,
        station_id: Bytes,
    ) -> Result<Self> {
        let allow_plaintext =
            cfg!(test) && matches!(origin.host(), Some(url::Host::Ipv4(ip)) if ip.is_loopback());
        ensure!(
            (origin.scheme() == "https" || (allow_plaintext && origin.scheme() == "http"))
                && origin.host().is_some()
                && origin.path() == "/"
                && origin.username().is_empty()
                && origin.password().is_none()
                && origin.query().is_none()
                && origin.fragment().is_none(),
            "Cloud origin must use HTTPS"
        );
        let mut pending = config_path.as_os_str().to_os_string();
        pending.push(".cloud-enrollment");
        let existing_cloud = has_cloud(&read_config(&config_path)?);
        if existing_cloud && let Err(error) = std::fs::remove_file(&pending) {
            if error.kind() != io::ErrorKind::NotFound {
                log::warn!("Could not remove completed station enrollment: {error}");
            }
        }
        Ok(Self {
            config_path,
            pending_path: pending.into(),
            origin,
            existing_cloud,
            configuration: None,
            station_id,
            http: reqwest::Client::builder()
                .https_only(!allow_plaintext)
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(10))
                .build()?,
            lock: Mutex::new(()),
            selection: Mutex::new(None),
        })
    }

    pub(crate) fn with_configuration(
        mut self,
        configuration: std::sync::Arc<super::configuration::Configuration>,
    ) -> Self {
        self.configuration = Some(configuration);
        self
    }

    async fn call(&self, user: wire::UserRequest, session: &[u8]) -> Result<wire::UserResponse> {
        let request = wire::ClientRequest {
            trx: Bytes::copy_from_slice(Uuid::new_v4().as_bytes()),
            user: Some(user),
        };
        self.send(&request.encode_to_vec(), &request.trx, session)
            .await
    }

    async fn send(&self, body: &[u8], trx: &[u8], session: &[u8]) -> Result<wire::UserResponse> {
        Self::send_to(&self.http, &self.origin, body, trx, session).await
    }

    pub(super) async fn send_to(
        http: &reqwest::Client,
        origin: &url::Url,
        body: &[u8],
        trx: &[u8],
        session: &[u8],
    ) -> Result<wire::UserResponse> {
        for attempt in 0..3 {
            match Self::attempt(http, origin, body, session).await {
                Ok(Some(encoded)) => {
                    let response = wire::ServerResponse::decode(encoded.as_slice())
                        .context("invalid Cloud response")?;
                    ensure!(
                        response.trx.as_ref() == trx,
                        "Cloud response transaction mismatch"
                    );
                    ensure!(response.status == 0, "Cloud refused the operation");
                    return response.user.context("missing Cloud account response");
                }
                Ok(None) | Err(_) if attempt < 2 => {
                    tokio::time::sleep(Duration::from_millis(200 * (attempt + 1))).await;
                }
                Ok(None) => anyhow::bail!("Cloud request could not be confirmed"),
                Err(error) => return Err(error.context("Cloud request could not be confirmed")),
            }
        }
        unreachable!()
    }

    async fn attempt(
        http: &reqwest::Client,
        origin: &url::Url,
        body: &[u8],
        session: &[u8],
    ) -> Result<Option<Vec<u8>>> {
        let mut request = http
            .post(origin.join("/exec")?)
            .header("Content-Type", "application/protobuf")
            .body(body.to_vec());
        if !session.is_empty() {
            request = request.bearer_auth(URL_SAFE_NO_PAD.encode(session));
        }
        let mut response = request.send().await?;
        if response.status().as_u16() != 200 {
            return Ok(None);
        }
        let mut out = Vec::new();
        while let Some(chunk) = response.chunk().await? {
            if out.len() + chunk.len() > 1024 * 1024 {
                return Ok(Some(Vec::new()));
            }
            out.extend_from_slice(&chunk);
        }
        Ok(Some(out))
    }

    pub(crate) async fn request_code(&self, email: String) -> Result<Challenge> {
        ensure!(
            matches!(self.status()?, Status::Ready),
            "finish the existing station setup first"
        );
        let response = self
            .call(
                wire::UserRequest {
                    request_email_code: Some(wire::EmailCodeRequest {
                        email,
                        purpose: wire::EmailCodePurpose::EcpAuthenticate as i32,
                    }),
                    ..Default::default()
                },
                &[],
            )
            .await?
            .request_email_code
            .context("missing Cloud code response")?;
        ensure!(
            response.result == wire::EmailCodeResult::EcrAccepted as i32
                && valid_uuid(&response.challenge_id),
            "Cloud could not send a sign-in code"
        );
        Ok(Challenge {
            id: URL_SAFE_NO_PAD.encode(response.challenge_id),
            expires_at_ms: response.expires_at_ms,
            next_try_at_ms: response.next_try_at_ms,
        })
    }

    fn connection_details(&self) -> ConnectionDetails {
        let id: String = self
            .station_id
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let client = self.configuration.as_ref().and_then(|cfg| cfg.relay());
        let mut url = client
            .as_ref()
            .map(|client| &client.origin)
            .unwrap_or(&self.origin)
            .clone();
        url.set_path(&format!("/stations/{id}"));
        ConnectionDetails {
            station_url: url.into(),
            relay: client
                .map(|client| *client.state.lock())
                .unwrap_or(super::RelayState::Connecting),
        }
    }

    pub(crate) fn status(&self) -> Result<Status> {
        if self.configured()? {
            return Ok(if self.existing_cloud {
                Status::Configured(self.connection_details())
            } else {
                Status::Saved(self.connection_details())
            });
        }
        if let Some(pair) = self.pairing()? {
            return Ok(Status::Pairing {
                code: pair.code,
                verification_url: self.origin.join("/pair")?.into(),
                expires_at_ms: pair.expires_at_ms,
            });
        }
        Ok(match self.pending()? {
            Some(pending) if pending.expired(now_ms()?) => Status::Expired {
                station_name: pending.name,
            },
            Some(_) => Status::Recover,
            None => Status::Ready,
        })
    }

    pub(crate) async fn authenticate(
        &self,
        email: String,
        challenge: &str,
        code: String,
        name: String,
        upload: bool,
    ) -> Result<Status> {
        ensure!(
            matches!(self.status()?, Status::Ready),
            "finish the existing station setup first"
        );
        validate_name(&name)?;
        let flow = self.sign_in(email, challenge, code).await?;
        match flow.workspaces.as_slice() {
            [] => Ok(Status::NoWorkspaces),
            [only] => {
                self.issue(
                    name,
                    upload,
                    URL_SAFE_NO_PAD.decode(&only.id)?,
                    &flow.session,
                )
                .await?;
                Ok(Status::Saved(self.connection_details()))
            }
            _ => {
                let id = Uuid::new_v4();
                let workspaces = flow.workspaces.clone();
                *self.selection.lock().await = Some(Selection {
                    id,
                    name,
                    upload,
                    flow,
                    expires_at_ms: now_ms()? + 10 * 60 * 1000,
                });
                Ok(Status::Select {
                    flow_id: id.to_string(),
                    workspaces,
                })
            }
        }
    }

    pub(crate) async fn select(&self, flow_id: Uuid, team_id: &str) -> Result<Status> {
        let mut selection = self.selection.lock().await;
        let flow = selection
            .as_ref()
            .context("sign in again to select a workspace")?;
        ensure!(
            flow.id == flow_id && flow.expires_at_ms > now_ms()?,
            "workspace selection expired"
        );
        ensure!(
            flow.flow
                .workspaces
                .iter()
                .any(|workspace| workspace.id == team_id),
            "workspace is not available"
        );
        self.issue(
            flow.name.clone(),
            flow.upload,
            URL_SAFE_NO_PAD.decode(team_id)?,
            &flow.flow.session,
        )
        .await?;
        *selection = None;
        Ok(Status::Saved(self.connection_details()))
    }

    pub(crate) async fn recover(&self) -> Result<Status> {
        let _guard = self.lock.lock().await;
        if self.configured()? {
            return self.status();
        }
        let pending = self
            .pending()?
            .context("no pending station token request")?;
        self.finish(pending).await?;
        Ok(Status::Saved(self.connection_details()))
    }

    pub(crate) async fn restart_expired(&self) -> Result<Status> {
        let mut selection = self.selection.lock().await;
        let _guard = self.lock.lock().await;
        if matches!(self.status()?, Status::Expired { .. }) {
            self.remove_pending()?;
            *selection = None;
        }
        self.status()
    }

    async fn sign_in(&self, email: String, id: &str, code: String) -> Result<Flow> {
        let id = URL_SAFE_NO_PAD.decode(id)?;
        ensure!(valid_uuid(&id), "invalid sign-in challenge");
        let verified = self
            .call(
                wire::UserRequest {
                    authenticate: Some(wire::AuthenticateRequest {
                        email,
                        code,
                        challenge_id: id.into(),
                    }),
                    ..Default::default()
                },
                &[],
            )
            .await?
            .authenticate
            .context("missing Cloud sign-in response")?;
        ensure!(
            verified.result == 0,
            "Cloud did not accept the sign-in code"
        );
        let session = verified.session.context("missing Cloud session")?.token;
        ensure!(session.len() == 32, "invalid Cloud session");
        let workspaces = self.list_workspaces(&session).await?;
        Ok(Flow {
            session,
            workspaces,
        })
    }

    async fn list_workspaces(&self, session: &[u8]) -> Result<Vec<Workspace>> {
        let mut list = Vec::new();
        let mut after_id = Bytes::new();
        loop {
            let response = self
                .call(
                    wire::UserRequest {
                        workspaces: Some(wire::ListWorkspaceRequest {
                            after_id: after_id.clone(),
                        }),
                        ..Default::default()
                    },
                    session,
                )
                .await?
                .workspaces
                .context("missing Cloud workspace response")?;
            ensure!(
                response.result == wire::SessionResult::SrOk as i32,
                "Cloud could not return eligible workspaces"
            );
            for item in response.list {
                ensure!(valid_uuid(&item.id), "invalid Cloud workspace identity");
                list.push(Workspace {
                    id: URL_SAFE_NO_PAD.encode(item.id),
                    name: item.name,
                });
            }
            if response.next_after_id.is_empty() {
                return Ok(list);
            }
            ensure!(
                valid_uuid(&response.next_after_id) && response.next_after_id > after_id,
                "invalid Cloud workspace cursor"
            );
            after_id = response.next_after_id;
        }
    }

    async fn issue(&self, name: String, upload: bool, team: Vec<u8>, session: &[u8]) -> Result<()> {
        let _guard = self.lock.lock().await;
        ensure!(!self.configured()?, "cloud is already configured");
        ensure!(
            self.pending()?.is_none() && self.pairing()?.is_none(),
            "recover the previous station token request first"
        );
        let pending = Pending::new(
            self.origin.as_str(),
            name,
            upload,
            team,
            session,
            &self.station_id,
        )?;
        write_yaml(&self.pending_path, &pending, false)
            .context("cannot save pending cloud enrollment")?;
        self.finish(pending).await
    }

    async fn finish(&self, pending: Pending) -> Result<()> {
        ensure!(
            pending.origin == self.origin.as_str(),
            "restore the original Cloud origin to recover setup"
        );
        ensure!(
            !pending.expired(now_ms()?),
            "station token recovery expired"
        );
        let request = wire::ClientRequest::decode(pending.request.as_slice())?;
        let requested_id = request
            .user
            .as_ref()
            .and_then(|user| user.api_token.as_ref())
            .and_then(|token| token.create.as_ref())
            .map(|create| create.station_ids.as_slice());
        ensure!(
            requested_id == Some(std::slice::from_ref(&self.station_id)),
            "station identity changed during setup"
        );

        let response = self
            .send(&pending.request, &request.trx, &pending.session)
            .await?
            .api_token
            .context("Cloud did not return a station token")?;
        if response.result != 0 {
            self.remove_pending()?;
            anyhow::bail!("Cloud could not create a token in that workspace");
        }
        let token = response.token.context("missing Cloud token details")?;
        let mut permissions = station_permissions(pending.upload);
        permissions.sort_unstable();
        let mut actual_permissions = token.permissions;
        actual_permissions.sort_unstable();
        ensure!(
            response.secret.len() == 64
                && token.team_id.as_ref() == pending.team_id
                && token.station_scoped
                && token.station_ids.as_slice() == std::slice::from_ref(&self.station_id)
                && token.tags.as_slice() == ["station"]
                && actual_permissions == permissions,
            "Cloud returned an unexpected station credential"
        );
        self.install_cloud(pending.name, pending.upload, &response.secret)
            .await?;
        if let Err(error) = self.remove_pending() {
            log::warn!("Could not remove completed station enrollment: {error}");
        }
        Ok(())
    }

    async fn install_cloud(&self, name: String, upload: bool, secret: &[u8]) -> Result<()> {
        let config = CloudConfig {
            origin: self.origin.as_str().into(),
            token: URL_SAFE_NO_PAD.encode(secret),
            name,
            upload,
            exclude: Vec::new(),
        };
        if let Some(configuration) = &self.configuration {
            configuration.enroll(config).await?;
        } else {
            self.save_config(&config)?;
        }

        Ok(())
    }

    fn save_config(&self, settings: &CloudConfig) -> Result<()> {
        let mut config = self.read_config()?;
        let mapping = config
            .as_mapping_mut()
            .context("station configuration must be a mapping")?;
        let cloud = serde_yaml::Value::String("cloud".into());
        ensure!(
            !mapping.get(&cloud).is_some_and(|value| !value.is_null()),
            "cloud configuration already exists"
        );
        mapping.insert(cloud, serde_yaml::to_value(settings)?);
        write_yaml(&self.config_path, &config, true).context("cannot save cloud configuration")
    }

    pub(crate) fn configured(&self) -> Result<bool> {
        Ok(has_cloud(&self.read_config()?))
    }

    fn read_config(&self) -> Result<serde_yaml::Value> {
        read_config(&self.config_path)
    }

    fn pending(&self) -> Result<Option<Pending>> {
        match std::fs::File::open(&self.pending_path) {
            Ok(file) => serde_yaml::from_reader(file)
                .map(Some)
                .map_err(|_| anyhow::anyhow!("could not read pending station enrollment")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error).context("cannot open pending station enrollment"),
        }
    }

    fn remove_pending(&self) -> Result<()> {
        std::fs::remove_file(&self.pending_path).context("cannot remove pending station enrollment")
    }
}

impl Pending {
    fn expired(&self, now: u64) -> bool {
        now.saturating_sub(self.started_at_ms) >= RECOVERY_MS
    }

    fn new(
        origin: &str,
        name: String,
        upload: bool,
        team_id: Vec<u8>,
        session: &[u8],
        station_id: &Bytes,
    ) -> Result<Self> {
        validate_name(&name)?;
        ensure!(valid_uuid(&team_id), "invalid workspace identity");
        let request = wire::ClientRequest {
            trx: Bytes::copy_from_slice(Uuid::new_v4().as_bytes()),
            user: Some(wire::UserRequest {
                api_token: Some(wire::ApiTokenRequest {
                    create: Some(wire::CreateTokenRequest {
                        name: name.clone(),
                        permissions: station_permissions(upload),
                        tags: vec!["station".into()],
                        team_id: team_id.clone().into(),
                        station_ids: vec![station_id.clone()],
                    }),
                }),
                ..Default::default()
            }),
        };
        Ok(Self {
            origin: origin.into(),
            name,
            upload,
            team_id,
            session: session.to_vec(),
            request: request.encode_to_vec(),
            started_at_ms: now_ms()?,
        })
    }
}

fn validate_name(name: &str) -> Result<()> {
    ensure!(
        !name.is_empty()
            && name.trim() == name
            && name.len() <= 160
            && name.chars().count() <= 100
            && !name.chars().any(char::is_control),
        "station name must contain 1–100 characters and at most 160 UTF-8 bytes"
    );
    Ok(())
}

fn station_permissions(upload: bool) -> Vec<i32> {
    let mut permissions = vec![wire::TokenPermission::AtpStationWrite as i32];
    if upload {
        permissions.push(wire::TokenPermission::AtpStorage as i32);
    }
    permissions
}

fn valid_uuid(id: &[u8]) -> bool {
    Uuid::from_slice(id).is_ok_and(super::valid_uuid)
}

fn now_ms() -> Result<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)?
        .as_millis()
        .try_into()?)
}

fn read_config(path: &Path) -> Result<serde_yaml::Value> {
    let file = std::fs::File::open(path).context("cannot open station configuration")?;
    serde_yaml::from_reader(file)
        .map_err(|_| anyhow::anyhow!("could not parse station configuration"))
}

fn has_cloud(config: &serde_yaml::Value) -> bool {
    config.get("cloud").is_some_and(|value| !value.is_null())
}

pub(super) fn write_yaml(path: &Path, value: &impl Serialize, replace: bool) -> Result<()> {
    let dir = path
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    serde_yaml::to_writer(&mut temp, value)?;
    temp.flush()?;
    temp.as_file().sync_all()?;
    if replace {
        temp.persist(path)?;
    } else {
        temp.persist_noclobber(path)?;
    }
    #[cfg(unix)]
    std::fs::File::open(dir)?.sync_all()?;
    Ok(())
}
