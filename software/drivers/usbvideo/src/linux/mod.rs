use station_iface::StationEngine;
#[cfg(feature = "libuvc")]
use std::future::Future;
use std::sync::Arc;
#[cfg(feature = "libuvc")]
use std::sync::atomic::{AtomicUsize, Ordering};
#[cfg(feature = "libuvc")]
use std::time::Instant;
#[cfg(feature = "libuvc")]
use tokio::sync::{Notify, broadcast};
#[cfg(feature = "libuvc")]
use tokio::time::Duration;
#[cfg(feature = "libuvc")]
mod ffi;
#[cfg(any(feature = "libuvc", feature = "v4l2"))]
mod removability;
#[cfg(feature = "v4l2")]
mod v4l2;

#[cfg(feature = "libuvc")]
use crate::{converters::FourCCFormat, usbvideo_proto::frame::FrameStamp};
use crate::{
    pipeline::{CaptureResult, USBCameraDriver},
    state::StateTracker,
    usbvideo_proto::usbvideo,
};

#[cfg(any(feature = "libuvc", feature = "v4l2"))]
fn is_reserved_uvc_vendor(vendor_id: u16) -> bool {
    // Hikmicro cameras are handled by their dedicated driver.
    vendor_id == 0x2bdf
}

#[cfg(feature = "v4l2")]
type UsbDeviceKey = (u32, u32, u32, u32);

