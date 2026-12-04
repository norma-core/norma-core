//! Plain-HTTP client for the lamp's REST API (`GET /api/lamp`, `GET /api/status`,
//! `POST /api/action`, `/api/led`, `/api/torque`, `/api/pose`). Every POST answers
//! with the same object as `GET /api/lamp`.

use crate::wifi_lamp_proto::{Joint, LampState, Light, SafePose, SetLight, SetPose};
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::{Method, Request, StatusCode, Uri, header};
use hyper_util::client::legacy::Client;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::rt::TokioExecutor;
use log::warn;
use serde::{Deserialize, Deserializer};
use serde_json::{Map, Value, json};
use std::time::Duration;

/// The lamp's joint names, base to head, as `/api/pose` takes them.
pub const JOINT_NAMES: [&str; 5] = ["yaw", "shoulder", "elbow", "wrist", "roll"];

/// The lamp answers in ~50 ms; a pose move can hold the reply a little longer.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

const MAX_ERROR_LEN: usize = 200;

/// A lamp's configured `ip`, which is also its id, and the
/// `http://<host>[:port]` built from it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LampAddress {
    id: String,
    url: String,
}

impl LampAddress {
    /// Takes `192.168.0.56`, `192.168.0.56:80` or a host name; no scheme, no path.
    pub fn parse(ip: &str) -> Result<Self, String> {
        let host = ip.trim();
        if host.is_empty() {
            return Err("wifi-lamp ip is empty".to_string());
        }
        if host.contains("://") {
            return Err(format!(
                "wifi-lamp ip '{host}': give the address only, e.g. 192.168.0.56"
            ));
        }
        if !host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b':')
        {
            return Err(format!(
                "wifi-lamp ip '{host}' must be an IP or host name, optionally with :port"
            ));
        }
        let url = format!("http://{host}");
        let uri: Uri = format!("{url}/api/lamp")
            .parse()
            .map_err(|e| format!("wifi-lamp ip '{host}' is not valid: {e}"))?;
        if uri.host().is_none_or(str::is_empty) {
            return Err(format!("wifi-lamp ip '{host}' has no host"));
        }
        Ok(Self {
            id: host.to_string(),
            url,
        })
    }

    /// The address as configured, without spaces around it.
    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn as_str(&self) -> &str {
        &self.url
    }

    fn join(&self, path: &str) -> Result<Uri, String> {
        format!("{}{}", self.url, path)
            .parse()
            .map_err(|e| format!("bad request URL: {e}"))
    }
}

// One odd number (a null, a fraction, -1 for a servo that did not answer) must
// not cost the whole reading: numbers are read loosely and saturate.
fn loose_number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f64, D::Error> {
    Ok(Option::<f64>::deserialize(deserializer)?.unwrap_or(0.0))
}

fn loose_u32<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    Ok(loose_number(deserializer)?.round() as u32)
}

fn loose_i32<'de, D: Deserializer<'de>>(deserializer: D) -> Result<i32, D::Error> {
    Ok(loose_number(deserializer)?.round() as i32)
}

