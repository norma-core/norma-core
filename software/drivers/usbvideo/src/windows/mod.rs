mod ffi;

use bytes::Bytes;
use station_iface::StationEngine;
use std::ffi::{CStr, CString};
use std::future::Future;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};
use tokio::sync::{Notify, broadcast};

use crate::{
    converters::FourCCFormat,
    pipeline::{CaptureResult, USBCameraDriver},
    state::StateTracker,
    usbvideo_proto::{frame::FrameStamp, usbvideo},
};

const DEVICES_MAX: usize = 32;
const FORMATS_MAX: usize = 512;

/// COM and Media Foundation for the calling thread, undone on drop.
struct MfThread;

impl MfThread {
    fn new() -> Result<Self, i32> {
        // SAFETY: paired with nc_mf_thread_done in drop, on the same thread.
        match unsafe { ffi::nc_mf_thread_init() } {
            0 => Ok(MfThread),
            hr => Err(hr),
        }
    }
}

impl Drop for MfThread {
    fn drop(&mut self) {
        // SAFETY: nc_mf_thread_init succeeded on this thread.
        unsafe { ffi::nc_mf_thread_done() };
    }
}

fn c_str(bytes: &[std::os::raw::c_char]) -> String {
    // SAFETY: the shim always NUL-terminates within the array.
    unsafe { CStr::from_ptr(bytes.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

/// USB vid and pid from a symbolic link such as `\\?\usb#vid_046d&pid_085b&mi_00#...`.
fn usb_ids(link: &str) -> (u32, u32) {
    let lower = link.to_ascii_lowercase();
    let hex = |key: &str| {
        lower
            .find(key)
            .and_then(|at| lower.get(at + key.len()..at + key.len() + 4))
            .and_then(|s| u32::from_str_radix(s, 16).ok())
            .unwrap_or(0)
    };
    (hex("vid_"), hex("pid_"))
}

/// Why a camera is left out, as the macOS and Linux drivers leave out built-in
/// and phone cameras, or None to record it. `in_pc` asks Windows whether the
/// device is part of this computer (1 yes, 0 no, negative unknown); it is only
/// asked for USB cameras.
fn skip_reason(link: &str, in_pc: impl FnOnce() -> i32) -> Option<&'static str> {
    // Media Foundation also lists software cameras: Phone Link and other virtual
    // cameras (\\?\swd#...), network cameras, and built-in MIPI sensors.
    if !link.to_ascii_lowercase().starts_with(r"\\?\usb#") {
        return Some("not a USB camera (virtual, network or built-in sensor)");
    }
    match in_pc() {
        1 => Some("built into this computer"),
        // Unknown keeps the camera, as on Linux.
        code => {
            if code < 0 {
                log::debug!("Cannot tell whether {link} is built in: CONFIGRET {}", -code);
            }
            None
        }
    }
}

/// Logs a skipped camera the first time it is seen, rather than on every scan.
fn log_skip_once(name: &str, link: &str, reason: &str) {
    static LOGGED: Mutex<Vec<String>> = Mutex::new(Vec::new());
    let mut logged = LOGGED.lock().unwrap_or_else(PoisonError::into_inner);
    if !logged.iter().any(|l| l == link) {
        log::info!("Skipping camera {name} ({link}): {reason}");
        logged.push(link.to_string());
    }
}

fn list_cameras() -> Vec<usbvideo::Camera> {
    let _mf = match MfThread::new() {
        Ok(mf) => mf,
        Err(hr) => {
            log::warn!("Media Foundation is not available: 0x{:08X}", hr as u32);
            return vec![];
        }
    };
    let mut devices = vec![ffi::Device::default(); DEVICES_MAX];
    // SAFETY: devices holds DEVICES_MAX entries.
    let n = unsafe { ffi::nc_mf_list(devices.as_mut_ptr(), DEVICES_MAX as i32) };
    if n < 0 {
        log::warn!("Failed to list cameras: 0x{:08X}", n as u32);
        return vec![];
    }
    let mut links = Vec::new();
    let cameras = devices
        .iter()
        .take(n as usize)
        .filter(|d| {
            let link = c_str(&d.id);
            let in_pc = || {
                let Ok(id) = CString::new(link.as_str()) else {
                    return -1;
                };
                // SAFETY: id is NUL-terminated.
                unsafe { ffi::nc_mf_in_pc(id.as_ptr()) }
            };
            match skip_reason(&link, in_pc) {
                Some(reason) => {
                    log_skip_once(&c_str(&d.name), &link, reason);
                    false
                }
                None => true,
            }
        })
        .map(|d| {
            let link = c_str(&d.id);
            let (vendor_id, product_id) = usb_ids(&link);
            let unique_id = match port_id(&link, &location(&link), vendor_id, product_id) {
                // Two interfaces of one device would share it; keep the link then.
                Some(id) if !links.iter().any(|(known, _)| *known == id) => id,
                _ => link.clone(),
            };
            links.push((unique_id.clone(), link));
            usbvideo::Camera {
                vendor_id,
                product_id,
                product: c_str(&d.name),
                unique_id,
                ..Default::default()
            }
        })
        .collect();
    *LINKS.lock().unwrap_or_else(PoisonError::into_inner) = links;
    cameras
}

/// Each listed camera's id with the symbolic link Media Foundation opens it by.
static LINKS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

/// The symbolic link behind a camera id from the last listing; an id that is
/// itself a link (when no port id could be made) is returned as it is.
fn link_for(unique_id: &str) -> String {
    LINKS
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .iter()
        .find(|(id, _)| id == unique_id)
        .map_or_else(|| unique_id.to_string(), |(_, link)| link.clone())
}

/// The camera's location paths from Windows, joined by '|', or "" when it has none.
fn location(link: &str) -> String {
    let Ok(id) = CString::new(link) else {
        return String::new();
    };
    let mut out = [0 as std::os::raw::c_char; 4096];
    // SAFETY: id is NUL-terminated and out holds out.len() bytes.
    let r = unsafe { ffi::nc_mf_location(id.as_ptr(), out.as_mut_ptr(), out.len() as i32) };
    if r < 0 {
        log::debug!("No location for {link}: CONFIGRET {}", -r);
        return String::new();
    }
    c_str(&out)
}

/// A camera id that stays the same while the camera stays in its USB port, as
/// macOS builds one, read from controller to camera: `c3-1.4.3-328f:0073` for a
/// 328f:0073 camera on ports 1, 4, 3 of the controller the firmware calls XHC3.
/// `locations` is Windows' location paths joined by '|':
/// `PCIROOT(0)#PCI(0803)#PCI(0003)#USBROOT(0)#USB(1)#USB(4)#USB(3)#USBMI(0)` gives
/// the ports, `ACPI(_SB_)#...#ACPI(XHC3)#ACPI(RHUB)#...` the controller number.
/// A controller the firmware does not name, or names without a number, is
/// written by its PCI path instead (`c0803.0003`). A device's second video
/// interface gets `-mi2`. None when no path is a USB one.
fn port_id(link: &str, locations: &str, vendor_id: u32, product_id: u32) -> Option<String> {
    let mut pci = Vec::new();
    let mut ports = Vec::new();
    let mut interface = 0u32;
    let mut firmware_name = None;
    for path in locations.split('|') {
        let segments: Vec<(&str, &str)> = path
            .split('#')
            .filter_map(|s| s.strip_suffix(')')?.split_once('('))
            .collect();
        if path.starts_with("PCIROOT(") && ports.is_empty() {
            let mut in_usb = false;
            for &(name, value) in &segments {
                match name {
                    "PCIROOT" if value != "0" => pci.push(format!("{value}:")),
                    "PCI" if !in_usb => pci.push(value.to_ascii_lowercase()),
                    "USBROOT" => in_usb = true,
                    "USB" if in_usb => ports.push(value.to_string()),
                    "USBMI" if in_usb => interface = value.parse().unwrap_or(0),
                    _ => {}
                }
            }
        } else if path.starts_with("ACPI(") {
            // The controller is the ACPI device that holds the root hub.
            if let Some(at) = segments.iter().position(|&(n, v)| n == "ACPI" && v == "RHUB") {
                firmware_name = at.checked_sub(1).map(|i| segments[i].1);
            }
        }
    }
    if pci.is_empty() || ports.is_empty() || vendor_id == 0 {
        log::debug!("No port id for {link} from locations {locations:?}");
        return None;
    }
    let number = firmware_name
        .map(|n| n.trim_start_matches(|c: char| !c.is_ascii_digit()))
        .filter(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()));
    let controller = match number {
        Some(n) => n.to_string(),
        None => pci.join(".").replace(":.", ":"),
    };
    let mi = if interface > 0 { format!("-mi{interface}") } else { String::new() };
    Some(format!(
        "c{controller}-{}-{vendor_id:04x}:{product_id:04x}{mi}",
        ports.join(".")
    ))
}

fn list_formats(camera: &usbvideo::Camera) -> Vec<usbvideo::CameraFormat> {
    let Ok(id) = CString::new(link_for(&camera.unique_id)) else {
        return vec![];
    };
    let _mf = match MfThread::new() {
        Ok(mf) => mf,
        Err(_) => return vec![],
    };
    let mut formats = vec![ffi::Format::default(); FORMATS_MAX];
    // SAFETY: id is NUL-terminated and formats holds FORMATS_MAX entries.
    let n = unsafe { ffi::nc_mf_formats(id.as_ptr(), formats.as_mut_ptr(), FORMATS_MAX as i32) };
    if n < 0 {
        log::warn!(
            "Failed to get formats for camera {}: 0x{:08X}",
            camera.unique_id,
            n as u32
        );
        return vec![];
    }
    let offered = &formats[..n as usize];
    let usable: Vec<_> = offered
        .iter()
        // Only what the converters take, and not YV12, which they would read as I420 with U
        // and V swapped. NV12 is read as 420v, the same layout.
        .filter(|f| {
            f.fourcc != u32::from_be_bytes(*b"YV12")
                && FourCCFormat::from_fourcc_u32(f.fourcc).is_some()
                && f.width > 0
        })
        .collect();
    if usable.is_empty() && !offered.is_empty() {
        let mut names: Vec<String> = offered.iter().map(|f| fourcc_name(f.fourcc)).collect();
        names.sort();
        names.dedup();
        log::warn!(
            "Camera {} offers only formats station cannot read: {}",
            camera.unique_id,
            names.join(", ")
        );
    }
    usable
        .into_iter()
        .map(|f| usbvideo::CameraFormat {
            fourcc: f.fourcc,
            index: f.index,
            width: f.width,
            height: f.height,
            frames_per_second: if f.fps_den > 0 {
                f.fps_num as f32 / f.fps_den as f32
            } else {
                0.0
            },
            ..Default::default()
        })
        .collect()
}

/// A FOURCC as its four letters, or in hex when it is not printable (MF
/// subtypes such as RGB32 are not FOURCC-based).
fn fourcc_name(fourcc: u32) -> String {
    let b = fourcc.to_be_bytes();
    if b.iter().all(|c| c.is_ascii_graphic() || *c == b' ') {
        String::from_utf8_lossy(&b).trim_end().to_string()
    } else {
        format!("0x{fourcc:08X}")
    }
}

/// An open capture; the pointer is taken out before it is closed so the
/// watchdog never interrupts a freed one.
struct Open(Mutex<Option<*mut ffi::Capture>>);

// SAFETY: Media Foundation sources are free-threaded, and the pointer is only
// used under the mutex or by the thread that owns the capture.
unsafe impl Send for Open {}
unsafe impl Sync for Open {}

impl Open {
    fn take(&self) -> Option<*mut ffi::Capture> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }

    fn interrupt(&self) {
        if let Some(c) = *self.0.lock().unwrap_or_else(PoisonError::into_inner) {
            // SAFETY: c is open while it is in the mutex.
            let hr = unsafe { ffi::nc_mf_interrupt(c) };
            if hr < 0 {
                log::error!("Failed to stop a blocked camera read: 0x{:08X}", hr as u32);
            }
        }
    }
}

