use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use bytes::{Bytes, BytesMut};
use log::{error, info, warn};
use normfs::NormFS;
use parking_lot::Mutex;
use prost::Message;
use station_iface::{Backpressure, enqueue_with};
use station_iface::{StationEngine, iface_proto::drivers::QueueDataType};
use tokio::sync::{mpsc, oneshot};

use crate::{
    codec::{self, KeyframePolicy, VideoCodec, VideoEncoder},
    converters::{self, FourCCFormat},
    usbvideo_proto::{
        frame::{self, FrameFormatKind, FrameStamp, FramesPack},
        usbvideo::{Camera, CameraFormat, RxEnvelope, RxEnvelopeType, TxEnvelope},
    },
};

/// `frame_skip` is the number of frames dropped after each kept frame,
/// so we keep 1 of every `frame_skip + 1`. `0` keeps every frame.
fn should_keep(count: u64, frame_skip: u32) -> bool {
    count.is_multiple_of(frame_skip as u64 + 1)
}

/// Re-emit a connected or disabled camera's presence state on `usbvideo/rx`
/// once this many `usbvideo/rx` events have been published since that camera's
/// last presence event (`ET_DEVICE_CONNECTED`, `ET_DEVICE_RECORDING_START`, or
/// `ET_DEVICE_DISABLED`). Keeps silent or repeatedly-rejected cameras within a
/// client's tail window (`EVENTS_READ = 256`) and on recent pages without
/// generating idle traffic.
pub(crate) const RX_STATE_REFRESH_INTERVAL: u64 = 64;

/// Shutdown handle for the single `usbvideo/rx` writer task.
pub struct RxWriterHandle {
    close: Box<dyn FnOnce() + Send>,
    join: tokio::task::JoinHandle<()>,
}

impl RxWriterHandle {
    /// Closes the `usbvideo/rx` channel and drains pending writes up to `timeout`.
    pub async fn stop(self, timeout: std::time::Duration) {
        (self.close)();
        if tokio::time::timeout(timeout, self.join).await.is_err() {
            warn!("USB video RX writer did not finish within {:?}", timeout);
        }
    }
}

struct RxWriteOp {
    envelope: RxEnvelope,
    ack: Option<oneshot::Sender<()>>,
}

#[derive(Clone, Default)]
pub struct RxSender(Arc<Mutex<Option<mpsc::UnboundedSender<RxWriteOp>>>>);

impl RxSender {
    pub fn empty() -> Self {
        Self(Arc::new(Mutex::new(None)))
    }

    /// Publishes an event on `usbvideo/rx` and waits until the single writer
    /// task has enqueued it (along with any triggered refreshes).
    pub async fn send(&self, envelope: RxEnvelope) {
        let Some(tx) = self.0.lock().clone() else {
            return;
        };
        let (ack_tx, ack_rx) = oneshot::channel();
        if tx
            .send(RxWriteOp {
                envelope,
                ack: Some(ack_tx),
            })
            .is_ok()
        {
            let _ = ack_rx.await;
        }
    }

    /// Non-blocking enqueue to the single `usbvideo/rx` writer task, safe from
    /// subscriber callbacks and capture threads.
    pub fn send_nonblocking(&self, envelope: RxEnvelope) {
        let Some(tx) = self.0.lock().clone() else {
            return;
        };
        let _ = tx.send(RxWriteOp {
            envelope,
            ack: None,
        });
    }
}

/// Starts the single serialized writer task for `usbvideo/rx`, shared across
/// every video driver attached to the same `VideoControlHub`.
pub fn start_rx_writer(
    normfs: Arc<NormFS>,
    queue_id: normfs::QueueId,
) -> (RxSender, RxWriterHandle) {
    let (tx, mut rx) = mpsc::unbounded_channel::<RxWriteOp>();
    let sender_slot = Arc::new(Mutex::new(Some(tx)));
    let inference_states_queue_id = normfs.resolve("inference-states");
    let join = tokio::spawn(async move {
        let mut mirror = RxMirrorState::default();
        while let Some(op) = rx.recv().await {
            let inference_ptr = match normfs.get_last_id(&inference_states_queue_id) {
                Ok(id) => id.value_to_bytes(),
                Err(_) => Bytes::new(),
            };
            let refreshes = mirror.record_and_collect_refreshes(&op.envelope, &inference_ptr);
            if let Err(e) = enqueue_rx_envelope(&normfs, &queue_id, op.envelope).await {
                error!("Failed to publish USB video RX event: {}", e);
            }
            for refresh in refreshes {
                if let Err(e) = enqueue_rx_envelope(&normfs, &queue_id, refresh).await {
                    error!("Failed to publish USB video RX refresh event: {}", e);
                }
            }
            if let Some(ack) = op.ack {
                let _ = ack.send(());
            }
        }
    });
    let close_slot = Arc::clone(&sender_slot);
    let handle = RxWriterHandle {
        close: Box::new(move || {
            *close_slot.lock() = None;
        }),
        join,
    };
    (RxSender(sender_slot), handle)
}

async fn enqueue_rx_envelope(
    normfs: &NormFS,
    queue_id: &normfs::QueueId,
    envelope: RxEnvelope,
) -> Result<(), String> {
    let mut buf = BytesMut::new();
    envelope.encode(&mut buf).map_err(|e| e.to_string())?;
    enqueue_with(normfs, queue_id, buf.freeze(), Backpressure::Keep)
        .await
        .map_err(|e| e.to_string())
}

pub struct StateTracker<T: StationEngine> {
    normfs: Arc<NormFS>,
    station_engine: Arc<T>,
    config: crate::USBVideoConfig,
    inference_states_queue_id: normfs::QueueId,
    /// Single-writer channel for `usbvideo/rx`, serializing lifecycle, command
    /// outcomes, and periodic refreshes in one FIFO task.
    rx_sender: RxSender,
    /// Cameras currently discovered and managed by a task, keyed by `Camera::unique_id`.
    known_cameras: Mutex<HashSet<String>>,
    /// Per-camera frame counters, keyed by `Camera::unique_id`.
    /// One `StateTracker` is shared by every camera task, so a single
    /// global counter would let cameras thin each other unevenly.
    frame_counters: Mutex<HashMap<String, u64>>,
    format_control: Mutex<FormatControlState>,
    /// Active negotiated recording format announced for each camera (`(format_revision, format)`).
    active_formats: Mutex<HashMap<String, (u64, CameraFormat)>>,
    camera_formats: Mutex<HashMap<String, Vec<CameraFormat>>>,
    /// Per camera, so cameras encode in parallel; the inner lock also keeps
    /// each camera's encode and enqueue order the same.
    encoders: Mutex<HashMap<String, Arc<Mutex<Option<CameraEncoder>>>>>,
    /// H1 encode failures in a row per camera; at `H1_MAX_FAILURES` it stays on libvpx.
    h1_failures: Mutex<HashMap<String, u32>>,
}

struct CameraEncoder {
    encoder: Box<dyn VideoEncoder>,
    kind: &'static str,
    format_revision: u64,
    policy: KeyframePolicy,
    // The ET_CAPTURE_SESSION entry this session's frames name, and its file.
    session: Option<(u64, normfs::FileRoom)>,
    // The file the chain's keyframe is in, which its deltas have to join.
    chain_file: Option<normfs::FileRoom>,
}

