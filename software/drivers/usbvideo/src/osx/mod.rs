mod ffi;

use bytes::Bytes;
use log::error;
use std::ffi::{CStr, CString};
use std::mem::MaybeUninit;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tokio::time::Instant;

use crate::converters;
use crate::pipeline::{CaptureResult, USBCameraDriver};
use crate::state::StateTracker;
use crate::usbvideo_proto::frame::FrameStamp;
use crate::usbvideo_proto::usbvideo as framesrec_proto;
use station_iface::StationEngine;

static CAMERA_ACCESS_GRANTED: AtomicBool = AtomicBool::new(false);

unsafe extern "C" fn on_camera_access(granted: i32) {
    CAMERA_ACCESS_GRANTED.store(granted != 0, Ordering::Release);
    if granted == 0 {
        log::warn!("Camera access denied; no cameras will be captured");
    }
}

pub struct CameraMacDriver {
    /// Bumped by `stop`; a capture exits when it no longer matches.
    stop_generation: AtomicU64,
}

impl Default for CameraMacDriver {
    fn default() -> Self {
        Self::new()
    }
}

impl CameraMacDriver {
    pub fn new() -> Self {
        match unsafe { ffi::getCameraAuthorizationStatus() } {
            3 => CAMERA_ACCESS_GRANTED.store(true, Ordering::Release),
            0 => {
                log::info!("Camera access not determined yet; asking");
                unsafe { ffi::requestCameraAccessAsync(on_camera_access) }
            }
            status => log::warn!(
                "Camera access is {}; no cameras will be captured",
                if status == 1 { "restricted" } else { "denied" }
            ),
        }
        Self {
            stop_generation: AtomicU64::new(0),
        }
    }
}

impl USBCameraDriver for CameraMacDriver {
    async fn get_available_cameras(&self) -> Vec<framesrec_proto::Camera> {
        if !CAMERA_ACCESS_GRANTED.load(Ordering::Acquire) {
            return vec![];
        }

        let cnt = unsafe { ffi::getVideoDeviceCount() };

        if cnt < 0 {
            log::warn!("Failed to get video device count: {}", cnt);
            return vec![];
        }

        let cnt = cnt as usize;

        let mut cameras = Vec::with_capacity(cnt);
        for idx in 0..cnt {
            unsafe {
                let mut info = MaybeUninit::<ffi::CameraDeviceInfo>::uninit();
                let result = ffi::getVideoDeviceInfo(idx as i32, info.as_mut_ptr());

                if result == 0 {
                    let info = &info.assume_init();

                    let info = framesrec_proto::Camera {
                        unique_id: CStr::from_ptr(info.unique_id.as_ptr())
                            .to_string_lossy()
                            .to_string(),
                        product: CStr::from_ptr(info.model_id.as_ptr())
                            .to_string_lossy()
                            .to_string(),
                        manufacturer: CStr::from_ptr(info.manufacturer.as_ptr())
                            .to_string_lossy()
                            .to_string(),
                        ..Default::default()
                    };

                    cameras.push(info);
                } else {
                    log::warn!(
                        "Failed to get video device info for index {}: {}",
                        idx,
                        result
                    );
                    continue;
                }
            }
        }

        cameras
    }

