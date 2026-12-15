use super::*;
use fastwebsockets::{Frame, OpCode, Role, WebSocket};
use http_body_util::{BodyExt, Empty};
use hyper::{Request, client::conn::http1::SendRequest, header};
use ncmesh::{
    MeshAddress, NodeId,
    service::{MeshService, MeshServiceConfig},
    stream::{MeshStreamMux, PORT_WEB},
};
use normfs::{
    NormFsSettings, proto as fs_proto,
    server::mesh::{MeshConfig, MeshRelay},
};
use tokio::time::timeout;

// A Cloud proxy dials Station by Mesh ID, then speaks ordinary HTTP over port 2.
async fn http(mux: &MeshStreamMux, id: NodeId) -> SendRequest<Empty<Bytes>> {
    let stream = mux.connect(id, PORT_WEB).await.unwrap();
    let (sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream))
        .await
        .unwrap();
    tokio::spawn(connection.with_upgrades());
    sender
}

fn get(path: &str) -> Request<Empty<Bytes>> {
    Request::get(path)
        .header(header::HOST, "station")
        .body(Empty::new())
        .unwrap()
}

async fn check_assets(http: &mut SendRequest<Empty<Bytes>>) {
    let page = http.send_request(get("/")).await.unwrap();
    assert_eq!(page.status(), StatusCode::OK);
    assert_eq!(page.headers()[header::CONTENT_TYPE], "text/html");
    assert_eq!(page.headers()[header::VARY], "Accept-Encoding");
    let bytes = page.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        bytes.as_ref(),
        include_bytes!("../../../../../clients/station-viewer/dist/index.html")
    );
    let mut head = get("/index.html");
    *head.method_mut() = Method::HEAD;
    let response = http.send_request(head).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response.headers()[header::CONTENT_LENGTH],
        bytes.len().to_string()
    );
    assert!(
        response
            .into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .is_empty()
    );
    for path in [
        "/api/cloud-setup",
        "/cloud",
        "/cloud/",
        "/cloud-setup",
        "/cloud-setup/",
        "/assets/../index.html",
        "/devices/%2e%2e/index.html",
        "/station.yaml",
    ] {
        let response = http.send_request(get(path)).await.unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
    }
}

fn upgrade_request(path: &str) -> Request<Empty<Bytes>> {
    Request::get(path)
        .header(header::HOST, "station")
        .header(header::CONNECTION, "Upgrade")
        .header(header::UPGRADE, "websocket")
        .header(header::SEC_WEBSOCKET_VERSION, "13")
        .header(header::SEC_WEBSOCKET_KEY, "dGhlIHNhbXBsZSBub25jZQ==")
        .body(Empty::new())
        .unwrap()
}

async fn check_queues(http: &mut SendRequest<Empty<Bytes>>, fs: &NormFS) {
    let rejected = http
        .send_request(upgrade_request("/api/cloud-setup"))
        .await
        .unwrap();
    assert_eq!(rejected.status(), StatusCode::NOT_FOUND);
    let response = http.send_request(upgrade_request("/api")).await.unwrap();
    assert_eq!(response.status(), StatusCode::SWITCHING_PROTOCOLS);
    assert_eq!(
        response.headers()[header::SEC_WEBSOCKET_ACCEPT],
        "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="
    );
    let stream = hyper::upgrade::on(response).await.unwrap();
    let mut data = WebSocket::after_handshake(TokioIo::new(stream), Role::Client);
    data.write_frame(fs_request(fs_proto::Request::Setup { version: 1 }))
        .await
        .unwrap();
    let response = fs_response(&mut data).await;
    let setup = response.setup().unwrap();
    assert_eq!(setup.instance_id_bytes(), fs.get_instance_id_bytes());
    assert_eq!(
        setup.mesh_peer_id().as_ref(),
        fs.get_mesh_peer_id().as_bytes()
    );
    data.write_frame(fs_request(fs_proto::Request::Write {
        write_id: 7,
        queue_id: "relay/test",
        packets: &[Bytes::from_static(b"through cloud")],
    }))
    .await
    .unwrap();
    let response = fs_response(&mut data).await;
    let write = response.write().unwrap();
    assert_eq!(write.write_id(), 7);
    assert_eq!(
        write.result_value(),
        fs_proto::write_response::Result::WrDone as i32
    );
    data.write_frame(fs_request(fs_proto::Request::Read {
        read_id: 8,
        queue_id: "relay/test",
        offset: None,
        limit: 1,
        step: 1,
        accept_encodings: &[],
    }))
    .await
    .unwrap();
    let mut found = false;
    loop {
        let response = fs_response(&mut data).await;
        let read = response.read().unwrap();
        assert_eq!(read.read_id(), 8);
        match fs_proto::read_response::Result::try_from(read.result_value()).unwrap() {
            fs_proto::read_response::Result::RrStart => {}
            fs_proto::read_response::Result::RrEntry => {
                assert_eq!(read.data(), b"through cloud"[..]);
                found = true;
            }
            fs_proto::read_response::Result::RrEnd => break,
            other => panic!("unexpected read result: {other:?}"),
        }
    }
    assert!(found);
}

