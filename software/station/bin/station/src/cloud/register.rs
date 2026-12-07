use super::{Client, Failure, proto, valid_uuid};
use normfs::NormFS;
use prost::Message;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use uuid::Uuid;

pub(super) struct Registration {
    trx: Uuid,
    id: bytes::Bytes,
    pub(super) path: String,
    body: Vec<u8>,
    started: Instant,
}

pub(super) fn station_id(key: &[u8], kind: proto::StationKeyType) -> bytes::Bytes {
    let mut hash = Sha256::new();
    hash.update(b"norm-cloud.station.id.v2\0");
    hash.update([kind as u8]);
    hash.update(key);
    bytes::Bytes::copy_from_slice(&hash.finalize())
}

impl Registration {
    pub(super) fn new(client: &Client, fs: &NormFS) -> anyhow::Result<Self> {
        let trx = Uuid::new_v4();
        let key = fs.get_instance_signing_key();
        let key_type = match key.kind {
            normfs_types::SigningKeyType::MlDsa65 => proto::StationKeyType::SktMlDsa65,
            other => anyhow::bail!("unsupported station signing key type: {other:?}"),
        };
        let id = station_id(&key.bytes, key_type);
        let hex: String = id.iter().map(|byte| format!("{byte:02x}")).collect();
        let path = format!("/stations/{hex}");
        let mut proof = b"norm-cloud.station.register.v2\0".to_vec();
        proof.push(key_type as u8);
        proof.extend_from_slice(trx.as_bytes());
        proof.extend_from_slice(&client.digest);
        proof.extend_from_slice(&id);
        proof.extend_from_slice(&Sha256::digest(client.name.as_bytes()));
        let signature = fs.sign_instance_message(&proof)?;
        anyhow::ensure!(
            signature.kind == key.kind,
            "station signature type mismatch"
        );
        let request = proto::ClientRequest {
            trx: bytes::Bytes::copy_from_slice(trx.as_bytes()),
            station: Some(proto::StationRequest {
                register: Some(proto::RegisterRequest {
                    id: id.clone(),
                    name: client.name.clone(),
                    public_key: key.bytes,
                    signature: signature.bytes,
                    key_type: key_type as i32,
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
        fs: &NormFS,
        now: Instant,
    ) -> anyhow::Result<()> {
        if now.duration_since(self.started) >= Duration::from_secs(23 * 60 * 60) {
            *self = Self::new(client, fs)?;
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
        Ok(())
    }
}
