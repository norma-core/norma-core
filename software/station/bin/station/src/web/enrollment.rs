use crate::cloud::enrollment::Enrollment;
use bytes::Bytes;
use http_body_util::{BodyExt, Limited, combinators::BoxBody};
use hyper::{Method, Request, Response, StatusCode, body::Incoming, header};
use serde::Deserialize;
use std::net::{IpAddr, SocketAddr};
use uuid::Uuid;

const REQUEST_LIMIT: usize = 4096;

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Command {
    RequestCode {
        email: String,
    },
    Authenticate {
        email: String,
        challenge: String,
        code: String,
        name: String,
        upload: bool,
    },
    Select {
        flow_id: Uuid,
        team_id: String,
    },
    Recover,
    RestartExpired,
}

pub(super) async fn handle(
    enrollment: &Enrollment,
    req: Request<Incoming>,
    local: SocketAddr,
) -> Response<BoxBody<Bytes, hyper::Error>> {
    if !local_host(&req, local) {
        return error(
            StatusCode::FORBIDDEN,
            "Open setup using the station IP address.",
        );
    }
    let body = if req.method() == Method::GET {
        enrollment
            .status()
            .and_then(|status| Ok(serde_json::to_value(status)?))
    } else if req.method() == Method::POST {
        if !same_origin(&req) {
            return error(
                StatusCode::FORBIDDEN,
                "Station setup must come from this page.",
            );
        }
        let bytes = match Limited::new(req.into_body(), REQUEST_LIMIT).collect().await {
            Ok(body) => body.to_bytes(),
            Err(_) => return error(StatusCode::BAD_REQUEST, "Invalid setup request."),
        };
        let request = match serde_json::from_slice::<Command>(&bytes) {
            Ok(request) => request,
            Err(_) => return error(StatusCode::BAD_REQUEST, "Invalid setup request."),
        };
        match request {
            Command::RequestCode { email } => enrollment
                .request_code(email)
                .await
                .and_then(|challenge| Ok(serde_json::to_value(challenge)?)),
            Command::Authenticate {
                email,
                challenge,
                code,
                name,
                upload,
            } => enrollment
                .authenticate(email, &challenge, code, name, upload)
                .await
                .and_then(|status| Ok(serde_json::to_value(status)?)),
            Command::Select { flow_id, team_id } => enrollment
                .select(flow_id, &team_id)
                .await
                .and_then(|status| Ok(serde_json::to_value(status)?)),
            Command::RestartExpired => enrollment
                .restart_expired()
                .await
                .and_then(|status| Ok(serde_json::to_value(status)?)),
            Command::Recover => enrollment
                .recover()
                .await
                .and_then(|status| Ok(serde_json::to_value(status)?)),
        }
    } else {
        return error(StatusCode::METHOD_NOT_ALLOWED, "Method not allowed.");
    };
    match body {
        Ok(value) => response(StatusCode::OK, value),
        Err(failure) => {
            log::warn!("Station cloud setup failed: {failure:#}");
            let message = failure.to_string();
            error(StatusCode::BAD_REQUEST, &message)
        }
    }
}

fn local_host(req: &Request<Incoming>, local: SocketAddr) -> bool {
    let Some(host) = req
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
    else {
        return false;
    };
    let Ok(authority) = host.parse::<hyper::http::uri::Authority>() else {
        return false;
    };
    if authority.port_u16().unwrap_or(80) != local.port() {
        return false;
    }
    let name = authority
        .host()
        .trim_start_matches('[')
        .trim_end_matches(']');
    if name.eq_ignore_ascii_case("localhost") {
        return local.ip().is_loopback();
    }
    name.parse::<IpAddr>()
        .is_ok_and(|address| address == local.ip())
}

fn same_origin(req: &Request<Incoming>) -> bool {
    let host = req
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok());
    let json = req
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|value| value == "application/json");
    json && host
        .zip(origin)
        .is_some_and(|(host, origin)| origin.strip_prefix("http://") == Some(host))
}

fn error(status: StatusCode, message: &str) -> Response<BoxBody<Bytes, hyper::Error>> {
    response(status, serde_json::json!({ "error": message }))
}

fn response(
    status: StatusCode,
    value: serde_json::Value,
) -> Response<BoxBody<Bytes, hyper::Error>> {
    let mut response = Response::new(super::server::full(value.to_string()));
    *response.status_mut() = status;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        header::HeaderValue::from_static("application/json"),
    );
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    response
}
