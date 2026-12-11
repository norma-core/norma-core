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

struct CapturingGuard(Arc<AtomicBool>);

impl Drop for CapturingGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

struct Ov5647Driver {
    queue_id: String,
    config_width: u32,
    config_height: u32,
    config_fps: u32,
    stopped: Arc<AtomicBool>,
    capturing: Arc<AtomicBool>,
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
            capturing: Arc::new(AtomicBool::new(false)),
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

        let cached = self
            .active
            .lock()
            .as_ref()
            .map(|a| (a.camera.clone(), a.info.clone()));
        if let Some((cam, info)) = cached {
            if self.capturing.load(Ordering::Acquire) || cam.is_connected().await {
                return vec![info];
            }
            log::info!(
                "OV5647 camera no longer connected during discovery (id={})",
                info.unique_id
            );
            let removed = {
                let mut guard = self.active.lock();
                if guard
                    .as_ref()
                    .is_some_and(|a| a.info.unique_id == info.unique_id)
                {
                    guard.take()
                } else {
                    None
                }
            };
            if let Some(active) = removed {
                tokio::task::spawn_blocking(move || drop(active));
            }
            return Vec::new();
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

        // AUTO mode paces capture at the configured frames-per-second rather than
        // libcamera's per-resolution sensor estimate.
        for candidate in &mut candidates {
            candidate.frames_per_second = self.config_fps as f32;
        }

        FormatSelection {
            formats: candidates,
            requested_formats_unavailable: false,
        }
    }

