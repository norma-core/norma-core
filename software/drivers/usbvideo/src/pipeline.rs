use std::{
    collections::HashSet,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};

use bytes::{Bytes, BytesMut};
use log::{error, info, warn};
use normfs::NormFS;
use parking_lot::Mutex;
use prost::Message;
use station_iface::{Backpressure, try_enqueue_with};
use station_iface::{
    StationEngine,
    iface_proto::{commands, drivers},
};
use tokio::sync::RwLock;
use tokio::task::JoinSet;

use crate::{
    converters,
    state::{FormatControlMode, RxSender, RxWriterHandle, StateTracker, start_rx_writer},
    usbvideo_proto::{
        frame::FrameStamp,
        usbvideo::{self, Command, RxEnvelope, RxEnvelopeType, SetFormatMode, TxEnvelope},
    },
};

pub const TX_QUEUE_ID: &str = "usbvideo/tx";
pub const RX_QUEUE_ID: &str = "usbvideo/rx";
const CAMERA_STOP_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

pub struct CaptureResult {
    pub has_frames: bool,
    pub error_message: Option<String>,
}

pub trait USBCameraDriver: Send + Sync + 'static {
    fn get_available_cameras(&self) -> impl Future<Output = Vec<usbvideo::Camera>> + Send;
    fn get_camera_formats(
        &self,
        camera: &usbvideo::Camera,
    ) -> impl Future<Output = Vec<usbvideo::CameraFormat>> + Send;

    fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> impl Future<Output = CaptureResult> + Send;

    fn stop(&self) -> impl Future<Output = ()> + Send;

    /// Stop trying formats when discovery must publish a different camera ID.
    fn needs_rediscovery(&self, _camera: &usbvideo::Camera) -> bool {
        false
    }

    /// Runs after the old queue closes, before a replacement can be discovered.
    fn finish_camera<T: StationEngine>(
        &self,
        _camera: &usbvideo::Camera,
        _tracker: &StateTracker<T>,
    ) {
    }

    /// Queue ID where this camera's frames are recorded. Defaults to `usbvideo/<md5(unique_id)>`.
    fn queue_id(&self, camera: &usbvideo::Camera) -> String {
        default_queue_id(&camera.unique_id)
    }

    /// Selects formats in `FormatControlMode::Auto`. Defaults to the standard USB video preference order.
    fn select_auto_formats(
        &self,
        _camera: &usbvideo::Camera,
        src_formats: &[usbvideo::CameraFormat],
        configured: &[crate::CameraFormatPreference],
    ) -> converters::FormatSelection {
        converters::filter_and_sort_cameras_formats(src_formats, configured)
    }

    /// When `true`, the driver calls `tracker.announce_recording_start(...)`
    /// itself after negotiating the actual format with the camera, so only one
    /// `ET_DEVICE_RECORDING_START` is emitted per session and `ET_DEVICE_RECORDING_END`
    /// carries the negotiated format.
    fn defers_recording_start(&self) -> bool {
        false
    }
}

trait CameraCommandTarget: Send + Sync {
    fn is_camera_known(&self, camera_unique_id: &str) -> bool;
    fn apply_auto(&self, camera_unique_id: &str, envelope: TxEnvelope)
    -> (u64, Option<TxEnvelope>);
    fn apply_manual(
        &self,
        camera_unique_id: String,
        format: usbvideo::CameraFormat,
        frame_skip: u32,
        resize_target: u32,
        envelope: TxEnvelope,
    ) -> (u64, Option<TxEnvelope>);
    fn apply_none(
        &self,
        camera_unique_id: String,
        envelope: TxEnvelope,
    ) -> (u64, Option<TxEnvelope>);
}

impl<T: StationEngine + Send + Sync> CameraCommandTarget for StateTracker<T> {
    fn is_camera_known(&self, camera_unique_id: &str) -> bool {
        StateTracker::is_camera_known(self, camera_unique_id)
    }

    fn apply_auto(
        &self,
        camera_unique_id: &str,
        envelope: TxEnvelope,
    ) -> (u64, Option<TxEnvelope>) {
        self.set_auto_format_with_command(camera_unique_id, Some(envelope))
    }

    fn apply_manual(
        &self,
        camera_unique_id: String,
        format: usbvideo::CameraFormat,
        frame_skip: u32,
        resize_target: u32,
        envelope: TxEnvelope,
    ) -> (u64, Option<TxEnvelope>) {
        self.set_manual_format_with_command(
            camera_unique_id,
            format,
            frame_skip,
            resize_target,
            Some(envelope),
        )
    }

    fn apply_none(
        &self,
        camera_unique_id: String,
        envelope: TxEnvelope,
    ) -> (u64, Option<TxEnvelope>) {
        self.set_none_format_with_command(camera_unique_id, Some(envelope))
    }
}

/// Shared control hub owning `usbvideo/tx`, the single serialized `usbvideo/rx`
/// writer task, and the `STC_USB_VIDEO_COMMAND` subscription on `commands`.
///
/// Multiple camera drivers (e.g. `usbvideo` and `ov5647`) attach to one hub so
/// they share a single `usbvideo/rx` stream and commands for any camera route
/// to the driver that owns it without conflicting rejections.
pub struct VideoControlHub {
    normfs: Arc<NormFS>,
    rx_sender: RxSender,
    rx_writer: Mutex<Option<RxWriterHandle>>,
    trackers: Arc<Mutex<Vec<Arc<dyn CameraCommandTarget>>>>,
    command_subscription: Mutex<Option<(normfs::QueueId, usize)>>,
}

impl VideoControlHub {
    pub async fn new<T: StationEngine + Send + Sync>(
        normfs: Arc<NormFS>,
        station_engine: Arc<T>,
    ) -> Arc<Self> {
        let tx_queue_id = normfs.resolve(TX_QUEUE_ID);
        let tx_queue = match normfs.ensure_queue_exists_for_write(&tx_queue_id).await {
            Ok(()) => {
                station_engine.register_queue(
                    &tx_queue_id,
                    drivers::QueueDataType::QdtUsbVideoTx,
                    vec![],
                );
                Some(tx_queue_id)
            }
            Err(e) => {
                error!("Failed to start USB video TX queue: {}", e);
                None
            }
        };

        let rx_queue_id = normfs.resolve(RX_QUEUE_ID);
        let (rx_sender, rx_writer) = match normfs.ensure_queue_exists_for_write(&rx_queue_id).await
        {
            Ok(()) => {
                station_engine.register_queue(
                    &rx_queue_id,
                    drivers::QueueDataType::QdtUsbVideoRx,
                    vec![],
                );
                let (sender, handle) = start_rx_writer(normfs.clone(), rx_queue_id);
                (sender, Some(handle))
            }
            Err(e) => {
                error!("Failed to start USB video RX queue: {}", e);
                (RxSender::empty(), None)
            }
        };

        let trackers: Arc<Mutex<Vec<Arc<dyn CameraCommandTarget>>>> =
            Arc::new(Mutex::new(Vec::new()));
        let inference_states_queue_id = normfs.resolve("inference-states");

        let command_subscription = match Self::subscribe_commands(
            normfs.clone(),
            inference_states_queue_id.clone(),
            tx_queue,
            rx_sender.clone(),
            trackers.clone(),
        ) {
            Ok(subscription) => Some(subscription),
            Err(e) => {
                error!("Failed to subscribe USB video commands: {}", e);
                None
            }
        };

        Arc::new(Self {
            normfs,
            rx_sender,
            rx_writer: Mutex::new(rx_writer),
            trackers,
            command_subscription: Mutex::new(command_subscription),
        })
    }

    pub(crate) fn rx_sender(&self) -> RxSender {
        self.rx_sender.clone()
    }

