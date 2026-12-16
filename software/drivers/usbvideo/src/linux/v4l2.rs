//! Optional kernel-backed USB capture. No libusb handles or driver detachment.
//! The initial backend supports single-planar MJPEG, YUYV, RGB24 and BGR24.

use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    os::{
        fd::AsRawFd,
        unix::fs::{MetadataExt, OpenOptionsExt},
    },
    path::{Path, PathBuf},
    sync::{
        Arc, Weak,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use bytes::Bytes;
use parking_lot::Mutex;
use station_iface::StationEngine;
use tokio::sync::Notify;
use v4l2r::{
    Format, PixelFormat, QueueType,
    bindings::{self, v4l2_fract, v4l2_frmivalenum, v4l2_frmsizeenum, v4l2_streamparm},
    ioctl::{
        self, BufferFlags, Capabilities, Capability, FrmIvalTypes, FrmSizeTypes, MemoryConsistency,
        PlaneMapping, QBufPlane, QBuffer, QueryBuffer, V4l2Buffer,
    },
    memory::{MemoryType, MmapHandle},
};

use crate::{
    FourCCFormat, StateTracker,
    pipeline::{CaptureResult, USBCameraDriver},
    usbvideo_proto::{
        frame::FrameStamp,
        usbvideo::{Camera, CameraFormat},
    },
};

const QUEUE: QueueType = QueueType::VideoCapture;
const SYSFS: &str = "/sys/class/video4linux";

pub(super) struct CameraV4l2Driver {
    captures: Mutex<Vec<Weak<CaptureState>>>,
}

#[derive(Default)]
struct CaptureState {
    stop: AtomicBool,
    done: AtomicBool,
    finished: Notify,
}

// The blocking worker owns this guard, so cancelling its async caller cannot
// make stop() return before the camera and its mappings have been released.
struct WorkerGuard(Arc<CaptureState>);

impl Drop for WorkerGuard {
    fn drop(&mut self) {
        self.0.done.store(true, Ordering::Release);
        self.0.finished.notify_waiters();
    }
}

struct CancelGuard(Arc<CaptureState>);

impl Drop for CancelGuard {
    fn drop(&mut self) {
        self.0.stop.store(true, Ordering::Release);
    }
}

impl CameraV4l2Driver {
    pub(super) fn new() -> Self {
        Self {
            captures: Mutex::new(Vec::new()),
        }
    }

    fn register_capture(&self) -> Arc<CaptureState> {
        let state = Arc::new(CaptureState::default());
        let mut captures = self.captures.lock();
        captures.retain(|entry| entry.strong_count() != 0);
        captures.push(Arc::downgrade(&state));
        state
    }

    pub(super) async fn discover_nodes(&self) -> Vec<CameraNode> {
        tokio::task::spawn_blocking(move || discover(Path::new(SYSFS)))
            .await
            .unwrap_or_else(|e| {
                log::error!("V4L2 discovery failed: {e}");
                Vec::new()
            })
    }
}

impl USBCameraDriver for CameraV4l2Driver {
    async fn stop(&self) {
        // Snapshot the active workers without holding the lock while waiting.
        let captures: Vec<_> = self
            .captures
            .lock()
            .iter()
            .filter_map(Weak::upgrade)
            .collect();
        for state in &captures {
            state.stop.store(true, Ordering::Release);
        }
        for state in captures {
            loop {
                let finished = state.finished.notified();
                tokio::pin!(finished);
                finished.as_mut().enable();
                if state.done.load(Ordering::Acquire) {
                    break;
                }
                finished.await;
            }
        }
    }

    async fn get_available_cameras(&self) -> Vec<Camera> {
        self.discover_nodes()
            .await
            .into_iter()
            .map(|node| node.camera)
            .collect()
    }

    async fn get_camera_formats(&self, camera: &Camera) -> Vec<CameraFormat> {
        let camera = camera.clone();
        tokio::task::spawn_blocking(move || {
            open_camera(&camera)
                .map(|fd| enumerate_formats(&fd))
                .unwrap_or_else(|e| {
                    log::warn!("V4L2 {}: {e}", camera.unique_id);
                    Vec::new()
                })
        })
        .await
        .unwrap_or_else(|e| {
            log::error!("V4L2 format enumeration failed: {e}");
            Vec::new()
        })
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &Camera,
        format: &CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        let state = self.register_capture();
        let _cancel = CancelGuard(state.clone());
        let worker = WorkerGuard(state.clone());
        let camera = camera.clone();
        let format = format.clone();
        let queue_id = queue_id.clone();
        tokio::task::spawn_blocking(move || {
            let _worker = worker;
            let mut has_frames = false;
            let result = (|| -> Result<(), String> {
                if state.stop.load(Ordering::Acquire)
                    || tracker.format_revision(&camera.unique_id) != format_revision
                {
                    return Ok(());
                }
                let fd = open_camera(&camera)?;
                let mut stream = CaptureStream::new(fd, &format)?;
                tracker
                    .set_camera_formats(camera.unique_id.clone(), stream.available_formats.clone());
                log::info!(
                    "V4L2 capture {}: {}x{} @ {}fps",
                    camera.unique_id,
                    format.width,
                    format.height,
                    format.frames_per_second
                );
                let stream_format = stream.format;
                run_capture_loop(
                    &state,
                    &tracker,
                    &camera,
                    stream_format,
                    &format,
                    format_revision,
                    &queue_id,
                    &mut has_frames,
                    || stream.next(),
                )
            })();
            CaptureResult {
                has_frames,
                error_message: result.err(),
            }
        })
        .await
        .unwrap_or_else(|e| CaptureResult {
            has_frames: false,
            error_message: Some(format!("V4L2 capture task failed: {e}")),
        })
    }
}

#[allow(clippy::too_many_arguments)]
fn run_capture_loop<K: StationEngine>(
    state: &CaptureState,
    tracker: &StateTracker<K>,
    camera: &Camera,
    stream_format: FourCCFormat,
    format: &CameraFormat,
    format_revision: u64,
    queue_id: &normfs::QueueId,
    has_frames: &mut bool,
    mut next_frame: impl FnMut() -> Result<Option<CapturedFrame>, String>,
) -> Result<(), String> {
    let mut last_frame = Instant::now();
    while !state.stop.load(Ordering::Acquire) {
        if tracker.format_revision(&camera.unique_id) != format_revision {
            log::info!("Format command received for camera {}", camera.unique_id);
            break;
        }
        let timeout = Duration::from_secs(if *has_frames { 300 } else { 5 });
        if last_frame.elapsed() > timeout {
            return Err(format!(
                "No V4L2 frames received for {} seconds",
                timeout.as_secs()
            ));
        }
        if let Some(frame) = next_frame()? {
            last_frame = Instant::now();
            *has_frames = true;
            tracker.enqueue_frame(
                queue_id,
                stream_format,
                camera,
                frame.stamp,
                format_revision,
                format.width,
                format.height,
                frame.data,
            );
        }
    }
    Ok(())
}

#[derive(Clone)]
pub(super) struct CameraNode {
    path: PathBuf,
    pub(super) camera: Camera,
    pub(super) primary: bool,
    interface: u32,
    index: u32,
}

fn attribute(path: &Path, name: &str) -> Option<String> {
    fs::read_to_string(path.join(name))
        .ok()
        .map(|s| s.trim().to_owned())
}

fn usb_identity(video_path: &Path) -> Option<CameraNode> {
    let device = fs::canonicalize(video_path.join("device")).ok()?;
    let usb = device
        .ancestors()
        .find(|path| path.join("idVendor").is_file())?;
    if super::removability::is_fixed_to_host(usb) {
        return None;
    }
    let vendor = u16::from_str_radix(&attribute(usb, "idVendor")?, 16).ok()?;
    if super::is_reserved_uvc_vendor(vendor) {
        return None;
    }
    let product = u16::from_str_radix(&attribute(usb, "idProduct")?, 16).ok()?;
    let bus: u32 = attribute(usb, "busnum")?.parse().ok()?;
    let address: u32 = attribute(usb, "devnum")?.parse().ok()?;
    let interface = device
        .ancestors()
        .find_map(|path| attribute(path, "bInterfaceNumber"))?;
    let path = Path::new("/dev").join(video_path.file_name()?);
    Some(CameraNode {
        camera: Camera {
            vendor_id: vendor.into(),
            product_id: product.into(),
            serial_number: attribute(usb, "serial").unwrap_or_default(),
            manufacturer: attribute(usb, "manufacturer").unwrap_or_default(),
            product: attribute(usb, "product").unwrap_or_default(),
            bus_number: bus,
            device_number: address,
            unique_id: path.to_string_lossy().into_owned(),
        },
        path,
        primary: false,
        interface: u32::from_str_radix(&interface, 16).ok()?,
        index: attribute(video_path, "index")?.parse().ok()?,
    })
}

fn capture_capable(caps: &Capability) -> bool {
    caps.device_caps()
        .contains(Capabilities::VIDEO_CAPTURE | Capabilities::STREAMING)
}

fn open_node(path: &Path) -> Result<File, String> {
    OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(path)
        .map_err(|e| format!("Cannot open {}: {e}", path.display()))
}

fn mark_primary_nodes(nodes: &mut [CameraNode]) {
    nodes.sort_by(|a, b| {
        (super::usb_device_key(&a.camera), a.interface, a.index).cmp(&(
            super::usb_device_key(&b.camera),
            b.interface,
            b.index,
        ))
    });
    let mut seen = HashSet::new();
    for node in nodes {
        // Only the first stream has an equivalent libuvc device. Node paths
        // remain the public IDs for both primary and additional streams.
        node.primary = seen.insert(super::usb_device_key(&node.camera));
    }
}

fn discover(sysfs: &Path) -> Vec<CameraNode> {
    let Ok(entries) = fs::read_dir(sysfs) else {
        return Vec::new();
    };
    let mut nodes: Vec<_> = entries
        .flatten()
        .filter_map(|entry| usb_identity(&entry.path()))
        .collect();
    // Mark before opening nodes: a busy/inaccessible first node must not
    // make a secondary stream acquire its libuvc route.
    mark_primary_nodes(&mut nodes);
    nodes.retain(|node| {
        let fd = match open_node(&node.path) {
            Ok(fd) => fd,
            Err(e) => {
                log::debug!("{e}");
                return false;
            }
        };
        // Use device_caps, not aggregate capabilities: UVC cameras often
        // expose a second node that carries only metadata.
        ioctl::querycap::<Capability>(&fd).is_ok_and(|caps| capture_capable(&caps))
    });
    nodes
}

fn open_camera(camera: &Camera) -> Result<File, String> {
    // Revalidate the node and USB identity on every open: videoN may have
    // been reassigned to another camera since discovery.
    let node = discover(Path::new(SYSFS))
        .into_iter()
        .find(|node| node.camera.unique_id == camera.unique_id)
        .ok_or_else(|| format!("Camera {} is unavailable or inaccessible", camera.unique_id))?;
    let fd = open_node(&node.path)?;
    // Check the device associated with the opened fd, not just its pathname:
    // videoN can be reassigned between discovery and open.
    let dev = fd.metadata().map_err(|e| e.to_string())?.rdev();
    let actual_path = fs::canonicalize(format!(
        "/sys/dev/char/{}:{}",
        libc::major(dev),
        libc::minor(dev)
    ))
    .map_err(|e| e.to_string())?;
    let actual = usb_identity(&actual_path).ok_or("Camera disappeared while opening")?;
    if !matches_opened_camera(&actual, &node, camera) {
        return Err("Camera identity changed while opening".into());
    }
    let caps: Capability = ioctl::querycap(&fd).map_err(|e| e.to_string())?;
    if !capture_capable(&caps) {
        return Err("Node no longer supports video capture".into());
    }
    Ok(fd)
}

fn matches_opened_camera(actual: &CameraNode, node: &CameraNode, camera: &Camera) -> bool {
    (
        &actual.camera.unique_id,
        actual.camera.vendor_id,
        actual.camera.product_id,
        actual.camera.bus_number,
        actual.camera.device_number,
        &actual.camera.serial_number,
        actual.interface,
        actual.index,
    ) == (
        &camera.unique_id,
        camera.vendor_id,
        camera.product_id,
        camera.bus_number,
        camera.device_number,
        &camera.serial_number,
        node.interface,
        node.index,
    )
}

fn supported_format(pixel: PixelFormat) -> Option<FourCCFormat> {
    match &pixel.to_fourcc() {
        b"MJPG" | b"JPEG" => Some(FourCCFormat::Mjpeg),
        b"YUYV" => Some(FourCCFormat::Yuv2),
        b"RGB3" => Some(FourCCFormat::Rgb),
        b"BGR3" => Some(FourCCFormat::Bgr),
        _ => None,
    }
}

fn fps(interval: &v4l2_fract) -> Option<f32> {
    if interval.numerator == 0 || interval.denominator == 0 {
        return None;
    }
    Some(interval.denominator as f32 / interval.numerator as f32)
}

pub(super) fn same_mode(a: &CameraFormat, b: &CameraFormat) -> bool {
    a.width == b.width
        && a.height == b.height
        && (a.frames_per_second - b.frames_per_second).abs() <= 0.05
        && FourCCFormat::from_fourcc_u32(a.fourcc).is_some()
        && FourCCFormat::from_fourcc_u32(a.fourcc) == FourCCFormat::from_fourcc_u32(b.fourcc)
}

struct CaptureMode {
    format: CameraFormat,
    interval: v4l2_fract,
}

impl CaptureMode {
    fn new(
        pixel: PixelFormat,
        index: u32,
        frame_index: u32,
        width: u32,
        height: u32,
        interval: v4l2_fract,
    ) -> Option<Self> {
        Some(Self {
            format: CameraFormat {
                fourcc: u32::from_be_bytes(pixel.to_fourcc()),
                index,
                frame_index,
                width,
                height,
                frames_per_second: fps(&interval)?,
                // V4L2 exposes a FourCC, not the original USB format GUID.
                guid: Bytes::new(),
            },
            interval,
        })
    }
}

fn select_mode<'a>(modes: &'a [CaptureMode], requested: &CameraFormat) -> Option<&'a CaptureMode> {
    modes
        .iter()
        .filter(|mode| same_mode(&mode.format, requested))
        .min_by(|a, b| {
            (a.format.fourcc != requested.fourcc)
                .cmp(&(b.format.fourcc != requested.fourcc))
                .then_with(|| {
                    (a.format.frames_per_second - requested.frames_per_second)
                        .abs()
                        .total_cmp(
                            &(b.format.frames_per_second - requested.frames_per_second).abs(),
                        )
                })
        })
}