#[derive(Default)]
struct RxMirrorState {
    seq: u64,
    cameras: HashMap<String, RxCameraMirror>,
}

struct RxCameraMirror {
    camera: Camera,
    queue_id: String,
    offered: Vec<CameraFormat>,
    kind: RxCameraMirrorKind,
    /// Sequence number of the last presence event (`CONNECTED`,
    /// `RECORDING_START`, or `DISABLED`) emitted for this camera.
    last_presence_seq: u64,
}

#[derive(Clone)]
enum RxCameraMirrorKind {
    Connected,
    Recording(CameraFormat),
    Disabled,
    Stopped,
}

impl RxMirrorState {
    fn record_and_collect_refreshes(
        &mut self,
        envelope: &RxEnvelope,
        inference_ptr: &Bytes,
    ) -> Vec<RxEnvelope> {
        self.seq = self.seq.wrapping_add(1);
        let seq = self.seq;

        if let Some(camera) = envelope.camera.as_ref()
            && !camera.unique_id.is_empty()
        {
            let uid = camera.unique_id.as_str();
            let prev_offered = self
                .cameras
                .get(uid)
                .map(|entry| entry.offered.clone())
                .unwrap_or_default();
            match envelope.r#type() {
                RxEnvelopeType::EtDeviceDisconnected => {
                    self.cameras.remove(uid);
                }
                RxEnvelopeType::EtDeviceConnected => {
                    let offered = if !envelope.formats.is_empty() {
                        envelope.formats.clone()
                    } else {
                        prev_offered
                    };
                    self.cameras.insert(
                        uid.to_string(),
                        RxCameraMirror {
                            camera: camera.clone(),
                            queue_id: envelope.queue_id.clone(),
                            offered,
                            kind: RxCameraMirrorKind::Connected,
                            last_presence_seq: seq,
                        },
                    );
                }
                RxEnvelopeType::EtDeviceRecordingStart => {
                    if let Some(format) = envelope.formats.first().cloned() {
                        self.cameras.insert(
                            uid.to_string(),
                            RxCameraMirror {
                                camera: camera.clone(),
                                queue_id: envelope.queue_id.clone(),
                                offered: prev_offered,
                                kind: RxCameraMirrorKind::Recording(format),
                                last_presence_seq: seq,
                            },
                        );
                    }
                }
                RxEnvelopeType::EtDeviceDisabled => {
                    let offered = if !envelope.formats.is_empty() {
                        envelope.formats.clone()
                    } else {
                        prev_offered
                    };
                    self.cameras.insert(
                        uid.to_string(),
                        RxCameraMirror {
                            camera: camera.clone(),
                            queue_id: envelope.queue_id.clone(),
                            offered,
                            kind: RxCameraMirrorKind::Disabled,
                            last_presence_seq: seq,
                        },
                    );
                }
                // Non-presence events (`ET_DEVICE_RECORDING_END`,
                // `ET_COMMAND_*`) never advance `last_presence_seq`, so
                // repeated rejections or failures cannot suppress a presence
                // refresh for a camera waiting on a valid format.
                RxEnvelopeType::EtDeviceRecordingEnd => {
                    if let Some(entry) = self.cameras.get_mut(uid) {
                        entry.kind = RxCameraMirrorKind::Stopped;
                    }
                }
                _ => {}
            }
        }

        let due: Vec<(Camera, String, Vec<CameraFormat>, RxCameraMirrorKind)> = self
            .cameras
            .values()
            .filter(|entry| {
                seq.saturating_sub(entry.last_presence_seq) >= RX_STATE_REFRESH_INTERVAL
            })
            .map(|entry| {
                (
                    entry.camera.clone(),
                    entry.queue_id.clone(),
                    entry.offered.clone(),
                    entry.kind.clone(),
                )
            })
            .collect();

        if due.is_empty() {
            return Vec::new();
        }

        let make = |kind: RxEnvelopeType,
                    camera: &Camera,
                    queue_id: &str,
                    formats: Vec<CameraFormat>| RxEnvelope {
            r#type: kind as i32,
            camera: Some(camera.clone()),
            formats,
            error: String::new(),
            frames: None,
            last_inference_queue_ptr: inference_ptr.clone(),
            command: None,
            session_ptr: Bytes::new(),
            queue_id: queue_id.to_string(),
            stamp: Some(FrameStamp {
                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                local_stamp_ns: normfs_time::local_stamp_ns(),
                app_start_id: normfs_time::app_start_id(),
                index: 0,
            }),
        };

        let mut out = Vec::with_capacity(due.len() * 2);
        for (camera, queue_id, offered, kind) in due {
            let presence_seq = match kind {
                RxCameraMirrorKind::Disabled => {
                    self.seq = self.seq.wrapping_add(1);
                    let presence_seq = self.seq;
                    out.push(make(
                        RxEnvelopeType::EtDeviceDisabled,
                        &camera,
                        &queue_id,
                        offered,
                    ));
                    presence_seq
                }
                RxCameraMirrorKind::Connected => {
                    self.seq = self.seq.wrapping_add(1);
                    let presence_seq = self.seq;
                    out.push(make(
                        RxEnvelopeType::EtDeviceConnected,
                        &camera,
                        &queue_id,
                        offered,
                    ));
                    presence_seq
                }
                RxCameraMirrorKind::Stopped => {
                    self.seq = self.seq.wrapping_add(1);
                    let presence_seq = self.seq;
                    out.push(make(
                        RxEnvelopeType::EtDeviceConnected,
                        &camera,
                        &queue_id,
                        offered,
                    ));
                    self.seq = self.seq.wrapping_add(1);
                    out.push(make(
                        RxEnvelopeType::EtDeviceRecordingEnd,
                        &camera,
                        &queue_id,
                        Vec::new(),
                    ));
                    presence_seq
                }
                RxCameraMirrorKind::Recording(format) => {
                    self.seq = self.seq.wrapping_add(1);
                    out.push(make(
                        RxEnvelopeType::EtDeviceConnected,
                        &camera,
                        &queue_id,
                        offered,
                    ));
                    self.seq = self.seq.wrapping_add(1);
                    let presence_seq = self.seq;
                    out.push(make(
                        RxEnvelopeType::EtDeviceRecordingStart,
                        &camera,
                        &queue_id,
                        vec![format],
                    ));
                    presence_seq
                }
            };
            if let Some(entry) = self.cameras.get_mut(&camera.unique_id) {
                entry.last_presence_seq = presence_seq;
            }
        }
        out
    }
}

#[derive(Clone)]
pub struct PendingCommand {
    pub revision: u64,
    pub envelope: TxEnvelope,
    pub active_format: Option<CameraFormat>,
}

#[derive(Default)]
struct FormatControlState {
    modes: HashMap<String, FormatControlMode>,
    revisions: HashMap<String, u64>,
    pending_commands: HashMap<String, PendingCommand>,
}

#[derive(Clone)]
pub enum FormatControlMode {
    Auto,
    Manual {
        format: CameraFormat,
        frame_skip: u32,
        resize_target: u32,
    },
    None,
}

