#[cfg(target_os = "linux")]
mod buffer;
#[cfg(target_os = "linux")]
mod camera;
#[cfg(target_os = "linux")]
mod capture;
mod config;
mod error;
#[cfg(target_os = "linux")]
mod format;
#[cfg(target_os = "linux")]
mod frame2tensor;
#[cfg(target_os = "linux")]
mod pipeline;

#[cfg(target_os = "linux")]
pub use camera::Ov5647Camera;
#[cfg(target_os = "linux")]
pub use capture::{CaptureSession, CapturedImage};
pub use config::{CaptureConfig, DEFAULT_HEIGHT, DEFAULT_WIDTH, Quality};
pub use error::{Ov5647Error, Result};
#[cfg(target_os = "linux")]
pub use pipeline::Ov5647Handle;

use normfs::NormFS;
use station_iface::StationEngine;
use std::sync::Arc;
use std::time::Duration;
use usbvideo::{USBVideoConfig, VideoControlHub, codec::VideoCodec};

#[cfg(target_os = "linux")]
use pipeline::start;

/// Starts a standalone CSI camera using its configured size and original frame dimensions.
#[allow(clippy::too_many_arguments)]
pub async fn start_ov5647<K: StationEngine>(
    normfs: Arc<NormFS>,
    engine: Arc<K>,
    width: u32,
    height: u32,
    frames_per_second: u32,
    queue_id: &str,
    codec: VideoCodec,
    keyframe_interval: Duration,
) -> Result<Ov5647Handle> {
    let config = USBVideoConfig {
        resize_target: 0,
        codec,
        keyframe_interval,
        ..Default::default()
    };
    start(
        normfs,
        engine,
        (width, height),
        frames_per_second,
        queue_id,
        config,
        None,
    )
    .await
}

/// Attaches the configured CSI camera to Station's shared camera command and event queues.
pub async fn start_ov5647_with_hub<K: StationEngine>(
    normfs: Arc<NormFS>,
    engine: Arc<K>,
    settings: &station_iface::config::Ov5647Config,
    queue_id: &str,
    hub: Arc<VideoControlHub>,
) -> Result<Ov5647Handle> {
    let size =
        station_iface::config::parse_ov5647_dimension(&settings.dimension).unwrap_or_else(|| {
            if !settings.dimension.trim().is_empty() {
                log::warn!(
                    "Invalid OV5647 dimension '{}', using {DEFAULT_WIDTH}x{DEFAULT_HEIGHT}",
                    settings.dimension
                );
            }
            (DEFAULT_WIDTH, DEFAULT_HEIGHT)
        });
    let config = USBVideoConfig {
        resize_target: settings.resize_target,
        frame_skip: settings.frame_skip,
        codec: settings.codec.into(),
        keyframe_interval: settings.keyframe_interval,
        ..Default::default()
    };
    start(
        normfs,
        engine,
        size,
        u32::from(settings.frames_per_second),
        queue_id,
        config,
        Some(hub),
    )
    .await
}

#[cfg(not(target_os = "linux"))]
pub struct Ov5647Handle;

#[cfg(not(target_os = "linux"))]
impl Ov5647Handle {
    pub async fn stop(&self) {}
}

#[cfg(not(target_os = "linux"))]
async fn start<K: StationEngine>(
    _normfs: Arc<NormFS>,
    _engine: Arc<K>,
    _size: (u32, u32),
    _fps: u32,
    _queue_id: &str,
    _config: USBVideoConfig,
    _hub: Option<Arc<VideoControlHub>>,
) -> Result<Ov5647Handle> {
    Err(Ov5647Error::NotSupported(
        "OV5647 driver requires Linux with libcamera".to_owned(),
    ))
}