fn enumerate_formats(fd: &File) -> Vec<CameraFormat> {
    enumerate_modes(fd)
        .into_iter()
        .map(|mode| mode.format)
        .collect()
}

fn enumerate_modes(fd: &File) -> Vec<CaptureMode> {
    let mut modes = Vec::new();
    for (index, desc) in ioctl::FormatIterator::new(fd, QUEUE).enumerate() {
        if supported_format(desc.pixelformat).is_none() {
            continue;
        }
        for frame_index in 0..4096 {
            let Ok(size) =
                ioctl::enum_frame_sizes::<v4l2_frmsizeenum>(fd, frame_index, desc.pixelformat)
            else {
                break;
            };
            let Some(FrmSizeTypes::Discrete(size)) = size.size() else {
                log::debug!("V4L2 range-based resolutions are not supported by this backend yet");
                break;
            };
            if size.width == 0
                || size.height == 0
                || size.width > u16::MAX.into()
                || size.height > u16::MAX.into()
            {
                continue;
            }
            if desc.pixelformat.to_fourcc() == *b"YUYV" && size.width % 2 != 0 {
                continue;
            }
            for interval_index in 0..4096 {
                let Ok(interval) = ioctl::enum_frame_intervals::<v4l2_frmivalenum>(
                    fd,
                    interval_index,
                    desc.pixelformat,
                    size.width,
                    size.height,
                ) else {
                    break;
                };
                let Some(FrmIvalTypes::Discrete(interval)) = interval.intervals() else {
                    log::debug!(
                        "V4L2 range-based frame intervals are not supported by this backend yet"
                    );
                    break;
                };
                if let Some(mode) = CaptureMode::new(
                    desc.pixelformat,
                    index as u32,
                    frame_index,
                    size.width,
                    size.height,
                    *interval,
                ) {
                    modes.push(mode);
                }
            }
        }
    }
    modes
}

