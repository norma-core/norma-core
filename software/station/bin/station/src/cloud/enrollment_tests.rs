use super::enrollment::{Enrollment, Status, wire};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::{Request, Response, StatusCode, body::Incoming};
use hyper_util::rt::TokioIo;
use prost::Message;
use std::convert::Infallible;
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;
use uuid::Uuid;

const MESH_ID: ncmesh::NodeId = ncmesh::NodeId([5; 48]);
const SESSION: [u8; 32] = [8; 32];
const SECRET: [u8; 64] = [7; 64];

struct Cloud {
    teams: Vec<Bytes>,
    writes: Mutex<Vec<Vec<u8>>>,
    fail: Mutex<bool>,
}

impl Cloud {
    async fn start(count: usize) -> (Arc<Self>, url::Url) {
        let cloud = Arc::new(Self {
            teams: (0..count)
                .map(|_| Bytes::copy_from_slice(Uuid::new_v4().as_bytes()))
                .collect(),
            writes: Mutex::new(Vec::new()),
            fail: Mutex::new(false),
        });
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin =
            url::Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let server = cloud.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let server = server.clone();
                tokio::spawn(async move {
                    let service = hyper::service::service_fn(move |request| {
                        let server = server.clone();
                        async move { Ok::<_, Infallible>(server.serve(request).await) }
                    });
                    hyper::server::conn::http1::Builder::new()
                        .serve_connection(TokioIo::new(stream), service)
                        .await
                        .unwrap();
                });
            }
        });
        (cloud, origin)
    }

    async fn serve(&self, request: Request<Incoming>) -> Response<Full<Bytes>> {
        let authorized = request
            .headers()
            .get("authorization")
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        assert_eq!(request.uri().path(), "/exec");
        let body = request.into_body().collect().await.unwrap().to_bytes();
        let request = wire::ClientRequest::decode(body.clone()).unwrap();
        let user = request.user.unwrap();
        let mut reply = wire::UserResponse::default();
        if let Some(pair) = user.station_pair {
            assert!(authorized.is_none());
            let result = match wire::StationPairAction::try_from(pair.action).unwrap() {
                wire::StationPairAction::SpaStart => {
                    self.writes.lock().unwrap().push(body.to_vec());
                    assert_eq!(pair.station_id.as_ref(), MESH_ID.as_bytes());
                    wire::StationPairResponse {
                        code: "ABCDE23456".into(),
                        pairing_id: self.teams[0].clone(),
                        expires_at_ms: 1000,
                        device_secret: Bytes::from_static(&SECRET),
                        ..Default::default()
                    }
                }
                wire::StationPairAction::SpaPoll => {
                    assert_eq!(pair.device_secret.as_ref(), &SECRET);
                    assert_eq!(pair.pairing_id, self.teams[0]);
                    if *self.fail.lock().unwrap() {
                        wire::StationPairResponse {
                            result: wire::StationPairResult::SprPending as i32,
                            ..Default::default()
                        }
                    } else {
                        wire::StationPairResponse {
                            station_id: Bytes::copy_from_slice(MESH_ID.as_bytes()),
                            team_id: self.teams[0].clone(),
                            ..Default::default()
                        }
                    }
                }
                _ => panic!("unexpected station pairing action"),
            };
            reply.station_pair = Some(result);
        } else if let Some(email) = user.request_email_code {
            assert!(authorized.is_none());
            assert_eq!(email.email, "user@example.test");
            reply.request_email_code = Some(wire::EmailCodeResponse {
                result: wire::EmailCodeResult::EcrAccepted as i32,
                challenge_id: Bytes::copy_from_slice(Uuid::new_v4().as_bytes()),
                expires_at_ms: 1000,
                next_try_at_ms: 900,
            });
        } else if let Some(authenticate) = user.authenticate {
            assert!(authorized.is_none());
            assert_eq!(authenticate.code, "123456");
            reply.authenticate = Some(wire::AuthenticateResponse {
                session: Some(wire::Session {
                    token: Bytes::from_static(&SESSION),
                }),
                ..Default::default()
            });
        } else {
            assert_eq!(
                authorized,
                Some(format!("Bearer {}", URL_SAFE_NO_PAD.encode(SESSION)))
            );
            if let Some(page) = user.workspaces {
                let offset = if page.after_id.is_empty() { 0 } else { 1 };
                let list = self
                    .teams
                    .iter()
                    .skip(offset)
                    .take(1)
                    .map(|id| wire::Workspace {
                        id: id.clone(),
                        name: format!("Workspace {}", offset + 1),
                    })
                    .collect();
                reply.workspaces = Some(wire::ListWorkspaceResponse {
                    result: wire::SessionResult::SrOk as i32,
                    list,
                    next_after_id: if offset == 0 && self.teams.len() > 1 {
                        self.teams[0].clone()
                    } else {
                        Bytes::new()
                    },
                });
            } else if let Some(token) = user.api_token {
                let create = token.create.unwrap();
                assert!(self.teams.contains(&create.team_id));
                assert_eq!(create.tags, ["station"]);
                assert_eq!(create.station_ids, [MESH_ID.as_bytes().as_slice()]);
                self.writes.lock().unwrap().push(body.to_vec());
                if *self.fail.lock().unwrap() {
                    let mut response = Response::new(Full::new(Bytes::new()));
                    *response.status_mut() = StatusCode::INTERNAL_SERVER_ERROR;
                    return response;
                }
                reply.api_token = Some(wire::ApiTokenResponse {
                    result: 0,
                    token: Some(wire::TokenInfo {
                        team_id: create.team_id,
                        permissions: create.permissions,
                        tags: create.tags,
                        station_ids: create.station_ids,
                        station_scoped: true,
                    }),
                    secret: Bytes::from_static(&SECRET),
                });
            } else {
                panic!("unexpected Cloud request");
            }
        }
        let response = wire::ServerResponse {
            trx: request.trx,
            user: Some(reply),
            ..Default::default()
        };
        Response::new(Full::new(response.encode_to_vec().into()))
    }
}