impl<T: StationEngine> StateTracker<T> {
    pub fn new(normfs: Arc<NormFS>, station_engine: Arc<T>, config: crate::USBVideoConfig) -> Self {
        Self::new_with_rx_sender(normfs, station_engine, config, RxSender::empty())
    }

    pub fn new_with_rx_sender(
        normfs: Arc<NormFS>,
        station_engine: Arc<T>,
        config: crate::USBVideoConfig,
        rx_sender: RxSender,
    ) -> Self {
        let inference_states_queue_id = normfs.resolve("inference-states");
        Self {
            normfs,
            station_engine,
            config,
            inference_states_queue_id,
            rx_sender,
            known_cameras: Mutex::new(HashSet::new()),
            frame_counters: Mutex::new(HashMap::new()),
            format_control: Mutex::new(FormatControlState::default()),
            active_formats: Mutex::new(HashMap::new()),
            camera_formats: Mutex::new(HashMap::new()),
            encoders: Mutex::new(HashMap::new()),
            h1_failures: Mutex::new(HashMap::new()),
        }
    }

    pub fn mark_camera_known(&self, camera_unique_id: &str) {
        self.known_cameras
            .lock()
            .insert(camera_unique_id.to_string());
    }

    pub fn mark_camera_gone(&self, camera_unique_id: &str) {
        self.known_cameras.lock().remove(camera_unique_id);
    }

    pub fn is_camera_known(&self, camera_unique_id: &str) -> bool {
        self.known_cameras.lock().contains(camera_unique_id)
    }

    /// Publishes an event on `usbvideo/rx` and waits until the single writer
    /// task has enqueued it (along with any triggered refreshes).
    pub async fn send_rx(&self, envelope: RxEnvelope) {
        self.rx_sender.send(envelope).await;
    }

    /// Non-blocking enqueue to the single `usbvideo/rx` writer task, safe from
    /// subscriber callbacks and capture threads.
    pub fn send_rx_nonblocking(&self, envelope: RxEnvelope) {
        self.rx_sender.send_nonblocking(envelope);
    }

    pub fn resolve_queue_id(&self, queue_id: &str) -> normfs::QueueId {
        self.normfs.resolve(queue_id)
    }

    pub fn formats(&self) -> &[crate::CameraFormatPreference] {
        &self.config.formats
    }

    pub fn format_control_mode(&self, camera_unique_id: &str) -> FormatControlMode {
        self.format_control
            .lock()
            .modes
            .get(camera_unique_id)
            .cloned()
            .unwrap_or(FormatControlMode::Auto)
    }

    pub fn format_control_snapshot(&self, camera_unique_id: &str) -> (FormatControlMode, u64) {
        let state = self.format_control.lock();
        (
            state
                .modes
                .get(camera_unique_id)
                .cloned()
                .unwrap_or(FormatControlMode::Auto),
            *state.revisions.get(camera_unique_id).unwrap_or(&0),
        )
    }

    pub fn format_revision(&self, camera_unique_id: &str) -> u64 {
        *self
            .format_control
            .lock()
            .revisions
            .get(camera_unique_id)
            .unwrap_or(&0)
    }

    pub fn set_manual_format(&self, camera_unique_id: String, format: CameraFormat) -> u64 {
        self.set_manual_format_with_command(camera_unique_id, format, 0, 0, None)
            .0
    }

    pub fn set_manual_format_with_options(
        &self,
        camera_unique_id: String,
        format: CameraFormat,
        frame_skip: u32,
        resize_target: u32,
    ) -> u64 {
        self.set_manual_format_with_command(
            camera_unique_id,
            format,
            frame_skip,
            resize_target,
            None,
        )
        .0
    }

    pub fn set_manual_format_with_command(
        &self,
        camera_unique_id: String,
        format: CameraFormat,
        frame_skip: u32,
        resize_target: u32,
        command: Option<TxEnvelope>,
    ) -> (u64, Option<TxEnvelope>) {
        let mut state = self.format_control.lock();
        state.modes.insert(
            camera_unique_id.clone(),
            FormatControlMode::Manual {
                format,
                frame_skip,
                resize_target,
            },
        );
        let revision = bump_format_revision(&mut state, &camera_unique_id);
        let superseded = replace_pending_command(&mut state, &camera_unique_id, revision, command);
        (revision, superseded)
    }

    pub fn set_auto_format(&self, camera_unique_id: &str) -> u64 {
        self.set_auto_format_with_command(camera_unique_id, None).0
    }

    pub fn set_auto_format_with_command(
        &self,
        camera_unique_id: &str,
        command: Option<TxEnvelope>,
    ) -> (u64, Option<TxEnvelope>) {
        let mut state = self.format_control.lock();
        state.modes.remove(camera_unique_id);
        let revision = bump_format_revision(&mut state, camera_unique_id);
        let superseded = replace_pending_command(&mut state, camera_unique_id, revision, command);
        (revision, superseded)
    }

    pub fn set_none_format(&self, camera_unique_id: String) -> u64 {
        self.set_none_format_with_command(camera_unique_id, None).0
    }

    pub fn set_none_format_with_command(
        &self,
        camera_unique_id: String,
        command: Option<TxEnvelope>,
    ) -> (u64, Option<TxEnvelope>) {
        let mut state = self.format_control.lock();
        state
            .modes
            .insert(camera_unique_id.clone(), FormatControlMode::None);
        let revision = bump_format_revision(&mut state, &camera_unique_id);
        let superseded = replace_pending_command(&mut state, &camera_unique_id, revision, command);
        (revision, superseded)
    }

    pub fn set_pending_command_format(
        &self,
        camera_unique_id: &str,
        format_revision: u64,
        format: CameraFormat,
    ) {
        let mut state = self.format_control.lock();
        if let Some(pending) = state.pending_commands.get_mut(camera_unique_id)
            && pending.revision == format_revision
        {
            pending.active_format = Some(format);
        }
    }

    pub fn clear_active_format(&self, camera_unique_id: &str) {
        self.active_formats.lock().remove(camera_unique_id);
    }

    pub fn take_active_format(
        &self,
        camera_unique_id: &str,
        format_revision: u64,
    ) -> Option<CameraFormat> {
        let mut active = self.active_formats.lock();
        if active
            .get(camera_unique_id)
            .is_some_and(|(rev, _)| *rev == format_revision)
        {
            active.remove(camera_unique_id).map(|(_, fmt)| fmt)
        } else {
            None
        }
    }

