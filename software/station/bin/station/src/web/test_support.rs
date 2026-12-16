use bytes::Bytes;
use fastwebsockets::{Frame, OpCode, WebSocket};
use http_body_util::Empty;
use hyper::{Request, header};
use hyper_util::rt::TokioIo;
use normfs::{
    NormFS, proto as fs_proto,
    proto::connections::{Event, Kind},
};
use std::time::Duration;

pub(super) fn upgrade_request(path: &str) -> Request<Empty<Bytes>> {
    Request::get(path)
        .header(header::HOST, "station")
        .header(header::CONNECTION, "Upgrade")
        .header(header::UPGRADE, "websocket")
        .header(header::SEC_WEBSOCKET_VERSION, "13")
        .header(header::SEC_WEBSOCKET_KEY, "dGhlIHNhbXBsZSBub25jZQ==")
        .body(Empty::new())
        .unwrap()
}

pub(super) const PRIVATE_CLOSE: &[u8] = b"private close text";

pub(super) async fn connection_events(fs: &NormFS) -> Vec<Event> {
    let queue = fs.resolve(normfs::CONNECTIONS_QUEUE);
    let count = fs.get_last_id(&queue).unwrap().to_u64().unwrap() + 1;
    let (tx, mut rx) = tokio::sync::mpsc::channel(count as usize);
    let start = normfs::ReadPosition::Absolute(normfs::UintN::zero());
    fs.read(&queue, start, count, 1, tx).await.unwrap();
    let mut events = Vec::new();
    while let Some(entry) = rx.recv().await {
        assert!(
            !entry
                .data
                .windows(PRIVATE_CLOSE.len())
                .any(|w| w == PRIVATE_CLOSE)
        );
        events.push(Event::decode(entry.data).unwrap());
    }
    assert_eq!(events[0].kind(), Kind::Started);
    events
}

pub(super) async fn fs_response(
    ws: &mut WebSocket<TokioIo<hyper::upgrade::Upgraded>>,
) -> fs_proto::ServerResponse {
    let frame = tokio::time::timeout(Duration::from_secs(5), ws.read_frame())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(frame.opcode, OpCode::Binary);
    fs_proto::ServerResponse::decode(Bytes::copy_from_slice(&frame.payload)).unwrap()
}

pub(super) fn fs_request(request: fs_proto::Request<'_>) -> Frame<'static> {
    Frame::binary(request.encode().unwrap().into())
}
