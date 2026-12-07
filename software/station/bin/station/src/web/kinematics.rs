use crate::kinematics::{Catalogue, SolveRequest};
use bytes::Bytes;
use http_body_util::{BodyExt, LengthLimitError, Limited, combinators::BoxBody};
use hyper::{Method, Request, Response, StatusCode, body::Body, header};
use serde::Serialize;
use std::error::Error;
use std::sync::Arc;
use tokio::sync::Semaphore;

use super::server::full;

type Reply = Response<BoxBody<Bytes, hyper::Error>>;
const MODELS_PATH: &str = "/api/ik/models";
const MAX_BODY_BYTES: usize = 4096;

pub struct IkApi {
    catalogue: Arc<Catalogue>,
    jobs: Arc<Semaphore>,
}

impl IkApi {
    pub fn new(catalogue: Catalogue) -> Self {
        let jobs = std::thread::available_parallelism().map_or(1, |count| count.get().min(4));
        Self {
            catalogue: Arc::new(catalogue),
            jobs: Arc::new(Semaphore::new(jobs)),
        }
    }

    pub fn handles(path: &str) -> bool {
        path == "/api/ik" || path.starts_with("/api/ik/")
    }

    pub async fn handle<B>(&self, request: Request<B>) -> Reply
    where
        B: Body<Data = Bytes>,
        B::Error: Into<Box<dyn Error + Send + Sync>>,
    {
        let path = request.uri().path().trim_end_matches('/');
        if path == MODELS_PATH {
            return if request.method() == Method::GET {
                json(StatusCode::OK, &self.catalogue.models().collect::<Vec<_>>())
            } else {
                method_not_allowed("GET")
            };
        }

        let Some((id, action @ ("urdf" | "solve"))) = path
            .strip_prefix(MODELS_PATH)
            .and_then(|path| path.strip_prefix('/'))
            .and_then(|path| path.split_once('/'))
        else {
            return error(StatusCode::NOT_FOUND, "unknown IK route");
        };
        let Some(model) = self.catalogue.get(id) else {
            return error(StatusCode::NOT_FOUND, "unknown model ID");
        };
        if action == "urdf" {
            return if request.method() == Method::GET {
                response(StatusCode::OK, "application/xml", model.urdf)
            } else {
                method_not_allowed("GET")
            };
        }
        if request.method() != Method::POST {
            return method_not_allowed("POST");
        }
        let id = id.to_owned();
        let body = match Limited::new(request.into_body(), MAX_BODY_BYTES)
            .collect()
            .await
        {
            Ok(body) => body.to_bytes(),
            Err(err) if err.is::<LengthLimitError>() => {
                return error(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "IK request exceeds 4096 bytes",
                );
            }
            Err(_) => return error(StatusCode::BAD_REQUEST, "could not read request body"),
        };
        let solve: SolveRequest = match serde_json::from_slice(&body) {
            Ok(solve) => solve,
            Err(err) => return error(StatusCode::BAD_REQUEST, &format!("invalid request: {err}")),
        };
        let Ok(permit) = self.jobs.clone().try_acquire_owned() else {
            return error(StatusCode::SERVICE_UNAVAILABLE, "IK workers are busy");
        };
        let catalogue = self.catalogue.clone();
        let result = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            // The catalogue is immutable and the ID was looked up above.
            catalogue.get(&id).expect("catalogued model").solve(solve)
        })
        .await;
        match result {
            Ok(Ok(result)) => json(StatusCode::OK, &result),
            Ok(Err(err)) => error(StatusCode::UNPROCESSABLE_ENTITY, &err.to_string()),
            Err(err) => {
                log::error!("IK worker failed: {err}");
                error(StatusCode::INTERNAL_SERVER_ERROR, "IK worker failed")
            }
        }
    }
}

fn method_not_allowed(allowed: &'static str) -> Reply {
    let mut reply = error(StatusCode::METHOD_NOT_ALLOWED, "method not allowed");
    reply
        .headers_mut()
        .insert(header::ALLOW, header::HeaderValue::from_static(allowed));
    reply
}

fn error(status: StatusCode, message: &str) -> Reply {
    json(status, &serde_json::json!({ "error": message }))
}

fn json(status: StatusCode, value: &impl Serialize) -> Reply {
    match serde_json::to_vec(value) {
        Ok(body) => response(status, "application/json", body),
        Err(err) => {
            log::error!("Could not encode IK response: {err}");
            response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "application/json",
                r#"{"error":"could not encode IK response"}"#,
            )
        }
    }
}