    pub(crate) fn register_tracker<T: StationEngine + Send + Sync + 'static>(
        &self,
        tracker: Arc<StateTracker<T>>,
    ) {
        self.trackers.lock().push(tracker);
    }

    /// Unsubscribes from `commands` and drains the single `usbvideo/rx` writer
    /// task. Call after stopping every camera manager attached to this hub.
    pub async fn stop(&self) {
        if let Some((queue_id, subscription_id)) = self.command_subscription.lock().take() {
            self.normfs.unsubscribe(&queue_id, subscription_id);
        }
        let writer = self.rx_writer.lock().take();
        if let Some(writer) = writer {
            writer.stop(CAMERA_STOP_TIMEOUT).await;
        }
    }

    fn subscribe_commands(
        normfs: Arc<NormFS>,
        inference_states_queue_id: normfs::QueueId,
        tx_queue_id: Option<normfs::QueueId>,
        rx_sender: RxSender,
        trackers: Arc<Mutex<Vec<Arc<dyn CameraCommandTarget>>>>,
    ) -> Result<(normfs::QueueId, usize), normfs::Error> {
        let commands_queue_id = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        let callback_normfs = normfs.clone();
        let subscription_id = normfs.subscribe(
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

                    for station_command in &pack.commands {
                        if station_command.r#type()
                            != drivers::StationCommandType::StcUsbVideoCommand
                        {
                            continue;
                        }

                        let command = match Command::decode(station_command.body.as_ref()) {
                            Ok(command) => command,
                            Err(error) => {
                                error!("Failed to decode USB video command: {}", error);
                                continue;
                            }
                        };

                        let envelope = TxEnvelope {
                            monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                            local_stamp_ns: normfs_time::local_stamp_ns(),
                            app_start_id: normfs_time::app_start_id(),
                            command_id: station_command.command_id.clone(),
                            target_camera_unique_id: command.target_camera_unique_id.clone(),
                            command: Some(command),
                        };

                        if let Some(tx_queue_id) = &tx_queue_id
                            && let Err(error) = send_tx(&callback_normfs, tx_queue_id, &envelope)
                        {
                            error!("Failed to publish USB video TX command: {}", error);
                        }

                        let inference_ptr =
                            match callback_normfs.get_last_id(&inference_states_queue_id) {
                                Ok(id) => id.value_to_bytes(),
                                Err(_) => Bytes::new(),
                            };
                        Self::process_command(&trackers, &rx_sender, inference_ptr, envelope);
                    }
                }
                true
            }),
        )?;

        Ok((commands_queue_id, subscription_id))
    }

    fn hub_rx_event(
        inference_ptr: Bytes,
        kind: RxEnvelopeType,
        error: String,
        command: TxEnvelope,
    ) -> RxEnvelope {
        RxEnvelope {
            r#type: kind as i32,
            camera: None,
            formats: Vec::new(),
            error,
            frames: None,
            last_inference_queue_ptr: inference_ptr,
            command: Some(command),
            session_ptr: Bytes::new(),
            queue_id: String::new(),
            stamp: Some(FrameStamp {
                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                local_stamp_ns: normfs_time::local_stamp_ns(),
                app_start_id: normfs_time::app_start_id(),
                index: 0,
            }),
        }
    }

    fn reject_command(
        rx_sender: &RxSender,
        inference_ptr: Bytes,
        envelope: TxEnvelope,
        error: impl Into<String>,
    ) {
        rx_sender.send_nonblocking(Self::hub_rx_event(
            inference_ptr,
            RxEnvelopeType::EtCommandRejected,
            error.into(),
            envelope,
        ));
    }

    fn fail_superseded(rx_sender: &RxSender, inference_ptr: Bytes, superseded: Option<TxEnvelope>) {
        let Some(envelope) = superseded else {
            return;
        };
        rx_sender.send_nonblocking(Self::hub_rx_event(
            inference_ptr,
            RxEnvelopeType::EtCommandFailed,
            "superseded by a newer command".to_string(),
            envelope,
        ));
    }

    /// Only records what the camera is to capture with. The camera's own task
    /// sees its revision move and ends its capture or its wait; stopping the
    /// driver here would end every other camera's capture too.
    fn process_command(
        trackers: &Mutex<Vec<Arc<dyn CameraCommandTarget>>>,
        rx_sender: &RxSender,
        inference_ptr: Bytes,
        envelope: TxEnvelope,
    ) {
        let target_camera_unique_id = envelope.target_camera_unique_id.trim().to_string();
        if target_camera_unique_id.is_empty() {
            warn!("Rejecting USB video command with empty target_camera_unique_id");
            Self::reject_command(
                rx_sender,
                inference_ptr,
                envelope,
                "empty target_camera_unique_id",
            );
            return;
        }

        let Some(command) = envelope.command.as_ref() else {
            warn!(
                "Rejecting USB video command for camera {}: missing command body",
                target_camera_unique_id
            );
            Self::reject_command(rx_sender, inference_ptr, envelope, "missing command body");
            return;
        };

        let Some(set_format) = command.set_format.as_ref() else {
            warn!(
                "Rejecting USB video command for camera {}: missing set_format",
                target_camera_unique_id
            );
            Self::reject_command(rx_sender, inference_ptr, envelope, "missing set_format");
            return;
        };

        let mode = set_format.mode();
        let manual_frame_skip = set_format.frame_skip;
        let manual_resize_target = set_format.resize_target;
        let manual_format = match mode {
            SetFormatMode::Manual => {
                let Some(format) = set_format.format.clone() else {
                    warn!(
                        "Rejecting USB video set_format manual for camera {}: missing format",
                        target_camera_unique_id
                    );
                    Self::reject_command(
                        rx_sender,
                        inference_ptr,
                        envelope,
                        "missing format for manual mode",
                    );
                    return;
                };

                if converters::FourCCFormat::from_fourcc_u32(format.fourcc).is_none() {
                    let msg = format!("unsupported fourcc 0x{:08x}", format.fourcc);
                    warn!(
                        "Rejecting USB video set_format manual for camera {}: {}",
                        target_camera_unique_id, msg
                    );
                    Self::reject_command(rx_sender, inference_ptr, envelope, msg);
                    return;
                }
                Some(format)
            }
            SetFormatMode::Auto | SetFormatMode::None => None,
        };

        let target = {
            let guard = trackers.lock();
            guard
                .iter()
                .find(|tracker| tracker.is_camera_known(&target_camera_unique_id))
                .cloned()
        };

        let Some(target) = target else {
            let msg = format!("camera {} is not connected", target_camera_unique_id);
            warn!("Rejecting USB video command: {}", msg);
            Self::reject_command(rx_sender, inference_ptr, envelope, msg);
            return;
        };

        match mode {
            SetFormatMode::Auto => {
                let (revision, superseded) = target.apply_auto(&target_camera_unique_id, envelope);
                Self::fail_superseded(rx_sender, inference_ptr, superseded);
                info!(
                    "USB video camera {} set_format auto applied, revision {}",
                    target_camera_unique_id, revision
                );
            }
            SetFormatMode::Manual => {
                let format = manual_format.unwrap();
                let (revision, superseded) = target.apply_manual(
                    target_camera_unique_id.clone(),
                    format.clone(),
                    manual_frame_skip,
                    manual_resize_target,
                    envelope,
                );
                Self::fail_superseded(rx_sender, inference_ptr, superseded);
                info!(
                    "USB video camera {} set_format manual applied: {} ({}x{}, {:.2} FPS, frame_skip={}, resize_target={}), revision {}",
                    target_camera_unique_id,
                    converters::fourcc_to_string(&converters::fourcc_from_u32(format.fourcc)),
                    format.width,
                    format.height,
                    format.frames_per_second,
                    manual_frame_skip,
                    manual_resize_target,
                    revision
                );
            }
            SetFormatMode::None => {
                let (revision, superseded) =
                    target.apply_none(target_camera_unique_id.clone(), envelope);
                Self::fail_superseded(rx_sender, inference_ptr, superseded);
                info!(
                    "USB video camera {} set_format none applied, capture disabled, revision {}",
                    target_camera_unique_id, revision
                );
            }
        }
    }
}

pub struct USBVideoManager<K: USBCameraDriver> {
    driver: Arc<K>,
    stopped: Arc<AtomicBool>,
    /// One task per camera; `stop` waits for them before NormFS closes.
    cameras: Arc<Mutex<JoinSet<()>>>,
    /// Private hub owned by standalone `USBVideoManager::new`; `None` when
    /// attached to a shared `VideoControlHub` managed by the caller.
    owned_hub: Mutex<Option<Arc<VideoControlHub>>>,
}

impl<K: USBCameraDriver> USBVideoManager<K> {
    pub async fn new<T: StationEngine + Send + Sync>(
        driver: K,
        normfs: Arc<NormFS>,
        station_engine: Arc<T>,
        base_path: PathBuf,
        config: crate::USBVideoConfig,
    ) -> Self {
        let hub = VideoControlHub::new(normfs.clone(), station_engine.clone()).await;
        let mut manager = Self::new_with_hub(
            driver,
            normfs,
            station_engine,
            Some(base_path),
            config,
            hub.clone(),
        )
        .await;
        *manager.owned_hub.get_mut() = Some(hub);
        manager
    }

    pub async fn new_with_hub<T: StationEngine + Send + Sync>(
        driver: K,
        normfs: Arc<NormFS>,
        station_engine: Arc<T>,
        base_path: Option<PathBuf>,
        config: crate::USBVideoConfig,
        hub: Arc<VideoControlHub>,
    ) -> Self {
        let state_tracker = Arc::new(StateTracker::new_with_rx_sender(
            normfs.clone(),
            station_engine.clone(),
            config,
            hub.rx_sender(),
        ));
        hub.register_tracker(state_tracker.clone());

        let state4run = state_tracker.clone();
        let driver_arc = Arc::new(driver);
        let intance_arc = driver_arc.clone();
        let stopped = Arc::new(AtomicBool::new(false));
        let worker_stopped = stopped.clone();

        if let Some(base_path) = base_path
            && let Err(e) = Self::start_readonly_video_queues(&normfs, &base_path).await
        {
            error!("Failed to start readonly video queues: {}", e);
        }

        let cameras = Arc::new(Mutex::new(JoinSet::new()));
        let watch_cameras = cameras.clone();
        tokio::spawn(async move {
            Self::watch_cameras(worker_stopped, driver_arc, state4run, watch_cameras).await;
        });

        Self {
            driver: intance_arc,
            stopped,
            cameras,
            owned_hub: Mutex::new(None),
        }
    }

    async fn start_readonly_video_queues(
        normfs: &Arc<NormFS>,
        base_path: &PathBuf,
    ) -> Result<(), Box<dyn std::error::Error>> {
        let video_queues = Self::find_video_queues(base_path).await?;

        if video_queues.is_empty() {
            info!("No video queues found in normfs");
            return Ok(());
        }

        info!(
            "Found {} video queue(s) to start in readonly mode",
            video_queues.len()
        );

        for queue_id_str in video_queues {
            let queue_id = normfs.resolve(&queue_id_str);
            info!("Starting readonly queue: {}", queue_id);
            match normfs.ensure_queue_exists_for_read(&queue_id).await {
                Ok(_) => info!("Started readonly queue: {}", queue_id),
                Err(e) => error!("Failed to start readonly queue {}: {}", queue_id, e),
            }
        }

        Ok(())
    }

