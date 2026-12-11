use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use bytes::Bytes;
use normfs::NormFS;
use parking_lot::Mutex;
use station_iface::StationEngine;
use usbvideo::{
    CameraFormatPreference, FormatControlMode, FormatSelection, FourCCFormat, StateTracker,
    USBVideoConfig, VideoControlHub,
    codec::VideoCodec,
    pipeline::{CaptureResult, USBCameraDriver, USBVideoManager},
    usbvideo_proto::{
        frame::FrameStamp,
        usbvideo::{Camera, CameraFormat},
    },
};

use crate::buffer::PixelFormat;
use crate::camera::Ov5647Camera;
use crate::capture::CapturedImage;
use crate::config::{CaptureConfig, Quality};
use crate::error::Ov5647Error;

pub struct Ov5647Handle {
    manager: Arc<USBVideoManager<Ov5647Driver>>,
    owned_hub: Mutex<Option<Arc<VideoControlHub>>>,
}

impl Ov5647Handle {
    pub async fn stop(&self) {
        self.manager.stop().await;
        let hub = self.owned_hub.lock().take();
        if let Some(hub) = hub {
            hub.stop().await;
        }
    }
}

struct ActiveCamera {
    camera: Arc<Ov5647Camera>,
    info: Camera,
    formats: Vec<CameraFormat>,
}

struct Ov5647Driver {
    queue_id: String,
    config_width: u32,
    config_height: u32,
    config_fps: u32,
    stopped: Arc<AtomicBool>,
    active: Mutex<Option<ActiveCamera>>,
}

impl Ov5647Driver {
    fn new(queue_id: String, config_width: u32, config_height: u32, config_fps: u32) -> Self {
        Self {
            queue_id,
            config_width,
            config_height,
            config_fps: config_fps.max(1),
            stopped: Arc::new(AtomicBool::new(false)),
            active: Mutex::new(None),
        }
    }

    fn build_offered_formats(raw: &[crate::format::CameraFormat]) -> Vec<CameraFormat> {
        let mut out: Vec<CameraFormat> = Vec::new();
        for fmt in raw {
            if pixel_format_to_fourcc_format(fmt.pixel_format).is_none() {
                continue;
            }
            let fourcc = fourcc_to_u32(&fmt.fourcc);
            let fps = fmt.estimated_fps as f32;
            let duplicate = out.iter().any(|existing| {
                existing.fourcc == fourcc
                    && existing.width == fmt.width
                    && existing.height == fmt.height
                    && (existing.frames_per_second - fps).abs() <= 0.05
            });
            if duplicate {
                continue;
            }
            out.push(CameraFormat {
                fourcc,
                index: out.len() as u32,
                width: fmt.width,
                height: fmt.height,
                frames_per_second: fps,
                ..Default::default()
            });
        }
        out
    }
}

impl USBCameraDriver for Ov5647Driver {
    async fn get_available_cameras(&self) -> Vec<Camera> {
        if self.stopped.load(Ordering::Acquire) {
            return Vec::new();
        }
        if let Some(info) = self.active.lock().as_ref().map(|a| a.info.clone()) {
            return vec![info];
        }

        let camera = match Ov5647Camera::open().await {
            Ok(camera) => Arc::new(camera),
            Err(e) => {
                log::debug!("OV5647 not available: {}", e);
                return Vec::new();
            }
        };

        let camera_id = camera.id().await;
        let raw_formats = match camera.enumerate_formats().await {
            Ok(formats) => formats,
            Err(e) => {
                log::warn!("OV5647 failed to enumerate formats: {}", e);
                Vec::new()
            }
        };
        let formats = Self::build_offered_formats(&raw_formats);
        let info = Camera {
            manufacturer: "Raspberry Pi".to_string(),
            product: "OV5647".to_string(),
            serial_number: camera_id.clone(),
            unique_id: format!("ov5647:{}", camera_id),
            ..Default::default()
        };

        if self.stopped.load(Ordering::Acquire) {
            tokio::task::spawn_blocking(move || drop(camera));
            return Vec::new();
        }

        log::info!(
            "OV5647 camera connected (id={}, formats={})",
            info.unique_id,
            formats.len()
        );
        *self.active.lock() = Some(ActiveCamera {
            camera,
            info: info.clone(),
            formats,
        });
        vec![info]
    }