    /// Announces `ET_DEVICE_RECORDING_START` on both the camera's video queue
    /// and `usbvideo/rx`, recording the exact negotiated format so
    /// `ET_COMMAND_SUCCESS` and `ET_DEVICE_RECORDING_END` match it.
    pub async fn announce_recording_start(
        &self,
        queue_id: &normfs::QueueId,
        camera: &Camera,
        format_revision: u64,
        format: CameraFormat,
    ) {
        self.active_formats
            .lock()
            .insert(camera.unique_id.clone(), (format_revision, format.clone()));
        self.set_pending_command_format(&camera.unique_id, format_revision, format.clone());
        let stamp = FrameStamp {
            monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
            local_stamp_ns: normfs_time::local_stamp_ns(),
            app_start_id: normfs_time::app_start_id(),
            index: 0,
        };
        let inference_ptr = self.get_last_inference_id_bytes();
        let _ = self
            .send_envelope(
                queue_id,
                RxEnvelope {
                    r#type: RxEnvelopeType::EtDeviceRecordingStart as i32,
                    camera: Some(camera.clone()),
                    formats: vec![format.clone()],
                    error: String::new(),
                    frames: None,
                    last_inference_queue_ptr: inference_ptr.clone(),
                    command: None,
                    session_ptr: Bytes::new(),
                    queue_id: String::new(),
                    stamp: Some(stamp.clone()),
                },
            )
            .await;
        self.send_rx(RxEnvelope {
            r#type: RxEnvelopeType::EtDeviceRecordingStart as i32,
            camera: Some(camera.clone()),
            formats: vec![format],
            error: String::new(),
            frames: None,
            last_inference_queue_ptr: inference_ptr,
            command: None,
            session_ptr: Bytes::new(),
            queue_id: queue_id.to_string(),
            stamp: Some(stamp),
        })
        .await;
    }

    pub fn take_pending_command(
        &self,
        camera_unique_id: &str,
        format_revision: u64,
    ) -> Option<PendingCommand> {
        let mut state = self.format_control.lock();
        let matches = state
            .pending_commands
            .get(camera_unique_id)
            .is_some_and(|pending| pending.revision == format_revision);
        if matches {
            state.pending_commands.remove(camera_unique_id)
        } else {
            None
        }
    }

    fn complete_pending_command_on_frame(
        &self,
        camera: &Camera,
        queue_id: &normfs::QueueId,
        format_revision: u64,
    ) {
        let Some(pending) = self.take_pending_command(&camera.unique_id, format_revision) else {
            return;
        };
        let envelope = RxEnvelope {
            r#type: RxEnvelopeType::EtCommandSuccess as i32,
            camera: Some(camera.clone()),
            formats: pending.active_format.clone().into_iter().collect(),
            error: String::new(),
            frames: None,
            last_inference_queue_ptr: self.get_last_inference_id_bytes(),
            command: Some(pending.envelope.clone()),
            session_ptr: Bytes::new(),
            queue_id: queue_id.to_string(),
            stamp: Some(FrameStamp {
                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                local_stamp_ns: normfs_time::local_stamp_ns(),
                app_start_id: normfs_time::app_start_id(),
                index: 0,
            }),
        };
        self.send_rx_nonblocking(envelope);
    }

    #[cfg(all(target_os = "linux", feature = "libuvc", feature = "v4l2"))]
    pub(crate) fn transfer_format_control(
        &self,
        from: &str,
        to: &str,
        remap: impl FnOnce(CameraFormat) -> CameraFormat,
    ) {
        let mut state = self.format_control.lock();
        let mode = state
            .modes
            .get(from)
            .cloned()
            .unwrap_or(FormatControlMode::Auto);
        let mode = match mode {
            FormatControlMode::Manual {
                format,
                frame_skip,
                resize_target,
            } => FormatControlMode::Manual {
                format: remap(format),
                frame_skip,
                resize_target,
            },
            mode => mode,
        };
        state.modes.insert(to.to_owned(), mode);
        let new_revision = bump_format_revision(&mut state, to);
        if let Some(mut pending) = state.pending_commands.remove(from) {
            pending.revision = new_revision;
            pending.active_format = None;
            state.pending_commands.insert(to.to_owned(), pending);
        }
    }

    pub fn set_camera_formats(&self, camera_unique_id: String, formats: Vec<CameraFormat>) {
        self.camera_formats.lock().insert(camera_unique_id, formats);
    }

    pub fn camera_formats(&self, camera_unique_id: &str) -> Vec<CameraFormat> {
        self.camera_formats
            .lock()
            .get(camera_unique_id)
            .cloned()
            .unwrap_or_default()
    }

    pub async fn handle_queue_start(&self, queue_id: &normfs::QueueId) {
        if let Err(e) = self.normfs.ensure_queue_exists_for_write(queue_id).await {
            error!("Failed to start USB video queue {}: {}", queue_id, e);
            return;
        }
        self.station_engine
            .register_queue(queue_id, QueueDataType::QdtUsbVideoFrames, vec![])
    }

    pub async fn handle_queue_end(&self, queue_id: &normfs::QueueId) {
        self.station_engine.unregister_queue(queue_id);
        if let Err(e) = self.normfs.close_queue(queue_id).await {
            error!("Failed to close USB video queue {}: {}", queue_id, e);
        }
    }

    pub async fn send_envelope(
        &self,
        queue_id: &normfs::QueueId,
        envelope: RxEnvelope,
    ) -> Result<(), normfs::Error> {
        let mut buf = BytesMut::new();
        envelope.encode(&mut buf).unwrap();
        enqueue_with(&self.normfs, queue_id, buf.freeze(), Backpressure::Keep).await
    }

    pub fn get_last_inference_id_bytes(&self) -> Bytes {
        match self.normfs.get_last_id(&self.inference_states_queue_id) {
            Ok(id) => id.value_to_bytes(),
            Err(e) => {
                warn!("Failed to get last inference ID: {}", e);
                Bytes::new()
            }
        }
    }

    /// A new capture session starts a new chain with its first frame.
    pub fn reset_encoder(&self, camera_unique_id: &str) {
        if let Some(state) = self.encoders.lock().get(camera_unique_id) {
            *state.lock() = None;
        }
        self.frame_counters.lock().remove(camera_unique_id);
    }

