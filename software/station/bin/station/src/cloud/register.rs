use super::{Client, Failure, proto, valid_uuid};
use ncmesh::{SigningSeed, store::ROOT_CRYPTO_SEED_FILE};
use prost::Message;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use uuid::Uuid;
use zeroize::Zeroizing;

pub(super) struct Registration {
    trx: Uuid,
    id: bytes::Bytes,
    path: String,
    body: Vec<u8>,
    started: Instant,
}

#[derive(Clone)]
pub(crate) struct StationIdentity {
    pub(super) mesh_id: ncmesh::NodeId,
    seed_path: PathBuf,
    pub(super) mesh_enabled: bool,
}

impl StationIdentity {
    pub(crate) fn new(fs: &normfs::NormFS, data_dir: &Path, mesh_enabled: bool) -> Self {
        Self {
            mesh_id: fs.get_mesh_peer_id(),
            mesh_enabled,
            seed_path: data_dir.join(ROOT_CRYPTO_SEED_FILE),
        }
    }

    // NormFS exposes the Mesh ID but signs storage messages with a separate key.
    // Read the existing seed without acquiring the running Mesh store's writer lock.
    fn signing_key(&self) -> anyhow::Result<SigningSeed> {
        let mut options = std::fs::File::options();
        options.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let mut file = options.open(&self.seed_path)?;
        let metadata = file.metadata()?;
        let mut root = Zeroizing::new([0u8; 32]);
        anyhow::ensure!(
            metadata.is_file() && metadata.len() == root.len() as u64,
            "invalid Station seed"
        );
        file.read_exact(root.as_mut())?;
        Ok(SigningSeed::derive_from_root(&root))
    }
}

impl Registration {
    pub(super) fn new(client: &Client, identity: &StationIdentity) -> anyhow::Result<Self> {
        let trx = Uuid::new_v4();
        let signing_key = identity.signing_key()?;
        let key = signing_key.public_key()?;
        anyhow::ensure!(
            key.node_id() == identity.mesh_id,
            "Station seed does not match the Mesh ID"
        );
        let key_type = proto::StationKeyType::SktMlDsa65;
        let id = bytes::Bytes::copy_from_slice(identity.mesh_id.as_bytes());
        let path = super::station_path(&id);
        let encapsulation_key = if identity.mesh_enabled {
            let contact = key.contact_bytes()?;
            bytes::Bytes::copy_from_slice(&contact[ncmesh::PublicKey::SIZE..])
        } else {
            bytes::Bytes::new()
        };
        let mut proof = b"norm-cloud.station.register.v4\0".to_vec();
        proof.push(key_type as u8);
        proof.extend_from_slice(trx.as_bytes());
        proof.extend_from_slice(&client.digest);
        proof.extend_from_slice(&id);
        proof.extend_from_slice(&Sha256::digest(client.name.as_bytes()));
        proof.extend_from_slice(&Sha256::digest(&encapsulation_key));
        let signature = signing_key.sign(&proof)?;
        let request = proto::ClientRequest {
            trx: bytes::Bytes::copy_from_slice(trx.as_bytes()),
            station: Some(proto::StationRequest {
                register: Some(proto::RegisterRequest {
                    id: id.clone(),
                    name: client.name.clone(),
                    public_key: bytes::Bytes::copy_from_slice(key.as_bytes()),
                    signature: bytes::Bytes::copy_from_slice(&signature),
                    key_type: key_type as i32,
                    encapsulation_key,
                }),
            }),
        };
        Ok(Self {
            trx,
            id,
            path,
            body: request.encode_to_vec(),
            started: Instant::now(),
        })
    }

    pub(super) fn refresh_if_expired(
        &mut self,
        client: &Client,
        identity: &StationIdentity,
        now: Instant,
    ) -> anyhow::Result<()> {
        if now.duration_since(self.started) >= Duration::from_secs(23 * 60 * 60) {
            *self = Self::new(client, identity)?;
        }
        Ok(())
    }
}

impl Client {
    pub(super) async fn register(&self, registration: &Registration) -> Result<(), Failure> {
        let mut response = self
            .http
            .post(self.origin.join("/exec").unwrap())
            .header("Authorization", self.authorization.clone())
            .header("Content-Type", "application/protobuf")
            .body(registration.body.clone())
            .send()
            .await
            .map_err(Failure::retry)?;
        if response.status().as_u16() != 200 {
            return Err(Failure::retry(anyhow::anyhow!(
                "cloud registration HTTP {}",
                response.status().as_u16()
            )));
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(Failure::retry)? {
            if body.len() + chunk.len() > 1024 * 1024 {
                return Err(Failure::stop(anyhow::anyhow!(
                    "cloud registration response too large"
                )));
            }
            body.extend_from_slice(&chunk);
        }
        let response = proto::ServerResponse::decode(body.as_slice()).map_err(Failure::stop)?;
        if response.trx.as_ref() != registration.trx.as_bytes()
            || response.status != proto::ResponseStatus::RsOk as i32
        {
            return Err(Failure::stop(anyhow::anyhow!(
                "cloud registration rejected or mismatched (status: {})",
                response.status
            )));
        }
        let station = response
            .station
            .ok_or_else(|| Failure::stop(anyhow::anyhow!("cloud registration result missing")))?;
        if station.result != proto::StationResult::StrOk as i32 {
            return Err(Failure::stop(anyhow::anyhow!(
                "cloud registration rejected (result: {})",
                station.result
            )));
        }
        let viewer_peer = station.viewer_peer_id;
        let station = station
            .registered
            .ok_or_else(|| Failure::stop(anyhow::anyhow!("registered station missing")))?;
        if station.id != registration.id
            || station.api_path != registration.path
            || !Uuid::from_slice(&station.team_id).is_ok_and(valid_uuid)
        {
            return Err(Failure::stop(anyhow::anyhow!(
                "registered station identity, team or path mismatch"
            )));
        }
        // Bind Viewer delegation to the authenticated registration response.
        // Another peer allowed to read queues cannot mint a browser lease.
        if !viewer_peer.is_empty() {
            let id = ncmesh::NodeId(
                viewer_peer
                    .as_ref()
                    .try_into()
                    .map_err(|_| Failure::stop(anyhow::anyhow!("invalid Cloud Viewer peer ID")))?,
            );
            if id == ncmesh::NodeId::ZERO || *self.viewer_peer.get_or_init(|| id) != id {
                return Err(Failure::stop(anyhow::anyhow!(
                    "invalid Cloud Viewer peer ID"
                )));
            }
        }
        *self.state.lock() = super::RegistrationState::Registered;
        log::info!("Station registered with Cloud at {}", registration.path);
        Ok(())
    }
}