fn config() -> (tempfile::TempDir, std::path::PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station.yaml");
    std::fs::write(
        &path,
        "drivers:\n  system-info: false\nother-setting: keep\n",
    )
    .unwrap();
    (dir, path)
}

async fn authenticate(enrollment: &Enrollment, upload: bool) -> anyhow::Result<Status> {
    let email = "user@example.test".to_owned();
    let challenge = enrollment.request_code(email.clone()).await?;
    enrollment
        .authenticate(
            email,
            &challenge.id,
            "123456".into(),
            "Lab station".into(),
            upload,
        )
        .await
}

#[tokio::test]
async fn one_workspace_recovers_the_same_write_after_station_restart() {
    let (cloud, origin) = Cloud::start(1).await;
    let (_dir, path) = config();
    *cloud.fail.lock().unwrap() = true;
    let enrollment = Enrollment::with_origin(path.clone(), origin.clone(), MESH_ID).unwrap();
    assert!(authenticate(&enrollment, true).await.is_err());
    assert!(matches!(enrollment.status().unwrap(), Status::Recover));
    assert!(!enrollment.configured().unwrap());
    drop(enrollment);

    *cloud.fail.lock().unwrap() = false;
    let reopened = Enrollment::with_origin(path.clone(), origin, MESH_ID).unwrap();
    assert!(matches!(
        reopened.recover().await.unwrap(),
        Status::Saved(_)
    ));
    let writes = cloud.writes.lock().unwrap();
    assert_eq!(writes.len(), 4);
    assert!(writes.iter().all(|body| body == &writes[0]));
    let saved: serde_json::Value = serde_saphyr::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert_eq!(saved["other-setting"].as_str(), Some("keep"));
    let token = saved["cloud"]["token"].as_str().unwrap();
    assert_eq!(token, URL_SAFE_NO_PAD.encode(SECRET));
    assert_eq!(saved["cloud"]["upload"].as_bool(), Some(true));
}

#[tokio::test]
async fn no_workspaces_does_not_issue_and_multiple_require_an_eligible_selection() {
    let (_dir, path) = config();
    let (empty, origin) = Cloud::start(0).await;
    let enrollment = Enrollment::with_origin(path.clone(), origin, MESH_ID).unwrap();
    assert!(matches!(
        authenticate(&enrollment, false).await.unwrap(),
        Status::NoWorkspaces
    ));
    assert!(empty.writes.lock().unwrap().is_empty());

    let (cloud, origin) = Cloud::start(2).await;
    let enrollment = Enrollment::with_origin(path, origin, MESH_ID).unwrap();
    let Status::Select {
        flow_id,
        workspaces,
    } = authenticate(&enrollment, false).await.unwrap()
    else {
        panic!("workspace selection required");
    };
    assert_eq!(workspaces.len(), 2);
    assert!(cloud.writes.lock().unwrap().is_empty());
    let flow_id = Uuid::parse_str(&flow_id).unwrap();
    assert!(
        enrollment
            .select(flow_id, "foreign-workspace")
            .await
            .is_err()
    );
    assert!(cloud.writes.lock().unwrap().is_empty());
    assert!(matches!(
        enrollment.select(flow_id, &workspaces[1].id).await.unwrap(),
        Status::Saved(_)
    ));
    let writes = cloud.writes.lock().unwrap();
    assert_eq!(writes.len(), 1);
    let request = wire::ClientRequest::decode(writes[0].as_slice()).unwrap();
    let create = request.user.unwrap().api_token.unwrap().create.unwrap();
    assert_eq!(create.team_id, cloud.teams[1]);
    assert_eq!(
        create.permissions,
        [wire::TokenPermission::AtpStationWrite as i32]
    );
}