#[cfg(feature = "v4l2")]
fn usb_device_key(camera: &usbvideo::Camera) -> UsbDeviceKey {
    (
        camera.vendor_id,
        camera.product_id,
        camera.bus_number,
        camera.device_number,
    )
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum CaptureBackend {
    Libuvc,
    V4l2,
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
struct V4l2Fallback {
    camera: usbvideo::Camera,
    formats: Vec<usbvideo::CameraFormat>,
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
impl V4l2Fallback {
    fn transfer_control<K: StationEngine>(&self, tracker: &StateTracker<K>, old_id: &str) {
        tracker.transfer_format_control(old_id, &self.camera.unique_id, |manual| {
            self.formats
                .iter()
                .filter(|candidate| v4l2::same_mode(candidate, &manual))
                .min_by(|a, b| {
                    (a.frames_per_second - manual.frames_per_second)
                        .abs()
                        .total_cmp(&(b.frames_per_second - manual.frames_per_second).abs())
                })
                .cloned()
                .unwrap_or(manual)
        });
    }
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
#[derive(Default)]
struct CameraDiscovery {
    backends: std::collections::HashMap<UsbDeviceKey, CaptureBackend>,
    pending_fallbacks: std::collections::HashMap<UsbDeviceKey, V4l2Fallback>,
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
impl CameraDiscovery {
    fn merge(
        &mut self,
        nodes: Vec<v4l2::CameraNode>,
        direct_cameras: Vec<usbvideo::Camera>,
        direct_accessible: impl Fn(&usbvideo::Camera) -> bool,
    ) -> Vec<usbvideo::Camera> {
        // Keep the selected backend while the physical device is present.
        // libuvc can detach uvcvideo and remove its nodes during capture.
        self.backends.retain(|identity, _| {
            nodes
                .iter()
                .any(|node| usb_device_key(&node.camera) == *identity)
                || direct_cameras
                    .iter()
                    .any(|camera| usb_device_key(camera) == *identity)
        });
        self.pending_fallbacks
            .retain(|identity, _| self.backends.contains_key(identity));
        for camera in &direct_cameras {
            let identity = usb_device_key(camera);
            if let std::collections::hash_map::Entry::Vacant(entry) = self.backends.entry(identity)
            {
                if direct_accessible(camera) {
                    entry.insert(CaptureBackend::Libuvc);
                } else if nodes
                    .iter()
                    .any(|node| node.primary && usb_device_key(&node.camera) == identity)
                {
                    entry.insert(CaptureBackend::V4l2);
                }
                // Leave inaccessible primaries undecided so a later permission
                // change can make them available without a physical reconnect.
            }
        }
        let mut cameras = Vec::new();
        for node in nodes {
            // Secondary streams have no separate libuvc identity and must not
            // determine the backend used by the primary stream.
            if !node.primary {
                cameras.push(node.camera);
                continue;
            }
            let backend = self
                .backends
                .entry(usb_device_key(&node.camera))
                .or_insert(CaptureBackend::V4l2);
            if *backend == CaptureBackend::V4l2 {
                cameras.push(node.camera);
            } else if !direct_cameras
                .iter()
                .any(|camera| usb_device_key(camera) == usb_device_key(&node.camera))
            {
                // USB permissions can disappear after discovery. Keep the
                // current ID until its worker completes the fallback handoff.
                let mut camera = node.camera;
                camera.unique_id = format!(
                    "{}:{}:{}:{}",
                    camera.vendor_id, camera.product_id, camera.bus_number, camera.device_number
                );
                cameras.push(camera);
            }
        }
        cameras.extend(direct_cameras.into_iter().filter(|camera| {
            self.backends.get(&usb_device_key(camera)) == Some(&CaptureBackend::Libuvc)
        }));
        cameras
    }

    fn allows_direct_capture(&self, camera: &usbvideo::Camera) -> bool {
        !camera.unique_id.starts_with("/dev/")
    }

    fn request_fallback(&mut self, camera: &usbvideo::Camera, fallback: V4l2Fallback) {
        let identity = usb_device_key(camera);
        if self.backends.get(&identity) == Some(&CaptureBackend::Libuvc)
            && usb_device_key(&fallback.camera) == identity
        {
            self.pending_fallbacks.insert(identity, fallback);
        }
    }

    fn needs_rediscovery(&self, camera: &usbvideo::Camera) -> bool {
        self.allows_direct_capture(camera)
            && self.pending_fallbacks.contains_key(&usb_device_key(camera))
    }

    fn finish_camera(
        &mut self,
        camera: &usbvideo::Camera,
        before_switch: impl FnOnce(&V4l2Fallback),
    ) {
        if !self.allows_direct_capture(camera) {
            return;
        }
        let identity = usb_device_key(camera);
        if let Some(fallback) = self.pending_fallbacks.remove(&identity) {
            // The old queue is closed before the new ID becomes discoverable.
            before_switch(&fallback);
            self.backends.insert(identity, CaptureBackend::V4l2);
        }
    }
}

pub struct CameraLinuxDriver {
    #[cfg(feature = "v4l2")]
    v4l2: v4l2::CameraV4l2Driver,
    #[cfg(all(feature = "libuvc", feature = "v4l2"))]
    discovery: parking_lot::Mutex<CameraDiscovery>,
    #[cfg(all(feature = "libuvc", feature = "v4l2"))]
    stop_generation: std::sync::atomic::AtomicU64,
    #[cfg(feature = "libuvc")]
    ctx: *mut norm_uvc_sys::uvc_context,
    #[cfg(feature = "libuvc")]
    stop_tx: broadcast::Sender<()>,
    #[cfg(feature = "libuvc")]
    active_streams: Arc<AtomicUsize>,
    #[cfg(feature = "libuvc")]
    all_stopped_notify: Arc<Notify>,
}

#[cfg(feature = "libuvc")]
unsafe impl Send for CameraLinuxDriver {}
#[cfg(feature = "libuvc")]
unsafe impl Sync for CameraLinuxDriver {}

impl Default for CameraLinuxDriver {
    fn default() -> Self {
        Self::new()
    }
}

impl CameraLinuxDriver {
    pub fn new() -> Self {
        #[cfg(feature = "libuvc")]
        let ctx = match ffi::new_uvc_context() {
            Ok(ctx) => ctx,
            Err(e) => {
                log::error!("Failed to create UVC context: {}", e);
                std::ptr::null_mut()
            }
        };
        #[cfg(feature = "libuvc")]
        let (stop_tx, _) = broadcast::channel(1);
        Self {
            #[cfg(feature = "v4l2")]
            v4l2: v4l2::CameraV4l2Driver::new(),
            #[cfg(all(feature = "libuvc", feature = "v4l2"))]
            discovery: Default::default(),
            #[cfg(all(feature = "libuvc", feature = "v4l2"))]
            stop_generation: Default::default(),
            #[cfg(feature = "libuvc")]
            ctx,
            #[cfg(feature = "libuvc")]
            stop_tx,
            #[cfg(feature = "libuvc")]
            active_streams: Arc::new(AtomicUsize::new(0)),
            #[cfg(feature = "libuvc")]
            all_stopped_notify: Arc::new(Notify::new()),
        }
    }
}

#[cfg(feature = "libuvc")]
impl USBCameraDriver for CameraLinuxDriver {
    fn stop(&self) -> impl Future<Output = ()> + Send {
        let stop_tx = self.stop_tx.clone();
        let active_streams = self.active_streams.clone();
        let all_stopped_notify = self.all_stopped_notify.clone();
        async move {
            #[cfg(feature = "v4l2")]
            self.stop_generation.fetch_add(1, Ordering::AcqRel);
            let _ = stop_tx.send(());
            log::info!("Stop signal sent to all active camera streams");
            #[cfg(feature = "v4l2")]
            self.v4l2.stop().await;

            // Registered before the count is read, or a notify in between is lost.
            loop {
                let stopped = all_stopped_notify.notified();
                tokio::pin!(stopped);
                stopped.as_mut().enable();
                if active_streams.load(Ordering::Acquire) == 0 {
                    break;
                }
                stopped.await;
            }
            log::info!("All camera streams have stopped");
        }
    }

    async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
        #[cfg(feature = "v4l2")]
        {
            // libuvc may omit devices it cannot open even to read descriptors.
            // Kernel discovery fills that gap without raw USB permissions.
            let nodes = self.v4l2.discover_nodes().await;
            let direct_cameras = ffi::get_available_cameras(self.ctx);
            self.discovery
                .lock()
                .merge(nodes, direct_cameras, Self::direct_usb_accessible)
        }
        #[cfg(not(feature = "v4l2"))]
        ffi::get_available_cameras(self.ctx)
    }

    async fn get_camera_formats(&self, camera: &usbvideo::Camera) -> Vec<usbvideo::CameraFormat> {
        #[cfg(feature = "v4l2")]
        {
            if !self.discovery.lock().allows_direct_capture(camera) {
                return self.v4l2.get_camera_formats(camera).await;
            }
            if !self.ctx.is_null() && Self::direct_usb_accessible(camera) {
                let formats = ffi::get_camera_formats(self.ctx, camera);
                if !formats.is_empty() {
                    return formats;
                }
            }
            if let Some(fallback) = self.v4l2_fallback(camera).await {
                log::info!(
                    "Camera {}: direct USB unavailable; rediscovering as {} with V4L2",
                    camera.unique_id,
                    fallback.camera.unique_id
                );
                self.discovery.lock().request_fallback(camera, fallback);
            }
            Vec::new()
        }
        #[cfg(not(feature = "v4l2"))]
        ffi::get_camera_formats(self.ctx, camera)
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        #[cfg(feature = "v4l2")]
        {
            if !self.discovery.lock().allows_direct_capture(camera) {
                return self
                    .v4l2
                    .run_capture(tracker, camera, format, format_revision, queue_id)
                    .await;
            }
            let generation = self.stop_generation.load(Ordering::Acquire);
            let result = self
                .run_direct_capture(tracker.clone(), camera, format, format_revision, queue_id)
                .await;
            // Access can change after enumeration. Retry the equivalent kernel
            // mode only before delivering any frames, and never after a stop.
            if !result.has_frames
                && result.error_message.is_some()
                && self.stop_generation.load(Ordering::Acquire) == generation
                && tracker.format_revision(&camera.unique_id) == format_revision
                && let Some(fallback) = self.v4l2_fallback(camera).await
                && fallback
                    .formats
                    .iter()
                    .any(|candidate| v4l2::same_mode(candidate, format))
                && self.stop_generation.load(Ordering::Acquire) == generation
                && tracker.format_revision(&camera.unique_id) == format_revision
            {
                log::info!(
                    "Camera {}: direct capture failed; rediscovering as {} with V4L2",
                    camera.unique_id,
                    fallback.camera.unique_id
                );
                self.discovery.lock().request_fallback(camera, fallback);
            }
            result
        }
        #[cfg(not(feature = "v4l2"))]
        self.run_direct_capture(tracker, camera, format, format_revision, queue_id)
            .await
    }
    #[cfg(feature = "v4l2")]
    fn needs_rediscovery(&self, camera: &usbvideo::Camera) -> bool {
        self.discovery.lock().needs_rediscovery(camera)
    }

    #[cfg(feature = "v4l2")]
    fn finish_camera<K: StationEngine>(
        &self,
        camera: &usbvideo::Camera,
        tracker: &StateTracker<K>,
    ) {
        self.discovery.lock().finish_camera(camera, |fallback| {
            fallback.transfer_control(tracker, &camera.unique_id);
        });
    }
}

#[cfg(not(feature = "libuvc"))]
impl USBCameraDriver for CameraLinuxDriver {
    async fn stop(&self) {
        #[cfg(feature = "v4l2")]
        self.v4l2.stop().await;
    }

    async fn get_available_cameras(&self) -> Vec<usbvideo::Camera> {
        #[cfg(feature = "v4l2")]
        {
            self.v4l2.get_available_cameras().await
        }
        #[cfg(not(feature = "v4l2"))]
        Vec::new()
    }

    async fn get_camera_formats(&self, camera: &usbvideo::Camera) -> Vec<usbvideo::CameraFormat> {
        #[cfg(feature = "v4l2")]
        {
            self.v4l2.get_camera_formats(camera).await
        }
        #[cfg(not(feature = "v4l2"))]
        {
            let _ = camera;
            Vec::new()
        }
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        #[cfg(feature = "v4l2")]
        {
            self.v4l2
                .run_capture(tracker, camera, format, format_revision, queue_id)
                .await
        }
        #[cfg(not(feature = "v4l2"))]
        {
            let _ = (tracker, camera, format, format_revision, queue_id);
            CaptureResult {
                has_frames: false,
                error_message: Some("No Linux USB video capture backend enabled".to_string()),
            }
        }
    }
}

#[cfg(all(feature = "libuvc", feature = "v4l2"))]
impl CameraLinuxDriver {
    async fn v4l2_fallback(&self, camera: &usbvideo::Camera) -> Option<V4l2Fallback> {
        let fallback =
            self.v4l2.discover_nodes().await.into_iter().find(|node| {
                node.primary && usb_device_key(&node.camera) == usb_device_key(camera)
            })?;
        let formats = self.v4l2.get_camera_formats(&fallback.camera).await;
        (!formats.is_empty()).then_some(V4l2Fallback {
            camera: fallback.camera,
            formats,
        })
    }

    fn direct_usb_accessible(camera: &usbvideo::Camera) -> bool {
        let path = format!(
            "/dev/bus/usb/{:03}/{:03}",
            camera.bus_number, camera.device_number
        );
        // Opening usbfs read/write checks actual ACL/group access. It performs no
        // transfers, claims no interface and never detaches the kernel driver.
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .is_ok()
    }
}

#[cfg(feature = "libuvc")]
impl CameraLinuxDriver {
    async fn run_direct_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        self.active_streams.fetch_add(1, Ordering::Acquire);

        let mut stop_rx = self.stop_tx.subscribe();
        let active_streams = self.active_streams.clone();
        let all_stopped_notify = self.all_stopped_notify.clone();

        let camera_clone = camera.clone();
        let format_clone = format.clone();
        let format_revision_clone = format_revision;
        let tracker_clone = tracker.clone();
        let queue_id_clone = queue_id.clone();

        let stop_flag = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_flag_clone = stop_flag.clone();

        let stop_monitor = tokio::spawn(async move {
            let _ = stop_rx.recv().await;
            stop_flag_clone.store(true, Ordering::Release);
        });

        let result = tokio::task::spawn_blocking(move || {
            if stop_flag.load(Ordering::Acquire)
                || tracker_clone.format_revision(&camera_clone.unique_id) != format_revision_clone
            {
                return CaptureResult {
                    has_frames: false,
                    error_message: None,
                };
            }
            log::info!("Starting capture for camera {} with format {}x{}@{:.1}fps",
                      camera_clone.unique_id, format_clone.width, format_clone.height, format_clone.frames_per_second);

            let ctx = match ffi::new_uvc_context() {
                Ok(ctx) => ctx,
                Err(e) => {
                    log::error!("Failed to create UVC context for camera {}: {}", camera_clone.unique_id, e);
                    return CaptureResult {
                        has_frames: false,
                        error_message: Some(format!("Failed to create UVC context: {}", e)),
                    };
                }
            };

            let mut stream_handle = match ffi::get_stream_handle(ctx, &camera_clone, &format_clone) {
                Ok(handle) => handle,
                Err(e) => {
                    log::error!("Failed to get stream handle for camera {}: {}", camera_clone.unique_id, e);
                    ffi::drop_uvc_context(ctx);
                    return CaptureResult {
                        has_frames: false,
                        error_message: Some(format!("Failed to get stream handle: {}", e)),
                    };
                }
            };

            if let Err(e) = ffi::start_streaming(&mut stream_handle) {
                log::error!("Failed to start streaming for camera {}: {}", camera_clone.unique_id, e);
                drop(stream_handle);
                ffi::drop_uvc_context(ctx);
                return CaptureResult {
                    has_frames: false,
                    error_message: Some(format!("Failed to start streaming: {}", e)),
                };
            }

            log::info!("Started libuvc capture for camera {} via /dev/bus/usb/{:03}/{:03}",
                camera_clone.unique_id, camera_clone.bus_number, camera_clone.device_number);

            let mut has_frames = false;
            let mut last_frame_time = Instant::now();
            let mut frame_count = 0u64;
            let mut error_message = None;

            loop {
                if stop_flag.load(Ordering::Acquire) {
                    log::info!("Stop signal received for camera {}", camera_clone.unique_id);
                    break;
                }
                // A format command is for this camera alone, and no one stops
                // the driver for it: the capture ends itself.
                if tracker_clone.format_revision(&camera_clone.unique_id) != format_revision_clone {
                    log::info!("Format command received for camera {}", camera_clone.unique_id);
                    break;
                }

                let no_frame_timeout = if has_frames {
                    Duration::from_secs(300)
                } else {
                    Duration::from_secs(5)
                };

                if last_frame_time.elapsed() > no_frame_timeout {
                    if has_frames {
                        log::error!("No frames received from camera {} for 5 minutes, stopping capture", camera_clone.unique_id);
                        error_message = Some("No frames received for 5 minutes".to_string());
                    } else {
                        log::warn!("No frames received from camera {} within 5 seconds, stopping capture so another format can be tried", camera_clone.unique_id);
                        error_message = Some("No frames received within 5 seconds".to_string());
                    }
                    break;
                }

                match ffi::get_last_frame(&stream_handle, 200_000) {
                    Ok(frame_info) => {
                        last_frame_time = Instant::now();
                        has_frames = true;
                        frame_count += 1;

                        // Check if we have a valid fourcc (0 means unsupported format)
                        if frame_info.fourcc == 0 {
                            log::error!("Unsupported UVC frame format {} for camera {}, stopping capture",
                                       frame_info.format, camera_clone.unique_id);
                            break;
                        }

                        if let Some(format) = FourCCFormat::from_fourcc_u32(frame_info.fourcc) {
                            let frame_stamp = FrameStamp {
                                monotonic_stamp_ns: frame_info.boottime_timestamp_ns,
                                local_stamp_ns: frame_info.unix_timestamp_ns,
                                app_start_id: normfs_time::app_start_id(),
                                index: frame_info.sequence as u64,
                            };

                            tracker_clone.enqueue_frame(
                                &queue_id_clone,
                                format,
                                &camera_clone,
                                frame_stamp,
                                format_revision_clone,
                                frame_info.width,
                                frame_info.height,
                                frame_info.data,
                            );

                            log::debug!("Frame #{} (seq: {}) processed for camera {} - Size: {}x{}, Format: {:?}",
                                      frame_count, frame_info.sequence, camera_clone.unique_id, frame_info.width, frame_info.height, format);
                        } else {
                            log::error!("Unsupported FourCC format 0x{:08X} for camera {}, stopping capture",
                                       frame_info.fourcc, camera_clone.unique_id);
                            break;
                        }
                    }
                    Err(e) => {
                        if e != norm_uvc_sys::uvc_error_UVC_ERROR_TIMEOUT {
                            log::warn!("Failed to get frame for camera {}: {}", camera_clone.unique_id, e);
                            break;
                        }
                    }
                }
            }

            ffi::stop_streaming(&mut stream_handle);
            drop(stream_handle);
            ffi::drop_uvc_context(ctx);

            log::info!("Stopped streaming for camera {} after {} frames", camera_clone.unique_id, frame_count);

            CaptureResult {
                has_frames,
                error_message,
            }
        }).await;

        stop_monitor.abort();

        let remaining = active_streams.fetch_sub(1, Ordering::Release);
        if remaining == 1 {
            all_stopped_notify.notify_waiters();
        }

        match result {
            Ok(capture_result) => capture_result,
            Err(e) => {
                log::error!("Capture task panicked: {}", e);
                CaptureResult {
                    has_frames: false,
                    error_message: Some(format!("Capture task failed: {}", e)),
                }
            }
        }
    }
}