    async fn get_camera_formats(
        &self,
        camera: &framesrec_proto::Camera,
    ) -> Vec<framesrec_proto::CameraFormat> {
        let c_device_id = CString::new(camera.unique_id.clone()).unwrap();
        let formats_cnt = unsafe { ffi::getFormatCountForDevice(c_device_id.as_ptr()) };

        if formats_cnt < 0 {
            log::warn!(
                "Failed to get format count for device {}: {}",
                camera.unique_id,
                formats_cnt
            );
            return vec![];
        }

        let formats_cnt = formats_cnt as usize;
        let mut formats = Vec::with_capacity(formats_cnt);

        for idx in 0..formats_cnt {
            unsafe {
                let mut info = MaybeUninit::<ffi::CameraFormatInfo>::uninit();
                let result =
                    ffi::getFormatInfo(c_device_id.as_ptr(), idx as i32, info.as_mut_ptr());

                if result == 0 {
                    let info = &info.assume_init();
                    let format = framesrec_proto::CameraFormat {
                        fourcc: info.pixel_format,
                        index: idx as u32,
                        width: info.width as u32,
                        height: info.height as u32,
                        frames_per_second: info.max_frame_rate as f32,
                        ..Default::default()
                    };

                    formats.push(format);
                } else {
                    log::warn!(
                        "Failed to get format info for device {} index {}: {}",
                        camera.unique_id,
                        idx,
                        result
                    );
                    continue;
                }
            }
        }

        formats
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &framesrec_proto::Camera,
        format: &framesrec_proto::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        let stop_generation = self.stop_generation.load(Ordering::Acquire);
        if tracker.format_revision(&camera.unique_id) != format_revision {
            return CaptureResult {
                has_frames: false,
                error_message: None,
            };
        }
        let c_device_id = CString::new(camera.unique_id.clone()).unwrap();

        log::info!(
            "Starting capture for camera {} with format {:?}",
            camera.unique_id,
            format
        );

        let session_id =
            unsafe { ffi::createCaptureSession(c_device_id.as_ptr(), format.index as i32, 1) };

        if session_id < 0 {
            error!(
                "Failed to create capture session for camera {}: {}",
                camera.unique_id, session_id
            );
            return CaptureResult {
                has_frames: false,
                error_message: Some(format!("Failed to create capture session: {}", session_id)),
            };
        }

        let start_res = unsafe { ffi::startCapture(session_id) };
        if start_res != 0 {
            error!(
                "Failed to start capture session for camera {}: {}",
                camera.unique_id, start_res
            );
            unsafe {
                ffi::destroyCaptureSession(session_id);
            }
            return CaptureResult {
                has_frames: false,
                error_message: Some(format!("Failed to start capture session: {}", start_res)),
            };
        }

        let mut frame_index = 0;
        let mut last_frame_time = Instant::now();
        loop {
            if self.stop_generation.load(Ordering::Acquire) != stop_generation {
                log::info!("Capture for camera {} stopped", camera.unique_id);
                break;
            }
            // A format command is for this camera alone, and no one stops
            // the driver for it: the capture ends itself.
            if tracker.format_revision(&camera.unique_id) != format_revision {
                log::info!("Format command received for camera {}", camera.unique_id);
                break;
            }
            let max_buffer_size = 1920 * 1080 * 4;
            let mut buffer = vec![0u8; max_buffer_size];

            let mut frame_info = MaybeUninit::<ffi::CameraFrameInfo>::uninit();
            let mut actual_size: usize = 0;

            let frame_cnt = unsafe { ffi::getAvailableFrameCount(session_id) };

            if last_frame_time.elapsed() > Duration::from_secs(300) {
                error!(
                    "No frames received from camera {} for 5 minutes, stopping capture.",
                    camera.unique_id
                );
                unsafe {
                    ffi::stopCapture(session_id);
                }
                unsafe {
                    ffi::destroyCaptureSession(session_id);
                }
                return CaptureResult {
                    has_frames: frame_index > 0,
                    error_message: Some("No frames received for 5 minutes".to_string()),
                };
            }

            if frame_cnt == 0 {
                if last_frame_time.elapsed() > Duration::from_secs(5) {
                    log::warn!("No new frames in 5 seconds, exiting capture loop.");
                    break;
                }
                tokio::time::sleep(Duration::from_millis(1)).await;
                continue;
            }

            if frame_cnt > 1 {
                // skip all but latest
                for _ in 0..(frame_cnt - 1) {
                    let _ = unsafe {
                        ffi::getNextFrame(
                            session_id,
                            frame_info.as_mut_ptr(),
                            buffer.as_mut_ptr(),
                            buffer.len(),
                            &mut actual_size,
                        )
                    };
                }
            }

            let result = unsafe {
                ffi::getNextFrame(
                    session_id,
                    frame_info.as_mut_ptr(),
                    buffer.as_mut_ptr(),
                    buffer.len(),
                    &mut actual_size,
                )
            };

            if result == -1 {
                // no frames available
                if last_frame_time.elapsed() > Duration::from_secs(5) {
                    log::warn!("No new frames in 5 seconds, exiting capture loop.");
                    break;
                }
                tokio::time::sleep(Duration::from_millis(1)).await;
                continue;
            } else if result == 0 {
                last_frame_time = Instant::now();
                let frame_info = unsafe { frame_info.assume_init() };
                buffer.truncate(actual_size);

                let format = converters::FourCCFormat::from_fourcc_u32(frame_info.pixel_format);
                if format.is_none() {
                    error!(
                        "Unsupported pixel format {} for camera {}",
                        frame_info.pixel_format, camera.unique_id
                    );
                    unsafe {
                        ffi::stopCapture(session_id);
                    }
                    unsafe {
                        ffi::destroyCaptureSession(session_id);
                    }
                    break;
                }
                let format = format.unwrap();

                tracker.enqueue_frame(
                    queue_id,
                    format,
                    camera,
                    FrameStamp {
                        monotonic_stamp_ns: frame_info.monotonic_timestamp_ns,
                        local_stamp_ns: frame_info.local_timestamp_ns,
                        app_start_id: normfs_time::app_start_id(),
                        index: frame_index,
                    },
                    format_revision,
                    frame_info.width as u32,
                    frame_info.height as u32,
                    Bytes::from(buffer),
                );

                frame_index += 1;

                tokio::time::sleep(Duration::from_millis(1)).await;
            } else {
                // error
                error!("Error capturing frame from camera {}", camera.unique_id);
                break;
            }
        }

        unsafe {
            ffi::stopCapture(session_id);
            ffi::destroyCaptureSession(session_id);
        }

        CaptureResult {
            has_frames: frame_index > 0,
            error_message: Some("Not implemented on macOS yet".to_string()),
        }
    }