fn loose_f32<'de, D: Deserializer<'de>>(deserializer: D) -> Result<f32, D::Error> {
    Ok(loose_number(deserializer)? as f32)
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct JointJson {
    name: String,
    #[serde(deserialize_with = "loose_u32")]
    id: u32,
    ok: bool,
    #[serde(deserialize_with = "loose_f32")]
    target: f32,
    #[serde(deserialize_with = "loose_f32")]
    deg: f32,
    #[serde(deserialize_with = "loose_u32")]
    ticks: u32,
    #[serde(deserialize_with = "loose_i32")]
    load: i32,
    #[serde(deserialize_with = "loose_i32")]
    temp: i32,
    #[serde(deserialize_with = "loose_f32")]
    v: f32,
    #[serde(rename = "mA", deserialize_with = "loose_i32")]
    ma: i32,
    #[serde(deserialize_with = "loose_f32")]
    min: f32,
    #[serde(deserialize_with = "loose_f32")]
    max: f32,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct IdleJson {
    set: String,
    now: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct LedJson {
    ok: bool,
    mode: String,
    color: String,
    color2: String,
    #[serde(deserialize_with = "loose_u32")]
    bri: u32,
    #[serde(deserialize_with = "loose_u32")]
    spd: u32,
    #[serde(deserialize_with = "loose_u32")]
    ct: u32,
    leds: String,
    modes: Vec<String>,
    idle: IdleJson,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct SafePoseJson {
    name: String,
    q: Vec<f32>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct SearchJson {
    on: bool,
    state: String,
}

#[derive(Debug, Deserialize)]
struct LampJson {
    torque: bool,
    #[serde(default)]
    speed: u32,
    #[serde(default)]
    acc: u32,
    #[serde(default)]
    action: String,
    #[serde(default, rename = "floorBlocked")]
    floor_blocked: bool,
    joints: Vec<JointJson>,
    #[serde(default)]
    led: LedJson,
    #[serde(default)]
    actions: Vec<String>,
    #[serde(default, rename = "safePoses")]
    safe_poses: Vec<SafePoseJson>,
    #[serde(default, rename = "inSafePose")]
    in_safe_pose: bool,
    #[serde(default)]
    search: SearchJson,
}

/// Ring pixels come as one hex string, 6 digits per LED.
fn decode_hex(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let digit = |b: u8| (b as char).to_digit(16);
    bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map_while(|pair| Some((digit(pair[0])? * 16 + digit(pair[1])?) as u8))
        .collect()
}

/// Parses the `/api/lamp` object (also the reply to every POST). Status fields stay
/// at their defaults; [`apply_status`] fills them.
pub fn parse_lamp(body: &[u8]) -> Result<LampState, String> {
    let lamp: LampJson =
        serde_json::from_slice(body).map_err(|e| format!("bad lamp reply: {e}"))?;
    Ok(LampState {
        torque: lamp.torque,
        speed: lamp.speed,
        acc: lamp.acc,
        action: lamp.action,
        in_safe_pose: lamp.in_safe_pose,
        floor_blocked: lamp.floor_blocked,
        joints: lamp
            .joints
            .into_iter()
            .map(|j| Joint {
                name: j.name,
                id: j.id,
                ok: j.ok,
                target: j.target,
                deg: j.deg,
                ticks: j.ticks,
                load: j.load,
                temp: j.temp,
                volts: j.v,
                ma: j.ma,
                min: j.min,
                max: j.max,
            })
            .collect(),
        light: Some(Light {
            ok: lamp.led.ok,
            pixels: Bytes::from(decode_hex(&lamp.led.leds)),
            mode: lamp.led.mode,
            color: lamp.led.color,
            color2: lamp.led.color2,
            bri: lamp.led.bri,
            spd: lamp.led.spd,
            ct: lamp.led.ct,
            modes: lamp.led.modes,
            idle_set: lamp.led.idle.set,
            idle_now: lamp.led.idle.now,
        }),
        actions: lamp.actions,
        safe_poses: lamp
            .safe_poses
            .into_iter()
            .map(|p| SafePose {
                name: p.name,
                q: p.q,
            })
            .collect(),
        search_on: lamp.search.on,
        search_state: lamp.search.state,
        ..Default::default()
    })
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct WifiJson {
    ssid: String,
    #[serde(deserialize_with = "loose_i32")]
    rssi: i32,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct AppJson {
    version: String,
    slot: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct BootJson {
    reason: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct CamJson {
    present: bool,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct StatusJson {
    #[serde(deserialize_with = "loose_u32")]
    up: u32,
    #[serde(deserialize_with = "loose_u32")]
    heap: u32,
    #[serde(deserialize_with = "loose_f32")]
    temp: f32,
    wifi: WifiJson,
    app: AppJson,
    boot: BootJson,
    cam: CamJson,
}

pub fn apply_status(state: &mut LampState, body: &[u8]) -> Result<(), String> {
    let status: StatusJson =
        serde_json::from_slice(body).map_err(|e| format!("bad status reply: {e}"))?;
    state.uptime_s = status.up;
    state.heap_free = status.heap;
    state.chip_temp = status.temp;
    state.wifi_ssid = status.wifi.ssid;
    state.wifi_rssi = status.wifi.rssi;
    state.app_version = status.app.version;
    state.app_slot = status.app.slot;
    state.boot_reason = status.boot.reason;
    state.cam_present = status.cam.present;
    Ok(())
}

/// Status fields of the previous state, kept when a POST reply (lamp object only)
/// replaces the state.
pub fn carry_status(state: &mut LampState, previous: &LampState) {
    state.uptime_s = previous.uptime_s;
    state.heap_free = previous.heap_free;
    state.chip_temp = previous.chip_temp;
    state.wifi_ssid = previous.wifi_ssid.clone();
    state.wifi_rssi = previous.wifi_rssi;
    state.app_version = previous.app_version.clone();
    state.app_slot = previous.app_slot.clone();
    state.boot_reason = previous.boot_reason.clone();
    state.cam_present = previous.cam_present;
}

pub fn light_body(light: &SetLight) -> Value {
    let mut body = Map::new();
    if !light.mode.is_empty() {
        body.insert("mode".into(), json!(light.mode));
    }
    if !light.color.is_empty() {
        body.insert("color".into(), json!(light.color));
    }
    if light.set_bri {
        body.insert("bri".into(), json!(light.bri));
    }
    if light.spd != 0 {
        body.insert("spd".into(), json!(light.spd));
    }
    Value::Object(body)
}

/// Only the joints that are set: the lamp keeps the others at their target.
pub fn pose_body(pose: &SetPose) -> Value {
    let mut body = Map::new();
    for joint in &pose.joints {
        body.insert(joint.name.clone(), json!(joint.deg));
    }
    if pose.speed != 0 {
        body.insert("speed".into(), json!(pose.speed));
    }
    Value::Object(body)
}

/// The text to show for a refused request: the lamp sends plain text.
pub fn error_text(status: StatusCode, body: &[u8]) -> String {
    let detail = String::from_utf8_lossy(body).trim().to_string();
    let mut text = format!("HTTP {}", status.as_u16());
    if !detail.is_empty() {
        text.push_str(": ");
        text.push_str(&detail);
    }
    if text.len() > MAX_ERROR_LEN {
        let mut end = MAX_ERROR_LEN;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push('…');
    }
    text
}

pub struct LampClient {
    address: LampAddress,
    client: Client<HttpConnector, Full<Bytes>>,
}

impl LampClient {
    pub fn new(address: LampAddress) -> Self {
        let client = Client::builder(TokioExecutor::new()).build_http();
        Self { address, client }
    }

    pub fn address(&self) -> &LampAddress {
        &self.address
    }

    /// `/api/lamp` plus `/api/status`. The lamp object alone is a good reading:
    /// when only the status call fails, the status fields of `previous` are kept.
    pub async fn state(&self, previous: Option<&LampState>) -> Result<LampState, String> {
        let mut state = parse_lamp(&self.send(Method::GET, "/api/lamp", None).await?)?;
        let status = match self.send(Method::GET, "/api/status", None).await {
            Ok(body) => apply_status(&mut state, &body),
            Err(message) => Err(message),
        };
        if let Err(message) = status {
            warn!(
                "Wifi lamp status of {} failed: {}",
                self.address.as_str(),
                message
            );
            if let Some(previous) = previous {
                carry_status(&mut state, previous);
            }
        }
        Ok(state)
    }

    pub async fn action(&self, name: &str) -> Result<LampState, String> {
        self.post("/api/action", json!({ "name": name })).await
    }

    pub async fn torque(&self, on: bool) -> Result<LampState, String> {
        self.post("/api/torque", json!({ "on": on })).await
    }

    pub async fn light(&self, light: &SetLight) -> Result<LampState, String> {
        self.post("/api/led", light_body(light)).await
    }

    pub async fn pose(&self, pose: &SetPose) -> Result<LampState, String> {
        self.post("/api/pose", pose_body(pose)).await
    }

    async fn post(&self, path: &str, body: Value) -> Result<LampState, String> {
        let body = serde_json::to_vec(&body).map_err(|e| e.to_string())?;
        parse_lamp(&self.send(Method::POST, path, Some(body)).await?)
    }

    async fn send(
        &self,
        method: Method,
        path: &str,
        body: Option<Vec<u8>>,
    ) -> Result<Bytes, String> {
        let mut request = Request::builder()
            .method(method)
            .uri(self.address.join(path)?)
            .header(header::ACCEPT, "application/json");
        if body.is_some() {
            request = request.header(header::CONTENT_TYPE, "application/json");
        }
        let request = request
            .body(Full::new(Bytes::from(body.unwrap_or_default())))
            .map_err(|e| format!("bad request: {e}"))?;

        let exchange = async {
            let response = self
                .client
                .request(request)
                .await
                .map_err(|e| format!("{} unreachable: {e}", self.address.as_str()))?;
            let status = response.status();
            let body = response
                .into_body()
                .collect()
                .await
                .map_err(|e| format!("reply cut off: {e}"))?
                .to_bytes();
            if !status.is_success() {
                return Err(error_text(status, &body));
            }
            Ok(body)
        };

        tokio::time::timeout(REQUEST_TIMEOUT, exchange)
            .await
            .map_err(|_| {
                format!(
                    "{} did not answer within {} s",
                    self.address.as_str(),
                    REQUEST_TIMEOUT.as_secs()
                )
            })?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wifi_lamp_proto::JointTarget;

    /// Trimmed copy of a real `/api/lamp` reply from the lamp (firmware 1.0).
    const LAMP: &str = r##"{"torque":true,"speed":900,"acc":40,"action":"","floorBlocked":false,"joints":[{"name":"yaw","id":1,"ok":true,"target":0,"deg":0.6,"ticks":2041,"load":-64,"temp":31,"v":12.100000381469727,"mA":13,"min":-90,"max":90},{"name":"shoulder","id":2,"ok":true,"target":110,"deg":109.8,"ticks":2274,"load":-24,"temp":31,"v":12.1,"mA":0,"min":35,"max":135}],"hold":{"result":"none","ms":0,"maxDeg":0},"led":{"ok":true,"mode":"mood","color":"#ffb15c","color2":"#000000","bri":100,"spd":40,"w":6,"aim":90,"eye":1,"ct":6500,"n":2,"clock":"20:54:32","leds":"000a09ff0010","modes":["off","solid","breathe"],"idle":{"set":"random","now":"mood","choices":["aurora","random"]}},"actions":["desk","rest","wake"],"safePoses":[{"name":"desk","q":[0,110,-40,-30,0]}],"inSafePose":true,"search":{"on":false,"state":"off","target":"","cls":-1,"score":0,"seen":"","stop":0}}"##;
    const STATUS: &str = r#"{"up":623,"heap":126911,"temp":59.1,"wifi":{"ap":false,"ssid":"IKT","ip":"192.168.0.56","rssi":-65},"cam":{"present":true,"ok":false},"boot":{"reason":"power on","lastStage":-1},"app":{"version":"1.0","slot":"ota_1","updating":false}}"#;

    #[test]
    fn address_from_ip() {
        let address = LampAddress::parse(" 192.168.0.56 ").unwrap();
        assert_eq!(address.id(), "192.168.0.56");
        assert_eq!(address.as_str(), "http://192.168.0.56");
        assert_eq!(
            LampAddress::parse("lamp.local:8080").unwrap().as_str(),
            "http://lamp.local:8080"
        );
        assert!(LampAddress::parse("").is_err());
        assert!(LampAddress::parse("http://192.168.0.56").is_err());
        assert!(LampAddress::parse("192.168.0.56/api").is_err());
        assert!(LampAddress::parse("a b").is_err());
    }

    #[test]
    fn parses_the_lamp_object() {
        let state = parse_lamp(LAMP.as_bytes()).unwrap();
        assert!(state.torque);
        assert!(state.in_safe_pose);
        assert_eq!(state.joints.len(), 2);
        assert_eq!(state.joints[0].name, "yaw");
        assert_eq!(state.joints[0].ma, 13);
        assert_eq!(state.joints[1].deg, 109.8);
        assert_eq!(state.joints[1].min, 35.0);
        let light = state.light.unwrap();
        assert_eq!(light.mode, "mood");
        assert_eq!(light.bri, 100);
        assert_eq!(light.pixels.as_ref(), &[0x00, 0x0a, 0x09, 0xff, 0x00, 0x10]);
        assert_eq!(light.idle_set, "random");
        assert_eq!(state.actions, vec!["desk", "rest", "wake"]);
        assert_eq!(state.safe_poses[0].q, vec![0.0, 110.0, -40.0, -30.0, 0.0]);
        assert_eq!(state.search_state, "off");
    }

    #[test]
    fn status_fills_the_device_fields() {
        let mut state = parse_lamp(LAMP.as_bytes()).unwrap();
        apply_status(&mut state, STATUS.as_bytes()).unwrap();
        assert_eq!(state.uptime_s, 623);
        assert_eq!(state.wifi_rssi, -65);
        assert_eq!(state.app_version, "1.0");
        assert_eq!(state.boot_reason, "power on");
        assert!(state.cam_present);

        let mut reply = parse_lamp(LAMP.as_bytes()).unwrap();
        carry_status(&mut reply, &state);
        assert_eq!(reply, state);
    }

    #[test]
    fn odd_numbers_do_not_cost_the_reading() {
        let odd = LAMP
            .replace(r#""ticks":2041"#, r#""ticks":-1"#)
            .replace(r#""temp":31,"v":12.1,"#, r#""temp":31.6,"v":null,"#)
            .replace(r#""mA":13"#, r#""mA":null"#);
        assert_ne!(odd, LAMP);
        let state = parse_lamp(odd.as_bytes()).unwrap();
        assert_eq!(state.joints[0].ticks, 0);
        assert_eq!(state.joints[0].ma, 0);
        assert_eq!(state.joints[1].temp, 32);
        assert_eq!(state.joints[1].volts, 0.0);
        assert_eq!(state.joints[1].deg, 109.8);
    }

    #[tokio::test]
    async fn a_failed_status_keeps_the_lamp_reading() {
        let (client, server) = fake_lamp(vec![
            ("200 OK", LAMP.to_string()),
            ("500 Internal Server Error", "busy".to_string()),
        ])
        .await;
        let mut previous = parse_lamp(LAMP.as_bytes()).unwrap();
        apply_status(&mut previous, STATUS.as_bytes()).unwrap();

        let state = client.state(Some(&previous)).await.unwrap();
        assert!(state.torque);
        assert_eq!(state.uptime_s, 623);
        assert_eq!(state.wifi_rssi, -65);
        server.await.unwrap();
    }

    #[test]
    fn not_a_lamp_is_an_error() {
        assert!(parse_lamp(br#"{"ok":true}"#).is_err());
        assert!(parse_lamp(b"no such action").is_err());
    }

    fn joint(name: &str, deg: f32) -> JointTarget {
        JointTarget {
            name: name.into(),
            deg,
        }
    }

    #[test]
    fn bodies_have_only_the_changed_fields() {
        let light = SetLight {
            mode: "solid".into(),
            set_bri: true,
            bri: 0,
            ..Default::default()
        };
        assert_eq!(light_body(&light), json!({"mode": "solid", "bri": 0}));
        let light = SetLight {
            color: "#ff0000".into(),
            spd: 20,
            ..Default::default()
        };
        assert_eq!(light_body(&light), json!({"color": "#ff0000", "spd": 20}));

        let pose = SetPose {
            joints: vec![joint("shoulder", 90.0)],
            ..Default::default()
        };
        assert_eq!(pose_body(&pose), json!({"shoulder": 90.0}));
        let pose = SetPose {
            joints: vec![joint("yaw", -30.0), joint("roll", 0.0)],
            speed: 600,
        };
        assert_eq!(
            pose_body(&pose),
            json!({"yaw": -30.0, "roll": 0.0, "speed": 600})
        );
    }

    #[test]
    fn error_text_is_short() {
        assert_eq!(
            error_text(StatusCode::NOT_FOUND, b"no such action"),
            "HTTP 404: no such action"
        );
        assert!(error_text(StatusCode::BAD_REQUEST, &[b'x'; 500]).len() < 210);
    }

    /// One-request-per-connection fake of the lamp; returns the requests it saw.
    async fn fake_lamp(
        replies: Vec<(&'static str, String)>,
    ) -> (LampClient, tokio::task::JoinHandle<Vec<String>>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ip = listener.local_addr().unwrap().to_string();
        let server = tokio::spawn(async move {
            let mut seen = Vec::new();
            for (status, body) in replies {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = socket.read(&mut buf).await.unwrap();
                    request.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&request);
                    if let Some(end) = text.find("\r\n\r\n") {
                        let length = text
                            .lines()
                            .find_map(|l| {
                                l.to_ascii_lowercase()
                                    .strip_prefix("content-length: ")
                                    .map(|v| v.trim().parse::<usize>().unwrap())
                            })
                            .unwrap_or(0);
                        if request.len() >= end + 4 + length {
                            break;
                        }
                    }
                    if n == 0 {
                        break;
                    }
                }
                seen.push(String::from_utf8_lossy(&request).to_string());
                let reply = format!(
                    "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                socket.write_all(reply.as_bytes()).await.unwrap();
                socket.shutdown().await.ok();
            }
            seen
        });
        (LampClient::new(LampAddress::parse(&ip).unwrap()), server)
    }

    #[tokio::test]
    async fn talks_to_the_lamp_over_http() {
        let (client, server) = fake_lamp(vec![
            ("200 OK", LAMP.to_string()),
            ("200 OK", STATUS.to_string()),
            (
                "200 OK",
                LAMP.replace(r#""action":"""#, r#""action":"wake""#),
            ),
            ("404 Not Found", "no such action".to_string()),
            (
                "200 OK",
                LAMP.replace(r#""torque":true"#, r#""torque":false"#),
            ),
        ])
        .await;

        let state = client.state(None).await.unwrap();
        assert_eq!(state.uptime_s, 623);
        assert_eq!(client.action("wake").await.unwrap().action, "wake");
        assert_eq!(
            client.action("dance").await.unwrap_err(),
            "HTTP 404: no such action"
        );
        assert!(!client.torque(false).await.unwrap().torque);

        let seen = server.await.unwrap();
        assert!(seen[0].starts_with("GET /api/lamp HTTP/1.1"));
        assert!(seen[1].starts_with("GET /api/status HTTP/1.1"));
        assert!(seen[2].starts_with("POST /api/action HTTP/1.1"));
        assert!(seen[2].ends_with(r#"{"name":"wake"}"#));
        assert!(seen[4].starts_with("POST /api/torque HTTP/1.1"));
        assert!(seen[4].ends_with(r#"{"on":false}"#));
    }

    #[tokio::test]
    async fn unreachable_lamp_is_an_error() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let ip = listener.local_addr().unwrap().to_string();
        drop(listener);
        let client = LampClient::new(LampAddress::parse(&ip).unwrap());
        assert!(
            client
                .state(None)
                .await
                .unwrap_err()
                .contains("unreachable")
        );
    }
}