/// Stops the watchdog and closes the capture when the capture ends, unwinding
/// included; declared after the MfThread, so it drops first.
struct Teardown {
    open: Arc<Open>,
    done: Arc<AtomicBool>,
    watchdog: Option<std::thread::JoinHandle<()>>,
}

impl Drop for Teardown {
    fn drop(&mut self) {
        self.done.store(true, Ordering::Release);
        if let Some(watchdog) = self.watchdog.take() {
            let _ = watchdog.join();
        }
        if let Some(c) = self.open.take() {
            // SAFETY: the watchdog has exited, so nothing else uses c.
            unsafe { ffi::nc_mf_close(c) };
        }
    }
}

pub struct CameraWindowsDriver {
    stop_tx: broadcast::Sender<()>,
    active_streams: Arc<AtomicUsize>,
    all_stopped_notify: Arc<Notify>,
}

impl Default for CameraWindowsDriver {
    fn default() -> Self {
        Self::new()
    }
}

impl CameraWindowsDriver {
    pub fn new() -> Self {
        let (stop_tx, _) = broadcast::channel(1);
        Self {
            stop_tx,
            active_streams: Arc::new(AtomicUsize::new(0)),
            all_stopped_notify: Arc::new(Notify::new()),
        }
    }
}

impl USBCameraDriver for CameraWindowsDriver {
    fn stop(&self) -> impl Future<Output = ()> + Send {
        let stop_tx = self.stop_tx.clone();
        let active_streams = self.active_streams.clone();
        let all_stopped_notify = self.all_stopped_notify.clone();
        async move {
            let _ = stop_tx.send(());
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
        tokio::task::spawn_blocking(list_cameras)
            .await
            .unwrap_or_default()
    }

    async fn get_camera_formats(&self, camera: &usbvideo::Camera) -> Vec<usbvideo::CameraFormat> {
        let camera = camera.clone();
        tokio::task::spawn_blocking(move || list_formats(&camera))
            .await
            .unwrap_or_default()
    }

    async fn run_capture<K: StationEngine + Send + Sync>(
        &self,
        tracker: Arc<StateTracker<K>>,
        camera: &usbvideo::Camera,
        format: &usbvideo::CameraFormat,
        format_revision: u64,
        queue_id: &normfs::QueueId,
    ) -> CaptureResult {
        // Subscribed before the stream is counted, so a stop that sees it also reaches it.
        let mut stop_rx = self.stop_tx.subscribe();
        self.active_streams.fetch_add(1, Ordering::AcqRel);
        let stop = Arc::new(AtomicBool::new(false));
        let stop_flag = stop.clone();
        let stop_monitor = tokio::spawn(async move {
            let _ = stop_rx.recv().await;
            stop_flag.store(true, Ordering::Release);
        });

        let camera = camera.clone();
        let format = format.clone();
        let queue_id = queue_id.clone();
        let result = tokio::task::spawn_blocking(move || {
            capture(tracker, camera, format, format_revision, queue_id, stop)
        })
        .await;

        stop_monitor.abort();
        if self.active_streams.fetch_sub(1, Ordering::AcqRel) == 1 {
            self.all_stopped_notify.notify_waiters();
        }
        result.unwrap_or_else(|e| CaptureResult {
            has_frames: false,
            error_message: Some(format!("Capture task failed: {e}")),
        })
    }
}

fn capture<K: StationEngine + Send + Sync>(
    tracker: Arc<StateTracker<K>>,
    camera: usbvideo::Camera,
    format: usbvideo::CameraFormat,
    format_revision: u64,
    queue_id: normfs::QueueId,
    stop: Arc<AtomicBool>,
) -> CaptureResult {
    let failed = |message: String| {
        log::error!("{message}");
        CaptureResult {
            has_frames: false,
            error_message: Some(message),
        }
    };
    log::info!(
        "Starting capture for camera {} with format {}x{}@{:.1}fps",
        camera.unique_id,
        format.width,
        format.height,
        format.frames_per_second
    );
    let _mf = match MfThread::new() {
        Ok(mf) => mf,
        Err(hr) => {
            return failed(format!(
                "Media Foundation is not available: 0x{:08X}",
                hr as u32
            ));
        }
    };
    // A format command is for this camera alone, and no one stops the driver
    // for it: the capture ends itself, as on macOS and Linux.
    if tracker.format_revision(&camera.unique_id) != format_revision {
        return CaptureResult {
            has_frames: false,
            error_message: None,
        };
    }
    let Ok(id) = CString::new(link_for(&camera.unique_id)) else {
        return failed(format!("Camera id has a NUL: {}", camera.unique_id));
    };
    let mut err = 0;
    // SAFETY: id is NUL-terminated and err is live for the call.
    let c = unsafe { ffi::nc_mf_open(id.as_ptr(), format.index, &mut err) };
    if c.is_null() {
        return failed(format!(
            "Failed to open camera {}: 0x{:08X}",
            camera.unique_id, err as u32
        ));
    }
    let open = Arc::new(Open(Mutex::new(Some(c))));

    // ReadSample blocks, so stop, a format command and a camera that sends
    // nothing are noticed here.
    let start = Instant::now();
    let last_frame_ms = Arc::new(AtomicU64::new(0));
    let has_frames = Arc::new(AtomicBool::new(false));
    let timed_out = Arc::new(AtomicBool::new(false));
    let done = Arc::new(AtomicBool::new(false));
    let watchdog = {
        let (open, last_frame_ms, has_frames, timed_out, done, stop) = (
            open.clone(),
            last_frame_ms.clone(),
            has_frames.clone(),
            timed_out.clone(),
            done.clone(),
            stop.clone(),
        );
        let (tracker, camera_id) = (tracker.clone(), camera.unique_id.clone());
        std::thread::spawn(move || {
            // The interrupt is a COM call too.
            let _mf = MfThread::new();
            while !done.load(Ordering::Acquire) {
                let idle = (start.elapsed().as_millis() as u64)
                    .saturating_sub(last_frame_ms.load(Ordering::Acquire));
                let limit = if has_frames.load(Ordering::Acquire) {
                    300_000
                } else {
                    5_000
                };
                let late = idle > limit;
                let format_changed = tracker.format_revision(&camera_id) != format_revision;
                if stop.load(Ordering::Acquire) || late || format_changed {
                    timed_out.store(late, Ordering::Release);
                    open.interrupt();
                    return;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        })
    };
    let _teardown = Teardown {
        open,
        done,
        watchdog: Some(watchdog),
    };

    let mut frame_index = 0u64;
    let mut error_message = None;
    loop {
        let mut frame = ffi::Frame::default();
        // SAFETY: c stays open until _teardown drops.
        let rc = unsafe { ffi::nc_mf_read(c, &mut frame) };
        if stop.load(Ordering::Acquire) {
            log::info!("Stop signal received for camera {}", camera.unique_id);
            break;
        }
        if tracker.format_revision(&camera.unique_id) != format_revision {
            log::info!("Format command received for camera {}", camera.unique_id);
            break;
        }
        if rc == 1 {
            continue;
        }
        if rc != 0 {
            error_message = Some(if !timed_out.load(Ordering::Acquire) {
                format!("Camera read failed: 0x{:08X}", rc as u32)
            } else if frame_index > 0 {
                "No frames received for 5 minutes".to_string()
            } else {
                "No frames received within 5 seconds".to_string()
            });
            log::warn!(
                "Capture for camera {} ended: {}",
                camera.unique_id,
                error_message.as_deref().unwrap_or_default()
            );
            break;
        }
        last_frame_ms.store(start.elapsed().as_millis() as u64, Ordering::Release);
        has_frames.store(true, Ordering::Release);
        let Some(fourcc) = FourCCFormat::from_fourcc_u32(frame.fourcc) else {
            error_message = Some(format!("Unsupported FourCC 0x{:08X}", frame.fourcc));
            break;
        };
        // SAFETY: the shim holds len bytes at data until the next read.
        let data = unsafe { std::slice::from_raw_parts(frame.data, frame.len as usize) };
        tracker.enqueue_frame(
            &queue_id,
            fourcc,
            &camera,
            FrameStamp {
                monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
                local_stamp_ns: normfs_time::local_stamp_ns(),
                app_start_id: normfs_time::app_start_id(),
                index: frame_index,
            },
            format_revision,
            frame.width,
            frame.height,
            Bytes::copy_from_slice(data),
        );
        frame_index += 1;
    }

    log::info!(
        "Stopped streaming for camera {} after {} frames",
        camera.unique_id,
        frame_index
    );
    CaptureResult {
        has_frames: frame_index > 0,
        error_message,
    }
}

#[cfg(test)]
mod port_id_tests {
    use super::port_id;

    // Location paths as Windows reported them for a camera behind a hub on an
    // ASUS laptop, joined by '|' as nc_mf_location returns them.
    const CAMERA: &str = "PCIROOT(0)#PCI(0803)#PCI(0003)#USBROOT(0)#USB(1)#USB(4)#USB(3)#USBMI(0)|\
        ACPI(_SB_)#ACPI(PCI0)#ACPI(GPPC)#ACPI(XHC3)#ACPI(RHUB)#ACPI(PRT1)#USB(4)#USB(3)#USBMI(0)";

    #[test]
    fn reads_from_controller_to_camera() {
        assert_eq!(
            port_id("link", CAMERA, 0x328f, 0x0073).as_deref(),
            Some("c3-1.4.3-328f:0073")
        );
    }

    #[test]
    fn another_port_is_another_camera() {
        // Two cameras of one model must not share an id, or their queues mix.
        let other = CAMERA.replacen("USB(3)#USBMI", "USB(2)#USBMI", 1);
        assert_ne!(port_id("link", CAMERA, 0x328f, 0x73), port_id("link", &other, 0x328f, 0x73));
    }

    #[test]
    fn the_same_port_on_another_controller_is_another_camera() {
        // Every controller numbers its ports from 1.
        let other = CAMERA.replace("XHC3", "XHC1").replace("PCI(0803)#PCI(0003)", "PCI(0801)#PCI(0004)");
        assert_ne!(port_id("link", CAMERA, 0x328f, 0x73), port_id("link", &other, 0x328f, 0x73));
    }

    #[test]
    fn an_unnamed_controller_is_written_by_its_pci_path() {
        // An add-in USB card has no firmware name; its PCI path is still stable.
        let pci_only = CAMERA.split('|').next().unwrap();
        assert_eq!(
            port_id("link", pci_only, 0x328f, 0x73).as_deref(),
            Some("c0803.0003-1.4.3-328f:0073")
        );
    }

    #[test]
    fn a_second_video_interface_gets_its_own_id() {
        let second = CAMERA.replace("USBMI(0)", "USBMI(2)");
        assert_eq!(
            port_id("link", &second, 0x328f, 0x73).as_deref(),
            Some("c3-1.4.3-328f:0073-mi2")
        );
    }

    #[test]
    fn no_id_without_a_usb_location() {
        // The caller keeps the symbolic link then, so the camera still opens.
        assert_eq!(port_id("link", "", 0x328f, 0x73), None);
        assert_eq!(port_id("link", "ACPI(_SB_)#ACPI(PCI0)#ACPI(XHC1)", 0x328f, 0x73), None);
    }
}

#[cfg(test)]
mod tests {
    use super::skip_reason;

    // Symbolic links as Media Foundation reported them on an ASUS laptop.
    const BUILT_IN: &str =
        r"\\?\usb#vid_3277&pid_0059&mi_00#7&17e4d989&0&0000#{e5323777-f976-4f5b-9b55-b94699c46e44}\global";
    const PLUGGED_IN: &str =
        r"\\?\usb#vid_328f&pid_0073&mi_00#7&4bc4be7&0&0000#{e5323777-f976-4f5b-9b55-b94699c46e44}\global";
    const PHONE: &str = r"\\?\swd#vcamdevapi#b9f1253c9ea63b30#{e5323777-f976-4f5b-9b55-b94699c46e44}\{fcebba03-9d13-4c13-9940-cc84fcd132d1}";

    #[test]
    fn records_a_plugged_in_usb_camera() {
        assert_eq!(skip_reason(PLUGGED_IN, || 0), None);
    }

    #[test]
    fn skips_a_camera_built_into_the_computer() {
        assert!(skip_reason(BUILT_IN, || 1).is_some());
    }

    #[test]
    fn skips_a_virtual_camera_without_asking_windows() {
        assert!(skip_reason(PHONE, || panic!("only USB cameras are looked up")).is_some());
    }

    #[test]
    fn keeps_a_usb_camera_windows_cannot_place() {
        // CR_NO_SUCH_VALUE: dropping a camera on a failed lookup would lose a real one.
        assert_eq!(skip_reason(BUILT_IN, || -0x25), None);
    }
}