struct CapturedFrame {
    data: Bytes,
    stamp: FrameStamp,
}

struct CaptureStream {
    // Mappings are dropped before the fd. Drop stops DMA before either one.
    mappings: Vec<PlaneMapping>,
    fd: File,
    started: bool,
    format: FourCCFormat,
    width: u32,
    height: u32,
    stride: u32,
    available_formats: Vec<CameraFormat>,
}

impl CaptureStream {
    fn new(mut fd: File, requested: &CameraFormat) -> Result<Self, String> {
        let caps: Capability = ioctl::querycap(&fd).map_err(|e| e.to_string())?;
        let device_path = fs::read_link(format!("/proc/self/fd/{}", fd.as_raw_fd()))
            .map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_default();
        // A failed libuvc start may hand us its backend-specific format IDs.
        // Match the actual mode, then use the kernel's own exact interval.
        let modes = enumerate_modes(&fd);
        let mode =
            select_mode(&modes, requested).ok_or("Requested V4L2 format is no longer available")?;
        // Keep the kernel's rational interval private; no reconstruction from
        // floating-point FPS and no backend payload hidden in a wire GUID.
        let interval = mode.interval;
        let requested = &mode.format;
        let pixel = PixelFormat::from_fourcc(&requested.fourcc.to_be_bytes());
        let format = supported_format(pixel).ok_or("Unsupported V4L2 pixel format")?;
        let wanted = Format {
            width: requested.width,
            height: requested.height,
            pixelformat: pixel,
            ..Default::default()
        };
        let actual: Format =
            ioctl::s_fmt(&mut fd, (QUEUE, &wanted)).map_err(|e| format!("VIDIOC_S_FMT: {e}"))?;
        // Never silently substitute the requested capture dimensions or layout.
        if actual.width != wanted.width
            || actual.height != wanted.height
            || actual.pixelformat != pixel
        {
            return Err(format!("Camera substituted V4L2 format: {actual:?}"));
        }
        let mut params: v4l2_streamparm =
            ioctl::g_parm(&fd, QUEUE).map_err(|e| format!("VIDIOC_G_PARM: {e}"))?;
        // SAFETY: params was requested for the single-planar capture queue.
        let capture = unsafe { &mut params.parm.capture };
        if capture.capability & bindings::V4L2_CAP_TIMEPERFRAME != 0 {
            capture.timeperframe = interval;
            params = ioctl::s_parm(&fd, params).map_err(|e| format!("VIDIOC_S_PARM: {e}"))?;
        }
        // SAFETY: G_PARM and S_PARM use the same capture queue type.
        let actual_fps = fps(&unsafe { params.parm.capture }.timeperframe)
            .ok_or("Invalid V4L2 frame interval")?;
        if (actual_fps - requested.frames_per_second).abs() > 0.05 {
            return Err(format!("Camera substituted V4L2 frame rate: {actual_fps}"));
        }
        let stride = actual
            .plane_fmt
            .first()
            .ok_or("Missing V4L2 plane layout")?
            .bytesperline;
        let count: usize =
            ioctl::reqbufs(&fd, QUEUE, MemoryType::Mmap, 4, MemoryConsistency::empty())
                .map_err(|e| format!("VIDIOC_REQBUFS: {e}"))?;
        if count == 0 {
            return Err("Camera allocated no V4L2 buffers".into());
        }
        let mut stream = Self {
            fd,
            mappings: Vec::new(),
            started: false,
            format,
            width: actual.width,
            height: actual.height,
            stride,
            available_formats: modes.into_iter().map(|mode| mode.format).collect(),
        };
        for index in 0..count {
            let buffer: QueryBuffer =
                ioctl::querybuf(&stream.fd, QUEUE, index).map_err(|e| e.to_string())?;
            let plane = buffer.planes.first().ok_or("Missing V4L2 buffer plane")?;
            stream.mappings.push(
                ioctl::mmap(&stream.fd, plane.mem_offset, plane.length)
                    .map_err(|e| e.to_string())?,
            );
            stream.queue(index as u32)?;
        }
        ioctl::streamon(&stream.fd, QUEUE).map_err(|e| format!("VIDIOC_STREAMON: {e}"))?;
        stream.started = true;
        log::info!(
            "Started V4L2 stream on {device_path} (driver {})",
            caps.driver
        );
        Ok(stream)
    }