    async fn find_video_queues(
        base_path: &PathBuf,
    ) -> Result<Vec<String>, Box<dyn std::error::Error>> {
        let video_dir = base_path.join("usbvideo");

        if !video_dir.exists() {
            return Ok(Vec::new());
        }

        let mut queues = Vec::new();
        let mut entries = tokio::fs::read_dir(video_dir).await?;

        while let Some(entry) = entries.next_entry().await? {
            let path = entry.path();

            if path.is_dir() {
                if matches!(path.file_name().and_then(|n| n.to_str()), Some("tx" | "rx")) {
                    continue;
                }
                let wal_path = path.join("wal");
                if wal_path.exists()
                    && let Ok(relative_path) = path.strip_prefix(base_path)
                    && let Some(queue_id) = relative_path.to_str()
                {
                    queues.push(queue_id.to_string());
                }
            }
        }

        Ok(queues)
    }

    pub fn generate_queue_id(unique_id: &str) -> String {
        default_queue_id(unique_id)
    }

    fn rx_event<T: StationEngine>(
        tracker: &StateTracker<T>,
        kind: RxEnvelopeType,
        camera: Option<usbvideo::Camera>,
        queue_id: String,
        formats: Vec<usbvideo::CameraFormat>,
        error: String,
        command: Option<TxEnvelope>,
    ) -> RxEnvelope {
        RxEnvelope {
            r#type: kind as i32,
            camera,
            formats,
            error,
            frames: None,
            last_inference_queue_ptr: tracker.get_last_inference_id_bytes(),
            command,
            session_ptr: Bytes::new(),
            queue_id,
            stamp: Some(FrameStamp {
                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                local_stamp_ns: normfs_time::local_stamp_ns(),
                app_start_id: normfs_time::app_start_id(),
                index: 0,
            }),
        }
    }

    /// Waits until a format command arrives (`true`), or until the camera is no
    /// longer present in discovery or the driver is stopping (`false`).
    async fn wait_for_format_command<T: StationEngine>(
        stopped: &AtomicBool,
        tracker: &StateTracker<T>,
        present_cameras: &Mutex<HashSet<String>>,
        camera_unique_id: &str,
        format_revision: u64,
    ) -> bool {
        loop {
            if stopped.load(Ordering::Acquire) {
                return false;
            }
            if tracker.format_revision(camera_unique_id) != format_revision {
                return true;
            }
            if !present_cameras.lock().contains(camera_unique_id) {
                info!(
                    "Camera {} disconnected while waiting for format command",
                    camera_unique_id
                );
                return false;
            }
            tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;
        }
    }

    async fn send_device_connected<T: StationEngine>(
        queue_id: &normfs::QueueId,
        tracker: &Arc<StateTracker<T>>,
        camera: &usbvideo::Camera,
        formats: &[usbvideo::CameraFormat],
    ) {
        let _ = tracker
            .send_envelope(
                queue_id,
                RxEnvelope {
                    r#type: RxEnvelopeType::EtDeviceConnected as i32,
                    camera: Some(camera.clone()),
                    formats: formats.to_vec(),
                    error: "".to_string(),
                    frames: None,
                    last_inference_queue_ptr: tracker.get_last_inference_id_bytes(),
                    command: None,
                    session_ptr: Bytes::new(),
                    queue_id: String::new(),
                    stamp: Some(FrameStamp {
                        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                        local_stamp_ns: normfs_time::local_stamp_ns(),
                        app_start_id: normfs_time::app_start_id(),
                        index: 0,
                    }),
                },
            )
            .await;
    }

    async fn send_device_disconnected<T: StationEngine>(
        queue_id: &normfs::QueueId,
        tracker: &Arc<StateTracker<T>>,
        camera: &usbvideo::Camera,
    ) {
        let _ = tracker
            .send_envelope(
                queue_id,
                RxEnvelope {
                    r#type: RxEnvelopeType::EtDeviceDisconnected as i32,
                    camera: Some(camera.clone()),
                    formats: tracker.camera_formats(&camera.unique_id),
                    error: "".to_string(),
                    frames: None,
                    last_inference_queue_ptr: tracker.get_last_inference_id_bytes(),
                    command: None,
                    session_ptr: Bytes::new(),
                    queue_id: String::new(),
                    stamp: Some(FrameStamp {
                        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                        local_stamp_ns: normfs_time::local_stamp_ns(),
                        app_start_id: normfs_time::app_start_id(),
                        index: 0,
                    }),
                },
            )
            .await;
    }

    async fn send_session_ended<T: StationEngine>(
        queue_id: &normfs::QueueId,
        tracker: &Arc<StateTracker<T>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        error: String,
    ) {
        let _ = tracker
            .send_envelope(
                queue_id,
                RxEnvelope {
                    r#type: RxEnvelopeType::EtDeviceRecordingEnd as i32,
                    camera: Some(camera.clone()),
                    formats: vec![format.clone()],
                    error,
                    frames: None,
                    last_inference_queue_ptr: tracker.get_last_inference_id_bytes(),
                    command: None,
                    session_ptr: Bytes::new(),
                    queue_id: String::new(),
                    stamp: Some(FrameStamp {
                        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                        local_stamp_ns: normfs_time::local_stamp_ns(),
                        app_start_id: normfs_time::app_start_id(),
                        index: 0,
                    }),
                },
            )
            .await;
    }