    async fn get_camera_formats(&self, camera: &Camera) -> Vec<CameraFormat> {
        self.active
            .lock()
            .as_ref()
            .filter(|a| a.info.unique_id == camera.unique_id)
            .map(|a| a.formats.clone())
            .unwrap_or_default()
    }

    fn queue_id(&self, _camera: &Camera) -> String {
        self.queue_id.clone()
    }

    fn select_auto_formats(
        &self,
        _camera: &Camera,
        src_formats: &[CameraFormat],
        _configured: &[CameraFormatPreference],
    ) -> FormatSelection {
        let convertible: Vec<CameraFormat> = src_formats
            .iter()
            .filter(|fmt| FourCCFormat::from_fourcc_u32(fmt.fourcc).is_some())
            .cloned()
            .collect();
        let mut candidates: Vec<CameraFormat> = convertible
            .iter()
            .filter(|fmt| FourCCFormat::from_fourcc_u32(fmt.fourcc) == Some(FourCCFormat::Yuv420))
            .cloned()
            .collect();
        if candidates.is_empty() {
            candidates = convertible;
        }

        let target_w = self.config_width;
        let target_h = self.config_height;
        candidates.sort_by(|a, b| {
            let a_pref =
                target_w > 0 && target_h > 0 && a.width == target_w && a.height == target_h;
            let b_pref =
                target_w > 0 && target_h > 0 && b.width == target_w && b.height == target_h;
            b_pref
                .cmp(&a_pref)
                .then_with(|| {
                    if a_pref && b_pref {
                        b.frames_per_second
                            .partial_cmp(&a.frames_per_second)
                            .unwrap_or(std::cmp::Ordering::Equal)
                    } else {
                        let a_pixels = u64::from(a.width).saturating_mul(u64::from(a.height));
                        let b_pixels = u64::from(b.width).saturating_mul(u64::from(b.height));
                        a_pixels
                            .cmp(&b_pixels)
                            .then_with(|| a.width.cmp(&b.width))
                            .then_with(|| a.height.cmp(&b.height))
                    }
                })
                .then_with(|| a.index.cmp(&b.index))
        });

        FormatSelection {
            formats: candidates,
            requested_formats_unavailable: false,
        }
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &Camera,
        format: &CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        if self.stopped.load(Ordering::Acquire)
            || tracker.format_revision(&camera.unique_id) != format_revision
        {
            return CaptureResult {
                has_frames: false,
                error_message: None,
            };
        }

        let cam = self
            .active
            .lock()
            .as_ref()
            .filter(|a| a.info.unique_id == camera.unique_id)
            .map(|a| a.camera.clone());
        let Some(cam) = cam else {
            return CaptureResult {
                has_frames: false,
                error_message: Some("OV5647 camera is not open".to_string()),
            };
        };

        let Some(pixel_format) = fourcc_to_pixel_format(format.fourcc) else {
            return CaptureResult {
                has_frames: false,
                error_message: Some(format!("unsupported OV5647 fourcc 0x{:08x}", format.fourcc)),
            };
        };

        let pacing_fps = match tracker.format_control_mode(&camera.unique_id) {
            FormatControlMode::Auto => self.config_fps as f64,
            FormatControlMode::Manual { .. } => {
                if format.frames_per_second > 0.0 {
                    format.frames_per_second as f64
                } else {
                    self.config_fps as f64
                }
            }
            FormatControlMode::None => {
                return CaptureResult {
                    has_frames: false,
                    error_message: None,
                };
            }
        };

        let config = CaptureConfig {
            width: format.width,
            height: format.height,
            pixel_format: Some(pixel_format),
            quality: Quality::HIGH,
            raw_output_path: None,
        };

        let mut session = match cam.create_session(config).await {
            Ok(session) => session,
            Err(e) => {
                log::error!("OV5647 failed to create capture session: {}", e);
                return CaptureResult {
                    has_frames: false,
                    error_message: Some(format!("Failed to create capture session: {}", e)),
                };
            }
        };

        log::info!(
            "OV5647 capture session started (id={}, width={}, height={}, pacing_fps={:.1}, format={:?})",
            camera.unique_id,
            session.width(),
            session.height(),
            pacing_fps,
            session.pixel_format()
        );

        let frame_interval = Duration::from_secs_f64(1.0 / pacing_fps);
        const POLL_TIMEOUT: Duration = Duration::from_millis(200);
        const FRAME_TIMEOUT: Duration = Duration::from_secs(5);
        let mut last_frame_at = Instant::now();
        let mut frame_index: u64 = 0;
        let mut has_frames = false;
        let mut error_message: Option<String> = None;

        loop {
            if self.stopped.load(Ordering::Acquire)
                || tracker.format_revision(&camera.unique_id) != format_revision
            {
                break;
            }

            let frame_start = Instant::now();
            match session.capture_raw_with_timeout(POLL_TIMEOUT).await {
                Ok(image) => {
                    last_frame_at = Instant::now();
                    if self.stopped.load(Ordering::Acquire)
                        || tracker.format_revision(&camera.unique_id) != format_revision
                    {
                        break;
                    }
                    log::trace!(
                        "OV5647 captured frame (sequence={}, timestamp_ns={}, bytes={})",
                        image.sequence,
                        image.timestamp_ns,
                        image.data.len()
                    );

                    match pack_raw_frame(&image) {
                        Some((fourcc_fmt, packed)) => {
                            let stamp = FrameStamp {
                                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                                local_stamp_ns: normfs_time::local_stamp_ns(),
                                app_start_id: normfs_time::app_start_id(),
                                index: frame_index,
                            };
                            tracker.enqueue_frame(
                                queue_id,
                                fourcc_fmt,
                                camera,
                                stamp,
                                format_revision,
                                image.width,
                                image.height,
                                packed,
                            );
                            frame_index += 1;
                            has_frames = true;
                        }
                        None => {
                            log::warn!(
                                "OV5647 unsupported captured pixel format {:?}",
                                image.format
                            );
                        }
                    }

                    while let Some(remaining) = frame_interval.checked_sub(frame_start.elapsed()) {
                        if remaining.is_zero()
                            || self.stopped.load(Ordering::Acquire)
                            || tracker.format_revision(&camera.unique_id) != format_revision
                        {
                            break;
                        }
                        tokio::time::sleep(remaining.min(Duration::from_millis(50))).await;
                    }
                }
                Err(Ov5647Error::CaptureTimeout(_)) => {
                    if last_frame_at.elapsed() >= FRAME_TIMEOUT {
                        log::warn!("OV5647 capture timeout");
                        last_frame_at = Instant::now();
                    }
                }
                Err(e) => {
                    log::error!("OV5647 capture error: {}", e);
                    error_message = Some(format!("Capture error: {}", e));
                    break;
                }
            }
        }

        if let Err(e) = session.stop().await {
            log::warn!("OV5647 error stopping session: {}", e);
        }

        log::info!(
            "OV5647 capture session ended (id={}, frames={}, error={:?})",
            camera.unique_id,
            frame_index,
            error_message
        );

        CaptureResult {
            has_frames,
            error_message,
        }
    }

