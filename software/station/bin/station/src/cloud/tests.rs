use super::*;
use bytes::Bytes;
use fastwebsockets::{Frame, Role, WebSocket};
use normfs::{NormFsSettings, proto as fs_proto};
use normfs_crypto::{PublicSigningKey, SigningKeyType, TypedSignature};
use normfs_prost::Message as _;
use sha1::Sha1;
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

fn registration_response(body: &[u8]) -> Vec<u8> {
    let request = proto::ClientRequest::decode(body).unwrap();
    let station = request.station.unwrap().register.unwrap();
    assert_eq!(station.key_type, proto::StationKeyType::SktMlDsa65 as i32);
    let mut id_hash = Sha256::new();
    id_hash.update(b"norm-cloud.station.id.v2\0");
    id_hash.update([station.key_type as u8]);
    id_hash.update(&station.public_key);
    assert_eq!(id_hash.finalize().as_slice(), station.id.as_ref());
    let mut proof = b"norm-cloud.station.register.v2\0".to_vec();
    proof.push(station.key_type as u8);
    proof.extend_from_slice(&request.trx);
    proof.extend_from_slice(&Sha256::digest([42; 64]));
    proof.extend_from_slice(&station.id);
    proof.extend_from_slice(&Sha256::digest(station.name.as_bytes()));
    let key = PublicSigningKey {
        kind: SigningKeyType::MlDsa65,
        bytes: station.public_key,
    };
    let signature = TypedSignature {
        kind: SigningKeyType::MlDsa65,
        bytes: station.signature,
    };
    key.verify(&proof, &signature).unwrap();
    proof[30] ^= 1;
    assert!(key.verify(&proof, &signature).is_err());
    let hex: String = station.id.iter().map(|b| format!("{b:02x}")).collect();
    proto::ServerResponse {
        trx: request.trx,
        status: proto::ResponseStatus::RsOk as i32,
        station: Some(proto::StationResponse {
            result: proto::StationResult::StrOk as i32,
            registered: Some(proto::StationEntry {
                id: station.id,
                team_id: Bytes::copy_from_slice(Uuid::new_v4().as_bytes()),
                api_path: format!("/stations/{hex}"),
            }),
        }),
    }
    .encode_to_vec()
}

#[tokio::test]
async fn registration_retries_frozen_proof_and_stops_on_complete_bad_response() {
    let (listener, client) = fixture().await;
    let (_dir, fs) = fs().await;
    let registration = register::Registration::new(&client, &fs).unwrap();
    let server = tokio::spawn(async move {
        let (stream, head, original) = request(&listener).await;
        assert_eq!(
            header(&head, "authorization"),
            Some(format!("Bearer {}", URL_SAFE_NO_PAD.encode([42; 64])).as_str())
        );
        let response = registration_response(&original);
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
    let (_dir, fs) = fs().await;
    let registration = register::Registration::new(&client, &fs).unwrap();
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
            proto::ServerResponse::decode(registration_response(&retry).as_slice()).unwrap();
        response.station.as_mut().unwrap().result = proto::StationResult::StrForbidden as i32;
        reply(stream, 200, &response.encode_to_vec()).await;
    });
    assert!(client.register(&registration).await.err().unwrap().retry);
    assert!(!client.register(&registration).await.err().unwrap().retry);
    server.await.unwrap();
    fs.close().await.unwrap();
}

async fn accept_ws(listener: &TcpListener, path: &str) -> WebSocket<TcpStream> {
    let (mut stream, head, body) = request(listener).await;
    assert!(body.is_empty());
    let uri = head.split_whitespace().nth(1).unwrap();
    assert!(uri.ends_with(path), "unexpected request path: {uri}");
    assert_eq!(
        header(&head, "authorization"),
        Some(format!("Bearer {}", URL_SAFE_NO_PAD.encode([42; 64])).as_str())
    );
    let key = header(&head, "sec-websocket-key").unwrap();
    let accept = base64::engine::general_purpose::STANDARD.encode(Sha1::digest(format!(
        "{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
    )));
    stream.write_all(format!("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: {accept}\r\n\r\n").as_bytes()).await.unwrap();
    WebSocket::after_handshake(stream, Role::Server)
}

async fn fs_response(ws: &mut WebSocket<TcpStream>) -> fs_proto::ServerResponse {
    let frame = tokio::time::timeout(Duration::from_secs(5), ws.read_frame())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(frame.opcode, OpCode::Binary);
    fs_proto::ServerResponse::decode(frame.payload.as_ref()).unwrap()
}