    async fn watch_cameras<T: StationEngine + Send + Sync>(
        stopped: Arc<AtomicBool>,
        driver: Arc<K>,
        tracker: Arc<StateTracker<T>>,
        tasks: Arc<Mutex<JoinSet<()>>>,
    ) {
        let known_cameras = Arc::new(RwLock::new(HashSet::<String>::new()));
        let present_cameras = Arc::new(Mutex::new(HashSet::<String>::new()));

        loop {
            // Check if stopped before continuing
            if stopped.load(Ordering::Acquire) {
                info!("Camera watching stopped");
                break;
            }

            let cameras = driver.get_available_cameras().await;
            {
                let mut present = present_cameras.lock();
                present.clear();
                present.extend(cameras.iter().map(|c| c.unique_id.clone()));
            }
            for camera in cameras {
                if known_cameras.read().await.contains(&camera.unique_id) {
                    continue;
                }

                // Check if stopped before starting new camera
                if stopped.load(Ordering::Acquire) {
                    break;
                }

                info!("Discovered new camera: {}", camera.unique_id);
                known_cameras.write().await.insert(camera.unique_id.clone());
                tracker.mark_camera_known(&camera.unique_id);

                let cam_driver = driver.clone();
                let cam_tracker = tracker.clone();
                let cam_known = known_cameras.clone();
                let cam_present = present_cameras.clone();
                let cam_stopped = stopped.clone();

                // Reconnects spawn again, so reap the tasks of cameras that left.
                while tasks.lock().try_join_next().is_some() {}
                tasks.lock().spawn(async move {
                    let queue_id_str = cam_driver.queue_id(&camera);
                    let queue_id = cam_tracker.resolve_queue_id(&queue_id_str);
                    let mut queue_started = false;
                    let mut announced_connected = false;

                    loop {
                        // Check if stopped before processing camera
                        if cam_stopped.load(Ordering::Acquire) {
                            info!("Camera {} processing stopped", camera.unique_id);
                            break;
                        }

                        let src_formats = cam_driver.get_camera_formats(&camera).await;
                        if cam_driver.needs_rediscovery(&camera) {
                            break;
                        }
                        cam_tracker
                            .set_camera_formats(camera.unique_id.clone(), src_formats.clone());

                        if !announced_connected && !src_formats.is_empty() {
                            cam_tracker
                                .send_rx(Self::rx_event(
                                    &cam_tracker,
                                    RxEnvelopeType::EtDeviceConnected,
                                    Some(camera.clone()),
                                    queue_id.to_string(),
                                    src_formats.clone(),
                                    String::new(),
                                    None,
                                ))
                                .await;
                            announced_connected = true;
                        }

                        for fmt in &src_formats {
                            info!(
                                "Camera {} format: {} ({}x{}, {:.2} FPS)",
                                camera.unique_id,
                                converters::fourcc_to_string(&converters::fourcc_from_u32(
                                    fmt.fourcc
                                )),
                                fmt.width,
                                fmt.height,
                                fmt.frames_per_second,
                            );
                        }

                        let (format_control, format_revision) =
                            cam_tracker.format_control_snapshot(&camera.unique_id);
                        let selection = match &format_control {
                            FormatControlMode::Auto => cam_driver.select_auto_formats(
                                &camera,
                                &src_formats,
                                cam_tracker.formats(),
                            ),
                            FormatControlMode::Manual {
                                format,
                                frame_skip,
                                resize_target,
                            } => {
                                info!(
                                    "Camera {} using manual format: {} ({}x{}, {:.2} FPS, frame_skip={}, resize_target={})",
                                    camera.unique_id,
                                    converters::fourcc_to_string(&converters::fourcc_from_u32(
                                        format.fourcc
                                    )),
                                    format.width,
                                    format.height,
                                    format.frames_per_second,
                                    frame_skip,
                                    resize_target,
                                );
                                converters::select_manual_camera_format(&src_formats, format)
                            }
                            FormatControlMode::None => {
                                info!(
                                    "Camera {} capture disabled by set_format none; waiting for auto/manual command",
                                    camera.unique_id,
                                );
                                cam_tracker
                                    .send_rx(Self::rx_event(
                                        &cam_tracker,
                                        RxEnvelopeType::EtDeviceDisabled,
                                        Some(camera.clone()),
                                        queue_id.to_string(),
                                        src_formats.clone(),
                                        String::new(),
                                        None,
                                    ))
                                    .await;
                                if let Some(pending) = cam_tracker
                                    .take_pending_command(&camera.unique_id, format_revision)
                                {
                                    cam_tracker
                                        .send_rx(Self::rx_event(
                                            &cam_tracker,
                                            RxEnvelopeType::EtCommandSuccess,
                                            Some(camera.clone()),
                                            queue_id.to_string(),
                                            Vec::new(),
                                            String::new(),
                                            Some(pending.envelope),
                                        ))
                                        .await;
                                }
                                if Self::wait_for_format_command(
                                    &cam_stopped,
                                    &cam_tracker,
                                    &cam_present,
                                    &camera.unique_id,
                                    format_revision,
                                )
                                .await
                                {
                                    continue;
                                }
                                break;
                            }
                        };

                        if selection.requested_formats_unavailable {
                            let reason = if matches!(format_control, FormatControlMode::Manual { .. }) {
                                warn!(
                                    "Camera {}: manually selected format is not available, ignoring camera until set_format auto or another manual format is sent",
                                    camera.unique_id,
                                );
                                "requested format is not available for this camera"
                            } else {
                                warn!(
                                    "Camera {}: none of the configured formats are available, ignoring camera until a set_format command is sent",
                                    camera.unique_id,
                                );
                                "none of the configured formats are available for this camera"
                            };
                            if let Some(pending) =
                                cam_tracker.take_pending_command(&camera.unique_id, format_revision)
                            {
                                cam_tracker
                                    .send_rx(Self::rx_event(
                                        &cam_tracker,
                                        RxEnvelopeType::EtCommandRejected,
                                        Some(camera.clone()),
                                        queue_id.to_string(),
                                        src_formats.clone(),
                                        reason.to_string(),
                                        Some(pending.envelope),
                                    ))
                                    .await;
                            }
                            // Returning here left the camera in `known_cameras` with no
                            // task: no later command could reach it. Nothing is
                            // registered while it waits, as for set_format none.
                            if Self::wait_for_format_command(
                                &cam_stopped,
                                &cam_tracker,
                                &cam_present,
                                &camera.unique_id,
                                format_revision,
                            )
                            .await
                            {
                                continue;
                            }
                            break;
                        }

                        let formats = selection.formats;

                        if formats.is_empty() {
                            warn!("Camera {} has no available formats", camera.unique_id);
                            if let Some(pending) =
                                cam_tracker.take_pending_command(&camera.unique_id, format_revision)
                            {
                                cam_tracker
                                    .send_rx(Self::rx_event(
                                        &cam_tracker,
                                        RxEnvelopeType::EtCommandFailed,
                                        Some(camera.clone()),
                                        queue_id.to_string(),
                                        src_formats.clone(),
                                        "camera has no supported formats".to_string(),
                                        Some(pending.envelope),
                                    ))
                                    .await;
                            }
                            if !src_formats.is_empty() {
                                warn!(
                                    "Available formats for camera {} were filtered out as unsupported, camera will be ignored",
                                    camera.unique_id
                                );
                                return;
                            }
                            break;
                        }

                        cam_tracker.handle_queue_start(&queue_id).await;
                        queue_started = true;

                        Self::send_device_connected(&queue_id, &cam_tracker, &camera, &src_formats)
                            .await;

                        let mut last_error: Option<String> = None;

                        for format in formats.iter() {
                            // Check if stopped before starting capture
                            if cam_stopped.load(Ordering::Acquire) {
                                info!(
                                    "Camera {} capture stopped before starting format",
                                    camera.unique_id
                                );
                                break;
                            }

                            if cam_tracker.format_revision(&camera.unique_id) != format_revision {
                                info!(
                                    "Camera {} format command changed before capture, restarting selection",
                                    camera.unique_id,
                                );
                                break;
                            }

                            info!(
                                "Trying to capture from camera {} with format: {} ({}x{}, {:.2} FPS)",
                                camera.unique_id,
                                converters::fourcc_to_string(&converters::fourcc_from_u32(
                                    format.fourcc
                                )),
                                format.width,
                                format.height,
                                format.frames_per_second,
                            );

                            cam_tracker.reset_encoder(&camera.unique_id);
                            cam_tracker.clear_active_format(&camera.unique_id);
                            if !cam_driver.defers_recording_start() {
                                cam_tracker
                                    .announce_recording_start(
                                        &queue_id,
                                        &camera,
                                        format_revision,
                                        format.clone(),
                                    )
                                    .await;
                            }

                            let result = cam_driver
                                .run_capture(
                                    cam_tracker.clone(),
                                    &camera,
                                    format,
                                    format_revision,
                                    &queue_id,
                                )
                                .await;

                            let announced_format =
                                cam_tracker.take_active_format(&camera.unique_id, format_revision);

                            if cam_tracker.format_revision(&camera.unique_id) != format_revision {
                                info!(
                                    "Camera {} format command changed during capture, restarting selection",
                                    camera.unique_id,
                                );
                                if let Some(ended_format) = announced_format {
                                    cam_tracker
                                        .send_rx(Self::rx_event(
                                            &cam_tracker,
                                            RxEnvelopeType::EtDeviceRecordingEnd,
                                            Some(camera.clone()),
                                            queue_id.to_string(),
                                            vec![ended_format],
                                            String::new(),
                                            None,
                                        ))
                                        .await;
                                }
                                break;
                            }

                            if let Some(error_message) = result.error_message {
                                error!(
                                    "Error capturing from camera {} with format {}: {}",
                                    camera.unique_id,
                                    converters::fourcc_to_string(&converters::fourcc_from_u32(
                                        format.fourcc
                                    )),
                                    error_message,
                                );
                                last_error = Some(error_message.clone());

                                if let Some(ended_format) = announced_format {
                                    Self::send_session_ended(
                                        &queue_id,
                                        &cam_tracker,
                                        &camera,
                                        &ended_format,
                                        error_message.clone(),
                                    )
                                    .await;
                                    cam_tracker
                                        .send_rx(Self::rx_event(
                                            &cam_tracker,
                                            RxEnvelopeType::EtDeviceRecordingEnd,
                                            Some(camera.clone()),
                                            queue_id.to_string(),
                                            vec![ended_format],
                                            error_message,
                                            None,
                                        ))
                                        .await;
                                }
                            } else if let Some(ended_format) = announced_format {
                                Self::send_session_ended(
                                    &queue_id,
                                    &cam_tracker,
                                    &camera,
                                    &ended_format,
                                    "".to_string(),
                                )
                                .await;
                                cam_tracker
                                    .send_rx(Self::rx_event(
                                        &cam_tracker,
                                        RxEnvelopeType::EtDeviceRecordingEnd,
                                        Some(camera.clone()),
                                        queue_id.to_string(),
                                        vec![ended_format],
                                        String::new(),
                                        None,
                                    ))
                                    .await;
                            }

                            if result.has_frames || cam_driver.needs_rediscovery(&camera) {
                                break;
                            }
                        }

                        if !cam_stopped.load(Ordering::Acquire)
                            && !cam_driver.needs_rediscovery(&camera)
                            && cam_tracker.format_revision(&camera.unique_id) != format_revision
                        {
                            if queue_started {
                                Self::send_device_disconnected(&queue_id, &cam_tracker, &camera)
                                    .await;
                                cam_tracker.handle_queue_end(&queue_id).await;
                                queue_started = false;
                            }
                            continue;
                        }

                        if !cam_driver.needs_rediscovery(&camera)
                            && let Some(pending) =
                                cam_tracker.take_pending_command(&camera.unique_id, format_revision)
                        {
                            let reason = last_error.unwrap_or_else(|| {
                                if cam_stopped.load(Ordering::Acquire) {
                                    "driver stopped".to_string()
                                } else {
                                    "capture ended without producing any frames".to_string()
                                }
                            });
                            cam_tracker
                                .send_rx(Self::rx_event(
                                    &cam_tracker,
                                    RxEnvelopeType::EtCommandFailed,
                                    Some(camera.clone()),
                                    queue_id.to_string(),
                                    Vec::new(),
                                    reason,
                                    Some(pending.envelope),
                                ))
                                .await;
                        }

                        break;
                    }

                    info!("Capture session for {} ended.", camera.unique_id);

                    if queue_started {
                        Self::send_device_disconnected(&queue_id, &cam_tracker, &camera).await;
                        cam_tracker.handle_queue_end(&queue_id).await;
                    }
                    if announced_connected {
                        cam_tracker
                            .send_rx(Self::rx_event(
                                &cam_tracker,
                                RxEnvelopeType::EtDeviceDisconnected,
                                Some(camera.clone()),
                                queue_id.to_string(),
                                cam_tracker.camera_formats(&camera.unique_id),
                                String::new(),
                                None,
                            ))
                            .await;
                    }
                    cam_driver.finish_camera(&camera, &cam_tracker);
                    cam_tracker.mark_camera_gone(&camera.unique_id);
                    cam_known.write().await.remove(&camera.unique_id);
                });
            }
            tokio::time::sleep(tokio::time::Duration::from_secs(1)).await; // Poll every 1 second
        }
    }

    pub async fn stop(&self) {
        self.stopped.store(true, Ordering::Release);
        if tokio::time::timeout(CAMERA_STOP_TIMEOUT, self.driver.stop())
            .await
            .is_err()
        {
            warn!(
                "Camera driver did not stop within {:?}",
                CAMERA_STOP_TIMEOUT
            );
        }

        let mut cameras = std::mem::take(&mut *self.cameras.lock());
        let drained = tokio::time::timeout(CAMERA_STOP_TIMEOUT, async {
            while cameras.join_next().await.is_some() {}
        })
        .await;
        if drained.is_err() {
            warn!(
                "Camera tasks did not finish within {:?}",
                CAMERA_STOP_TIMEOUT
            );
        }
        let hub = self.owned_hub.lock().take();
        if let Some(hub) = hub {
            hub.stop().await;
        }
    }
}

fn default_queue_id(unique_id: &str) -> String {
    let hash = format!("{:x}", md5::compute(unique_id.as_bytes()));
    format!("usbvideo/{}", hash)
}