    fn finish_camera<T: StationEngine>(&self, camera: &Camera, _tracker: &StateTracker<T>) {
        let removed = {
            let mut guard = self.active.lock();
            if guard
                .as_ref()
                .is_some_and(|a| a.info.unique_id == camera.unique_id)
            {
                guard.take()
            } else {
                None
            }
        };
        if let Some(active) = removed {
            // CameraInner::drop sleeps briefly while stopping libcamera; keep it off async workers.
            tokio::task::spawn_blocking(move || drop(active));
        }
    }

    async fn stop(&self) {
        self.stopped.store(true, Ordering::Release);
    }
}

pub(crate) struct Ov5647Manager<K: StationEngine + Send + Sync + 'static>(
    std::marker::PhantomData<K>,
);

impl<K: StationEngine + Send + Sync + 'static> Ov5647Manager<K> {
    #[allow(clippy::too_many_arguments)]
    pub async fn new(
        normfs: Arc<NormFS>,
        engine: Arc<K>,
        width: u32,
        height: u32,
        fps: u32,
        resize_target: u32,
        frame_skip: u32,
        queue_id: String,
        codec: VideoCodec,
        keyframe_interval: Duration,
        control_hub: Option<Arc<VideoControlHub>>,
    ) -> Result<Ov5647Handle, Ov5647Error> {
        let (hub, owned_hub) = match control_hub {
            Some(hub) => (hub, None),
            None => {
                let hub = VideoControlHub::new(normfs.clone(), engine.clone()).await;
                (hub.clone(), Some(hub))
            }
        };

        let driver = Ov5647Driver::new(queue_id, width, height, fps);
        let config = USBVideoConfig {
            resize_target,
            formats: Vec::new(),
            frame_skip,
            codec,
            keyframe_interval,
        };
        let manager = Arc::new(
            USBVideoManager::new_with_hub(driver, normfs, engine, None, config, hub).await,
        );

        Ok(Ov5647Handle {
            manager,
            owned_hub: Mutex::new(owned_hub),
        })
    }
}