    async fn stop(&self) {
        self.stop_generation.fetch_add(1, Ordering::AcqRel);
    }
}

/// Process main run loop briefly to handle AVFoundation notifications
/// Call this periodically (e.g. every 100ms) from your main thread
pub fn process_main_run_loop() {
    unsafe {
        ffi::processMainRunLoop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pipeline::USBCameraDriver;
    use normfs::{NormFS, NormFsSettings, Persist, QueueSettings};

    struct NoopEngine;

    impl StationEngine for NoopEngine {
        fn register_queue(
            &self,
            _: &normfs::QueueId,
            _: station_iface::iface_proto::drivers::QueueDataType,
            _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
        ) {
        }
    }

    /// Needs a camera.
    #[ignore]
    #[tokio::test(flavor = "multi_thread")]
    async fn stop_only_ends_the_capture_running_at_the_time() {
        let dir = std::env::temp_dir().join(format!("usbvideo-stop-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let settings = NormFsSettings {
            queue_settings: QueueSettings::default().with_default_persist(Persist::MEMORY),
            ..Default::default()
        };
        let normfs = Arc::new(NormFS::new(dir.clone(), settings).await.unwrap());
        let queue_id = normfs.resolve("usbvideo/test");
        normfs
            .ensure_queue_exists_for_write(&queue_id)
            .await
            .unwrap();
        let tracker = Arc::new(StateTracker::new(
            normfs,
            Arc::new(NoopEngine),
            crate::USBVideoConfig::default(),
        ));

        let driver = Arc::new(CameraMacDriver::new());
        let mut cameras = Vec::new();
        for _ in 0..50 {
            process_main_run_loop();
            cameras = driver.get_available_cameras().await;
            if !cameras.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let camera = cameras.into_iter().next().expect("no camera");
        let format = driver.get_camera_formats(&camera).await.remove(0);

        let capture = |driver: Arc<CameraMacDriver>, camera: framesrec_proto::Camera| {
            let tracker = tracker.clone();
            let format = format.clone();
            let queue_id = queue_id.clone();
            tokio::spawn(async move {
                driver
                    .run_capture(tracker, &camera, &format, 0, &queue_id)
                    .await
            })
        };

        let first = capture(driver.clone(), camera.clone());
        tokio::time::sleep(Duration::from_secs(3)).await;
        driver.stop().await;
        let result = tokio::time::timeout(Duration::from_secs(5), first)
            .await
            .expect("capture did not stop")
            .unwrap();
        assert!(result.has_frames, "no frames before stop");

        let second = capture(driver.clone(), camera);
        tokio::time::sleep(Duration::from_secs(3)).await;
        assert!(
            !second.is_finished(),
            "capture exited after an earlier stop"
        );
        driver.stop().await;
        let _ = tokio::time::timeout(Duration::from_secs(5), second).await;
        let _ = std::fs::remove_dir_all(dir);
    }
}