#[tokio::test]
async fn expired_enrollment_can_start_again_with_a_fresh_transaction() {
    let (cloud, origin) = Cloud::start(1).await;
    let (_dir, path) = config();
    let pending_path = path.with_extension("yaml.cloud-enrollment");
    let enrollment = Enrollment::with_origin(path, origin, MESH_ID).unwrap();
    *cloud.fail.lock().unwrap() = true;
    assert!(authenticate(&enrollment, false).await.is_err());
    assert!(matches!(
        enrollment.restart_expired().await.unwrap(),
        Status::Recover
    ));

    let mut pending: serde_json::Value =
        serde_saphyr::from_slice(&std::fs::read(&pending_path).unwrap()).unwrap();
    pending["started_at_ms"] = 0.into();
    std::fs::write(&pending_path, serde_saphyr::to_string(&pending).unwrap()).unwrap();
    assert!(
        matches!(enrollment.status().unwrap(), Status::Expired { station_name } if station_name == "Lab station")
    );
    assert!(enrollment.recover().await.is_err());
    assert_eq!(cloud.writes.lock().unwrap().len(), 3);
    assert!(matches!(
        enrollment.restart_expired().await.unwrap(),
        Status::Ready
    ));

    *cloud.fail.lock().unwrap() = false;
    assert!(matches!(
        authenticate(&enrollment, false).await.unwrap(),
        Status::Saved(_)
    ));
    let writes = cloud.writes.lock().unwrap();
    let first = wire::ClientRequest::decode(writes[0].as_slice()).unwrap();
    let last = wire::ClientRequest::decode(writes[3].as_slice()).unwrap();
    assert_ne!(first.trx, last.trx);
}

#[tokio::test]
async fn pairing_survives_restart_and_waits_for_cloud_approval() {
    let (cloud, origin) = Cloud::start(1).await;
    let (_dir, path) = config();
    let open = || Enrollment::with_origin(path.clone(), origin.clone(), MESH_ID).unwrap();
    let first = open();
    *cloud.fail.lock().unwrap() = true;
    let (a, b) = tokio::join!(
        first.begin_pairing("Bench".into(), false),
        first.begin_pairing("Bench".into(), false)
    );
    for status in [a.unwrap(), b.unwrap()] {
        let local = serde_json::to_value(status).unwrap();
        assert_eq!(local["code"], "ABCDE23456");
        assert_eq!(
            local["verification_url"],
            origin.join("/pair").unwrap().as_str()
        );
        assert_eq!(local.as_object().unwrap().len(), 4);
    }
    assert_eq!(cloud.writes.lock().unwrap().len(), 1);
    first.advance_pairing().await.unwrap();
    assert!(!first.configured().unwrap());
    drop(first);
    *cloud.fail.lock().unwrap() = false;
    let wrong =
        Enrollment::with_origin(path.clone(), origin.clone(), ncmesh::NodeId([6; 48])).unwrap();
    assert!(wrong.advance_pairing().await.is_err());
    let restarted = open();
    restarted.advance_pairing().await.unwrap();
    let saved = serde_json::to_value(restarted.status().unwrap()).unwrap();
    assert_eq!(saved["state"], "saved");
    assert_eq!(
        saved["station_url"],
        format!("{}stations/{}", origin, MESH_ID.to_b64url())
    );
    let config: serde_json::Value =
        serde_saphyr::from_slice(&std::fs::read(path).unwrap()).unwrap();
    assert_eq!(config["cloud"]["name"], "Bench");
    assert_eq!(config["cloud"]["token"], URL_SAFE_NO_PAD.encode(SECRET));
}

#[tokio::test]
async fn cancelled_pairing_returns_to_setup_without_asking_cloud() {
    let (cloud, origin) = Cloud::start(1).await;
    let (_dir, path) = config();
    let enrollment = Enrollment::with_origin(path, origin, MESH_ID).unwrap();
    assert!(matches!(
        enrollment
            .begin_pairing("Bench".into(), false)
            .await
            .unwrap(),
        Status::Pairing { .. }
    ));
    let asked = cloud.writes.lock().unwrap().len();
    assert!(matches!(
        enrollment.cancel_pairing().await.unwrap(),
        Status::Ready
    ));
    assert!(matches!(
        enrollment.cancel_pairing().await.unwrap(),
        Status::Ready
    ));
    assert_eq!(cloud.writes.lock().unwrap().len(), asked);
    assert!(!enrollment.configured().unwrap());
}

#[test]
fn rewriting_the_configuration_keeps_key_order_and_string_values() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("station.yaml");
    std::fs::write(
        &path,
        "zeta: \"123\"\nalpha:\n  yes-no: \"true\"\n  empty: \"\"\n  nothing: \"null\"\n  beta: 1.5\nmiddle: [3, 1, 2]\nunset:\n",
    )
    .unwrap();
    let read = || -> serde_json::Value {
        serde_saphyr::from_slice(&std::fs::read(&path).unwrap()).unwrap()
    };
    let before = read();
    super::enrollment::write_yaml(&path, &before, true).unwrap();
    let after = read();
    assert_eq!(after, before);
    let keys: Vec<_> = after.as_object().unwrap().keys().collect();
    assert_eq!(keys, ["zeta", "alpha", "middle", "unset"]);
    let alpha: Vec<_> = after["alpha"].as_object().unwrap().keys().collect();
    assert_eq!(alpha, ["yes-no", "empty", "nothing", "beta"]);
    assert_eq!(after["zeta"], "123");
    assert_eq!(after["alpha"]["yes-no"], "true");
    assert_eq!(after["alpha"]["nothing"], "null");
    assert!(after["unset"].is_null());
}