fn pack_raw_frame(image: &CapturedImage) -> Option<(FourCCFormat, Bytes)> {
    let fourcc = pixel_format_to_fourcc_format(image.format)?;
    let packed = match image.format {
        PixelFormat::Yuv420 => packed_i420(&image.data, image.width, image.height, image.stride),
        PixelFormat::Yuyv => packed_rows(&image.data, image.width, image.height, image.stride, 2),
        PixelFormat::Rgb888 | PixelFormat::Bgr888 => {
            packed_rows(&image.data, image.width, image.height, image.stride, 3)
        }
        PixelFormat::Mjpeg => Bytes::copy_from_slice(&image.data),
        _ => return None,
    };
    Some((fourcc, packed))
}

fn pixel_format_to_fourcc_format(format: PixelFormat) -> Option<FourCCFormat> {
    match format {
        PixelFormat::Yuv420 => Some(FourCCFormat::Yuv420),
        PixelFormat::Yuyv => Some(FourCCFormat::Yuv2),
        PixelFormat::Rgb888 => Some(FourCCFormat::Rgb),
        PixelFormat::Bgr888 => Some(FourCCFormat::Bgr),
        PixelFormat::Mjpeg => Some(FourCCFormat::Mjpeg),
        _ => None,
    }
}

fn fourcc_to_pixel_format(fourcc: u32) -> Option<PixelFormat> {
    match &fourcc.to_be_bytes() {
        b"I420" => Some(PixelFormat::Yuv420),
        b"YUYV" | b"YUY2" => Some(PixelFormat::Yuyv),
        b"RGB3" | b"RGB " => Some(PixelFormat::Rgb888),
        b"BGR3" | b"BGR " => Some(PixelFormat::Bgr888),
        b"MJPG" | b"JPEG" => Some(PixelFormat::Mjpeg),
        _ => None,
    }
}

fn packed_rows(data: &[u8], width: u32, height: u32, stride: u32, bpp: usize) -> Bytes {
    let row_bytes = width as usize * bpp;
    let h = height as usize;
    let stride = stride as usize;
    if stride <= row_bytes || data.len() < stride * h {
        let len = data.len().min(row_bytes * h);
        return Bytes::copy_from_slice(&data[..len]);
    }
    let mut out = Vec::with_capacity(row_bytes * h);
    for row in 0..h {
        out.extend_from_slice(&data[row * stride..][..row_bytes]);
    }
    Bytes::from(out)
}

/// I420 without the row padding libcamera adds.
fn packed_i420(data: &[u8], width: u32, height: u32, stride: u32) -> Bytes {
    let (w, h, stride) = (width as usize, height as usize, stride as usize);
    let (cw, ch, cstride) = (w.div_ceil(2), h.div_ceil(2), stride.div_ceil(2));
    let size = stride * h + cstride * ch * 2;
    if stride == w || data.len() < size {
        return Bytes::copy_from_slice(&data[..data.len().min(size)]);
    }
    let mut out = Vec::with_capacity(w * h + cw * ch * 2);
    for row in 0..h {
        out.extend_from_slice(&data[row * stride..][..w]);
    }
    for plane in [stride * h, stride * h + cstride * ch] {
        for row in 0..ch {
            out.extend_from_slice(&data[plane + row * cstride..][..cw]);
        }
    }
    Bytes::from(out)
}

fn fourcc_to_u32(value: &str) -> u32 {
    let bytes = value.as_bytes();
    if bytes.len() != 4 {
        return 0;
    }

    u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}