    fn defers_recording_start(&self) -> bool {
        true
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

        let mode = tracker.format_control_mode(&camera.unique_id);
        let is_manual = matches!(mode, FormatControlMode::Manual { .. });
        let pacing_fps = match mode {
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

        self.capturing.store(true, Ordering::Release);
        let _capturing_guard = CapturingGuard(self.capturing.clone());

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

        let negotiated_width = session.width();
        let negotiated_height = session.height();
        let negotiated_pixel_format = session.pixel_format();
        let format_changed = negotiated_width != format.width
            || negotiated_height != format.height
            || negotiated_pixel_format != pixel_format;

        if format_changed {
            if is_manual {
                let msg = format!(
                    "camera negotiated {}x{} {:?} instead of requested {}x{} {:?}",
                    negotiated_width,
                    negotiated_height,
                    negotiated_pixel_format,
                    format.width,
                    format.height,
                    pixel_format
                );
                log::warn!("OV5647 rejecting manual format adjustment: {}", msg);
                let _ = session.stop().await;
                return CaptureResult {
                    has_frames: false,
                    error_message: Some(msg),
                };
            }

            if pixel_format_to_fourcc_format(negotiated_pixel_format).is_none() {
                let msg = format!(
                    "camera negotiated unsupported pixel format {:?}",
                    negotiated_pixel_format
                );
                log::warn!("OV5647 {}", msg);
                let _ = session.stop().await;
                return CaptureResult {
                    has_frames: false,
                    error_message: Some(msg),
                };
            }
        }

        let active_format = if format_changed {
            CameraFormat {
                fourcc: fourcc_to_u32(pixel_format_to_fourcc(negotiated_pixel_format)),
                index: format.index,
                width: negotiated_width,
                height: negotiated_height,
                frames_per_second: pacing_fps as f32,
                ..Default::default()
            }
        } else {
            format.clone()
        };
        tracker
            .announce_recording_start(queue_id, camera, format_revision, active_format)
            .await;

        log::info!(
            "OV5647 capture session started (id={}, width={}, height={}, pacing_fps={:.1}, format={:?})",
            camera.unique_id,
            negotiated_width,
            negotiated_height,
            pacing_fps,
            negotiated_pixel_format
        );

        let frame_interval = Duration::from_secs_f64(1.0 / pacing_fps);
        const POLL_TIMEOUT: Duration = Duration::from_millis(200);
        const FRAME_TIMEOUT: Duration = Duration::from_secs(5);
        let stall_timeout = FRAME_TIMEOUT.max(frame_interval.saturating_mul(3));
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
                    let limit = if has_frames {
                        stall_timeout
                    } else {
                        FRAME_TIMEOUT
                    };
                    if last_frame_at.elapsed() >= limit {
                        let msg = if has_frames {
                            format!(
                                "capture stalled: no frames received for {}s",
                                limit.as_secs()
                            )
                        } else {
                            format!(
                                "timed out waiting for first frame after {}s",
                                limit.as_secs()
                            )
                        };
                        log::error!("OV5647 {}", msg);
                        error_message = Some(msg);
                        break;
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
        PixelFormat::Nv12 | PixelFormat::Nv21 => {
            packed_semi_planar(&image.data, image.width, image.height, image.stride)
        }
        PixelFormat::Yuyv => packed_rows(&image.data, image.width, image.height, image.stride, 2),
        PixelFormat::Rgb888 | PixelFormat::Bgr888 => {
            packed_rows(&image.data, image.width, image.height, image.stride, 3)
        }
        PixelFormat::Mjpeg => Bytes::copy_from_slice(&image.data),
        _ => return None,
    };
    Some((fourcc, packed))
}

/// Maps libcamera's pixel format to the memory-order `FourCCFormat` expected by
/// `usbvideo::converters`. Note that libcamera follows DRM little-endian naming,
/// so `formats::RGB888` stores `[B, G, R]` bytes in memory and `formats::BGR888`
/// stores `[R, G, B]` bytes in memory.
fn pixel_format_to_fourcc_format(format: PixelFormat) -> Option<FourCCFormat> {
    match format {
        PixelFormat::Yuv420 => Some(FourCCFormat::Yuv420),
        PixelFormat::Nv12 => Some(FourCCFormat::Yuv420v),
        PixelFormat::Nv21 => Some(FourCCFormat::Nv21),
        PixelFormat::Yuyv => Some(FourCCFormat::Yuv2),
        PixelFormat::Rgb888 => Some(FourCCFormat::Bgr),
        PixelFormat::Bgr888 => Some(FourCCFormat::Rgb),
        PixelFormat::Mjpeg => Some(FourCCFormat::Mjpeg),
        _ => None,
    }
}

fn pixel_format_to_fourcc(format: PixelFormat) -> &'static str {
    match format {
        PixelFormat::Rgb888 => "RGB3",
        PixelFormat::Bgr888 => "BGR3",
        PixelFormat::Yuyv => "YUYV",
        PixelFormat::Yvyu => "YVYU",
        PixelFormat::Uyvy => "UYVY",
        PixelFormat::Nv12 => "NV12",
        PixelFormat::Nv21 => "NV21",
        PixelFormat::Yuv420 => "I420",
        PixelFormat::Mjpeg => "MJPG",
        PixelFormat::Unknown => "????",
    }
}

fn fourcc_to_pixel_format(fourcc: u32) -> Option<PixelFormat> {
    match &fourcc.to_be_bytes() {
        b"I420" => Some(PixelFormat::Yuv420),
        b"NV12" => Some(PixelFormat::Nv12),
        b"NV21" => Some(PixelFormat::Nv21),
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

/// Semi-planar NV12/NV21 without the row padding libcamera adds.
fn packed_semi_planar(data: &[u8], width: u32, height: u32, stride: u32) -> Bytes {
    let (w, h, stride) = (width as usize, height as usize, stride as usize);
    let uv_h = h.div_ceil(2);
    let uv_row_bytes = w.div_ceil(2) * 2;
    let packed_size = w * h + uv_row_bytes * uv_h;
    let y_plane_size = stride * h;
    let total_size = y_plane_size + stride * uv_h;
    if stride <= w || data.len() < total_size {
        return Bytes::copy_from_slice(&data[..data.len().min(packed_size)]);
    }
    let mut out = Vec::with_capacity(packed_size);
    for row in 0..h {
        out.extend_from_slice(&data[row * stride..][..w]);
    }
    for row in 0..uv_h {
        out.extend_from_slice(&data[y_plane_size + row * stride..][..uv_row_bytes]);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgb888_and_bgr888_preserve_red_pixel() {
        // libcamera formats::RGB888 stores [B, G, R] bytes in memory (red = [0, 0, 255]).
        let lc_rgb888 = CapturedImage {
            data: vec![0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255],
            width: 2,
            height: 2,
            format: PixelFormat::Rgb888,
            stride: 6,
            timestamp_ns: 0,
            sequence: 0,
        };
        let (fmt, bytes) = pack_raw_frame(&lc_rgb888).expect("RGB888 supported");
        let converted = usbvideo::convert_frame_to_rgb(2, 2, fmt, bytes, 0).unwrap();
        assert_eq!(&converted.rgb[..3], &[255, 0, 0]);

        // libcamera formats::BGR888 stores [R, G, B] bytes in memory (red = [255, 0, 0]).
        let lc_bgr888 = CapturedImage {
            data: vec![255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0],
            width: 2,
            height: 2,
            format: PixelFormat::Bgr888,
            stride: 6,
            timestamp_ns: 0,
            sequence: 0,
        };
        let (fmt, bytes) = pack_raw_frame(&lc_bgr888).expect("BGR888 supported");
        let converted = usbvideo::convert_frame_to_rgb(2, 2, fmt, bytes, 0).unwrap();
        assert_eq!(&converted.rgb[..3], &[255, 0, 0]);
    }

    #[test]
    fn nv12_and_nv21_pack_with_stride_and_preserve_red() {
        // 4x2 frame with stride 8 (4 bytes padding per row), pure red (Y=81, U=90, V=240).
        let mut nv12_data = Vec::new();
        for _ in 0..2 {
            nv12_data.extend_from_slice(&[81, 81, 81, 81, 0, 0, 0, 0]);
        }
        nv12_data.extend_from_slice(&[90, 240, 90, 240, 0, 0, 0, 0]);
        let nv12 = CapturedImage {
            data: nv12_data,
            width: 4,
            height: 2,
            format: PixelFormat::Nv12,
            stride: 8,
            timestamp_ns: 0,
            sequence: 0,
        };
        let (fmt, bytes) = pack_raw_frame(&nv12).expect("NV12 supported");
        let rgb = usbvideo::convert_frame_to_rgb(4, 2, fmt, bytes, 0).unwrap();
        assert!(rgb.rgb[0] > 200 && rgb.rgb[2] < 50);

        let mut nv21_data = Vec::new();
        for _ in 0..2 {
            nv21_data.extend_from_slice(&[81, 81, 81, 81, 0, 0, 0, 0]);
        }
        nv21_data.extend_from_slice(&[240, 90, 240, 90, 0, 0, 0, 0]);
        let nv21 = CapturedImage {
            data: nv21_data,
            width: 4,
            height: 2,
            format: PixelFormat::Nv21,
            stride: 8,
            timestamp_ns: 0,
            sequence: 0,
        };
        let (fmt, bytes) = pack_raw_frame(&nv21).expect("NV21 supported");
        let rgb = usbvideo::convert_frame_to_rgb(4, 2, fmt, bytes, 0).unwrap();
        assert!(rgb.rgb[0] > 200 && rgb.rgb[2] < 50);
    }

    #[test]
    fn auto_selection_uses_configured_fps() {
        let driver = Ov5647Driver::new("video/ov5647".to_string(), 320, 240, 30);
        let offered = Ov5647Driver::build_offered_formats(&[
            crate::format::CameraFormat {
                pixel_format: PixelFormat::Yuv420,
                width: 320,
                height: 240,
                estimated_fps: 90,
                fourcc: "I420".to_string(),
            },
            crate::format::CameraFormat {
                pixel_format: PixelFormat::Nv12,
                width: 640,
                height: 480,
                estimated_fps: 90,
                fourcc: "NV12".to_string(),
            },
        ]);
        assert_eq!(offered.len(), 2);
        let selected = driver.select_auto_formats(&Camera::default(), &offered, &[]);
        assert_eq!(selected.formats.len(), 1);
        assert_eq!(selected.formats[0].width, 320);
        assert_eq!(selected.formats[0].height, 240);
        assert_eq!(selected.formats[0].frames_per_second, 30.0);
    }
}