#[tokio::test]
async fn outbound_channel_serves_real_normfs_and_control_loss_closes_channels() {
    let (listener, client) = fixture().await;
    let (_dir, fs) = fs().await;
    let path = register::Registration::new(&client, &fs).unwrap().path;
    let connection = tokio::spawn({
        let client = client.clone();
        let fs = fs.clone();
        let path = path.clone();
        async move { client.control(fs, &path).await }
    });
    let mut control = accept_ws(&listener, &format!("{path}/connect")).await;
    let channel = Uuid::new_v4();
    control
        .write_frame(Frame::binary(
            proto::CloudMessage {
                open: Some(proto::OpenConnection {
                    id: Bytes::copy_from_slice(channel.as_bytes()),
                    read_only: false,
                    asset_path: String::new(),
                    accept_gzip: false,
                }),
            }
            .encode_to_vec()
            .into(),
        ))
        .await
        .unwrap();
    let mut data = accept_ws(&listener, &format!("{path}/channels/{channel}")).await;
    assert_eq!(*client.state.lock(), super::RelayState::Online);
    data.write_frame(Frame::binary(
        fs_proto::ClientRequest {
            setup: Some(fs_proto::SetupRequest { version: 1 }),
            ..Default::default()
        }
        .encode_to_vec()
        .into(),
    ))
    .await
    .unwrap();
    assert_eq!(
        fs_response(&mut data)
            .await
            .setup
            .unwrap()
            .instance_id_bytes,
        fs.get_instance_id_bytes()
    );
    data.write_frame(Frame::binary(
        fs_proto::ClientRequest {
            write: Some(fs_proto::WriteRequest {
                write_id: 7,
                queue_id: "relay/test".into(),
                packets: vec![Bytes::from_static(b"through cloud")],
            }),
            ..Default::default()
        }
        .encode_to_vec()
        .into(),
    ))
    .await
    .unwrap();
    let write = fs_response(&mut data).await.write.unwrap();
    assert_eq!(write.write_id, 7);
    assert_eq!(
        write.result,
        fs_proto::write_response::Result::WrDone as i32
    );
    data.write_frame(Frame::binary(
        fs_proto::ClientRequest {
            read: Some(fs_proto::ReadRequest {
                read_id: 8,
                queue_id: "relay/test".into(),
                step: 1,
                limit: 1,
                ..Default::default()
            }),
            ..Default::default()
        }
        .encode_to_vec()
        .into(),
    ))
    .await
    .unwrap();
    let mut found = false;
    loop {
        let read = fs_response(&mut data).await.read.unwrap();
        assert_eq!(read.read_id, 8);
        match fs_proto::read_response::Result::try_from(read.result).unwrap() {
            fs_proto::read_response::Result::RrStart => {}
            fs_proto::read_response::Result::RrEntry => {
                assert_eq!(read.data, b"through cloud"[..]);
                found = true;
            }
            fs_proto::read_response::Result::RrEnd => break,
            other => panic!("unexpected read result: {other:?}"),
        }
    }
    assert!(found);
    drop(control);
    assert!(
        tokio::time::timeout(Duration::from_secs(5), connection)
            .await
            .unwrap()
            .unwrap()
            .retry
    );
    let closed = tokio::time::timeout(Duration::from_secs(5), data.read_frame())
        .await
        .unwrap();
    assert!(closed.is_err() || closed.unwrap().opcode == OpCode::Close);
    fs.close().await.unwrap();
}

fn open_frame(id: Uuid) -> Frame<'static> {
    Frame::binary(
        proto::CloudMessage {
            open: Some(proto::OpenConnection {
                id: Bytes::copy_from_slice(id.as_bytes()),
                read_only: false,
                asset_path: String::new(),
                accept_gzip: false,
            }),
        }
        .encode_to_vec()
        .into(),
    )
}

#[tokio::test]
async fn an_open_beyond_the_channel_limit_is_skipped_and_the_link_stays_up() {
    let (listener, client) = fixture().await;
    let (_dir, fs) = fs().await;
    let path = register::Registration::new(&client, &fs).unwrap().path;
    let connection = tokio::spawn({
        let client = client.clone();
        let fs = fs.clone();
        let path = path.clone();
        async move { client.control(fs, &path).await }
    });
    let mut control = accept_ws(&listener, &format!("{path}/connect")).await;
    let mut channels = Vec::new();
    for _ in 0..MAX_CHANNELS {
        let id = Uuid::new_v4();
        control.write_frame(open_frame(id)).await.unwrap();
        channels.push(accept_ws(&listener, &format!("{path}/channels/{id}")).await);
    }
    control
        .write_frame(open_frame(Uuid::new_v4()))
        .await
        .unwrap();
    assert!(
        tokio::time::timeout(Duration::from_millis(300), listener.accept())
            .await
            .is_err()
    );
    assert!(!connection.is_finished());
    drop(channels.pop());
    tokio::time::sleep(Duration::from_millis(300)).await;
    let id = Uuid::new_v4();
    control.write_frame(open_frame(id)).await.unwrap();
    accept_ws(&listener, &format!("{path}/channels/{id}")).await;
    drop(control);
    assert!(
        tokio::time::timeout(Duration::from_secs(5), connection)
            .await
            .unwrap()
            .unwrap()
            .retry
    );
    fs.close().await.unwrap();
}

