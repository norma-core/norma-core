use super::*;
use wire::{StationPairAction, StationPairRequest, StationPairResult};

#[derive(Serialize, Deserialize)]
pub(super) struct Pairing {
    origin: String,
    station_id: Vec<u8>,
    id: Vec<u8>,
    secret: Vec<u8>,
    pub(super) code: String,
    pub(super) expires_at_ms: u64,
    name: String,
    upload: bool,
}

impl Enrollment {
    fn pairing_path(&self) -> PathBuf {
        let mut path = self.config_path.as_os_str().to_owned();
        path.push(".cloud-pairing");
        path.into()
    }

    pub(super) fn pairing(&self) -> Result<Option<Pairing>> {
        match std::fs::File::open(self.pairing_path()) {
            Ok(file) => {
                let pair: Pairing = serde_saphyr::from_reader(file)
                    .map_err(|_| anyhow::anyhow!("could not read station pairing"))?;
                ensure!(
                    pair.origin == self.origin.as_str()
                        && pair.station_id == self.station_id.as_ref(),
                    "restore the original station identity and Cloud origin to resume pairing"
                );
                Ok(Some(pair))
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    async fn pair_request(&self, request: StationPairRequest) -> Result<wire::StationPairResponse> {
        self.call(
            wire::UserRequest {
                station_pair: Some(request),
                ..Default::default()
            },
            &[],
        )
        .await?
        .station_pair
        .context("Cloud did not return a pairing response")
    }

    pub(crate) async fn begin_pairing(&self, name: String, upload: bool) -> Result<Status> {
        let _guard = self.lock.lock().await;
        let status = self.status()?;
        if !matches!(status, Status::Ready) {
            return Ok(status);
        }
        validate_name(&name)?;
        let reply = self
            .pair_request(StationPairRequest {
                action: StationPairAction::SpaStart as i32,
                station_id: self.station_id.clone(),
                name: name.clone(),
                upload,
                ..Default::default()
            })
            .await?;
        ensure!(
            reply.result != StationPairResult::SprRateLimited as i32,
            "too many pairing requests; try again later"
        );
        ensure!(
            reply.result == StationPairResult::SprOk as i32
                && valid_uuid(&reply.pairing_id)
                && reply.device_secret.len() == 64
                && reply.code.len() == 10
                && reply.expires_at_ms > 0
                && reply
                    .code
                    .bytes()
                    .all(|c| c.is_ascii_uppercase() || (b'2'..=b'7').contains(&c)),
            "invalid Cloud pairing response"
        );
        let pair = Pairing {
            id: reply.pairing_id.to_vec(),
            secret: reply.device_secret.to_vec(),
            code: reply.code,
            origin: self.origin.as_str().into(),
            station_id: self.station_id.to_vec(),
            expires_at_ms: reply.expires_at_ms,
            name,
            upload,
        };
        write_yaml(&self.pairing_path(), &pair, false).context("cannot save station pairing")?;
        self.status()
    }

    /// Drops the saved code without asking Cloud, so a code that Cloud can no longer
    /// answer for, or a file from another origin or identity, never blocks setup.
    pub(crate) async fn cancel_pairing(&self) -> Result<Status> {
        let _guard = self.lock.lock().await;
        if !self.configured()? {
            match std::fs::remove_file(self.pairing_path()) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error).context("cannot remove station pairing"),
            }
        }
        self.status()
    }

    pub(crate) async fn advance_pairing(&self) -> Result<()> {
        let _guard = self.lock.lock().await;
        let Some(pair) = self.pairing()? else {
            return Ok(());
        };
        if !self.configured()? {
            let reply = self
                .pair_request(StationPairRequest {
                    action: StationPairAction::SpaPoll as i32,
                    pairing_id: pair.id.into(),
                    device_secret: Bytes::copy_from_slice(&pair.secret),
                    ..Default::default()
                })
                .await?;
            match StationPairResult::try_from(reply.result) {
                Ok(StationPairResult::SprPending) => return Ok(()),
                // Neither answer can turn into a grant: drop the code so setup can start over.
                Ok(StationPairResult::SprInvalid | StationPairResult::SprDenied) => (),
                Ok(StationPairResult::SprOk) => {
                    ensure!(
                        reply.station_id == self.station_id && valid_uuid(&reply.team_id),
                        "unexpected station pairing grant"
                    );
                    self.install_cloud(pair.name, pair.upload, &pair.secret)
                        .await?;
                }
                _ => anyhow::bail!("Cloud could not confirm the pairing status"),
            }
        }
        std::fs::remove_file(self.pairing_path()).context("cannot remove completed station pairing")
    }
}
