//! Polls the lamp and records its state; forwards station commands to it.
//!
//! Every good poll is recorded; an unreachable lamp once per distinct error.
//! After a command the lamp is read every [`FOLLOW_UP_DELAY`] while a gesture
//! runs (at most [`FOLLOW_UP_MAX`]), then the update interval starts over.

use crate::service::{JOINT_NAMES, LampAddress, LampClient, carry_status};
use crate::wifi_lamp_proto::{
    Command, LampAction, LampState, RxEnvelope, SetLight, SetPose, TxEnvelope, WifiLampSignalType,
};
use bytes::Bytes;
use log::{error, info, warn};
use normfs::{NormFS, QueueId};
use parking_lot::Mutex;
use prost::Message;
use station_iface::StationEngine;
use station_iface::iface_proto::{commands, drivers};
use station_iface::{Backpressure, SnapshotGate, enqueue_with, try_enqueue_with};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep_until};

pub const RX_QUEUE_ID: &str = "wifi-lamp/rx";
pub const TX_QUEUE_ID: &str = "wifi-lamp/tx";
const FOLLOW_UP_DELAY: Duration = Duration::from_secs(1);
const FOLLOW_UP_MAX: Duration = Duration::from_secs(30);
/// A pose or light command that waited longer than this for a slow or
/// unreachable lamp is dropped, so old slider moves do not replay once the lamp
/// answers again. Stop, gestures and torque are always sent.
const COMMAND_MAX_AGE: Duration = Duration::from_secs(3);

/// Command limits (the lamp clamps further to its own joint limits).
const BRI_MAX: u32 = 255;
const SPD_MAX: u32 = 255;
const POSE_DEG_MAX: f32 = 180.0;
const POSE_SPEED_MAX: u32 = 4000;
const NAME_MAX: usize = 32;

type DriverResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Debug, Clone)]
pub struct WifiLampDriverConfig {
    /// Lamp address, e.g. `192.168.0.56`.
    pub ip: String,
    pub update_interval: Duration,
}

pub struct WifiLampDriver {
    _worker: JoinHandle<()>,
}

pub async fn start_wifi_lamp_driver<T: StationEngine>(
    normfs: Arc<NormFS>,
    station_engine: Arc<T>,
    config: WifiLampDriverConfig,
) -> DriverResult<Arc<WifiLampDriver>> {
    let address = LampAddress::parse(&config.ip)?;
    if config.update_interval < FOLLOW_UP_DELAY {
        return Err(format!(
            "wifi-lamp update-interval must be at least {} s",
            FOLLOW_UP_DELAY.as_secs()
        )
        .into());
    }

    let rx_queue_id = normfs.resolve(RX_QUEUE_ID);
    let tx_queue_id = normfs.resolve(TX_QUEUE_ID);
    normfs.ensure_queue_exists_for_write(&rx_queue_id).await?;
    normfs.ensure_queue_exists_for_write(&tx_queue_id).await?;
    station_engine.register_queue(&rx_queue_id, drivers::QueueDataType::QdtWifiLampRx, vec![]);
    station_engine.register_queue(&tx_queue_id, drivers::QueueDataType::QdtWifiLampTx, vec![]);

    let recorder = Arc::new(Recorder {
        normfs: normfs.clone(),
        rx_queue_id,
        tx_queue_id,
        address: address.as_str().to_string(),
    });
    let known = Arc::new(Mutex::new(Known::default()));
    let (command_tx, command_rx) = mpsc::unbounded_channel();

    subscribe_commands(
        normfs,
        recorder.clone(),
        known.clone(),
        command_tx,
        station_engine.snapshot_gate(),
    )?;

    info!(
        "Started wifi lamp driver for {} (update every {} s)",
        address.as_str(),
        config.update_interval.as_secs_f32()
    );
    let worker = tokio::spawn(run_worker(
        LampClient::new(address),
        recorder,
        known,
        command_rx,
        config.update_interval,
    ));
    Ok(Arc::new(WifiLampDriver { _worker: worker }))
}

#[derive(Debug, Clone, Default, PartialEq)]
struct Known {
    online: bool,
    state: Option<LampState>,
    /// Last recorded poll error, empty while the lamp answers.
    error: String,
}

