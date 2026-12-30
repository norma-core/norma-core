use super::*;
use bytes::Bytes;
use normfs::{NormFS, NormFsSettings};
use prost::Message;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

fn config(origin: String) -> CloudConfig {
    CloudConfig {
        origin,
        token: URL_SAFE_NO_PAD.encode([42; 64]),
        name: "Test station".into(),
        upload: false,
        exclude: Vec::new(),
    }
}

async fn fixture() -> (TcpListener, Arc<Client>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let client = Client::new_inner(
        &config(format!("http://{}", listener.local_addr().unwrap())),
        true,
    )
    .unwrap();
    (listener, Arc::new(client))
}

async fn fs() -> (tempfile::TempDir, Arc<NormFS>) {
    let dir = tempfile::tempdir().unwrap();
    let fs = NormFS::new(dir.path().to_path_buf(), NormFsSettings::all_active())
        .await
        .unwrap();
    (dir, Arc::new(fs))
}

async fn request(listener: &TcpListener) -> (TcpStream, String, Vec<u8>) {
    let (mut stream, _) = tokio::time::timeout(Duration::from_secs(5), listener.accept())
        .await
        .unwrap()
        .unwrap();
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        assert!(head.len() < 16384);
        head.push(stream.read_u8().await.unwrap());
    }
    let head = String::from_utf8(head).unwrap();
    let size = header(&head, "content-length")
        .unwrap_or("0")
        .parse()
        .unwrap();
    let mut body = vec![0; size];
    stream.read_exact(&mut body).await.unwrap();
    (stream, head, body)
}

fn header<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    head.lines()
        .filter_map(|line| line.split_once(':'))
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.trim())
}