    fn queue(&self, index: u32) -> Result<(), String> {
        let mut buffer = QBuffer::<MmapHandle>::new(QUEUE, index);
        buffer.planes = vec![QBufPlane::new(0)];
        ioctl::qbuf::<_, ()>(&self.fd, buffer).map_err(|e| format!("VIDIOC_QBUF: {e}"))
    }

    fn next(&mut self) -> Result<Option<CapturedFrame>, String> {
        let mut pollfd = libc::pollfd {
            fd: self.fd.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: pollfd points to one live descriptor for the duration of poll.
        let ready = unsafe { libc::poll(&mut pollfd, 1, 200) };
        if ready < 0 {
            let error = std::io::Error::last_os_error();
            if error.kind() == std::io::ErrorKind::Interrupted {
                return Ok(None);
            }
            return Err(format!("V4L2 poll: {error}"));
        }
        if ready == 0 {
            return Ok(None);
        }
        if pollfd.revents & (libc::POLLHUP | libc::POLLNVAL | libc::POLLERR) != 0 {
            return Err("V4L2 capture device disconnected or reported a polling error".into());
        }
        let buffer: V4l2Buffer = match ioctl::dqbuf(&self.fd, QUEUE) {
            Ok(buffer) => buffer,
            Err(ioctl::IoctlConvertError::IoctlError(ioctl::DqBufIoctlError::NotReady)) => {
                return Ok(None);
            }
            Err(e) => return Err(format!("VIDIOC_DQBUF: {e}")),
        };
        let result = (|| {
            if buffer.flags().contains(BufferFlags::ERROR) {
                return Ok(None);
            }
            let mapping = self
                .mappings
                .get(buffer.index() as usize)
                .ok_or("Invalid V4L2 buffer index")?;
            let bytesused = *buffer.get_first_plane().bytesused as usize;
            let data = mapping
                .as_ref()
                .get(..bytesused)
                .ok_or("V4L2 frame exceeds its buffer")?;
            if data.is_empty() {
                return Ok(None);
            }
            let data = packed_frame(data, self.format, self.width, self.height, self.stride)?;
            let timestamp = buffer.timestamp();
            let monotonic = clock_monotonic_ns();
            let now = normfs_time::Stamp::now();
            let kernel_ns = u64::try_from(timestamp.tv_sec)
                .ok()
                .and_then(|secs| secs.checked_mul(1_000_000_000))
                .zip(
                    u64::try_from(timestamp.tv_usec)
                        .ok()
                        .filter(|usecs| *usecs < 1_000_000),
                )
                .and_then(|(secs, usecs)| secs.checked_add(usecs * 1000));
            let timestamp_type = buffer.flags().bits() & bindings::V4L2_BUF_FLAG_TIMESTAMP_MASK;
            let kernel_ns = (timestamp_type == bindings::V4L2_BUF_FLAG_TIMESTAMP_MONOTONIC)
                .then_some(kernel_ns)
                .flatten();
            let stamp = frame_stamp(kernel_ns, monotonic, now, buffer.sequence());
            Ok(Some(CapturedFrame { data, stamp }))
        })();
        self.queue(buffer.index())?;
        result
    }
}

impl Drop for CaptureStream {
    fn drop(&mut self) {
        if self.started
            && let Err(e) = ioctl::streamoff(&self.fd, QUEUE)
        {
            log::debug!("V4L2 STREAMOFF during cleanup: {e}");
        }
    }
}

fn packed_frame(
    data: &[u8],
    format: FourCCFormat,
    width: u32,
    height: u32,
    stride: u32,
) -> Result<Bytes, String> {
    if format == FourCCFormat::Mjpeg {
        return Ok(Bytes::copy_from_slice(data));
    }
    let bpp = match format {
        FourCCFormat::Yuv2 => 2,
        FourCCFormat::Rgb | FourCCFormat::Bgr => 3,
        _ => return Err("Unsupported V4L2 raw layout".into()),
    };
    let row = (width as usize)
        .checked_mul(bpp)
        .ok_or("V4L2 row size overflow")?;
    let stride = if stride == 0 { row } else { stride as usize };
    if row == 0 || height == 0 || stride < row {
        return Err("Invalid V4L2 row stride".into());
    }
    let required = stride
        .checked_mul(height as usize - 1)
        .and_then(|n| n.checked_add(row))
        .ok_or("V4L2 frame size overflow")?;
    if data.len() < required {
        return Err("Truncated V4L2 raw frame".into());
    }
    let mut packed = Vec::with_capacity(row * height as usize);
    for y in 0..height as usize {
        packed.extend_from_slice(&data[y * stride..y * stride + row]);
    }
    Ok(packed.into())
}

fn clock_monotonic_ns() -> Option<u64> {
    let mut ts = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: ts is a valid writable timespec.
    if unsafe { libc::clock_gettime(libc::CLOCK_MONOTONIC, &mut ts) } != 0 {
        return None;
    }
    Some(
        (ts.tv_sec as u64)
            .saturating_mul(1_000_000_000)
            .saturating_add(ts.tv_nsec as u64),
    )
}

fn frame_stamp(
    kernel_ns: Option<u64>,
    monotonic_now: Option<u64>,
    now: normfs_time::Stamp,
    sequence: u32,
) -> FrameStamp {
    // V4L2's MONOTONIC clock excludes suspend; Station uses BOOTTIME. Translate
    // the frame's age into both Station clocks instead of mixing clock epochs.
    // Unknown/invalid timestamps use dequeue time rather than an assumed epoch.
    let age = kernel_ns
        .filter(|stamp| *stamp != 0)
        .zip(monotonic_now)
        .and_then(|(stamp, current)| current.checked_sub(stamp))
        .unwrap_or(0);
    FrameStamp {
        monotonic_stamp_ns: now.monotonic_stamp_ns.saturating_sub(age),
        local_stamp_ns: now.local_stamp_ns.saturating_sub(age),
        app_start_id: now.app_start_id,
        index: sequence.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct SysfsFixture(PathBuf);

    impl SysfsFixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "norma-v4l2-{}-{}",
                std::process::id(),
                normfs_time::local_stamp_ns()
            ));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn node(
            &self,
            name: &str,
            (bus, address): (u32, u32),
            interface: u32,
            index: u32,
            vendor: &str,
            removable: &str,
        ) -> PathBuf {
            let usb = self.0.join(format!("usb-{bus}-{address}"));
            let iface = usb.join(format!("interface-{interface}"));
            fs::create_dir_all(&iface).unwrap();
            for (name, value) in [
                ("idVendor", vendor.to_owned()),
                ("idProduct", "abcd".into()),
                ("busnum", bus.to_string()),
                ("devnum", address.to_string()),
                ("serial", "identical-serial".into()),
                ("removable", removable.into()),
            ] {
                fs::write(usb.join(name), value).unwrap();
            }
            fs::write(iface.join("bInterfaceNumber"), format!("{interface:02x}")).unwrap();
            let node = self.0.join(name);
            fs::create_dir_all(&node).unwrap();
            fs::write(node.join("index"), index.to_string()).unwrap();
            std::os::unix::fs::symlink(iface, node.join("device")).unwrap();
            node
        }
    }

    impl Drop for SysfsFixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn identical_cameras_and_extra_nodes_keep_distinct_ids() {
        let sysfs = SysfsFixture::new();
        let paths = [
            sysfs.node("video9", (1, 2), 0, 0, "1234", "removable"),
            sysfs.node("video0", (1, 3), 0, 0, "1234", "removable"),
            sysfs.node("video4", (1, 2), 2, 0, "1234", "removable"),
            sysfs.node("video7", (1, 2), 0, 1, "1234", "removable"),
        ];
        let mut nodes: Vec<_> = paths
            .iter()
            .rev()
            .map(|path| usb_identity(path).unwrap())
            .collect();
        mark_primary_nodes(&mut nodes);
        let ids: HashSet<_> = nodes
            .iter()
            .map(|node| node.camera.unique_id.as_str())
            .collect();
        assert_eq!(ids.len(), 4);
        assert_eq!(
            ids,
            HashSet::from(["/dev/video9", "/dev/video0", "/dev/video4", "/dev/video7"])
        );
        assert!(
            nodes
                .iter()
                .find(|node| node.path == Path::new("/dev/video9"))
                .unwrap()
                .primary
        );
        // Filtering an inaccessible/metadata node cannot change the other
        // node IDs or route a secondary stream through libuvc.
        nodes.retain(|node| node.path != Path::new("/dev/video9"));
        assert!(
            nodes
                .iter()
                .filter(|node| node.camera.device_number == 2)
                .all(|node| !node.primary)
        );
        assert_eq!(
            nodes
                .iter()
                .map(|node| node.camera.unique_id.as_str())
                .collect::<HashSet<_>>(),
            HashSet::from(["/dev/video0", "/dev/video4", "/dev/video7"])
        );
    }

    #[test]
    fn reused_node_path_cannot_open_another_camera() {
        let sysfs = SysfsFixture::new();
        let path = sysfs.node("video0", (1, 2), 0, 0, "1234", "removable");
        let node = usb_identity(&path).unwrap();
        let expected = node.camera.clone();
        assert!(matches_opened_camera(&node, &node, &expected));
        let usb = sysfs.0.join("usb-1-2");
        fs::write(usb.join("devnum"), "3").unwrap();
        let replacement = usb_identity(&path).unwrap();
        assert_eq!(replacement.camera.unique_id, expected.unique_id);
        assert!(!matches_opened_camera(&replacement, &node, &expected));
        // The same physical camera on another video node is also distinct.
        let other = sysfs.node("video2", (1, 2), 0, 0, "1234", "removable");
        assert!(!matches_opened_camera(
            &usb_identity(&other).unwrap(),
            &node,
            &expected
        ));
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn backend_discovery_matches_usb_identity_without_duplicate_cameras() {
        let sysfs = SysfsFixture::new();
        let paths = [
            sysfs.node("video9", (1, 2), 0, 0, "1234", "removable"),
            sysfs.node("video0", (1, 3), 0, 0, "1234", "removable"),
            sysfs.node("video4", (1, 2), 2, 0, "1234", "removable"),
        ];
        let mut nodes: Vec<_> = paths
            .iter()
            .map(|path| usb_identity(path).unwrap())
            .collect();
        mark_primary_nodes(&mut nodes);
        let direct = nodes
            .iter()
            .filter(|node| node.primary)
            .map(|node| Camera {
                unique_id: format!("4660:43981:1:{}", node.camera.device_number),
                ..node.camera.clone()
            })
            .collect();
        let mut discovery = super::super::CameraDiscovery::default();
        let cameras = discovery.merge(nodes, direct, |_| true);
        assert_eq!(cameras.len(), 3);
        assert_eq!(
            cameras
                .iter()
                .map(|camera| camera.unique_id.as_str())
                .collect::<HashSet<_>>(),
            HashSet::from(["4660:43981:1:2", "4660:43981:1:3", "/dev/video4"])
        );
        for camera in cameras {
            assert_eq!(
                discovery.allows_direct_capture(&camera),
                camera.unique_id != "/dev/video4"
            );
        }
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn direct_capture_retains_usb_id_while_kernel_driver_is_detached() {
        let sysfs = SysfsFixture::new();
        let path = sysfs.node("video0", (1, 2), 0, 0, "1234", "removable");
        let mut nodes = vec![usb_identity(&path).unwrap()];
        mark_primary_nodes(&mut nodes);
        let direct = Camera {
            unique_id: "4660:43981:1:2".into(),
            ..nodes[0].camera.clone()
        };
        let mut discovery = super::super::CameraDiscovery::default();
        let initial = discovery.merge(nodes, vec![direct.clone()], |_| true);
        assert_eq!(initial.len(), 1);
        assert_eq!(initial[0].unique_id, "4660:43981:1:2");
        let detached = discovery.merge(Vec::new(), vec![direct.clone()], |_| true);
        assert_eq!(detached.len(), 1);
        assert_eq!(detached[0].unique_id, "4660:43981:1:2");
        assert!(discovery.allows_direct_capture(&detached[0]));
        assert!(discovery.merge(Vec::new(), Vec::new(), |_| true).is_empty());
        let direct_only = discovery.merge(Vec::new(), vec![direct], |_| true);
        assert_eq!(direct_only[0].unique_id, "4660:43981:1:2");
        assert!(discovery.allows_direct_capture(&direct_only[0]));
    }

    #[cfg(feature = "libuvc")]
    fn primary_pair(sysfs: &SysfsFixture, name: &str, address: u32) -> (CameraNode, Camera) {
        let path = sysfs.node(name, (1, address), 0, 0, "1234", "removable");
        let mut node = usb_identity(&path).unwrap();
        node.primary = true;
        let direct = Camera {
            unique_id: format!("4660:43981:1:{address}"),
            ..node.camera.clone()
        };
        (node, direct)
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn inaccessible_usb_uses_only_v4l2_until_disconnection() {
        let sysfs = SysfsFixture::new();
        let (node, direct) = primary_pair(&sysfs, "video0", 2);
        let mut discovery = super::super::CameraDiscovery::default();
        let cameras = discovery.merge(vec![node.clone()], vec![direct.clone()], |_| false);
        assert_eq!(cameras.len(), 1);
        assert_eq!(cameras[0].unique_id, "/dev/video0");
        // A permission change must not start libuvc alongside active V4L2 capture.
        let cameras = discovery.merge(vec![node.clone()], vec![direct.clone()], |_| true);
        assert_eq!(cameras.len(), 1);
        assert_eq!(cameras[0].unique_id, "/dev/video0");
        assert!(discovery.merge(vec![], vec![], |_| true).is_empty());
        let cameras = discovery.merge(vec![node], vec![direct.clone()], |_| true);
        assert_eq!(cameras[0].unique_id, direct.unique_id);
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn fallback_publishes_node_id_only_after_old_camera_finishes() {
        let sysfs = SysfsFixture::new();
        let (node, direct) = primary_pair(&sysfs, "video0", 2);
        let mut discovery = super::super::CameraDiscovery::default();
        discovery.merge(vec![node.clone()], vec![direct.clone()], |_| true);
        discovery.request_fallback(
            &direct,
            super::super::V4l2Fallback {
                camera: node.camera.clone(),
                formats: vec![],
            },
        );
        assert!(discovery.needs_rediscovery(&direct));
        let pending = discovery.merge(vec![node.clone()], vec![direct.clone()], |_| true);
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].unique_id, direct.unique_id);
        discovery.finish_camera(&direct, |_| {});
        assert!(!discovery.needs_rediscovery(&direct));
        let ready = discovery.merge(vec![node], vec![direct], |_| true);
        assert_eq!(ready.len(), 1);
        assert_eq!(ready[0].unique_id, "/dev/video0");
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn reused_node_does_not_hide_an_active_direct_camera() {
        let sysfs = SysfsFixture::new();
        let (node_a, direct_a) = primary_pair(&sysfs, "video0", 2);
        let (_, direct_b) = primary_pair(&sysfs, "video2", 3);
        let mut discovery = super::super::CameraDiscovery::default();
        discovery.merge(vec![node_a.clone()], vec![direct_a.clone()], |_| true);
        // libuvc detaches A; B then gets A's old node number and uses V4L2.
        let node_b = CameraNode {
            camera: Camera {
                unique_id: "/dev/video0".into(),
                ..direct_b.clone()
            },
            ..node_a
        };
        let cameras = discovery.merge(vec![node_b], vec![direct_a.clone(), direct_b], |camera| {
            camera.device_number == 2
        });
        assert_eq!(cameras.len(), 2);
        assert_eq!(
            cameras
                .iter()
                .map(|camera| camera.unique_id.as_str())
                .collect::<HashSet<_>>(),
            HashSet::from([direct_a.unique_id.as_str(), "/dev/video0"])
        );
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn unavailable_primary_backend_can_be_reconsidered_after_permissions_change() {
        let sysfs = SysfsFixture::new();
        let (mut secondary, direct) = primary_pair(&sysfs, "video4", 2);
        secondary.primary = false;
        let mut discovery = super::super::CameraDiscovery::default();
        assert!(
            discovery
                .merge(vec![], vec![direct.clone()], |_| false)
                .is_empty()
        );
        let secondary_only =
            discovery.merge(vec![secondary.clone()], vec![direct.clone()], |_| false);
        assert_eq!(secondary_only.len(), 1);
        assert_eq!(secondary_only[0].unique_id, secondary.camera.unique_id);
        let accessible = discovery.merge(vec![secondary], vec![direct.clone()], |_| true);
        assert_eq!(accessible.len(), 2);
        assert!(
            accessible
                .iter()
                .any(|camera| camera.unique_id == direct.unique_id)
        );
    }

    #[cfg(feature = "libuvc")]
    #[test]
    fn lost_usb_descriptor_access_still_allows_fallback() {
        let sysfs = SysfsFixture::new();
        let (node, direct) = primary_pair(&sysfs, "video0", 2);
        let mut discovery = super::super::CameraDiscovery::default();
        discovery.merge(vec![node.clone()], vec![direct.clone()], |_| true);
        let cameras = discovery.merge(vec![node], vec![], |_| false);
        // Keep the old ID available for its worker to select and finish fallback.
        assert_eq!(cameras.len(), 1);
        assert_eq!(cameras[0].unique_id, direct.unique_id);
    }

    #[cfg(feature = "libuvc")]
    #[tokio::test]
    async fn fallback_preserves_controls_with_backend_specific_format_ids() {
        struct Engine;
        impl StationEngine for Engine {
            fn register_queue(
                &self,
                _: &normfs::QueueId,
                _: station_iface::iface_proto::drivers::QueueDataType,
                _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
            ) {
            }
        }
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-fallback-control-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns()
        ));
        let normfs = Arc::new(
            normfs::NormFS::new(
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
        let tracker = StateTracker::new(normfs.clone(), Arc::new(Engine), Default::default());
        let old_id = "4660:43981:1:2";
        let new_id = "/dev/video0";
        let old_format = CameraFormat {
            fourcc: u32::from_be_bytes(*b"YUY2"),
            index: 2,
            frame_index: 1,
            width: 640,
            height: 480,
            frames_per_second: 30.00003,
            guid: Bytes::from_static(b"USB format GUID"),
        };
        let new_format = CameraFormat {
            fourcc: u32::from_be_bytes(*b"YUYV"),
            index: 1,
            frame_index: 0,
            guid: Bytes::new(),
            frames_per_second: 30.0,
            ..old_format.clone()
        };
        let fallback = super::super::V4l2Fallback {
            camera: Camera {
                unique_id: new_id.into(),
                ..Default::default()
            },
            formats: vec![
                CameraFormat {
                    frames_per_second: 30.03,
                    ..new_format.clone()
                },
                new_format.clone(),
            ],
        };
        tracker.set_manual_format_with_options(old_id.into(), old_format.clone(), 2, 480);
        fallback.transfer_control(&tracker, old_id);
        let (mode, revision) = tracker.format_control_snapshot(new_id);
        let crate::state::FormatControlMode::Manual {
            format: manual,
            frame_skip,
            resize_target,
        } = mode
        else {
            panic!("lost manual selection");
        };
        assert_eq!(manual, new_format);
        assert_eq!(frame_skip, 2);
        assert_eq!(resize_target, 480);
        assert_eq!(
            crate::converters::select_manual_camera_format(&fallback.formats, &manual).formats,
            vec![new_format]
        );
        assert!(matches!(tracker.format_control_snapshot(old_id).0,
            crate::state::FormatControlMode::Manual { format, frame_skip: 2, resize_target: 480 } if format == old_format));
        tracker.set_none_format(old_id.into());
        fallback.transfer_control(&tracker, old_id);
        assert!(matches!(
            tracker.format_control_snapshot(new_id).0,
            crate::state::FormatControlMode::None
        ));
        assert!(tracker.format_revision(new_id) > revision);
        tracker.set_auto_format(old_id);
        fallback.transfer_control(&tracker, old_id);
        assert!(matches!(
            tracker.format_control_snapshot(new_id).0,
            crate::state::FormatControlMode::Auto
        ));
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn discovery_excludes_camera_fixed_to_root_hub() {
        let sysfs = SysfsFixture::new();
        fs::write(sysfs.0.join("idVendor"), "1d6b").unwrap();
        fs::write(sysfs.0.join("devpath"), "0").unwrap();
        let camera = sysfs.node("video0", (1, 2), 0, 0, "1234", "fixed");
        assert!(usb_identity(&camera).is_none());
    }

    #[test]
    fn discovery_keeps_fixed_cameras_but_excludes_hikmicro() {
        let sysfs = SysfsFixture::new();
        // The Orbbec RGB camera reports a fixed port inside its external hub.
        let orbbec = sysfs.node("video0", (3, 10), 0, 0, "2bc5", "fixed");
        fs::write(sysfs.0.join("usb-3-10/idProduct"), "050f").unwrap();
        let camera = usb_identity(&orbbec)
            .expect("a fixed USB port must not hide an external camera")
            .camera;
        assert_eq!(camera.unique_id, "/dev/video0");
        assert_eq!((camera.vendor_id, camera.product_id), (0x2bc5, 0x050f));
        let external = sysfs.node("video2", (1, 3), 0, 0, "1234", "removable");
        assert!(usb_identity(&external).is_some());
        let unknown = sysfs.node("video3", (1, 5), 0, 0, "1234", "unknown");
        assert!(usb_identity(&unknown).is_some());
        let device = fs::canonicalize(unknown.join("device")).unwrap();
        fs::remove_file(device.parent().unwrap().join("removable")).unwrap();
        assert!(usb_identity(&unknown).is_some());
        let thermal = sysfs.node("video4", (1, 4), 0, 0, "2bdf", "removable");
        assert!(usb_identity(&thermal).is_none());
    }

    #[test]
    fn metadata_nodes_do_not_inherit_device_capture_capabilities() {
        let raw = bindings::v4l2_capability {
            capabilities: (Capabilities::DEVICE_CAPS
                | Capabilities::VIDEO_CAPTURE
                | Capabilities::STREAMING
                | Capabilities::META_CAPTURE)
                .bits(),
            device_caps: (Capabilities::META_CAPTURE | Capabilities::STREAMING).bits(),
            ..Default::default()
        };
        assert!(!capture_capable(&Capability::from(raw)));
        let capture = bindings::v4l2_capability {
            device_caps: (Capabilities::VIDEO_CAPTURE | Capabilities::STREAMING).bits(),
            ..raw
        };
        assert!(capture_capable(&Capability::from(capture)));
    }

    #[test]
    fn backend_format_ids_do_not_prevent_equivalent_mode_fallback() {
        let direct = CameraFormat {
            width: 640,
            height: 480,
            frames_per_second: 30.0,
            fourcc: u32::from_be_bytes(*b"YUY2"),
            index: 1,
            frame_index: 2,
            guid: vec![0; 16].into(),
        };
        let kernel = CameraFormat {
            fourcc: u32::from_be_bytes(*b"YUYV"),
            index: 0,
            frame_index: 0,
            guid: Bytes::new(),
            ..direct.clone()
        };
        assert!(same_mode(&direct, &kernel));
        assert!(!same_mode(
            &direct,
            &CameraFormat {
                frames_per_second: 15.0,
                ..kernel.clone()
            }
        ));
        assert!(!same_mode(
            &direct,
            &CameraFormat {
                width: 1280,
                ..kernel.clone()
            }
        ));
        assert!(!same_mode(
            &direct,
            &CameraFormat {
                fourcc: u32::from_be_bytes(*b"MJPG"),
                ..kernel
            }
        ));
    }

    #[test]
    fn wire_formats_leave_guid_empty_and_select_the_exact_private_interval() {
        use prost::Message;

        let modes: Vec<_> = [(1001, 30000), (1, 30)]
            .into_iter()
            .map(|(numerator, denominator)| {
                CaptureMode::new(
                    PixelFormat::from_fourcc(b"MJPG"),
                    0,
                    0,
                    640,
                    480,
                    v4l2_fract {
                        numerator,
                        denominator,
                    },
                )
                .unwrap()
            })
            .collect();
        for mode in &modes {
            // Simulate a format advertised to the viewer and sent back in a
            // manual selection. The exact fraction must not depend on GUID.
            let request = CameraFormat::decode(mode.format.encode_to_vec().as_slice()).unwrap();
            assert!(request.guid.is_empty());
            let selected = select_mode(&modes, &request).unwrap();
            assert_eq!(selected.interval.numerator, mode.interval.numerator);
            assert_eq!(selected.interval.denominator, mode.interval.denominator);
        }
        // A libuvc fallback may use a rounded nominal rate and foreign IDs.
        let direct = CameraFormat {
            index: 1,
            frame_index: 5,
            frames_per_second: 30.00003,
            ..modes[1].format.clone()
        };
        let selected = select_mode(&modes, &direct).unwrap();
        assert_eq!(selected.interval.numerator, 1);
        assert_eq!(selected.interval.denominator, 30);
    }

    #[test]
    fn packed_frames_strip_padding_and_reject_truncation() {
        let data = [1, 2, 3, 4, 99, 99, 5, 6, 7, 8];
        assert_eq!(
            packed_frame(&data, FourCCFormat::Yuv2, 2, 2, 6)
                .unwrap()
                .as_ref(),
            &[1, 2, 3, 4, 5, 6, 7, 8]
        );
        assert!(packed_frame(&data[..9], FourCCFormat::Yuv2, 2, 2, 6).is_err());
        assert!(packed_frame(&data, FourCCFormat::Yuv2, 2, 2, 3).is_err());
        assert_eq!(
            packed_frame(&[1, 2, 3, 0, 4, 5, 6], FourCCFormat::Rgb, 1, 2, 4)
                .unwrap()
                .as_ref(),
            &[1, 2, 3, 4, 5, 6]
        );
        assert_eq!(
            packed_frame(&data, FourCCFormat::Mjpeg, 640, 480, 0)
                .unwrap()
                .as_ref(),
            &data
        );
    }

    #[test]
    fn timestamps_account_for_suspend_and_unknown_clock_sources() {
        let now = normfs_time::Stamp {
            monotonic_stamp_ns: 10_000,
            local_stamp_ns: 100_000,
            app_start_id: 42,
        };
        let stamp = frame_stamp(Some(2_000), Some(3_000), now, 7);
        assert_eq!(stamp.monotonic_stamp_ns, 9_000);
        assert_eq!(stamp.local_stamp_ns, 99_000);
        assert_eq!(stamp.app_start_id, 42);
        assert_eq!(stamp.index, 7);
        for invalid in [None, Some(0), Some(4_000)] {
            assert_eq!(
                frame_stamp(invalid, Some(3_000), now, 0).monotonic_stamp_ns,
                10_000
            );
        }
    }

    #[tokio::test]
    async fn stop_waits_for_worker_cleanup_but_allows_the_next_generation() {
        let driver = Arc::new(CameraV4l2Driver::new());
        let state = driver.register_capture();
        let worker = WorkerGuard(state.clone());
        let stopping = driver.clone();
        let task = tokio::spawn(async move { stopping.stop().await });
        tokio::time::timeout(Duration::from_secs(1), async {
            while !state.stop.load(Ordering::Acquire) {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        assert!(!task.is_finished());
        let next = driver.register_capture();
        assert!(!next.stop.load(Ordering::Acquire));
        drop(worker);
        tokio::time::timeout(Duration::from_secs(1), task)
            .await
            .unwrap()
            .unwrap();
        assert!(!next.stop.load(Ordering::Acquire));
    }

    #[test]
    fn cancelling_the_caller_does_not_report_worker_completion() {
        let state = Arc::new(CaptureState::default());
        let worker = WorkerGuard(state.clone());
        drop(CancelGuard(state.clone()));
        assert!(state.stop.load(Ordering::Acquire));
        assert!(!state.done.load(Ordering::Acquire));
        drop(worker);
        assert!(state.done.load(Ordering::Acquire));
    }

    #[tokio::test]
    async fn format_command_ends_only_the_target_v4l2_capture_promptly() {
        struct Engine;
        impl StationEngine for Engine {
            fn register_queue(
                &self,
                _: &normfs::QueueId,
                _: station_iface::iface_proto::drivers::QueueDataType,
                _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
            ) {
            }
        }
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-v4l2-per-camera-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns()
        ));
        let normfs = Arc::new(
            normfs::NormFS::new(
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
        let tracker = Arc::new(StateTracker::new(
            normfs.clone(),
            Arc::new(Engine),
            crate::USBVideoConfig {
                resize_target: 0,
                ..Default::default()
            },
        ));
        let driver = Arc::new(CameraV4l2Driver::new());
        let format = CameraFormat {
            fourcc: u32::from_be_bytes(*b"RGB3"),
            width: 16,
            height: 16,
            frames_per_second: 30.0,
            ..Default::default()
        };

        let spawn_worker = |id: &str| {
            let state = driver.register_capture();
            let worker = WorkerGuard(state.clone());
            let tracker = tracker.clone();
            let normfs = normfs.clone();
            let camera = Camera {
                unique_id: id.into(),
                ..Default::default()
            };
            let format = format.clone();
            let queue = normfs.resolve(&format!("usbvideo/{}", id.trim_start_matches("/dev/")));
            let delivered = Arc::new(std::sync::atomic::AtomicUsize::new(0));
            let delivered_out = delivered.clone();
            let state_out = state.clone();
            let handle = tokio::spawn(async move {
                normfs.ensure_queue_exists_for_write(&queue).await.unwrap();
                let revision = tracker.format_revision(&camera.unique_id);
                tokio::task::spawn_blocking(move || {
                    let _worker = worker;
                    let mut has_frames = false;
                    let mut seq = 0u64;
                    let res = run_capture_loop(
                        &state,
                        &tracker,
                        &camera,
                        FourCCFormat::Rgb,
                        &format,
                        revision,
                        &queue,
                        &mut has_frames,
                        || {
                            std::thread::sleep(Duration::from_millis(10));
                            // Deliver one initial frame, then stay idle as a
                            // poll timeout would so stopping cannot rely on a
                            // frame arrival or error.
                            if seq == 0 {
                                seq += 1;
                                delivered.fetch_add(1, Ordering::Release);
                                Ok(Some(CapturedFrame {
                                    data: Bytes::from_static(&[64u8; 16 * 16 * 3]),
                                    stamp: FrameStamp {
                                        monotonic_stamp_ns: 1_000,
                                        local_stamp_ns: 1_000,
                                        app_start_id: 1,
                                        index: 0,
                                    },
                                }))
                            } else {
                                Ok(None)
                            }
                        },
                    );
                    (has_frames, res)
                })
                .await
                .unwrap()
            });
            (state_out, delivered_out, handle)
        };

        let (_state_a, delivered_a, worker_a) = spawn_worker("/dev/video0");
        let (state_b, delivered_b, worker_b) = spawn_worker("/dev/video2");

        tokio::time::timeout(Duration::from_secs(2), async {
            while delivered_a.load(Ordering::Acquire) == 0
                || delivered_b.load(Ordering::Acquire) == 0
            {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();

        // A format command for video0 stops video0 promptly without an error,
        // even while no further frames arrive, and leaves video2 untouched.
        tracker.set_manual_format("/dev/video0".into(), format.clone());
        let (has_frames_a, res_a) = tokio::time::timeout(Duration::from_secs(1), worker_a)
            .await
            .expect("target V4L2 capture did not stop promptly on format revision change")
            .unwrap();
        assert!(has_frames_a);
        assert_eq!(res_a, Ok(()));
        assert!(!state_b.stop.load(Ordering::Acquire));
        assert!(!worker_b.is_finished());

        // Shutdown still stops all remaining V4L2 captures.
        driver.stop().await;
        let (has_frames_b, res_b) = tokio::time::timeout(Duration::from_secs(1), worker_b)
            .await
            .unwrap()
            .unwrap();
        assert!(has_frames_b);
        assert_eq!(res_b, Ok(()));

        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn stale_format_revision_skips_v4l2_device_open() {
        struct Engine;
        impl StationEngine for Engine {
            fn register_queue(
                &self,
                _: &normfs::QueueId,
                _: station_iface::iface_proto::drivers::QueueDataType,
                _: Vec<station_iface::iface_proto::envelope::QueueOpt>,
            ) {
            }
        }
        let dir = std::env::temp_dir().join(format!(
            "usbvideo-v4l2-stale-rev-{}-{}",
            std::process::id(),
            normfs_time::local_stamp_ns()
        ));
        let normfs = Arc::new(
            normfs::NormFS::new(dir.clone(), normfs::NormFsSettings::default())
                .await
                .unwrap(),
        );
        let tracker = Arc::new(StateTracker::new(
            normfs.clone(),
            Arc::new(Engine),
            Default::default(),
        ));
        let driver = CameraV4l2Driver::new();
        let camera = Camera {
            unique_id: "/dev/video-nonexistent".into(),
            ..Default::default()
        };
        let format = CameraFormat {
            fourcc: u32::from_be_bytes(*b"MJPG"),
            width: 640,
            height: 480,
            frames_per_second: 30.0,
            ..Default::default()
        };
        let queue = normfs.resolve("usbvideo/nonexistent");
        tracker.set_none_format(camera.unique_id.clone());
        let result = driver
            .run_capture(tracker, &camera, &format, 0, &queue)
            .await;
        assert!(!result.has_frames);
        assert!(result.error_message.is_none());
        normfs.close().await.unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "captures hardware; set NORMA_V4L2_TEST_DEVICE to an explicitly selected video node"]
    fn hardware_capture_and_reopen() {
        let path = std::env::var("NORMA_V4L2_TEST_DEVICE")
            .expect("Set NORMA_V4L2_TEST_DEVICE=/dev/videoN");
        for _ in 0..2 {
            let fd = open_node(Path::new(&path)).unwrap();
            let formats = enumerate_formats(&fd);
            let format = formats
                .iter()
                .find(|format| {
                    FourCCFormat::from_fourcc_u32(format.fourcc) == Some(FourCCFormat::Mjpeg)
                })
                .or_else(|| formats.first())
                .expect("No supported discrete capture mode");
            let mut stream = CaptureStream::new(fd, format).unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            let mut count = 0;
            while count < 3 {
                assert!(Instant::now() < deadline, "No frames within five seconds");
                if let Some(frame) = stream.next().unwrap() {
                    crate::converters::convert_frame_to_rgb(
                        format.width as u16,
                        format.height as u16,
                        stream.format,
                        frame.data,
                        0,
                    )
                    .expect("Captured frame must decode");
                    assert!(frame.stamp.monotonic_stamp_ns > 0);
                    count += 1;
                }
            }
        }
    }
}