impl Known {
    /// Takes in a poll result; returns what to record, if anything.
    fn apply_poll(
        &mut self,
        result: Result<LampState, String>,
        first: bool,
    ) -> Option<(WifiLampSignalType, Option<String>)> {
        match result {
            Ok(state) => {
                self.online = true;
                self.state = Some(state);
                self.error.clear();
                Some((WifiLampSignalType::WifiLampState, None))
            }
            Err(message) => {
                // The state stays the last known one; the same error is recorded once.
                let changed = first || self.online || self.error != message;
                self.online = false;
                self.error = message.clone();
                changed.then_some((WifiLampSignalType::WifiLampUnreachable, Some(message)))
            }
        }
    }

    /// The record of the last error did not reach the queue: the same error
    /// counts as new at the next poll.
    fn forget_error(&mut self) {
        self.error.clear();
    }

    /// A POST reply carries the lamp object without the `/api/status` part.
    fn apply_reply(&mut self, mut state: LampState) {
        if let Some(previous) = &self.state {
            carry_status(&mut state, previous);
        }
        self.online = true;
        self.error.clear();
        self.state = Some(state);
    }

    fn moving(&self) -> bool {
        self.online
            && self
                .state
                .as_ref()
                .is_some_and(|state| !state.action.is_empty())
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Request {
    Gesture(String),
    Torque(bool),
    Light(SetLight),
    Pose(SetPose),
}

impl Request {
    /// Slider-like commands are replaced by newer ones; a stop or a torque
    /// change must reach the lamp however late.
    fn expires(&self) -> bool {
        matches!(self, Request::Light(_) | Request::Pose(_))
    }
}

/// The name `POST /api/action` takes: the enum value name without its prefix,
/// in lower case; "" stops.
fn action_name(action: LampAction) -> String {
    match action {
        LampAction::Stop => String::new(),
        other => other
            .as_str_name()
            .trim_start_matches("LAMP_ACTION_")
            .to_ascii_lowercase(),
    }
}

fn is_valid_name(name: &str) -> bool {
    name.len() <= NAME_MAX
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn is_valid_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

fn validate_command(command: &Command) -> Result<Request, String> {
    let set = [
        command.action.is_some(),
        command.torque.is_some(),
        command.light.is_some(),
        command.pose.is_some(),
    ];
    match set.iter().filter(|set| **set).count() {
        0 => return Err("empty command".to_string()),
        1 => {}
        _ => return Err("command sets more than one of action, torque, light, pose".to_string()),
    }
    if let Some(action) = &command.action {
        let known = LampAction::try_from(action.action)
            .map_err(|_| format!("unknown action {}", action.action))?;
        return Ok(Request::Gesture(action_name(known)));
    }
    if let Some(torque) = &command.torque {
        return Ok(Request::Torque(torque.on));
    }
    match (&command.light, &command.pose) {
        (Some(light), _) => {
            if !is_valid_name(&light.mode) {
                return Err(format!("invalid light mode '{}'", light.mode));
            }
            if !light.color.is_empty() && !is_valid_color(&light.color) {
                return Err(format!("colour '{}' is not #rrggbb", light.color));
            }
            if light.set_bri && light.bri > BRI_MAX {
                return Err(format!("brightness {} is above {BRI_MAX}", light.bri));
            }
            if light.spd > SPD_MAX {
                return Err(format!("speed {} is above {SPD_MAX}", light.spd));
            }
            if light.mode.is_empty() && light.color.is_empty() && !light.set_bri && light.spd == 0 {
                return Err("light command changes nothing".to_string());
            }
            Ok(Request::Light(light.clone()))
        }
        (None, Some(pose)) => {
            if pose.joints.is_empty() {
                return Err("pose sets no joint".to_string());
            }
            for (i, joint) in pose.joints.iter().enumerate() {
                let (name, deg) = (&joint.name, joint.deg);
                if !JOINT_NAMES.contains(&name.as_str()) {
                    return Err(format!("unknown joint '{name}'"));
                }
                if pose.joints[..i].iter().any(|other| other.name == *name) {
                    return Err(format!("joint {name} is set twice"));
                }
                if !deg.is_finite() || deg.abs() > POSE_DEG_MAX {
                    return Err(format!("{name} {deg} is outside ±{POSE_DEG_MAX}°"));
                }
            }
            if pose.speed > POSE_SPEED_MAX {
                return Err(format!(
                    "pose speed {} is above {POSE_SPEED_MAX}",
                    pose.speed
                ));
            }
            Ok(Request::Pose(pose.clone()))
        }
        (None, None) => Err("empty command".to_string()),
    }
}

struct Recorder {
    normfs: Arc<NormFS>,
    rx_queue_id: QueueId,
    tx_queue_id: QueueId,
    address: String,
}

impl Recorder {
    // Runs inside the commands subscriber callback too, so it must not block.
    fn tx(&self, envelope: &TxEnvelope) {
        let data = Bytes::from(envelope.encode_to_vec());
        if let Err(error) =
            try_enqueue_with(&self.normfs, &self.tx_queue_id, data, Backpressure::Keep)
        {
            error!("Failed to publish wifi lamp TX envelope: {}", error);
        }
    }

    fn rx_record(
        &self,
        signal_type: WifiLampSignalType,
        known: &Known,
        command: Option<TxEnvelope>,
        error_message: Option<String>,
    ) -> Bytes {
        let envelope = RxEnvelope {
            monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
            local_stamp_ns: normfs_time::local_stamp_ns(),
            app_start_id: normfs_time::app_start_id(),
            signal_type: signal_type as i32,
            address: self.address.clone(),
            online: known.online,
            state: known.state.clone(),
            command,
            error: error_message.unwrap_or_default(),
        };
        Bytes::from(envelope.encode_to_vec())
    }

    /// Tries once: for the subscriber callback, and for a state poll, which
    /// the next poll supersedes.
    fn rx(&self, data: Bytes) {
        if let Err(error) =
            try_enqueue_with(&self.normfs, &self.rx_queue_id, data, Backpressure::Keep)
        {
            error!("Failed to publish wifi lamp RX envelope: {}", error);
        }
    }

    /// Waits for a busy queue: for the worker's one-off records. Returns
    /// whether the record was written.
    async fn rx_wait(&self, data: Bytes) -> bool {
        match enqueue_with(&self.normfs, &self.rx_queue_id, data, Backpressure::Keep).await {
            Ok(()) => true,
            Err(error) => {
                error!("Failed to publish wifi lamp RX envelope: {}", error);
                false
            }
        }
    }
}

fn subscribe_commands(
    normfs: Arc<NormFS>,
    recorder: Arc<Recorder>,
    known: Arc<Mutex<Known>>,
    worker: mpsc::UnboundedSender<(TxEnvelope, Request, Instant)>,
    snapshot_gate: SnapshotGate,
) -> Result<(), normfs::Error> {
    let commands_queue_id = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
    normfs.subscribe(
        &commands_queue_id,
        Box::new(move |entries: &[(normfs::UintN, Bytes)]| {
            for (_, data) in entries {
                let pack = match commands::StationCommandsPack::decode(data.as_ref()) {
                    Ok(pack) => pack,
                    Err(error) => {
                        error!("Failed to decode StationCommandsPack: {}", error);
                        continue;
                    }
                };

                for command in &pack.commands {
                    if command.r#type() != drivers::StationCommandType::StcWifiLampCommand {
                        continue;
                    }
                    let decoded = match Command::decode(command.body.as_ref()) {
                        Ok(command) => command,
                        Err(error) => {
                            error!("Failed to decode wifi lamp command: {}", error);
                            continue;
                        }
                    };

                    // The TX record and its echo go out as one snapshot.
                    let hold = snapshot_gate.hold();
                    let envelope = TxEnvelope {
                        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                        local_stamp_ns: normfs_time::local_stamp_ns(),
                        app_start_id: normfs_time::app_start_id(),
                        command_id: command.command_id.clone(),
                        command: Some(decoded.clone()),
                    };
                    recorder.tx(&envelope);
                    let snapshot = known.lock().clone();
                    recorder.rx(recorder.rx_record(
                        WifiLampSignalType::WifiLampCommand,
                        &snapshot,
                        Some(envelope.clone()),
                        None,
                    ));
                    drop(hold);

                    match validate_command(&decoded) {
                        Ok(action) => {
                            if worker.send((envelope, action, Instant::now())).is_err() {
                                warn!("Wifi lamp worker stopped; command dropped");
                            }
                        }
                        Err(message) => {
                            warn!("Rejected wifi lamp command: {}", message);
                            recorder.rx(recorder.rx_record(
                                WifiLampSignalType::WifiLampCommandRejected,
                                &snapshot,
                                Some(envelope),
                                Some(message),
                            ));
                        }
                    }
                }
            }
            true
        }),
    )?;
    Ok(())
}

fn next_poll_delay(
    moving: bool,
    since_command: Option<Duration>,
    update_interval: Duration,
) -> Duration {
    match since_command {
        Some(elapsed) if moving && elapsed < FOLLOW_UP_MAX => FOLLOW_UP_DELAY,
        _ => update_interval,
    }
}

async fn run_worker(
    client: LampClient,
    recorder: Arc<Recorder>,
    known: Arc<Mutex<Known>>,
    mut commands: mpsc::UnboundedReceiver<(TxEnvelope, Request, Instant)>,
    update_interval: Duration,
) {
    let mut first = true;
    let mut next_poll = Instant::now();
    let mut last_command: Option<Instant> = None;
    loop {
        tokio::select! {
            biased;
            command = commands.recv() => {
                let Some((envelope, action, queued_at)) = command else {
                    break;
                };
                let outcome =
                    run_command(&client, &recorder, &known, envelope, action, queued_at).await;
                // A lamp that did not take a command is read at once, even while
                // more commands wait: a dead lamp must not stay "online".
                if outcome == Outcome::Failed && known.lock().online {
                    poll(&client, &recorder, &known, first).await;
                    first = false;
                }
                last_command = Some(Instant::now());
                next_poll = Instant::now() + FOLLOW_UP_DELAY;
            }
            _ = sleep_until(next_poll) => {
                let moving = poll(&client, &recorder, &known, first).await;
                first = false;
                let delay = next_poll_delay(
                    moving,
                    last_command.map(|at| at.elapsed()),
                    update_interval,
                );
                next_poll = Instant::now() + delay;
            }
        }
    }
}

/// Returns whether a gesture is still running.
async fn poll(client: &LampClient, recorder: &Recorder, known: &Mutex<Known>, first: bool) -> bool {
    let previous = known.lock().state.clone();
    let result = client.state(previous.as_ref()).await;
    if let Err(message) = &result {
        warn!(
            "Wifi lamp poll of {} failed: {}",
            client.address().as_str(),
            message
        );
    }

    let (record, moving) = {
        let mut known = known.lock();
        let record = known.apply_poll(result, first);
        let record = record
            .map(|(signal, message)| (signal, recorder.rx_record(signal, &known, None, message)));
        (record, known.moving())
    };
    match record {
        Some((WifiLampSignalType::WifiLampState, data)) => recorder.rx(data),
        // An unreachable lamp is recorded once per error, so this record must
        // not be lost: without it the newest one still says "online".
        Some((_, data)) => {
            if !recorder.rx_wait(data).await {
                known.lock().forget_error();
            }
        }
        None => {}
    }
    moving
}

/// The lamp answers a pose that would put the shade into the desk with its state
/// and `floorBlocked`, without moving.
fn refused_pose(state: LampState) -> Result<LampState, String> {
    if state.floor_blocked {
        Err("refused by the lamp: the shade would hit the desk".to_string())
    } else {
        Ok(state)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Done,
    /// Dropped unsent: says nothing about the lamp.
    Expired,
    /// The lamp refused it or could not be reached.
    Failed,
}

fn expired(action: &Request, waited: Duration) -> bool {
    action.expires() && waited > COMMAND_MAX_AGE
}

async fn run_command(
    client: &LampClient,
    recorder: &Recorder,
    known: &Mutex<Known>,
    envelope: TxEnvelope,
    action: Request,
    queued_at: Instant,
) -> Outcome {
    let waited = queued_at.elapsed();
    let dropped = expired(&action, waited);
    let result = if dropped {
        Err(format!(
            "expired after {:.1} s waiting for the lamp",
            waited.as_secs_f32()
        ))
    } else {
        match &action {
            Request::Gesture(name) => client.action(name).await,
            Request::Torque(on) => client.torque(*on).await,
            Request::Light(light) => client.light(light).await,
            Request::Pose(pose) => client.pose(pose).await.and_then(refused_pose),
        }
    };

    let (outcome, data) = {
        let mut known = known.lock();
        match result {
            Ok(state) => {
                known.apply_reply(state);
                let data = recorder.rx_record(
                    WifiLampSignalType::WifiLampCommandSuccess,
                    &known,
                    Some(envelope),
                    None,
                );
                (Outcome::Done, data)
            }
            Err(message) => {
                warn!("Wifi lamp command {:?} failed: {}", action, message);
                let data = recorder.rx_record(
                    WifiLampSignalType::WifiLampCommandFailed,
                    &known,
                    Some(envelope),
                    Some(message),
                );
                let outcome = if dropped {
                    Outcome::Expired
                } else {
                    Outcome::Failed
                };
                (outcome, data)
            }
        }
    };
    recorder.rx_wait(data).await;
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wifi_lamp_proto::{JointTarget, SetAction, SetTorque};

    fn state(action: &str) -> LampState {
        LampState {
            torque: true,
            action: action.into(),
            uptime_s: 10,
            wifi_rssi: -60,
            ..Default::default()
        }
    }

    fn action(action: LampAction) -> Command {
        raw_action(action as i32)
    }

    fn raw_action(action: i32) -> Command {
        Command {
            action: Some(SetAction { action }),
            ..Default::default()
        }
    }

    fn light(light: SetLight) -> Command {
        Command {
            light: Some(light),
            ..Default::default()
        }
    }

    fn pose(joints: &[(&str, f32)], speed: u32) -> Command {
        let joints = joints
            .iter()
            .map(|(name, deg)| JointTarget {
                name: (*name).into(),
                deg: *deg,
            })
            .collect();
        Command {
            pose: Some(SetPose { joints, speed }),
            ..Default::default()
        }
    }

    #[test]
    fn every_good_poll_is_recorded() {
        let mut known = Known::default();
        let recorded = Some((WifiLampSignalType::WifiLampState, None));
        assert_eq!(known.apply_poll(Ok(state("")), true), recorded);
        assert_eq!(known.apply_poll(Ok(state("")), false), recorded);
        assert!(known.online);
    }

    #[test]
    fn the_same_error_is_recorded_once_and_state_is_kept() {
        let mut known = Known::default();
        known.apply_poll(Ok(state("")), true);
        let error = || Err::<LampState, _>("down".to_string());
        assert_eq!(
            known.apply_poll(error(), false),
            Some((
                WifiLampSignalType::WifiLampUnreachable,
                Some("down".to_string())
            ))
        );
        assert_eq!(known.apply_poll(error(), false), None);
        assert!(!known.online);
        assert_eq!(known.state, Some(state("")));
        assert!(known.apply_poll(Err("other".to_string()), false).is_some());
        let mut fresh = Known::default();
        assert!(fresh.apply_poll(error(), true).is_some());
    }

    #[test]
    fn an_error_whose_record_was_lost_is_recorded_again() {
        let mut known = Known::default();
        known.apply_poll(Ok(state("")), true);
        let error = || Err::<LampState, _>("down".to_string());
        assert!(known.apply_poll(error(), false).is_some());
        // The queue refused the record: the newest one still says "online".
        known.forget_error();
        assert!(known.apply_poll(error(), false).is_some());
        assert_eq!(known.apply_poll(error(), false), None);
        assert!(!known.online);
    }

    #[test]
    fn a_reply_keeps_the_status_fields() {
        let mut known = Known::default();
        known.apply_poll(Ok(state("")), true);
        known.apply_reply(LampState {
            torque: false,
            action: "wake".into(),
            ..Default::default()
        });
        let now = known.state.clone().unwrap();
        assert!(!now.torque);
        assert_eq!(now.uptime_s, 10);
        assert_eq!(now.wifi_rssi, -60);
        assert!(known.moving());
    }

    #[test]
    fn polls_fast_only_while_a_commanded_gesture_runs() {
        let interval = Duration::from_secs(15);
        let s = Duration::from_secs;
        assert_eq!(next_poll_delay(true, Some(s(3)), interval), FOLLOW_UP_DELAY);
        assert_eq!(next_poll_delay(false, Some(s(3)), interval), interval);
        assert_eq!(next_poll_delay(true, Some(s(31)), interval), interval);
        assert_eq!(next_poll_delay(true, None, interval), interval);
    }

    #[test]
    fn accepts_valid_commands() {
        assert_eq!(
            validate_command(&action(LampAction::Wake)),
            Ok(Request::Gesture("wake".into()))
        );
        assert_eq!(
            validate_command(&action(LampAction::Stop)),
            Ok(Request::Gesture(String::new()))
        );
        let torque_off = Command {
            torque: Some(SetTorque { on: false }),
            ..Default::default()
        };
        assert_eq!(validate_command(&torque_off), Ok(Request::Torque(false)));
        assert!(
            validate_command(&light(SetLight {
                mode: "breathe".into(),
                color: "#FFb15c".into(),
                set_bri: true,
                bri: 0,
                spd: 40,
            }))
            .is_ok()
        );
        assert!(validate_command(&pose(&[("shoulder", 110.0), ("elbow", -40.0)], 900)).is_ok());
    }

    // The names in the firmware's ACTIONS table (main/servo.cpp).
    #[test]
    fn every_action_goes_out_under_the_firmware_name() {
        let firmware = [
            "desk", "rest", "close", "far", "down", "ahead", "ceiling", "up", "lookdown", "reach",
            "wake", "scan", "spin", "bounce", "no", "yes", "peek", "warning", "resolved",
        ];
        let sent: Vec<String> = (1..=64)
            .filter_map(|number| LampAction::try_from(number).ok())
            .map(action_name)
            .collect();
        assert_eq!(sent, firmware);
    }

    #[test]
    fn a_pose_into_the_desk_is_a_failure() {
        assert!(refused_pose(state("")).is_ok());
        let blocked = LampState {
            floor_blocked: true,
            ..Default::default()
        };
        assert!(refused_pose(blocked).unwrap_err().contains("desk"));
    }

    #[test]
    fn only_slider_like_commands_expire() {
        let late = COMMAND_MAX_AGE + Duration::from_secs(1);
        let request = |command: &Command| validate_command(command).unwrap();
        assert!(expired(&request(&pose(&[("yaw", 0.0)], 0)), late));
        assert!(!expired(
            &request(&pose(&[("yaw", 0.0)], 0)),
            COMMAND_MAX_AGE
        ));
        assert!(!expired(&request(&action(LampAction::Stop)), late));
        assert!(!expired(&Request::Torque(false), late));
    }

    #[test]
    fn rejects_bad_commands() {
        assert!(validate_command(&Command::default()).is_err());
        let two = Command {
            light: Some(SetLight {
                mode: "solid".into(),
                ..Default::default()
            }),
            ..action(LampAction::Wake)
        };
        assert!(validate_command(&two).is_err());
        assert!(validate_command(&raw_action(8)).is_err());
        assert!(validate_command(&raw_action(-1)).is_err());
        let light = |l: SetLight| validate_command(&light(l));
        assert!(light(SetLight::default()).is_err());
        assert!(
            light(SetLight {
                color: "red".into(),
                ..Default::default()
            })
            .is_err()
        );
        assert!(
            light(SetLight {
                set_bri: true,
                bri: 256,
                ..Default::default()
            })
            .is_err()
        );
        assert!(
            light(SetLight {
                mode: "a b".into(),
                ..Default::default()
            })
            .is_err()
        );
        let pose = |joints: &[(&str, f32)], speed| validate_command(&pose(joints, speed));
        assert!(pose(&[], 0).is_err());
        assert!(pose(&[("yaw", f32::NAN)], 0).is_err());
        assert!(pose(&[("elbow", 200.0)], 0).is_err());
        assert!(pose(&[("knee", 0.0)], 0).is_err());
        assert!(pose(&[("yaw", 0.0), ("yaw", 10.0)], 0).is_err());
        assert!(pose(&[("yaw", 0.0)], 5000).is_err());
    }
}