async fn reply(mut stream: TcpStream, status: u16, body: &[u8]) {
    stream
        .write_all(
            format!(
                "HTTP/1.1 {status} Test\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            )
            .as_bytes(),
        )
        .await
        .unwrap();
    stream.write_all(body).await.unwrap();
}

fn registration_response(body: &[u8], expected: ncmesh::NodeId) -> Vec<u8> {
    let request = proto::ClientRequest::decode(body).unwrap();
    let station = request.station.unwrap().register.unwrap();
    assert_eq!(station.key_type, proto::StationKeyType::SktMlDsa65 as i32);
    let key = ncmesh::PublicKey::try_from_slice(&station.public_key).unwrap();
    assert_eq!(key.node_id(), expected);
    assert_eq!(station.id.as_ref(), expected.as_bytes());
    let mut proof = b"norm-cloud.station.register.v4\0".to_vec();
    proof.push(station.key_type as u8);
    proof.extend_from_slice(&request.trx);
    proof.extend_from_slice(&Sha256::digest([42; 64]));
    proof.extend_from_slice(&station.id);
    proof.extend_from_slice(&Sha256::digest(station.name.as_bytes()));
    proof.extend_from_slice(&Sha256::digest(&station.encapsulation_key));
    let signature = station.signature.as_ref().try_into().unwrap();
    assert!(key.verify(&proof, signature));
    proof[30] ^= 1;
    assert!(!key.verify(&proof, signature));
    proto::ServerResponse {
        trx: request.trx,
        status: proto::ResponseStatus::RsOk as i32,
        station: Some(proto::StationResponse {
            result: proto::StationResult::StrOk as i32,
            viewer_peer_id: Bytes::new(),
            registered: Some(proto::StationEntry {
                id: station.id,
                team_id: Bytes::copy_from_slice(Uuid::new_v4().as_bytes()),
                api_path: format!("/stations/{}", expected.to_b64url()),
            }),
        }),
    }
    .encode_to_vec()
}

#[tokio::test]
async fn registration_retries_frozen_proof_and_stops_on_complete_bad_response() {
    let (listener, client) = fixture().await;
    let (dir, fs) = fs().await;
    let identity = StationIdentity::new(&fs, dir.path(), true);
    let expected = fs.get_mesh_peer_id();
    let registration = register::Registration::new(&client, &identity).unwrap();
    let server = tokio::spawn(async move {
        let (stream, head, original) = request(&listener).await;
        assert_eq!(
            header(&head, "authorization"),
            Some(format!("Bearer {}", URL_SAFE_NO_PAD.encode([42; 64])).as_str())
        );
        let response = registration_response(&original, expected);
        reply(stream, 500, b"retry").await;
        let (stream, _, retry) = request(&listener).await;
        assert_eq!(original, retry);
        reply(stream, 200, &response).await;
        let (stream, _, retry) = request(&listener).await;
        assert_eq!(original, retry);
        reply(stream, 200, b"malformed").await;
    });
    assert!(client.register(&registration).await.err().unwrap().retry);
    assert!(client.register(&registration).await.is_ok());
    assert!(!client.register(&registration).await.err().unwrap().retry);
    server.await.unwrap();
    fs.close().await.unwrap();
}

#[tokio::test]
async fn interrupted_registration_body_can_retry_but_application_denial_cannot() {
    let (listener, client) = fixture().await;
    let (dir, fs) = fs().await;
    let identity = StationIdentity::new(&fs, dir.path(), true);
    let expected = fs.get_mesh_peer_id();
    let registration = register::Registration::new(&client, &identity).unwrap();
    let server = tokio::spawn(async move {
        let (mut stream, _, original) = request(&listener).await;
        stream
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\nConnection: close\r\n\r\nx")
            .await
            .unwrap();
        drop(stream);
        let (stream, _, retry) = request(&listener).await;
        assert_eq!(original, retry);
        let mut response =
            proto::ServerResponse::decode(registration_response(&retry, expected).as_slice())
                .unwrap();
        response.station.as_mut().unwrap().result = proto::StationResult::StrForbidden as i32;
        reply(stream, 200, &response.encode_to_vec()).await;
    });
    assert!(client.register(&registration).await.err().unwrap().retry);
    assert!(!client.register(&registration).await.err().unwrap().retry);
    server.await.unwrap();
    fs.close().await.unwrap();
}

#[tokio::test]
async fn registration_finishes_after_https_response_and_does_not_open_a_channel() {
    let (listener, client) = fixture().await;
    let (dir, fs) = fs().await;
    let identity = StationIdentity::new(&fs, dir.path(), true);
    let expected = fs.get_mesh_peer_id();
    let server = async {
        let (stream, head, body) = request(&listener).await;
        assert!(head.starts_with("POST /exec "));
        let request = proto::ClientRequest::decode(body.as_slice()).unwrap();
        let register = request.station.unwrap().register.unwrap();
        assert_ne!(register.public_key, fs.get_instance_signing_key().bytes);
        reply(stream, 200, &registration_response(&body, expected)).await;
        // A replacement client prepared by configuration reload must not register twice.
        assert!(
            tokio::time::timeout(Duration::from_millis(100), listener.accept())
                .await
                .is_err()
        );
    };
    let register = async {
        client.run(&identity).await;
        assert_eq!(*client.state.lock(), RegistrationState::Registered);
        client.run(&identity).await;
    };
    tokio::time::timeout(Duration::from_secs(5), async {
        tokio::join!(server, register);
    })
    .await
    .unwrap();
    fs.close().await.unwrap();
}

#[test]
fn rejects_ambiguous_origins_and_redacts_credentials() {
    let mut config = config("https://cloud.example".into());
    assert!(Client::new(&config).is_ok());
    assert!(!format!("{config:?}").contains(&config.token));
    for origin in [
        "https://user:secret@cloud.example",
        "https://cloud.example/path",
        "https://cloud.example?token=secret",
        "file:///tmp/cloud",
        "http://127.0.0.1:8000",
    ] {
        config.origin = origin.into();
        assert!(Client::new(&config).is_err());
    }
    config.origin = "https://cloud.example".into();
    config.token = "not-a-token".into();
    let error = Client::new(&config).err().unwrap().to_string();
    assert!(!error.contains(&config.token));
}

#[tokio::test]
async fn expired_registration_can_retry_with_a_fresh_signed_request() {
    let (listener, client) = fixture().await;
    let (dir, fs) = fs().await;
    let identity = StationIdentity::new(&fs, dir.path(), true);
    let expected = fs.get_mesh_peer_id();
    let mut registration = register::Registration::new(&client, &identity).unwrap();
    let deadline = Instant::now() + Duration::from_secs(23 * 60 * 60);
    let server = tokio::spawn(async move {
        let (stream, _, first) = request(&listener).await;
        reply(stream, 503, &[]).await;
        let (stream, _, renewed) = request(&listener).await;
        let first = proto::ClientRequest::decode(first.as_slice()).unwrap();
        let next = proto::ClientRequest::decode(renewed.as_slice()).unwrap();
        assert_ne!(first.trx, next.trx);
        assert_eq!(
            first.station.unwrap().register.unwrap().id,
            next.station.unwrap().register.unwrap().id
        );
        reply(stream, 200, &registration_response(&renewed, expected)).await;
    });
    assert!(client.register(&registration).await.err().unwrap().retry);
    registration
        .refresh_if_expired(&client, &identity, deadline)
        .unwrap();
    client.register(&registration).await.ok().unwrap();
    server.await.unwrap();
}

#[tokio::test]
async fn registration_refuses_another_mesh_key_or_a_mismatched_response() {
    let (listener, client) = fixture().await;
    let (dir, fs) = fs().await;
    let mut identity = StationIdentity::new(&fs, dir.path(), true);
    let expected = fs.get_mesh_peer_id();
    let registration = register::Registration::new(&client, &identity).unwrap();
    identity.mesh_id = ncmesh::NodeId([9; 48]);
    assert!(register::Registration::new(&client, &identity).is_err());
    let server = tokio::spawn(async move {
        for wrong_id in [true, false] {
            let (stream, _, body) = request(&listener).await;
            let response = registration_response(&body, expected);
            let mut response = proto::ServerResponse::decode(response.as_slice()).unwrap();
            let entry = response
                .station
                .as_mut()
                .unwrap()
                .registered
                .as_mut()
                .unwrap();
            if wrong_id {
                entry.id = Bytes::from_static(&[9; 48]);
            } else {
                entry.api_path = format!("/stations/{}", identity.mesh_id.to_b64url());
            }
            reply(stream, 200, &response.encode_to_vec()).await;
        }
    });
    for _ in 0..2 {
        assert!(!client.register(&registration).await.err().unwrap().retry);
    }
    server.await.unwrap();
    fs.close().await.unwrap();
}