/// Called from the commands subscriber callback; must not block.
fn send_tx(
    normfs: &Arc<NormFS>,
    tx_queue_id: &normfs::QueueId,
    envelope: &TxEnvelope,
) -> Result<(), normfs::Error> {
    let mut buf = BytesMut::new();
    envelope.encode(&mut buf).unwrap();
    try_enqueue_with(normfs, tx_queue_id, buf.freeze(), Backpressure::Keep)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use normfs::{ReadPosition, UintN};
    use std::sync::atomic::{AtomicU8, AtomicU64, AtomicUsize};
    use std::time::Duration;

    #[derive(Default)]
    struct QueueRegistry(Mutex<Vec<(String, bool)>>);

    impl StationEngine for QueueRegistry {
        fn register_queue(
            &self,
            id: &normfs::QueueId,
            _: drivers::QueueDataType,
            _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
        ) {
            self.0.lock().push((id.to_string(), true));
        }
        fn unregister_queue(&self, id: &normfs::QueueId) {
            self.0.lock().push((id.to_string(), false));
        }
    }

    struct FallbackDriver {
        fail_formats: bool,
        phase: AtomicU8,
        stopped: Arc<AtomicBool>,
    }

    impl USBCameraDriver for FallbackDriver {
        async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
            vec![usbvideo::Camera {
                unique_id: if self.phase.load(Ordering::Acquire) < 2 {
                    "4660:43981:1:2"
                } else {
                    "/dev/video0"
                }
                .into(),
                ..Default::default()
            }]
        }
        async fn get_camera_formats(&self, _: &usbvideo::Camera) -> Vec<usbvideo::CameraFormat> {
            if self.fail_formats && self.phase.load(Ordering::Acquire) == 0 {
                self.phase.store(1, Ordering::Release);
                return Vec::new();
            }
            [640, 320]
                .into_iter()
                .map(|width| usbvideo::CameraFormat {
                    fourcc: u32::from_be_bytes(*b"MJPG"),
                    width,
                    height: 480,
                    frames_per_second: 30.0,
                    ..Default::default()
                })
                .collect()
        }
        async fn run_capture<T: StationEngine + Send + Sync>(
            &self,
            _: Arc<StateTracker<T>>,
            camera: &usbvideo::Camera,
            _: &usbvideo::CameraFormat,
            _: u64,
            _: &normfs::QueueId,
        ) -> CaptureResult {
            if camera.unique_id.starts_with("/dev/") {
                self.stopped.store(true, Ordering::Release);
                CaptureResult {
                    has_frames: true,
                    error_message: None,
                }
            } else {
                assert_eq!(
                    self.phase.swap(1, Ordering::AcqRel),
                    0,
                    "pending fallback must stop trying libuvc formats"
                );
                CaptureResult {
                    has_frames: false,
                    error_message: Some("direct open failed".into()),
                }
            }
        }
        fn needs_rediscovery(&self, _: &usbvideo::Camera) -> bool {
            self.phase.load(Ordering::Acquire) == 1
        }
        fn finish_camera<T: StationEngine>(&self, _: &usbvideo::Camera, _: &StateTracker<T>) {
            self.phase.store(2, Ordering::Release);
        }
        async fn stop(&self) {}
    }

    #[tokio::test]
    async fn fallback_closes_old_queue_before_registering_new_identity() {
        check_fallback_handoff(false).await;
    }

    #[tokio::test]
    async fn fallback_before_formats_publishes_only_the_replacement_queue() {
        check_fallback_handoff(true).await;
    }

    async fn check_fallback_handoff(fail_formats: bool) {
        // Concurrent cases can read the same clock tick, especially on macOS.
        static NEXT_DIR_ID: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-queue-fallback-{}-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns(),
            NEXT_DIR_ID.fetch_add(1, Ordering::Relaxed)
        ));
        let normfs = Arc::new(
            NormFS::new(
                dir.clone(),
                normfs::NormFsSettings {
                    queue_settings: normfs::QueueSettings::default()
                        .with_default_persist(normfs::Persist::MEMORY),
                    ..Default::default()
                },
            )
            .await
            .unwrap(),
        );
        let registry = Arc::new(QueueRegistry::default());
        let tracker = Arc::new(StateTracker::new(
            normfs.clone(),
            registry.clone(),
            Default::default(),
        ));
        let stopped = Arc::new(AtomicBool::new(false));
        let driver = Arc::new(FallbackDriver {
            fail_formats,
            phase: AtomicU8::new(0),
            stopped: stopped.clone(),
        });
        let tasks = Arc::new(Mutex::new(JoinSet::new()));
        tokio::time::timeout(
            std::time::Duration::from_secs(5),
            USBVideoManager::watch_cameras(stopped, driver, tracker, tasks.clone()),
        )
        .await
        .unwrap();
        let mut tasks = std::mem::take(&mut *tasks.lock());
        while let Some(result) = tasks.join_next().await {
            result.unwrap();
        }
        let old = normfs
            .resolve(&USBVideoManager::<FallbackDriver>::generate_queue_id(
                "4660:43981:1:2",
            ))
            .to_string();
        let new = normfs
            .resolve(&USBVideoManager::<FallbackDriver>::generate_queue_id(
                "/dev/video0",
            ))
            .to_string();
        assert_ne!(old, new);
        let mut expected = Vec::new();
        if !fail_formats {
            expected.extend([(old.clone(), true), (old, false)]);
        }
        expected.extend([(new.clone(), true), (new, false)]);
        assert_eq!(*registry.0.lock(), expected);
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn mjpg_format(width: u32, height: u32, frame_index: u32) -> usbvideo::CameraFormat {
        usbvideo::CameraFormat {
            fourcc: u32::from_be_bytes(*b"MJPG"),
            index: 0,
            frame_index,
            width,
            height,
            frames_per_second: 30.0,
            ..Default::default()
        }
    }

    #[derive(Clone)]
    struct FakeDriver {
        inner: Arc<FakeDriverState>,
    }

    struct FakeDriverState {
        cameras: Mutex<Vec<String>>,
        formats: Vec<usbvideo::CameraFormat>,
        stop_generation: AtomicU64,
        stop_calls: AtomicUsize,
        formats_polled_tx: tokio::sync::mpsc::UnboundedSender<String>,
        sessions_tx: tokio::sync::mpsc::UnboundedSender<(String, usbvideo::CameraFormat)>,
        capture_ends: Mutex<Vec<String>>,
    }

    impl FakeDriver {
        fn new(
            cameras: &[&str],
        ) -> (
            Self,
            tokio::sync::mpsc::UnboundedReceiver<String>,
            tokio::sync::mpsc::UnboundedReceiver<(String, usbvideo::CameraFormat)>,
        ) {
            let (formats_polled_tx, formats_polled_rx) = tokio::sync::mpsc::unbounded_channel();
            let (sessions_tx, sessions_rx) = tokio::sync::mpsc::unbounded_channel();
            let driver = Self {
                inner: Arc::new(FakeDriverState {
                    cameras: Mutex::new(cameras.iter().map(|&id| id.to_owned()).collect()),
                    formats: vec![mjpg_format(640, 480, 0), mjpg_format(1280, 720, 1)],
                    stop_generation: AtomicU64::new(0),
                    stop_calls: AtomicUsize::new(0),
                    formats_polled_tx,
                    sessions_tx,
                    capture_ends: Mutex::new(Vec::new()),
                }),
            };
            (driver, formats_polled_rx, sessions_rx)
        }

        fn set_cameras(&self, cameras: &[&str]) {
            *self.inner.cameras.lock() = cameras.iter().map(|&id| id.to_owned()).collect();
        }
    }

    impl USBCameraDriver for FakeDriver {
        async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
            self.inner
                .cameras
                .lock()
                .iter()
                .map(|id| usbvideo::Camera {
                    unique_id: id.clone(),
                    ..Default::default()
                })
                .collect()
        }

        async fn get_camera_formats(
            &self,
            camera: &usbvideo::Camera,
        ) -> Vec<usbvideo::CameraFormat> {
            let _ = self.inner.formats_polled_tx.send(camera.unique_id.clone());
            self.inner.formats.clone()
        }

        async fn run_capture<T: StationEngine + Send + Sync>(
            &self,
            tracker: Arc<StateTracker<T>>,
            camera: &usbvideo::Camera,
            format: &usbvideo::CameraFormat,
            format_revision: u64,
            queue_id: &normfs::QueueId,
        ) -> CaptureResult {
            let generation = self.inner.stop_generation.load(Ordering::Acquire);
            if tracker.format_revision(&camera.unique_id) != format_revision {
                return CaptureResult {
                    has_frames: false,
                    error_message: None,
                };
            }
            tracker.enqueue_frame(
                queue_id,
                converters::FourCCFormat::Rgb,
                camera,
                FrameStamp {
                    monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                    local_stamp_ns: normfs_time::local_stamp_ns(),
                    app_start_id: normfs_time::app_start_id(),
                    index: 0,
                },
                format_revision,
                16,
                16,
                Bytes::from_static(&[128u8; 16 * 16 * 3]),
            );
            let _ = self
                .inner
                .sessions_tx
                .send((camera.unique_id.clone(), format.clone()));
            while self.inner.stop_generation.load(Ordering::Acquire) == generation
                && tracker.format_revision(&camera.unique_id) == format_revision
            {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            self.inner
                .capture_ends
                .lock()
                .push(camera.unique_id.clone());
            CaptureResult {
                has_frames: true,
                error_message: None,
            }
        }

        async fn stop(&self) {
            self.inner.stop_calls.fetch_add(1, Ordering::AcqRel);
            self.inner.stop_generation.fetch_add(1, Ordering::AcqRel);
        }
    }

    async fn test_manager(
        tag: &str,
        driver: FakeDriver,
    ) -> (
        PathBuf,
        Arc<NormFS>,
        Arc<QueueRegistry>,
        USBVideoManager<FakeDriver>,
    ) {
        static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-{tag}-{}-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
        ));
        let normfs = Arc::new(
            NormFS::new(dir.clone(), normfs::NormFsSettings::default())
                .await
                .unwrap(),
        );
        let commands_queue = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        normfs
            .ensure_queue_exists_for_write(&commands_queue)
            .await
            .unwrap();
        let registry = Arc::new(QueueRegistry::default());
        let manager = USBVideoManager::new(
            driver,
            normfs.clone(),
            registry.clone(),
            dir.clone(),
            crate::USBVideoConfig {
                resize_target: 0,
                ..Default::default()
            },
        )
        .await;
        (dir, normfs, registry, manager)
    }

    async fn send_format_command(
        normfs: &Arc<NormFS>,
        target_camera_unique_id: &str,
        mode: SetFormatMode,
        format: Option<usbvideo::CameraFormat>,
    ) {
        send_format_command_with_id(
            normfs,
            Bytes::from_static(b"cmd"),
            target_camera_unique_id,
            mode,
            format,
        )
        .await;
    }

    async fn send_format_command_with_id(
        normfs: &Arc<NormFS>,
        command_id: Bytes,
        target_camera_unique_id: &str,
        mode: SetFormatMode,
        format: Option<usbvideo::CameraFormat>,
    ) {
        let cmd = Command {
            target_camera_unique_id: target_camera_unique_id.into(),
            set_format: Some(usbvideo::SetFormatCommand {
                mode: mode as i32,
                format,
                frame_skip: 0,
                resize_target: 0,
            }),
        };
        let pack = commands::StationCommandsPack {
            commands: vec![commands::DriverCommand {
                command_id,
                r#type: drivers::StationCommandType::StcUsbVideoCommand as i32,
                body: Bytes::from(cmd.encode_to_vec()),
            }],
            ..Default::default()
        };
        let commands_queue = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        station_iface::enqueue_with(
            normfs,
            &commands_queue,
            Bytes::from(pack.encode_to_vec()),
            Backpressure::Keep,
        )
        .await
        .unwrap();
    }

    async fn wait_for_rx_command(normfs: &NormFS, command_id: &[u8]) -> RxEnvelope {
        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        loop {
            let entries = read_envelopes(normfs, &rx_queue).await;
            if let Some(found) = entries.into_iter().find(|e| {
                e.command
                    .as_ref()
                    .is_some_and(|c| c.command_id.as_ref() == command_id)
            }) {
                return found;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "timed out waiting for command_id {:?} on usbvideo/rx",
                command_id
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    async fn read_envelopes(normfs: &NormFS, queue: &normfs::QueueId) -> Vec<RxEnvelope> {
        let Ok(last) = normfs.get_last_id(queue) else {
            return Vec::new();
        };
        let last = last.to_u64().unwrap();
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
        while let Some(entry) = rx.recv().await {
            out.push(RxEnvelope::decode(entry.data).unwrap());
        }
        out
    }

    #[tokio::test]
    async fn unmatched_manual_format_waits_for_next_command_and_captures_again() {
        let (driver, mut formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a"]);
        let (dir, normfs, _registry, manager) = test_manager("unmatched-manual", driver).await;

        let initial = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(initial, ("cam-a".into(), mjpg_format(640, 480, 0)));

        while formats_polled_rx.try_recv().is_ok() {}
        send_format_command(
            &normfs,
            "cam-a",
            SetFormatMode::Manual,
            Some(mjpg_format(1920, 1080, 9)),
        )
        .await;

        // Wait until the respawned task has read formats under the unmatched
        // manual command and entered wait_for_format_command.
        let polled = tokio::time::timeout(Duration::from_secs(5), formats_polled_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(polled, "cam-a");
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(sessions_rx.try_recv().is_err());

        send_format_command(&normfs, "cam-a", SetFormatMode::Auto, None).await;
        let recovered = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(recovered, ("cam-a".into(), mjpg_format(640, 480, 0)));

        let queue = normfs.resolve(&USBVideoManager::<FakeDriver>::generate_queue_id("cam-a"));
        let types: Vec<RxEnvelopeType> = read_envelopes(&normfs, &queue)
            .await
            .iter()
            .map(RxEnvelope::r#type)
            .collect();
        assert!(types.contains(&RxEnvelopeType::EtDeviceDisconnected));
        assert_eq!(types.last(), Some(&RxEnvelopeType::EtFrames));

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn none_then_manual_format_captures_requested_format() {
        let (driver, mut formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a"]);
        let (dir, normfs, _registry, manager) = test_manager("none-then-manual", driver).await;

        let initial = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(initial, ("cam-a".into(), mjpg_format(640, 480, 0)));

        while formats_polled_rx.try_recv().is_ok() {}
        send_format_command(&normfs, "cam-a", SetFormatMode::None, None).await;

        let polled = tokio::time::timeout(Duration::from_secs(5), formats_polled_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(polled, "cam-a");
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(sessions_rx.try_recv().is_err());

        let wanted = mjpg_format(1280, 720, 1);
        send_format_command(
            &normfs,
            "cam-a",
            SetFormatMode::Manual,
            Some(wanted.clone()),
        )
        .await;
        let resumed = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(resumed, ("cam-a".into(), wanted));

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn format_command_for_one_camera_leaves_another_camera_untouched() {
        let (driver, mut formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a", "cam-b"]);
        let (dir, normfs, registry, manager) = test_manager("two-cameras", driver.clone()).await;

        let first = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        let second = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        let mut initial = vec![first, second];
        initial.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            initial,
            vec![
                ("cam-a".into(), mjpg_format(640, 480, 0)),
                ("cam-b".into(), mjpg_format(640, 480, 0)),
            ]
        );

        let hd = mjpg_format(1280, 720, 1);
        send_format_command(&normfs, "cam-a", SetFormatMode::Manual, Some(hd.clone())).await;
        let switched = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(switched, ("cam-a".into(), hd));

        while formats_polled_rx.try_recv().is_ok() {}
        send_format_command(&normfs, "cam-a", SetFormatMode::None, None).await;
        loop {
            let cam = tokio::time::timeout(Duration::from_secs(5), formats_polled_rx.recv())
                .await
                .unwrap()
                .unwrap();
            if cam == "cam-a" {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(sessions_rx.try_recv().is_err());

        send_format_command(&normfs, "cam-a", SetFormatMode::Auto, None).await;
        let auto_again = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(auto_again, ("cam-a".into(), mjpg_format(640, 480, 0)));

        // None of cam-a's format commands stopped the driver or cam-b's capture.
        assert_eq!(driver.inner.stop_calls.load(Ordering::Acquire), 0);
        assert!(
            driver
                .inner
                .capture_ends
                .lock()
                .iter()
                .all(|id| id == "cam-a")
        );

        let queue_b = normfs.resolve(&USBVideoManager::<FakeDriver>::generate_queue_id("cam-b"));
        let queue_b_types: Vec<RxEnvelopeType> = read_envelopes(&normfs, &queue_b)
            .await
            .iter()
            .map(RxEnvelope::r#type)
            .collect();
        assert_eq!(
            queue_b_types,
            vec![
                RxEnvelopeType::EtDeviceConnected,
                RxEnvelopeType::EtDeviceRecordingStart,
                RxEnvelopeType::EtFrames,
            ]
        );
        let queue_b_events: Vec<bool> = registry
            .0
            .lock()
            .iter()
            .filter(|(id, _)| *id == queue_b.to_string())
            .map(|(_, registered)| *registered)
            .collect();
        assert_eq!(queue_b_events, vec![true]);

        // Shutdown still stops the driver and closes both camera queues.
        manager.stop().await;
        assert_eq!(driver.inner.stop_calls.load(Ordering::Acquire), 1);
        let queue_b_events_after_stop: Vec<bool> = registry
            .0
            .lock()
            .iter()
            .filter(|(id, _)| *id == queue_b.to_string())
            .map(|(_, registered)| *registered)
            .collect();
        assert_eq!(queue_b_events_after_stop, vec![true, false]);

        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn usbvideo_rx_reports_command_outcomes_and_camera_lifecycle() {
        let (driver, _formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a"]);
        let (dir, normfs, _registry, manager) = test_manager("rx-events", driver).await;

        let initial = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(initial, ("cam-a".into(), mjpg_format(640, 480, 0)));

        let expected_queue = normfs
            .resolve(&USBVideoManager::<FakeDriver>::generate_queue_id("cam-a"))
            .to_string();

        // Unknown camera is rejected immediately on usbvideo/rx.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"cmd-missing"),
            "no-such-cam",
            SetFormatMode::Auto,
            None,
        )
        .await;
        let rejected_missing = wait_for_rx_command(&normfs, b"cmd-missing").await;
        assert_eq!(rejected_missing.r#type(), RxEnvelopeType::EtCommandRejected);
        assert!(rejected_missing.error.contains("not connected"));

        // Valid manual format succeeds on usbvideo/rx once frames start.
        let hd = mjpg_format(1280, 720, 1);
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"cmd-hd"),
            "cam-a",
            SetFormatMode::Manual,
            Some(hd.clone()),
        )
        .await;
        let ok_hd = wait_for_rx_command(&normfs, b"cmd-hd").await;
        assert_eq!(ok_hd.r#type(), RxEnvelopeType::EtCommandSuccess);
        assert_eq!(ok_hd.formats, vec![hd]);
        assert_eq!(ok_hd.queue_id, expected_queue);

        // Disabling publishes ET_DEVICE_DISABLED and ET_COMMAND_SUCCESS.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"cmd-none"),
            "cam-a",
            SetFormatMode::None,
            None,
        )
        .await;
        let ok_none = wait_for_rx_command(&normfs, b"cmd-none").await;
        assert_eq!(ok_none.r#type(), RxEnvelopeType::EtCommandSuccess);
        assert!(ok_none.formats.is_empty());
        assert_eq!(ok_none.queue_id, expected_queue);

        // Unmatched manual format is rejected with offered formats, then auto recovers.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"cmd-bad"),
            "cam-a",
            SetFormatMode::Manual,
            Some(mjpg_format(1920, 1080, 9)),
        )
        .await;
        let rejected_bad = wait_for_rx_command(&normfs, b"cmd-bad").await;
        assert_eq!(rejected_bad.r#type(), RxEnvelopeType::EtCommandRejected);
        assert_eq!(rejected_bad.formats.len(), 2);

        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"cmd-auto"),
            "cam-a",
            SetFormatMode::Auto,
            None,
        )
        .await;
        let ok_auto = wait_for_rx_command(&normfs, b"cmd-auto").await;
        assert_eq!(ok_auto.r#type(), RxEnvelopeType::EtCommandSuccess);
        assert_eq!(ok_auto.formats, vec![mjpg_format(640, 480, 0)]);

        // Switching formats must not have emitted ET_DEVICE_DISCONNECTED on usbvideo/rx.
        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let before_stop = read_envelopes(&normfs, &rx_queue).await;
        assert!(
            before_stop
                .iter()
                .any(|e| e.r#type() == RxEnvelopeType::EtDeviceConnected
                    && e.queue_id == expected_queue
                    && e.formats.len() == 2)
        );
        assert!(
            before_stop
                .iter()
                .any(|e| e.r#type() == RxEnvelopeType::EtDeviceDisabled
                    && e.queue_id == expected_queue
                    && e.formats.len() == 2)
        );
        assert!(
            before_stop
                .iter()
                .all(|e| e.r#type() != RxEnvelopeType::EtDeviceDisconnected)
        );

        // Shutdown emits ET_DEVICE_DISCONNECTED on usbvideo/rx.
        manager.stop().await;
        let after_stop = read_envelopes(&normfs, &rx_queue).await;
        assert_eq!(
            after_stop.last().map(RxEnvelope::r#type),
            Some(RxEnvelopeType::EtDeviceDisconnected)
        );

        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    async fn wait_for_rx_count<F>(normfs: &NormFS, predicate: F, want: usize) -> Vec<RxEnvelope>
    where
        F: Fn(&RxEnvelope) -> bool,
    {
        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        loop {
            let entries = read_envelopes(normfs, &rx_queue).await;
            if entries.iter().filter(|e| predicate(e)).count() >= want {
                return entries;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "timed out waiting for {want} matching usbvideo/rx events"
            );
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    #[tokio::test]
    async fn unplugging_disabled_or_unmatched_camera_emits_disconnect_and_allows_replug() {
        let (driver, _formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a"]);
        let (dir, normfs, _registry, manager) =
            test_manager("unplug-waiting", driver.clone()).await;

        let initial = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(initial.0, "cam-a");

        // 1. Disable cam-a, then unplug it: must emit ET_DEVICE_DISCONNECTED and reject commands.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"disable-1"),
            "cam-a",
            SetFormatMode::None,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"disable-1").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );

        driver.set_cameras(&[]);
        wait_for_rx_count(
            &normfs,
            |e| {
                e.r#type() == RxEnvelopeType::EtDeviceDisconnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            },
            1,
        )
        .await;

        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"while-unplugged"),
            "cam-a",
            SetFormatMode::Auto,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"while-unplugged")
                .await
                .r#type(),
            RxEnvelopeType::EtCommandRejected
        );

        // Replugging cam-a starts a fresh worker (emits a 2nd ET_DEVICE_CONNECTED).
        driver.set_cameras(&["cam-a"]);
        wait_for_rx_count(
            &normfs,
            |e| {
                e.r#type() == RxEnvelopeType::EtDeviceConnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            },
            2,
        )
        .await;

        // 2. Same for a camera waiting after an unmatched manual format.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"unmatched-1"),
            "cam-a",
            SetFormatMode::Manual,
            Some(mjpg_format(1920, 1080, 9)),
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"unmatched-1").await.r#type(),
            RxEnvelopeType::EtCommandRejected
        );

        driver.set_cameras(&[]);
        wait_for_rx_count(
            &normfs,
            |e| {
                e.r#type() == RxEnvelopeType::EtDeviceDisconnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            },
            2,
        )
        .await;

        // Replug and re-enable with Auto -> captures again.
        driver.set_cameras(&["cam-a"]);
        wait_for_rx_count(
            &normfs,
            |e| {
                e.r#type() == RxEnvelopeType::EtDeviceConnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            },
            3,
        )
        .await;
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"recover-auto"),
            "cam-a",
            SetFormatMode::Auto,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"recover-auto").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn disabled_camera_is_refreshed_on_usbvideo_rx_past_tail_window() {
        let (driver, _formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a", "cam-b"]);
        let (dir, normfs, _registry, manager) = test_manager("rx-refresh", driver).await;

        let _ = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();

        // Disable cam-a.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"disable-a"),
            "cam-a",
            SetFormatMode::None,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"disable-a").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );

        // Generate 300 unrelated events on usbvideo/rx (past cockpit's 256-entry tail).
        for i in 0..300u32 {
            let id = format!("noise-{i}");
            send_format_command_with_id(
                &normfs,
                Bytes::from(id.into_bytes()),
                "unknown-cam",
                SetFormatMode::Auto,
                None,
            )
            .await;
        }
        assert_eq!(
            wait_for_rx_command(&normfs, b"noise-299").await.r#type(),
            RxEnvelopeType::EtCommandRejected
        );

        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let all = read_envelopes(&normfs, &rx_queue).await;
        assert!(all.len() > 300);
        let tail = &all[all.len() - 256..];
        let expected_queue_a = normfs
            .resolve(&USBVideoManager::<FakeDriver>::generate_queue_id("cam-a"))
            .to_string();
        assert!(
            tail.iter().any(|e| {
                e.r#type() == RxEnvelopeType::EtDeviceDisabled
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
                    && e.queue_id == expected_queue_a
                    && e.formats.len() == 2
            }),
            "disabled cam-a must remain present in the newest 256 entries of usbvideo/rx"
        );

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn unmatched_camera_is_refreshed_despite_repeated_rejections_within_interval() {
        let (driver, _formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a"]);
        let (dir, normfs, _registry, manager) = test_manager("unmatched-refresh", driver).await;

        let initial = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(initial.0, "cam-a");

        // Send 7 rounds of (1 unmatched command for cam-a + 40 unrelated rejections) = ~287 events,
        // keeping every rejection for cam-a well inside RX_STATE_REFRESH_INTERVAL (64).
        for round in 0..7u32 {
            let bad_id = format!("bad-{round}");
            send_format_command_with_id(
                &normfs,
                Bytes::from(bad_id.clone().into_bytes()),
                "cam-a",
                SetFormatMode::Manual,
                Some(mjpg_format(1920, 1080, 9)),
            )
            .await;
            assert_eq!(
                wait_for_rx_command(&normfs, bad_id.as_bytes())
                    .await
                    .r#type(),
                RxEnvelopeType::EtCommandRejected
            );
            for j in 0..40u32 {
                let noise_id = format!("noise-{round}-{j}");
                send_format_command_with_id(
                    &normfs,
                    Bytes::from(noise_id.into_bytes()),
                    "unknown-cam",
                    SetFormatMode::Auto,
                    None,
                )
                .await;
            }
            let last_noise = format!("noise-{round}-39");
            assert_eq!(
                wait_for_rx_command(&normfs, last_noise.as_bytes())
                    .await
                    .r#type(),
                RxEnvelopeType::EtCommandRejected
            );
        }

        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let all = read_envelopes(&normfs, &rx_queue).await;
        assert!(all.len() > 280);
        let tail = &all[all.len() - 256..];
        let expected_queue = normfs
            .resolve(&USBVideoManager::<FakeDriver>::generate_queue_id("cam-a"))
            .to_string();
        assert!(
            tail.iter().any(|e| {
                e.r#type() == RxEnvelopeType::EtDeviceConnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
                    && e.queue_id == expected_queue
                    && e.formats.len() == 2
            }),
            "unmatched cam-a must still have a presence refresh inside the newest 256 usbvideo/rx entries"
        );

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn disconnect_is_never_followed_by_stale_refresh_on_usbvideo_rx() {
        let (driver, _formats_polled_rx, mut sessions_rx) = FakeDriver::new(&["cam-a", "cam-b"]);
        let (dir, normfs, _registry, manager) =
            test_manager("disconnect-refresh-order", driver.clone()).await;

        let _ = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(5), sessions_rx.recv())
            .await
            .unwrap()
            .unwrap();

        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"disable-a"),
            "cam-a",
            SetFormatMode::None,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"disable-a").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );

        // Unplug cam-a while continuously firing events that trigger refreshes.
        driver.set_cameras(&["cam-b"]);
        for i in 0..200u32 {
            let id = format!("burst-{i}");
            send_format_command_with_id(
                &normfs,
                Bytes::from(id.into_bytes()),
                "unknown-cam",
                SetFormatMode::Auto,
                None,
            )
            .await;
            if i == 63 {
                tokio::time::sleep(Duration::from_millis(1200)).await;
            }
        }
        wait_for_rx_count(
            &normfs,
            |e| {
                e.r#type() == RxEnvelopeType::EtDeviceDisconnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            },
            1,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"burst-199").await.r#type(),
            RxEnvelopeType::EtCommandRejected
        );

        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let all = read_envelopes(&normfs, &rx_queue).await;
        let disc_idx = all
            .iter()
            .position(|e| {
                e.r#type() == RxEnvelopeType::EtDeviceDisconnected
                    && e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a")
            })
            .expect("cam-a must have disconnected");
        let resurrected = all[disc_idx + 1..]
            .iter()
            .any(|e| e.camera.as_ref().is_some_and(|c| c.unique_id == "cam-a"));
        assert!(
            !resurrected,
            "no stale refresh may appear for cam-a after ET_DEVICE_DISCONNECTED"
        );

        manager.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    struct CustomQueueDriver {
        inner: FakeDriver,
        queue_id: &'static str,
    }

    impl USBCameraDriver for CustomQueueDriver {
        async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
            self.inner.get_available_cameras().await
        }

        async fn get_camera_formats(
            &self,
            camera: &usbvideo::Camera,
        ) -> Vec<usbvideo::CameraFormat> {
            self.inner.get_camera_formats(camera).await
        }

        async fn run_capture<T: StationEngine + Send + Sync>(
            &self,
            tracker: Arc<StateTracker<T>>,
            camera: &usbvideo::Camera,
            format: &usbvideo::CameraFormat,
            format_revision: u64,
            queue_id: &normfs::QueueId,
        ) -> CaptureResult {
            self.inner
                .run_capture(tracker, camera, format, format_revision, queue_id)
                .await
        }

        async fn stop(&self) {
            self.inner.stop().await;
        }

        fn queue_id(&self, _camera: &usbvideo::Camera) -> String {
            self.queue_id.to_string()
        }

        fn select_auto_formats(
            &self,
            _camera: &usbvideo::Camera,
            src_formats: &[usbvideo::CameraFormat],
            _configured: &[crate::CameraFormatPreference],
        ) -> converters::FormatSelection {
            // Prefer 1280x720 in auto mode to verify the custom hook runs and restores on AUTO.
            let mut ordered = src_formats.to_vec();
            ordered.sort_by_key(|f| std::cmp::Reverse(f.width * f.height));
            converters::FormatSelection {
                formats: ordered,
                requested_formats_unavailable: false,
            }
        }
    }

    #[tokio::test]
    async fn shared_hub_routes_commands_between_usb_and_custom_queue_driver() {
        static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-shared-hub-{}-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
        ));
        let normfs = Arc::new(
            NormFS::new(dir.clone(), normfs::NormFsSettings::default())
                .await
                .unwrap(),
        );
        let commands_queue = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        normfs
            .ensure_queue_exists_for_write(&commands_queue)
            .await
            .unwrap();
        let registry = Arc::new(QueueRegistry::default());
        let hub = VideoControlHub::new(normfs.clone(), registry.clone()).await;

        let (usb_driver, _usb_polled, mut usb_sessions) = FakeDriver::new(&["usb-cam"]);
        let (ov_inner, _ov_polled, mut ov_sessions) = FakeDriver::new(&["ov5647:cam0"]);
        let ov_driver = CustomQueueDriver {
            inner: ov_inner.clone(),
            queue_id: "video/ov5647",
        };

        let usb_manager = USBVideoManager::new_with_hub(
            usb_driver.clone(),
            normfs.clone(),
            registry.clone(),
            Some(dir.clone()),
            crate::USBVideoConfig::default(),
            hub.clone(),
        )
        .await;
        let ov_manager = USBVideoManager::new_with_hub(
            ov_driver,
            normfs.clone(),
            registry.clone(),
            None,
            crate::USBVideoConfig {
                resize_target: 0,
                ..Default::default()
            },
            hub.clone(),
        )
        .await;

        let (usb_id, usb_fmt) = tokio::time::timeout(Duration::from_secs(5), usb_sessions.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(usb_id, "usb-cam");
        assert_eq!(usb_fmt.width, 640);

        let (ov_id, ov_fmt) = tokio::time::timeout(Duration::from_secs(5), ov_sessions.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(ov_id, "ov5647:cam0");
        assert_eq!(ov_fmt.width, 1280);

        // Send manual format to ov5647:cam0; usb-cam must not be interrupted.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"ov-manual"),
            "ov5647:cam0",
            SetFormatMode::Manual,
            Some(mjpg_format(640, 480, 0)),
        )
        .await;
        let manual_rx = wait_for_rx_command(&normfs, b"ov-manual").await;
        assert_eq!(manual_rx.r#type(), RxEnvelopeType::EtCommandSuccess);
        assert_eq!(
            manual_rx.queue_id,
            normfs.resolve("video/ov5647").to_string()
        );
        let (_id, manual_fmt) = tokio::time::timeout(Duration::from_secs(5), ov_sessions.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(manual_fmt.width, 640);
        assert!(
            usb_driver.inner.capture_ends.lock().is_empty(),
            "command for ov5647 must not interrupt USB camera"
        );

        // Disable ov5647:cam0, then restore automatic mode (back to 1280x720).
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"ov-none"),
            "ov5647:cam0",
            SetFormatMode::None,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"ov-none").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );

        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"ov-auto"),
            "ov5647:cam0",
            SetFormatMode::Auto,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"ov-auto").await.r#type(),
            RxEnvelopeType::EtCommandSuccess
        );
        let (_id, auto_fmt) = tokio::time::timeout(Duration::from_secs(5), ov_sessions.recv())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(auto_fmt.width, 1280);

        // Unknown camera produces exactly one rejection across both attached drivers.
        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"unknown-id"),
            "no-such-camera",
            SetFormatMode::Auto,
            None,
        )
        .await;
        assert_eq!(
            wait_for_rx_command(&normfs, b"unknown-id").await.r#type(),
            RxEnvelopeType::EtCommandRejected
        );
        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let all_rx = read_envelopes(&normfs, &rx_queue).await;
        let unknown_replies = all_rx
            .iter()
            .filter(|e| {
                e.command
                    .as_ref()
                    .is_some_and(|c| c.command_id.as_ref() == b"unknown-id")
            })
            .count();
        assert_eq!(unknown_replies, 1);

        usb_manager.stop().await;
        ov_manager.stop().await;
        hub.stop().await;
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    struct NegotiatingDriver {
        inner: FakeDriver,
        negotiated: usbvideo::CameraFormat,
    }

    impl USBCameraDriver for NegotiatingDriver {
        async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
            self.inner.get_available_cameras().await
        }

        async fn get_camera_formats(
            &self,
            camera: &usbvideo::Camera,
        ) -> Vec<usbvideo::CameraFormat> {
            self.inner.get_camera_formats(camera).await
        }

        fn defers_recording_start(&self) -> bool {
            true
        }

        async fn run_capture<T: StationEngine + Send + Sync>(
            &self,
            tracker: Arc<StateTracker<T>>,
            camera: &usbvideo::Camera,
            format: &usbvideo::CameraFormat,
            format_revision: u64,
            queue_id: &normfs::QueueId,
        ) -> CaptureResult {
            tracker
                .announce_recording_start(
                    queue_id,
                    camera,
                    format_revision,
                    self.negotiated.clone(),
                )
                .await;
            self.inner
                .run_capture(tracker, camera, format, format_revision, queue_id)
                .await
        }

        async fn stop(&self) {
            self.inner.stop().await;
        }
    }

    #[tokio::test]
    async fn update_active_format_publishes_negotiated_format_on_rx_and_command_success() {
        static NEXT_ID: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-negotiated-{}-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns(),
            NEXT_ID.fetch_add(1, Ordering::Relaxed),
        ));
        let normfs = Arc::new(
            NormFS::new(dir.clone(), normfs::NormFsSettings::default())
                .await
                .unwrap(),
        );
        let commands_queue = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        normfs
            .ensure_queue_exists_for_write(&commands_queue)
            .await
            .unwrap();
        let registry = Arc::new(QueueRegistry::default());
        let (inner, _polled, mut sessions) = FakeDriver::new(&["cam-neg"]);
        let negotiated = usbvideo::CameraFormat {
            fourcc: u32::from_be_bytes(*b"I420"),
            index: 0,
            width: 800,
            height: 600,
            frames_per_second: 15.0,
            ..Default::default()
        };
        let manager = USBVideoManager::new(
            NegotiatingDriver {
                inner,
                negotiated: negotiated.clone(),
            },
            normfs.clone(),
            registry,
            dir.clone(),
            crate::USBVideoConfig::default(),
        )
        .await;

        let _ = tokio::time::timeout(Duration::from_secs(5), sessions.recv())
            .await
            .unwrap()
            .unwrap();

        send_format_command_with_id(
            &normfs,
            Bytes::from_static(b"auto-neg"),
            "cam-neg",
            SetFormatMode::Auto,
            None,
        )
        .await;
        let reply = wait_for_rx_command(&normfs, b"auto-neg").await;
        assert_eq!(reply.r#type(), RxEnvelopeType::EtCommandSuccess);
        assert_eq!(reply.formats.len(), 1);
        assert_eq!(reply.formats[0].width, 800);
        assert_eq!(reply.formats[0].height, 600);
        assert_eq!(reply.formats[0].frames_per_second, 15.0);

        manager.stop().await;

        let rx_queue = normfs.resolve(RX_QUEUE_ID);
        let all = read_envelopes(&normfs, &rx_queue).await;
        let starts: Vec<_> = all
            .iter()
            .filter(|e| e.r#type() == RxEnvelopeType::EtDeviceRecordingStart)
            .collect();
        let ends: Vec<_> = all
            .iter()
            .filter(|e| e.r#type() == RxEnvelopeType::EtDeviceRecordingEnd)
            .collect();
        // Initial session + post-AUTO session: each has exactly one start and one matching end,
        // all carrying the negotiated 800x600@15 format.
        assert_eq!(starts.len(), 2);
        assert_eq!(ends.len(), 2);
        for ev in starts.into_iter().chain(ends.into_iter()) {
            assert_eq!(ev.formats.len(), 1);
            assert_eq!(ev.formats[0].width, 800);
            assert_eq!(ev.formats[0].height, 600);
            assert_eq!(ev.formats[0].frames_per_second, 15.0);
        }

        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }
}