async fn fs_response(
    ws: &mut WebSocket<TokioIo<hyper::upgrade::Upgraded>>,
) -> fs_proto::ServerResponse {
    let frame = tokio::time::timeout(Duration::from_secs(5), ws.read_frame())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(frame.opcode, OpCode::Binary);
    fs_proto::ServerResponse::decode(Bytes::copy_from_slice(&frame.payload)).unwrap()
}

fn fs_request(request: fs_proto::Request<'_>) -> Frame<'static> {
    Frame::binary(request.encode().unwrap().into())
}

#[tokio::test]
async fn cloud_fetches_the_viewer_and_upgrades_to_normfs_on_the_same_mesh_stream() {
    timeout(Duration::from_secs(20), async {
        let dir = tempfile::tempdir().unwrap();
        let fs = Arc::new(
            NormFS::new(dir.path().join("station"), NormFsSettings::all_active())
                .await
                .unwrap(),
        );
        let addr = "127.0.0.1:0".parse().unwrap();
        let relay = MeshRelay::bind(addr).await.unwrap();
        let relay_addr = relay.local_addr().unwrap();
        let relay = tokio::spawn(relay.run());

        let mut cloud = MeshServiceConfig::new(dir.path().join("cloud"), addr);
        cloud.relays.push(relay_addr);
        cloud.relay_only = true;
        let (handle, events, worker) = MeshService::start(cloud).await.unwrap();
        let (mux, _) = MeshStreamMux::new(handle.clone(), events);
        let mut config = MeshConfig::new(addr);
        config.relays.push(relay_addr.to_string());
        config.access = MeshAccess::Only(vec![handle.local_node_id()]);
        let (stop, done) = tokio::sync::oneshot::channel();
        let station = tokio::spawn(crate::mesh::run(Some(config), fs.clone(), None, async {
            done.await.map_err(io::Error::other)
        }));
        let peer = fs.get_mesh_peer_id();
        handle
            .connect_address(MeshAddress::new(peer))
            .await
            .unwrap();
        mux.wait_peer_connected(peer, Duration::from_secs(10))
            .await
            .unwrap();
        let mut sender = http(&mux, peer).await;
        check_assets(&mut sender).await;
        check_queues(&mut sender, &fs).await;

        stop.send(()).unwrap();
        station.await.unwrap().unwrap();
        mux.shutdown().await;
        handle.shutdown().await;
        worker.await.unwrap();
        relay.abort();
        fs.close().await.unwrap();
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn authenticated_session_outside_the_web_allow_list_gets_no_http_or_upgrade() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    timeout(Duration::from_secs(15), async {
        let dir = tempfile::tempdir().unwrap();
        let fs = Arc::new(
            NormFS::new(dir.path().join("station"), NormFsSettings::all_active())
                .await
                .unwrap(),
        );
        let addr = "127.0.0.1:0".parse().unwrap();
        // Keep the underlying session authenticated, as can happen with a saved peer.
        let endpoint = MeshConfig::new(addr).bind(fs.clone()).await.unwrap();
        let peer = fs.get_mesh_peer_id();
        let address = MeshAddress::new(peer).with_direct_addrs([endpoint.mux().handle().local_addr()]);
        let listener = endpoint.mux().listen(PORT_WEB).await.unwrap();
        let (stop, done) = tokio::sync::oneshot::channel();
        let station_fs = fs.clone();
        let station = tokio::spawn(endpoint.run_until(async move {
            tokio::select! {
                result = done => result.map_err(io::Error::other),
                result = serve(listener, station_fs, MeshAccess::Only(vec![])) => result,
            }
        }));
        let config = MeshServiceConfig::new(dir.path().join("client"), addr);
        let (handle, events, worker) = MeshService::start(config).await.unwrap();
        let (mux, _) = MeshStreamMux::new(handle.clone(), events);
        handle.connect_address(address).await.unwrap();
        mux.wait_peer_connected(peer, Duration::from_secs(5)).await.unwrap();
        for request in [
            "GET / HTTP/1.1\r\nHost: station\r\n\r\n",
            "GET /api HTTP/1.1\r\nHost: station\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
        ] {
            let mut stream = mux.connect(peer, PORT_WEB).await.unwrap();
            let _ = stream.write_all(request.as_bytes()).await;
            assert!(matches!(stream.read(&mut [0]).await, Ok(0) | Err(_)));
        }
        stop.send(()).unwrap();
        station.await.unwrap().unwrap();
        mux.shutdown().await;
        handle.shutdown().await;
        worker.await.unwrap();
        fs.close().await.unwrap();
    }).await.unwrap();
}