fn response(status: StatusCode, mime: &'static str, body: impl Into<Bytes>) -> Reply {
    let mut reply = Response::new(full(body));
    *reply.status_mut() = status;
    let headers = reply.headers_mut();
    headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(mime));
    headers.insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    reply
}

#[cfg(test)]
mod tests {
    use super::*;
    use http_body_util::Full;
    use serde_json::{Value, json};

    fn request(method: Method, path: &str, body: impl Into<Bytes>) -> Request<Full<Bytes>> {
        Request::builder()
            .method(method)
            .uri(path)
            .body(Full::new(body.into()))
            .unwrap()
    }

    async fn read_json(reply: Reply) -> Value {
        serde_json::from_slice(&reply.into_body().collect().await.unwrap().to_bytes()).unwrap()
    }

    #[tokio::test]
    async fn lists_models_serves_urdf_and_solves_by_id() {
        let api = IkApi::new(Catalogue::load().unwrap());
        let reply = api.handle(request(Method::GET, MODELS_PATH, "")).await;
        assert_eq!(reply.status(), StatusCode::OK);
        let catalogue = read_json(reply).await;
        let models = catalogue.as_array().unwrap();
        assert_eq!(models.len(), 5);
        let lamp = models
            .iter()
            .find(|model| model["id"] == "nc-lamp")
            .unwrap();
        assert_eq!(lamp["base_link"], "base_link");
        assert_eq!(lamp["tip_link"], "head");
        assert_eq!(lamp["joints"][0]["name"], "base_yaw");

        let reply = api
            .handle(request(Method::GET, "/api/ik/models/nc-lamp/urdf", ""))
            .await;
        assert_eq!(reply.headers()[header::CONTENT_TYPE], "application/xml");
        assert!(
            reply
                .into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .starts_with(b"<?xml")
        );

        // The known lamp pose uses only the shoulder rotation. All three
        // downstream offsets along X rotate by this same angle.
        let shoulder: f64 = 0.610865;
        let query = json!({
            "position_m": [-0.031 + 0.3353 * shoulder.cos(), 0., 0.10826 + 0.3353 * shoulder.sin()],
            "seed": [0., shoulder, 0., 0., 0.],
        });
        let path = "/api/ik/models/nc-lamp/solve";
        let reply = api
            .handle(request(Method::POST, path, query.to_string()))
            .await;
        assert_eq!(reply.status(), StatusCode::OK);
        let result = read_json(reply).await;
        assert_eq!(result["status"], "converged");
        assert_eq!(result["joints"], query["seed"]);
        assert!(result["angle_error_rad"].is_null());

        let reply = api
            .handle(request(Method::POST, path, r#"{"position_m":[20,0,0]}"#))
            .await;
        assert_eq!(reply.status(), StatusCode::OK);
        let result = read_json(reply).await;
        assert_eq!(result["status"], "no_convergence");
        assert!(result["joints"].is_null());
    }

    #[tokio::test]
    async fn rejects_invalid_routes_methods_and_requests() {
        let api = IkApi::new(Catalogue::load().unwrap());
        let reply = api
            .handle(request(Method::POST, "/api/ik/models/missing/solve", "{}"))
            .await;
        assert_eq!(reply.status(), StatusCode::NOT_FOUND);
        let path = "/api/ik/models/nc-lamp/solve";
        let reply = api.handle(request(Method::GET, path, "")).await;
        assert_eq!(reply.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(reply.headers()[header::ALLOW], "POST");
        for (body, expected) in [
            ("{}", StatusCode::BAD_REQUEST),
            (
                r#"{"position_m":[0,0,0],"quaternion_xyzw":[0,0,0,0]}"#,
                StatusCode::UNPROCESSABLE_ENTITY,
            ),
            (
                r#"{"position_m":[0,0,0],"seed":[0]}"#,
                StatusCode::UNPROCESSABLE_ENTITY,
            ),
        ] {
            assert_eq!(
                api.handle(request(Method::POST, path, body)).await.status(),
                expected
            );
        }
        let large = vec![b' '; MAX_BODY_BYTES + 1];
        assert_eq!(
            api.handle(request(Method::POST, path, large))
                .await
                .status(),
            StatusCode::PAYLOAD_TOO_LARGE
        );
    }
}