    fn encoder_for(&self, camera_unique_id: &str) -> Arc<Mutex<Option<CameraEncoder>>> {
        self.encoders
            .lock()
            .entry(camera_unique_id.to_string())
            .or_default()
            .clone()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn enqueue_frame(
        &self,
        queue_id: &normfs::QueueId,
        format: FourCCFormat,
        camera: &Camera,
        stamp: FrameStamp,
        format_revision: u64,
        width: u32,
        height: u32,
        frame_data: Bytes,
    ) {
        // Manual format selection overrides station config (`formats`,
        // `resize_target`, `frame_skip`) with the command's own values (0 =
        // keep every frame / no resize); switching back to Auto restores the
        // station's configured values.
        let (frame_skip, resize_target, revision_matches) = {
            let state = self.format_control.lock();
            let matches =
                state.revisions.get(&camera.unique_id).copied().unwrap_or(0) == format_revision;
            let (skip, resize) = match state.modes.get(&camera.unique_id) {
                Some(FormatControlMode::Manual {
                    frame_skip,
                    resize_target,
                    ..
                }) => (*frame_skip, *resize_target),
                _ => (self.config.frame_skip, self.config.resize_target),
            };
            (skip, resize, matches)
        };
        if !revision_matches {
            return;
        }

        let count = {
            let mut counters = self.frame_counters.lock();
            match counters.get_mut(&camera.unique_id) {
                Some(counter) => {
                    let current = *counter;
                    *counter = counter.wrapping_add(1);
                    current
                }
                None => {
                    counters.insert(camera.unique_id.clone(), 1);
                    0
                }
            }
        };

        if !should_keep(count, frame_skip) {
            return;
        }

        if self.config.codec == VideoCodec::Vp8 {
            self.enqueue_vp8_frame(
                queue_id,
                format,
                camera,
                stamp,
                format_revision,
                width,
                height,
                resize_target,
                frame_data,
            );
            return;
        }

        let converted = converters::convert_frame(
            width as u16,
            height as u16,
            format,
            frame_data,
            resize_target,
        );

        let converted = match converted {
            Ok(c) => c,
            Err(e) => {
                warn!(
                    "Failed to convert frame for camera {}: {}",
                    camera.unique_id, e
                );
                return;
            }
        };

        let envelope = RxEnvelope {
            r#type: RxEnvelopeType::EtFrames as i32,
            camera: Some(camera.clone()),
            frames: Some(FramesPack {
                format: Some(frame::FrameFormat {
                    width: converted.width,
                    height: converted.height,
                    kind: FrameFormatKind::FfJpeg as i32,
                }),
                linear_data: Bytes::new(),
                frames_data: vec![converted.jpeg.clone()],
                stamps: vec![stamp.clone()],
                ..Default::default()
            }),
            stamp: Some(stamp.clone()),
            formats: self.camera_formats(&camera.unique_id),
            last_inference_queue_ptr: self.get_last_inference_id_bytes(),
            error: String::new(),
            command: None,
            session_ptr: Bytes::new(),
            queue_id: String::new(),
        };

        let mut buf = BytesMut::new();
        envelope.encode(&mut buf).unwrap();
        // Runs on the capture thread; must not block.
        match self.normfs.try_enqueue(queue_id, buf.freeze()) {
            Ok(_) => self.complete_pending_command_on_frame(camera, queue_id, format_revision),
            Err(e) if !matches!(e, normfs::Error::WouldBlock) => {
                error!(
                    "Failed to enqueue envelope for camera {}: {}",
                    camera.unique_id, e
                );
            }
            Err(_) => {}
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn enqueue_vp8_frame(
        &self,
        queue_id: &normfs::QueueId,
        format: FourCCFormat,
        camera: &Camera,
        stamp: FrameStamp,
        format_revision: u64,
        width: u32,
        height: u32,
        resize_target: u32,
        frame_data: Bytes,
    ) {
        let frame = match converters::convert_frame_to_rgb(
            width as u16,
            height as u16,
            format,
            frame_data,
            resize_target,
        ) {
            Ok(frame) => frame,
            Err(e) => {
                // Nothing reached the encoder, so its chain is intact.
                warn!(
                    "Failed to convert frame for camera {}: {}",
                    camera.unique_id, e
                );
                return;
            }
        };
        let (width, height, rgb) = even_crop(frame.width, frame.height, &frame.rgb);

        let state = self.encoder_for(&camera.unique_id);
        let mut state = state.lock();
        let stale = state.as_ref().is_none_or(|s| {
            s.format_revision != format_revision
                || s.encoder.width() != width
                || s.encoder.height() != height
        });
        if stale {
            let hardware = self
                .h1_failures
                .lock()
                .get(&camera.unique_id)
                .is_none_or(|n| *n < H1_MAX_FAILURES);
            *state = match codec::vp8_encoder(width, height, hardware) {
                Ok((encoder, kind)) => {
                    info!(
                        "VP8 encoder for camera {} at {width}x{height}: {kind}",
                        camera.unique_id
                    );
                    Some(CameraEncoder {
                        encoder,
                        kind,
                        format_revision,
                        policy: KeyframePolicy::new(self.config.keyframe_interval),
                        session: None,
                        chain_file: None,
                    })
                }
                Err(e) => {
                    error!("VP8 encoder for camera {}: {}", camera.unique_id, e);
                    return;
                }
            };
        }
        let Some(cam) = state.as_mut() else {
            return;
        };

        let now_ns = stamp.monotonic_stamp_ns;
        let mut force = cam.policy.wants_keyframe(now_ns);
        let mut packet = None;
        let mut record_tried = false;
        let mut tries = 0;
        // Runs on the capture thread; must not block.
        let (keyframe, appended) = loop {
            tries += 1;
            if tries > 6 {
                break (false, Err(normfs::Error::NotInFile));
            }
            let (keyframe, frame) = match packet.take() {
                Some(encoded) => encoded,
                None => match cam.encoder.encode(&rgb, force) {
                    Ok(p) if p.keyframe || (!force && cam.policy.keyframe().is_some()) => {
                        if cam.kind == codec::H1 {
                            self.h1_failures.lock().remove(&camera.unique_id);
                        }
                        (p.keyframe, Bytes::from(p.data))
                    }
                    Ok(_) => {
                        error!(
                            "VP8 encoder for camera {} ignored a forced keyframe",
                            camera.unique_id
                        );
                        *state = None;
                        return;
                    }
                    Err(e) => {
                        error!("VP8 encode for camera {}: {}", camera.unique_id, e);
                        if cam.kind == codec::H1 {
                            *self
                                .h1_failures
                                .lock()
                                .entry(camera.unique_id.clone())
                                .or_default() += 1;
                        }
                        *state = None;
                        return;
                    }
                },
            };
            let room = match self.normfs.file_room(queue_id) {
                Ok(room) => room,
                Err(e) => break (keyframe, Err(e)),
            };
            // A delta goes only into the file its keyframe is in; otherwise
            // it is encoded again as a keyframe.
            if !keyframe && !cam.chain_file.is_some_and(|f| f.same_file(&room)) {
                force = true;
                continue;
            }
            let session = cam
                .session
                .filter(|(_, at)| at.same_file(&room))
                .map(|(id, _)| id);
            if session.is_none() && !record_tried {
                // The session record goes into the frame's file just ahead of
                // it, so a file reads on its own and the record is the queue's
                // last entry only for as long as the append takes.
                record_tried = true;
                let record = self.session_envelope(camera, &stamp);
                let written = if room.room().is_none() {
                    Some(self.normfs.try_enqueue(queue_id, record))
                } else if !room.starts_file(record.len() + frame.len() + FRAME_OVERHEAD) {
                    Some(self.normfs.try_enqueue_in(queue_id, &room, record))
                } else {
                    None
                };
                if let Some(written) = written {
                    // The record is in the file `room` names: one it opened
                    // keeps that mark, and other writers on the queue may
                    // have moved on by the time of a second look.
                    if let Ok(id) = written {
                        cam.session = id.to_u64().ok().map(|id| (id, room));
                    }
                    packet = Some((keyframe, frame));
                    continue;
                }
            }
            // Without a record in its file, a frame carries the formats itself.
            let data = self.vp8_envelope(
                camera,
                &stamp,
                width,
                height,
                frame.clone(),
                cam.policy.keyframe().filter(|_| !keyframe),
                session,
            );
            if room.starts_file(data.len()) {
                if keyframe {
                    let data = self.vp8_envelope(camera, &stamp, width, height, frame, None, None);
                    // Which file it opened cannot be told for sure, so the
                    // next frame starts a chain again rather than guess.
                    cam.chain_file = None;
                    break (keyframe, self.normfs.try_enqueue(queue_id, data));
                }
                force = true;
                continue;
            }
            // Checked and appended in one step, so a flush cannot seal the
            // file between the look and the write.
            match self.normfs.try_enqueue_in(queue_id, &room, data) {
                Err(normfs::Error::NotInFile) if keyframe => {
                    record_tried = false;
                    packet = Some((keyframe, frame));
                }
                Err(normfs::Error::NotInFile) => force = true,
                appended => {
                    if keyframe && appended.is_ok() {
                        cam.chain_file = Some(room);
                    }
                    break (keyframe, appended);
                }
            }
        };

        match appended.map(|id| id.to_u64()) {
            Ok(Ok(id)) => {
                cam.policy.landed(id, keyframe, now_ns);
                self.complete_pending_command_on_frame(camera, queue_id, format_revision);
            }
            Ok(Err(_)) => cam.policy.lost(),
            Err(e) => {
                cam.policy.lost();
                if !matches!(e, normfs::Error::WouldBlock) {
                    log::error!("Failed to enqueue frame on {queue_id}: {e}");
                }
            }
        }
    }

    fn session_envelope(&self, camera: &Camera, stamp: &FrameStamp) -> Bytes {
        let envelope = RxEnvelope {
            r#type: RxEnvelopeType::EtCaptureSession as i32,
            camera: Some(camera.clone()),
            formats: self.camera_formats(&camera.unique_id),
            stamp: Some(stamp.clone()),
            last_inference_queue_ptr: self.get_last_inference_id_bytes(),
            ..Default::default()
        };
        let mut buf = BytesMut::new();
        envelope.encode(&mut buf).unwrap();
        buf.freeze()
    }

    #[allow(clippy::too_many_arguments)]
    fn vp8_envelope(
        &self,
        camera: &Camera,
        stamp: &FrameStamp,
        width: u32,
        height: u32,
        frame: Bytes,
        chain: Option<u64>,
        session: Option<u64>,
    ) -> Bytes {
        // A delta names its chain's keyframe; a keyframe names none.
        let keyframe = chain.is_none();
        let keyframe_ptr = chain
            .map(|k| normfs::UintN::from(k).value_to_bytes())
            .unwrap_or_default();
        let envelope = RxEnvelope {
            r#type: RxEnvelopeType::EtFrames as i32,
            camera: Some(camera.clone()),
            frames: Some(FramesPack {
                format: Some(frame::FrameFormat {
                    width,
                    height,
                    kind: FrameFormatKind::FfVp8 as i32,
                }),
                linear_data: Bytes::new(),
                frames_data: vec![frame],
                stamps: vec![stamp.clone()],
                keyframe,
                keyframe_ptr,
            }),
            stamp: Some(stamp.clone()),
            last_inference_queue_ptr: self.get_last_inference_id_bytes(),
            formats: match session {
                Some(_) => Vec::new(),
                None => self.camera_formats(&camera.unique_id),
            },
            session_ptr: session
                .map(|id| normfs::UintN::from(id).value_to_bytes())
                .unwrap_or_default(),
            ..Default::default()
        };
        let mut buf = BytesMut::new();
        envelope.encode(&mut buf).unwrap();
        buf.freeze()
    }
}

/// What an envelope adds to a frame's bytes, generously.
const FRAME_OVERHEAD: usize = 256;

/// A one-off fault does not cost a camera the hardware encoder for the rest of the run.
const H1_MAX_FAILURES: u32 = 3;

/// VP8 halves chroma both ways, so an odd edge loses its last row or column.
fn even_crop(width: u32, height: u32, rgb: &Bytes) -> (u32, u32, Bytes) {
    let (w, h) = (width & !1, height & !1);
    if (w, h) == (width, height) {
        return (width, height, rgb.clone());
    }
    let mut out = Vec::with_capacity((w * h * 3) as usize);
    for row in 0..h as usize {
        let start = row * width as usize * 3;
        out.extend_from_slice(&rgb[start..start + w as usize * 3]);
    }
    (w, h, Bytes::from(out))
}

fn bump_format_revision(state: &mut FormatControlState, camera_unique_id: &str) -> u64 {
    let revision = state
        .revisions
        .entry(camera_unique_id.to_string())
        .or_insert(0);
    *revision = revision.wrapping_add(1);
    *revision
}

fn replace_pending_command(
    state: &mut FormatControlState,
    camera_unique_id: &str,
    revision: u64,
    command: Option<TxEnvelope>,
) -> Option<TxEnvelope> {
    let prev = match command {
        Some(envelope) => state.pending_commands.insert(
            camera_unique_id.to_string(),
            PendingCommand {
                revision,
                envelope,
                active_format: None,
            },
        ),
        None => state.pending_commands.remove(camera_unique_id),
    };
    prev.map(|pending| pending.envelope)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codec::test_frames::{camera_like, psnr};
    use crate::codec::{FrameReader, VideoDecoder, Vp8Decoder, keyframe_of};
    use normfs::{NormFsSettings, Persist, QueueSettings, ReadPosition, UintN};

    struct NoopEngine;

    impl StationEngine for NoopEngine {
        fn register_queue(
            &self,
            _: &normfs::QueueId,
            _: QueueDataType,
            _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
        ) {
        }
    }

    const W: u32 = 96;
    const H: u32 = 64;

    fn test_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("usbvideo-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Frames as station keeps them: store files, no WAL. Small pages make a
    /// chain span several files.
    fn store_settings() -> NormFsSettings {
        NormFsSettings {
            queue_settings: QueueSettings::default().with_default_persist(Persist::STORE),
            mem_page_size: 4 * 1024,
            mem_passive_page_size: 4 * 1024,
            ..Default::default()
        }
    }

    async fn vp8_tracker(name: &str) -> (Arc<NormFS>, StateTracker<NoopEngine>, normfs::QueueId) {
        let settings = NormFsSettings {
            queue_settings: QueueSettings::default().with_default_persist(Persist::MEMORY),
            ..Default::default()
        };
        vp8_tracker_in(test_dir(name), settings).await
    }

    async fn vp8_tracker_in(
        dir: std::path::PathBuf,
        settings: NormFsSettings,
    ) -> (Arc<NormFS>, StateTracker<NoopEngine>, normfs::QueueId) {
        let normfs = Arc::new(NormFS::new(dir, settings).await.unwrap());
        let queue = normfs.resolve("usbvideo/test");
        normfs.ensure_queue_exists_for_write(&queue).await.unwrap();
        let tracker = StateTracker::new(
            normfs.clone(),
            Arc::new(NoopEngine),
            crate::USBVideoConfig {
                resize_target: 0,
                frame_skip: 2,
                codec: VideoCodec::Vp8,
                ..Default::default()
            },
        );
        (normfs, tracker, queue)
    }

    fn camera() -> Camera {
        Camera {
            unique_id: "cam".into(),
            ..Default::default()
        }
    }

    /// Frame `t` of a 30 fps camera.
    fn feed(tracker: &StateTracker<NoopEngine>, queue: &normfs::QueueId, t: u64, revision: u64) {
        tracker.enqueue_frame(
            queue,
            FourCCFormat::Rgb,
            &camera(),
            FrameStamp {
                monotonic_stamp_ns: 1_000_000_000 + t * 33_333_333,
                index: t,
                ..Default::default()
            },
            revision,
            W,
            H,
            Bytes::from(camera_like(W as usize, H as usize, t as usize)),
        );
    }

    async fn read_all(normfs: &NormFS, queue: &normfs::QueueId) -> Vec<(u64, RxEnvelope)> {
        let last = normfs.get_last_id(queue).unwrap().to_u64().unwrap();
        let (tx, mut rx) = tokio::sync::mpsc::channel(last as usize + 2);
        normfs
            .read(
                queue,
                ReadPosition::Absolute(UintN::from(0u64)),
                last + 1,
                1,
                tx,
            )
            .await
            .unwrap();
        let mut out = Vec::new();
        while let Some(e) = rx.recv().await {
            out.push((e.id.to_u64().unwrap(), RxEnvelope::decode(e.data).unwrap()));
        }
        out
    }

    fn is_vp8(envelope: &RxEnvelope) -> bool {
        envelope
            .frames
            .as_ref()
            .and_then(|p| p.format.as_ref())
            .map(|f| f.kind())
            == Some(FrameFormatKind::FfVp8)
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn every_frame_by_its_entry_id_is_that_frame() {
        let (normfs, tracker, queue) = vp8_tracker("random-access").await;
        let mut revision = tracker.format_revision("cam");
        for t in 0..240u64 {
            // Session events land between frames of one chain.
            if t % 50 == 7 {
                tracker
                    .send_envelope(
                        &queue,
                        RxEnvelope {
                            r#type: RxEnvelopeType::EtDeviceRecordingStart as i32,
                            ..Default::default()
                        },
                    )
                    .await
                    .unwrap();
            }
            // A format change mid-stream starts a new chain.
            if t == 120 {
                revision = tracker.set_auto_format("cam");
            }
            feed(&tracker, &queue, t, revision);
        }
        let entries = read_all(&normfs, &queue).await;
        let frames: Vec<&(u64, RxEnvelope)> = entries.iter().filter(|(_, e)| is_vp8(e)).collect();
        assert_eq!(frames.len(), 80, "frame_skip 2 keeps 1 of 3");

        // Sequential decode of the whole queue, as a player would.
        let mut sequential = HashMap::new();
        let mut decoder = Vp8Decoder::new().unwrap();
        for (id, envelope) in &frames {
            let pack = envelope.frames.as_ref().unwrap();
            let out = decoder.decode(&pack.frames_data[0]).unwrap();
            sequential.insert(*id, out);
        }
        // Kept frames are 100 ms apart, so a chain is 11 of them; the format
        // change at frame 120 starts one early.
        let keyframes: Vec<u64> = frames
            .iter()
            .filter(|(_, e)| e.frames.as_ref().unwrap().keyframe)
            .map(|(_, e)| e.stamp.as_ref().unwrap().index)
            .collect();
        assert_eq!(keyframes, [0, 33, 66, 99, 120, 153, 186, 219]);

        let reader = FrameReader::new(normfs.clone());
        let mut order: Vec<_> = frames.iter().map(|(id, _)| *id).collect();
        // A fixed shuffle: jumps back, forward and across chains.
        order.sort_by_key(|id| (id * 7919) % 101);
        for id in order {
            let (_, envelope) = frames.iter().find(|(i, _)| *i == id).unwrap();
            let fresh = FrameReader::new(normfs.clone())
                .frame_at(&queue, id, envelope)
                .await
                .unwrap();
            let cached = reader.frame_at(&queue, id, envelope).await.unwrap();
            assert_eq!(fresh, sequential[&id], "entry {id} by pointer");
            assert_eq!(cached, sequential[&id], "entry {id} through the cache");

            // And it is the frame whose stamp the entry carries, not a neighbour.
            let t = envelope.stamp.as_ref().unwrap().index as usize;
            let own = psnr(&camera_like(W as usize, H as usize, t), &fresh.rgb);
            let next = psnr(&camera_like(W as usize, H as usize, t + 3), &fresh.rgb);
            assert!(
                own > 25.0 && own > next + 1.0,
                "entry {id}: {own} vs {next}"
            );
            assert!(keyframe_of(id, envelope).is_ok());
        }
    }

    fn store_files(dir: &std::path::Path, queue: &normfs::QueueId) -> usize {
        std::fs::read_dir(queue.to_store_dir(dir))
            .unwrap()
            .flatten()
            .filter(|e| e.path().extension().is_some_and(|ext| ext == "store"))
            .count()
    }

    /// Every stored frame by its id, read back from store files after a
    /// restart, against a sequential decode; returns the keyframes' stamps.
    async fn check_by_id_from_store(dir: std::path::PathBuf) -> Vec<u64> {
        let normfs = Arc::new(NormFS::new(dir, store_settings()).await.unwrap());
        let queue = normfs.resolve("usbvideo/test");
        normfs.ensure_queue_exists_for_read(&queue).await.unwrap();
        let entries = read_all(&normfs, &queue).await;
        let frames: Vec<&(u64, RxEnvelope)> = entries.iter().filter(|(_, e)| is_vp8(e)).collect();
        let mut decoder = Vp8Decoder::new().unwrap();
        let mut keyframes = Vec::new();
        for (id, envelope) in &frames {
            let pack = envelope.frames.as_ref().unwrap();
            if pack.keyframe {
                decoder = Vp8Decoder::new().unwrap();
                keyframes.push(envelope.stamp.as_ref().unwrap().index);
            }
            let sequential = decoder.decode(&pack.frames_data[0]).unwrap();
            let by_id = FrameReader::new(normfs.clone())
                .frame_at(&queue, *id, envelope)
                .await
                .unwrap();
            assert_eq!(by_id, sequential, "entry {id}");
        }
        normfs.close().await.unwrap();
        keyframes
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn frames_in_store_files_decode_by_id_after_a_restart() {
        let dir = test_dir("store");
        let (normfs, tracker, queue) = vp8_tracker_in(dir.clone(), store_settings()).await;
        let revision = tracker.format_revision("cam");
        let mut opened = Vec::new();
        for t in 0..120 {
            let (before, last) = (
                normfs.file_room(&queue).unwrap(),
                normfs.get_last_id(&queue).ok(),
            );
            feed(&tracker, &queue, t, revision);
            let id = normfs.get_last_id(&queue).ok();
            let after = normfs.file_room(&queue).unwrap();
            if id != last && (before.room().is_none() || !before.same_file(&after)) {
                opened.push(t);
            }
        }
        normfs.close().await.unwrap();
        drop(tracker);
        drop(normfs);
        let keyframes = check_by_id_from_store(dir.clone()).await;
        assert!(store_files(&dir, &queue) > 1);
        assert_eq!(opened.len(), store_files(&dir, &queue));
        for t in opened {
            assert!(keyframes.contains(&t), "frame {t} opens a file as a delta");
        }
        // frame_skip 2 keeps every third frame, 100 ms apart: a keyframe per 10
        // at most, sooner where a file starts.
        assert_eq!(keyframes[0], 0);
        assert!(
            keyframes.windows(2).all(|k| k[1] - k[0] <= 33),
            "{keyframes:?}"
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn frames_name_a_session_record_instead_of_carrying_the_formats() {
        let dir = test_dir("session-record");
        let (normfs, tracker, queue) = vp8_tracker_in(dir, store_settings()).await;
        tracker.set_camera_formats(
            "cam".into(),
            vec![CameraFormat {
                width: W,
                height: H,
                ..Default::default()
            }],
        );
        let revision = tracker.format_revision("cam");
        for t in 0..120 {
            feed(&tracker, &queue, t, revision);
        }
        let entries: HashMap<u64, RxEnvelope> =
            read_all(&normfs, &queue).await.into_iter().collect();
        let mut sessions = std::collections::HashSet::new();
        for (id, envelope) in entries.iter().filter(|(_, e)| is_vp8(e)) {
            assert_eq!(envelope.camera.as_ref().unwrap().unique_id, "cam");
            if envelope.session_ptr.is_empty() {
                assert_eq!(envelope.formats.len(), 1, "entry {id} carries no formats");
                continue;
            }
            assert!(envelope.formats.is_empty());
            let session =
                UintN::read_value_from_slice(&envelope.session_ptr, envelope.session_ptr.len())
                    .unwrap()
                    .to_u64()
                    .unwrap();
            assert!(session < *id, "entry {id} names {session}");
            let record = &entries[&session];
            assert_eq!(record.r#type(), RxEnvelopeType::EtCaptureSession);
            assert_eq!(record.camera.as_ref().unwrap().unique_id, "cam");
            assert_eq!(record.formats.len(), 1);
            sessions.insert(session);
        }
        assert!(
            sessions.len() > 1,
            "written once per file, not once per session"
        );
        normfs.close().await.unwrap();
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_refused_frame_starts_a_new_chain() {
        let dir = test_dir("refused");
        let (normfs, tracker, queue) = vp8_tracker_in(dir.clone(), store_settings()).await;
        let revision = tracker.format_revision("cam");
        for t in 0..15 {
            feed(&tracker, &queue, t, revision);
        }
        // A closed queue refuses the next frame, as a full one skips it.
        normfs.close_queue(&queue).await.unwrap();
        feed(&tracker, &queue, 15, revision);
        normfs.ensure_queue_exists_for_write(&queue).await.unwrap();
        for t in 16..30 {
            feed(&tracker, &queue, t, revision);
        }
        normfs.close().await.unwrap();
        drop(tracker);
        drop(normfs);
        // Frame 15 is lost; the next kept one, 18, has to be a keyframe.
        assert_eq!(check_by_id_from_store(dir).await, [0, 18]);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_new_session_starts_a_new_chain() {
        let (normfs, tracker, queue) = vp8_tracker("session").await;
        let revision = tracker.format_revision("cam");
        for t in 0..9 {
            feed(&tracker, &queue, t, revision);
        }
        tracker.reset_encoder("cam");
        for t in 9..12 {
            feed(&tracker, &queue, t, revision);
        }
        let keyframes: Vec<bool> = read_all(&normfs, &queue)
            .await
            .iter()
            .filter(|(_, e)| is_vp8(e))
            .map(|(_, e)| e.frames.as_ref().unwrap().keyframe)
            .collect();
        assert_eq!(keyframes, [true, false, false, true]);
    }

    #[test]
    fn odd_sizes_are_cropped_to_even() {
        let rgb = Bytes::from((0..5 * 3 * 3).map(|v| v as u8).collect::<Vec<_>>());
        let (w, h, out) = even_crop(5, 3, &rgb);
        assert_eq!((w, h), (4, 2));
        assert_eq!(&out[..12], &rgb[..12]);
        assert_eq!(&out[12..], &rgb[15..27]);
    }

    #[test]
    fn test_should_keep_zero_skip_keeps_every_frame() {
        for count in 0..10 {
            assert!(should_keep(count, 0), "frame {} should be kept", count);
        }
    }

    #[test]
    fn test_should_keep_skip_one_keeps_every_other_frame() {
        let kept: Vec<u64> = (0..7).filter(|c| should_keep(*c, 1)).collect();
        assert_eq!(kept, vec![0, 2, 4, 6]);
    }

    #[test]
    fn test_should_keep_skip_two_keeps_one_of_every_three() {
        let kept: Vec<u64> = (0..10).filter(|c| should_keep(*c, 2)).collect();
        assert_eq!(kept, vec![0, 3, 6, 9]);
    }

    async fn check_manual_bypasses_config(codec: VideoCodec, tag: &str) {
        let dir = test_dir(tag);
        let normfs = Arc::new(
            NormFS::new(
                dir.clone(),
                NormFsSettings {
                    queue_settings: QueueSettings::default().with_default_persist(Persist::MEMORY),
                    ..Default::default()
                },
            )
            .await
            .unwrap(),
        );
        let tracker = StateTracker::new(
            normfs.clone(),
            Arc::new(NoopEngine),
            crate::USBVideoConfig {
                resize_target: 32,
                frame_skip: 2,
                codec,
                ..Default::default()
            },
        );
        let queue = normfs.resolve("usbvideo/cam");
        normfs.ensure_queue_exists_for_write(&queue).await.unwrap();

        // 1. Auto mode applies resize_target (96x64 -> 48x32) and frame_skip (2 -> 2 of 6 kept).
        let auto_rev = tracker.format_revision("cam");
        for t in 0..6 {
            feed(&tracker, &queue, t, auto_rev);
        }

        // 2. Manual mode with defaults (0, 0) ignores config resize_target and frame_skip (all 4 frames at 96x64).
        let manual_rev = tracker.set_manual_format(
            "cam".to_string(),
            CameraFormat {
                width: W,
                height: H,
                frames_per_second: 30.0,
                ..Default::default()
            },
        );
        tracker.reset_encoder("cam");
        for t in 6..10 {
            feed(&tracker, &queue, t, manual_rev);
        }

        // 3. Manual mode with explicit frame_skip=1 and resize_target=48 applies them on the fly (2 of 4 at 72x48).
        let custom_manual_rev = tracker.set_manual_format_with_options(
            "cam".to_string(),
            CameraFormat {
                width: W,
                height: H,
                frames_per_second: 30.0,
                ..Default::default()
            },
            1,
            48,
        );
        tracker.reset_encoder("cam");
        for t in 10..14 {
            feed(&tracker, &queue, t, custom_manual_rev);
        }

        // 4. Switching back to Auto restores station config resize_target (48x32) and frame_skip (2 of 6 kept).
        let back_auto_rev = tracker.set_auto_format("cam");
        tracker.reset_encoder("cam");
        for t in 14..20 {
            feed(&tracker, &queue, t, back_auto_rev);
        }

        let sizes: Vec<(u32, u32)> = read_all(&normfs, &queue)
            .await
            .into_iter()
            .filter_map(|(_, e)| {
                let fmt = e.frames?.format?;
                Some((fmt.width, fmt.height))
            })
            .collect();
        assert_eq!(
            sizes,
            vec![
                (48, 32),
                (48, 32),
                (W, H),
                (W, H),
                (W, H),
                (W, H),
                (72, 48),
                (72, 48),
                (48, 32),
                (48, 32),
            ]
        );

        normfs.close().await.unwrap();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn manual_format_bypasses_resize_target_and_frame_skip_for_vp8() {
        check_manual_bypasses_config(VideoCodec::Vp8, "manual-bypass-vp8").await;
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn manual_format_bypasses_resize_target_and_frame_skip_for_jpeg() {
        check_manual_bypasses_config(VideoCodec::Jpeg, "manual-bypass-jpeg").await;
    }
}