#[tokio::test]
async fn rejects_false_upgrade_and_stops_on_revoked_access() {
    let (listener, client) = fixture().await;
    let server = tokio::spawn(async move {
        let (mut stream, _, _) = request(&listener).await;
        stream.write_all(b"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: wrong\r\n\r\n").await.unwrap();
        let (stream, _, _) = request(&listener).await;
        reply(stream, 403, b"").await;
    });
    let failed = client
        .connect("/stations/test/connect")
        .await
        .err()
        .unwrap();
    assert!(failed.error.to_string().contains("accept key"));
    assert!(
        !client
            .connect("/stations/test/connect")
            .await
            .err()
            .unwrap()
            .retry
    );
    server.await.unwrap();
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
async fn reconnect_reuses_registration_and_does_not_repeat_device_writes() {
    let (listener, client) = fixture().await;
    let (_dir, fs) = fs().await;
    let client_for_path = client.clone();
    let task = tokio::spawn(client.run(fs.clone()));
    let (stream, _, registration) = request(&listener).await;
    reply(stream, 200, &registration_response(&registration)).await;
    let path = register::Registration::new(&client_for_path, &fs)
        .unwrap()
        .path;
    let mut control = accept_ws(&listener, &format!("{path}/connect")).await;
    let id = Uuid::new_v4();
    control
        .write_frame(Frame::binary(
            proto::CloudMessage {
                open: Some(proto::OpenConnection {
                    id: Bytes::copy_from_slice(id.as_bytes()),
                    read_only: false,
                    asset_path: String::new(),
                    accept_gzip: false,
                }),
            }
            .encode_to_vec()
            .into(),
        ))
        .await
        .unwrap();
    let mut data = accept_ws(&listener, &format!("{path}/channels/{id}")).await;
    data.write_frame(Frame::binary(
        fs_proto::ClientRequest {
            write: Some(fs_proto::WriteRequest {
                write_id: 1,
                queue_id: "device/commands".into(),
                packets: vec![Bytes::from_static(b"once")],
            }),
            ..Default::default()
        }
        .encode_to_vec()
        .into(),
    ))
    .await
    .unwrap();
    assert_eq!(fs_response(&mut data).await.write.unwrap().result, 0);
    drop(control);
    let closed = tokio::time::timeout(Duration::from_secs(5), data.read_frame())
        .await
        .unwrap();
    assert!(closed.is_err() || closed.unwrap().opcode == OpCode::Close);
    // The next HTTP request must be the new control upgrade, not registration.
    let mut control = accept_ws(&listener, &format!("{path}/connect")).await;
    let id = Uuid::new_v4();
    control
        .write_frame(Frame::binary(
            proto::CloudMessage {
                open: Some(proto::OpenConnection {
                    id: Bytes::copy_from_slice(id.as_bytes()),
                    read_only: true,
                    asset_path: String::new(),
                    accept_gzip: false,
                }),
            }
            .encode_to_vec()
            .into(),
        ))
        .await
        .unwrap();
    let mut data = accept_ws(&listener, &format!("{path}/channels/{id}")).await;
    data.write_frame(Frame::binary(
        fs_proto::ClientRequest {
            read: Some(fs_proto::ReadRequest {
                read_id: 2,
                queue_id: "device/commands".into(),
                step: 1,
                limit: 10,
                ..Default::default()
            }),
            ..Default::default()
        }
        .encode_to_vec()
        .into(),
    ))
    .await
    .unwrap();
    let mut entries = 0;
    loop {
        let response = fs_response(&mut data).await.read.unwrap();
        match fs_proto::read_response::Result::try_from(response.result).unwrap() {
            fs_proto::read_response::Result::RrStart => {}
            fs_proto::read_response::Result::RrEntry => {
                assert_eq!(response.data, b"once"[..]);
                entries += 1;
            }
            fs_proto::read_response::Result::RrEnd => break,
            other => panic!("unexpected read result: {other:?}"),
        }
    }
    assert_eq!(entries, 1);
    task.abort();
    assert!(task.await.unwrap_err().is_cancelled());
    fs.close().await.unwrap();
}

#[tokio::test]
async fn expired_registration_can_retry_with_a_fresh_signed_request() {
    let (listener, client) = fixture().await;
    let (_dir, fs) = fs().await;
    let mut registration = register::Registration::new(&client, &fs).unwrap();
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
        reply(stream, 200, &registration_response(&renewed)).await;
    });
    assert!(client.register(&registration).await.err().unwrap().retry);
    registration
        .refresh_if_expired(&client, &fs, deadline)
        .unwrap();
    client.register(&registration).await.ok().unwrap();
    server.await.unwrap();
}
