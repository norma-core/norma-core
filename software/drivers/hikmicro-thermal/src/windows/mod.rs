//! HIKMICRO capture on Windows. The camera stays on Windows' own UVC driver,
//! as other programs expect: frames come through Media Foundation, the
//! calibration through the extension unit of the same media source, and the
//! USB descriptors from the hub the camera is plugged into. Linux instead
//! claims the control interface with libusb, which Windows' driver does not allow.

mod ffi;

use std::{
    ffi::{CStr, CString},
    os::raw::c_char,
    sync::{Mutex, PoisonError, atomic::AtomicBool},
    time::Duration,
};

use bytes::Bytes;

use crate::{
    COMPACT_FPS, COMPACT_UVC_HEIGHT, COMPACT_UVC_WIDTH, CameraIdentity, FOURCC_YUY2, Sink,
    common::{
        self, CapturedFrame, FrameSource, HIK_PRODUCT_ID, HIK_VENDOR_ID, XU_UNIT_ID, XuControl,
    },
    compact_layout,
    hikmicro_proto::hikmicro,
};

const DEVICES_MAX: usize = 32;
/// English (US), the language string descriptors are asked in.
const LANG_EN_US: u16 = 0x0409;
/// GET_CUR and GET_LEN on the extension unit answer as soon as the camera does.
const XU_PROBE_SELECTOR: u8 = 1;

/// COM and Media Foundation for the calling thread, undone on drop.
struct MfThread;

impl MfThread {
    fn new() -> Result<Self, String> {
        // SAFETY: paired with nc_hik_thread_done in drop, on the same thread.
        match unsafe { ffi::nc_hik_thread_init() } {
            0 => Ok(MfThread),
            hr => Err(format!(
                "Media Foundation is not available: {}",
                hresult(hr)
            )),
        }
    }
}

impl Drop for MfThread {
    fn drop(&mut self) {
        // SAFETY: nc_hik_thread_init succeeded on this thread.
        unsafe { ffi::nc_hik_thread_done() };
    }
}

fn hresult(hr: i32) -> String {
    format!("0x{:08X}", hr as u32)
}

fn c_str(bytes: &[c_char]) -> String {
    // SAFETY: the shim always NUL-terminates within the array.
    unsafe { CStr::from_ptr(bytes.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

fn c_link(camera: &CameraIdentity) -> Result<CString, String> {
    CString::new(camera.device_path.as_str())
        .map_err(|_| format!("camera link has a NUL: {}", camera.unique_id))
}

/// USB vid and pid from a symbolic link such as `\\?\usb#vid_2bdf&pid_0102&mi_00#...`.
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

/// The serial number Windows names a USB device by: `USB\VID_2BDF&PID_0102\EA8014671`.
/// A device without one gets a made-up instance such as `7&38b9823d&0&1`, which
/// has `&` in it and is not a serial number.
fn serial_from_instance(instance: &str) -> String {
    let last = instance.rsplit('\\').next().unwrap_or_default();
    if instance.contains('\\') && !last.is_empty() && !last.contains('&') {
        last.to_string()
    } else {
        String::new()
    }
}

/// The ports from the controller to the camera, as in
/// `PCIROOT(0)#PCI(0803)#PCI(0003)#USBROOT(0)#USB(1)#USB(4)`.
fn port_numbers(locations: &str) -> Vec<u32> {
    locations
        .split('|')
        .find(|path| path.starts_with("PCIROOT("))
        .map(|path| {
            path.split('#')
                .skip_while(|s| !s.starts_with("USBROOT("))
                .filter_map(|s| s.strip_prefix("USB(")?.strip_suffix(')')?.parse().ok())
                .collect()
        })
        .unwrap_or_default()
}

/// The manufacturer and product strings of a camera, read once per USB device.
fn usb_strings(link: &CStr, instance: &str) -> (String, String) {
    static CACHE: Mutex<Vec<(String, (String, String))>> = Mutex::new(Vec::new());
    let mut cache = CACHE.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some((_, strings)) = cache.iter().find(|(known, _)| known == instance) {
        return strings.clone();
    }
    let strings = match device_descriptor(link) {
        Ok(d) => (
            string_descriptor(link, d[14]).unwrap_or_default(),
            string_descriptor(link, d[15]).unwrap_or_default(),
        ),
        Err(e) => {
            log::debug!("No USB strings for HIKMICRO {instance}: {e}");
            return Default::default();
        }
    };
    cache.push((instance.to_string(), strings.clone()));
    strings
}

pub fn discover_cameras() -> Result<Vec<CameraIdentity>, String> {
    let _mf = MfThread::new()?;
    let mut devices = vec![ffi::Device::default(); DEVICES_MAX];
    // SAFETY: devices holds DEVICES_MAX entries.
    let n = unsafe { ffi::nc_hik_list(devices.as_mut_ptr(), DEVICES_MAX as i32) };
    if n < 0 {
        return Err(format!("listing cameras failed: {}", hresult(n)));
    }

    let mut cameras = Vec::new();
    for device in &devices[..n as usize] {
        let link = c_str(&device.id);
        let (vendor_id, product_id) = usb_ids(&link);
        if (vendor_id, product_id) != (HIK_VENDOR_ID as u32, HIK_PRODUCT_ID as u32) {
            continue;
        }
        let Ok(c_link) = CString::new(link.as_str()) else {
            continue;
        };
        let mut usb = ffi::Usb::default();
        // SAFETY: c_link is NUL-terminated and usb is live for the call.
        let r = unsafe { ffi::nc_hik_usb_device(c_link.as_ptr(), &mut usb) };
        if r < 0 {
            log::debug!("No USB device for HIKMICRO {link}: CONFIGRET {}", -r);
        }
        let instance = c_str(&usb.instance);
        let ports = port_numbers(&c_str(&usb.locations));
        let serial_number = serial_from_instance(&instance);
        let (manufacturer, product) = usb_strings(&c_link, &instance);
        let unique_id = if !serial_number.is_empty() {
            format!("{:04x}:{:04x}:{}", vendor_id, product_id, serial_number)
        } else if !ports.is_empty() {
            let ports: Vec<String> = ports.iter().map(u32::to_string).collect();
            format!("{:04x}:{:04x}:{}", vendor_id, product_id, ports.join("."))
        } else {
            link.clone()
        };
        cameras.push(CameraIdentity {
            vendor_id,
            product_id,
            // Windows has no USB bus numbers; the port on its hub stands for the address.
            bus_number: 0,
            device_number: usb.port,
            serial_number,
            manufacturer: if manufacturer.is_empty() {
                "HIKMICRO".to_string()
            } else {
                manufacturer
            },
            product: if product.is_empty() {
                c_str(&device.name)
            } else {
                product
            },
            unique_id,
            device_path: link,
        });
    }
    Ok(cameras)
}

fn device_descriptor(link: &CStr) -> Result<Vec<u8>, String> {
    let mut out = vec![0u8; 18];
    // SAFETY: link is NUL-terminated and out holds out.len() bytes.
    let n = unsafe { ffi::nc_hik_device_descriptor(link.as_ptr(), out.as_mut_ptr(), 18) };
    if n < 0 {
        return Err(format!("device descriptor: error {}", -n));
    }
    out.truncate(n as usize);
    if out.len() < 18 {
        return Err(format!("short device descriptor: {} bytes", out.len()));
    }
    Ok(out)
}

fn descriptor(link: &CStr, kind: u8, index: u8, lang: u16, len: u16) -> Result<Vec<u8>, String> {
    let mut out = vec![0u8; len as usize];
    // SAFETY: link is NUL-terminated and out holds len bytes.
    let n = unsafe {
        ffi::nc_hik_descriptor(
            link.as_ptr(),
            kind,
            index,
            lang,
            out.as_mut_ptr(),
            len as i32,
        )
    };
    if n < 0 {
        return Err(format!("descriptor {kind}/{index}: error {}", -n));
    }
    out.truncate(n as usize);
    Ok(out)
}

fn string_descriptor(link: &CStr, index: u8) -> Option<String> {
    if index == 0 {
        return None;
    }
    let d = descriptor(link, 3, index, LANG_EN_US, 255).ok()?;
    let len = (*d.first()? as usize).min(d.len());
    let units: Vec<u16> = d
        .get(2..len)?
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&c| u16::from_le_bytes(c))
        .collect();
    Some(String::from_utf16_lossy(&units).trim().to_string())
}

fn config_descriptors(link: &CStr, device: &[u8]) -> Result<Vec<Vec<u8>>, String> {
    let mut out = Vec::new();
    for index in 0..device[17] {
        let header = descriptor(link, 2, index, 0, 9)?;
        if header.len() < 9 {
            continue;
        }
        let total = u16::from_le_bytes([header[2], header[3]]);
        if total >= 9 {
            out.push(descriptor(link, 2, index, 0, total)?);
        }
    }
    Ok(out)
}

/// Read before the stream opens; the negotiated format is filled in after.
pub fn read_device_info(camera: &CameraIdentity) -> hikmicro::DeviceInfo {
    let usb = match usb_device_info(camera) {
        Ok(usb) => usb,
        Err(e) => {
            log::warn!("Failed to read HIKMICRO USB descriptors: {}", e);
            common::fallback_usb_info(camera)
        }
    };
    let calibration = match read_calibration(camera, &usb) {
        Ok(calibration) => calibration,
        Err(e) => common::failed_calibration(e),
    };
    if !calibration.ok {
        log::warn!(
            "HIKMICRO {} calibration read failed: {}; frames will have no calibrated temperatures",
            camera.unique_id,
            calibration.error
        );
    }
    hikmicro::DeviceInfo {
        driver: "hikmicro-thermal/windows/mediafoundation+ks".to_string(),
        usb: Some(usb),
        stream_format: None,
        layout: Some(compact_layout()),
        calibration: Some(calibration),
    }
}

fn usb_device_info(camera: &CameraIdentity) -> Result<hikmicro::UsbDeviceInfo, String> {
    let link = c_link(camera)?;
    let device = device_descriptor(&link)?;
    let configs = config_descriptors(&link, &device)?;
    let mut usb = ffi::Usb::default();
    // SAFETY: link is NUL-terminated and usb is live for the call.
    unsafe { ffi::nc_hik_usb_device(link.as_ptr(), &mut usb) };
    common::usb_device_info(
        camera,
        device,
        configs,
        port_numbers(&c_str(&usb.locations)),
    )
}

fn read_calibration(
    camera: &CameraIdentity,
    usb: &hikmicro::UsbDeviceInfo,
) -> Result<hikmicro::CalibrationData, String> {
    let guid = usb
        .config_descriptors
        .iter()
        .find_map(|config| common::extension_unit_guid(config, XU_UNIT_ID))
        .ok_or_else(|| format!("no extension unit {XU_UNIT_ID} in the USB descriptors"))?;
    let _mf = MfThread::new()?;
    let xu = Xu::open(camera, &guid)?;
    common::read_calibration(&xu)
}

/// The calibration extension unit, through the media source's property interface.
struct Xu(*mut ffi::Xu);

impl Xu {
    fn open(camera: &CameraIdentity, guid: &[u8; 16]) -> Result<Self, String> {
        let link = c_link(camera)?;
        let mut err = 0;
        // SAFETY: link is NUL-terminated, guid holds 16 bytes, err is live for the call.
        let xu = unsafe {
            ffi::nc_hik_xu_open(link.as_ptr(), guid.as_ptr(), XU_PROBE_SELECTOR, &mut err)
        };
        if xu.is_null() {
            return Err(format!(
                "opening extension unit {XU_UNIT_ID} failed: {}",
                hresult(err)
            ));
        }
        Ok(Xu(xu))
    }
}

impl Drop for Xu {
    fn drop(&mut self) {
        // SAFETY: the pointer came from nc_hik_xu_open and is closed only here.
        unsafe { ffi::nc_hik_xu_close(self.0) };
    }
}

impl XuControl for Xu {
    fn get_len(&self, selector: u8) -> Result<u16, String> {
        let mut len = 0u32;
        // SAFETY: self.0 is open and len is live for the call.
        let r = unsafe { ffi::nc_hik_xu_len(self.0, selector, &mut len) };
        if r < 0 {
            return Err(format!(
                "GET_LEN selector {selector} failed: {}",
                hresult(r)
            ));
        }
        u16::try_from(len).map_err(|_| format!("GET_LEN selector {selector} gave {len}"))
    }

    fn get_cur(&self, selector: u8, len: u16) -> Result<Vec<u8>, String> {
        let mut data = vec![0u8; len as usize];
        // SAFETY: self.0 is open and data holds len bytes.
        let r = unsafe { ffi::nc_hik_xu_get(self.0, selector, data.as_mut_ptr(), len as u32) };
        if r < 0 {
            return Err(format!(
                "GET_CUR selector {selector} of {len} bytes failed: {}",
                hresult(r)
            ));
        }
        data.truncate(r as usize);
        Ok(data)
    }

    fn set_cur(&self, selector: u8, payload: &[u8]) -> Result<(), String> {
        // SAFETY: self.0 is open and payload holds payload.len() bytes.
        let r =
            unsafe { ffi::nc_hik_xu_set(self.0, selector, payload.as_ptr(), payload.len() as u32) };
        if r < 0 {
            return Err(format!(
                "SET_CUR selector {selector} failed: {}",
                hresult(r)
            ));
        }
        Ok(())
    }
}

pub fn capture_continuous(
    camera: &CameraIdentity,
    mut device_info: hikmicro::DeviceInfo,
    sink: &Sink,
    stop: &AtomicBool,
    frame_timeout: Duration,
    frame_skip: u32,
) -> Result<(), String> {
    let _mf = MfThread::new()?;
    let mut stream = Stream::open(camera)?;
    // Media Foundation numbers its own types; the UVC indices are the descriptor's.
    let (format_index, frame_index) = device_info
        .usb
        .iter()
        .flat_map(|usb| usb.config_descriptors.iter())
        .find_map(|config| {
            common::yuy2_frame_indices(config, COMPACT_UVC_WIDTH, COMPACT_UVC_HEIGHT)
        })
        .unwrap_or_default();
    let fps = stream.format.fps_num as f32 / stream.format.fps_den.max(1) as f32;
    device_info.stream_format = Some(common::compact_stream_format(
        format_index,
        frame_index,
        fps,
        // A libuvc enum on Linux; Media Foundation has none.
        0,
    ));
    log::info!(
        "HIKMICRO {} stream started: format_index={}, frame_index={}, media_type_index={}, fps={:.2}, calibration_ok={}",
        camera.unique_id,
        format_index,
        frame_index,
        stream.format.index,
        fps,
        device_info.calibration.as_ref().is_some_and(|c| c.ok)
    );
    common::run_capture(
        camera,
        &device_info,
        sink,
        stop,
        frame_timeout,
        frame_skip,
        &mut stream,
    )
}

/// The compact YUY2 stream; closed on drop, which comes before the MfThread's.
struct Stream {
    capture: *mut ffi::Capture,
    format: ffi::Format,
    sequence: u32,
}

impl Stream {
    fn open(camera: &CameraIdentity) -> Result<Self, String> {
        let link = c_link(camera)?;
        let mut format = ffi::Format::default();
        let mut err = 0;
        // SAFETY: link is NUL-terminated; format and err are live for the call.
        let capture = unsafe {
            ffi::nc_hik_open(
                link.as_ptr(),
                FOURCC_YUY2,
                COMPACT_UVC_WIDTH,
                COMPACT_UVC_HEIGHT,
                COMPACT_FPS as f64,
                &mut format,
                &mut err,
            )
        };
        if capture.is_null() {
            return Err(format!(
                "opening the YUY2 {}x{} stream failed: {}",
                COMPACT_UVC_WIDTH,
                COMPACT_UVC_HEIGHT,
                hresult(err)
            ));
        }
        Ok(Stream {
            capture,
            format,
            sequence: 0,
        })
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        // SAFETY: the pointer came from nc_hik_open and is closed only here.
        unsafe { ffi::nc_hik_close(self.capture) };
    }
}

impl FrameSource for Stream {
    fn read_frame(&mut self) -> Result<Option<CapturedFrame>, String> {
        let mut frame = ffi::Frame::default();
        // SAFETY: the capture stays open until self drops. Waits at most 100 ms.
        let rc = unsafe { ffi::nc_hik_read(self.capture, &mut frame) };
        match rc {
            0 => {}
            1 => return Ok(None),
            rc => return Err(format!("Media Foundation read failed: {}", hresult(rc))),
        }
        let monotonic_stamp_ns = normfs_time::monotonic_stamp_ns();
        let local_stamp_ns = normfs_time::local_stamp_ns();
        // SAFETY: the shim holds len bytes at data until the next read.
        let data = unsafe { std::slice::from_raw_parts(frame.data, frame.len as usize) };
        let sequence = self.sequence;
        self.sequence = self.sequence.wrapping_add(1);
        Ok(Some(CapturedFrame {
            sequence,
            monotonic_stamp_ns,
            local_stamp_ns,
            data: Bytes::copy_from_slice(data),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{COMPACT_PAYLOAD_LEN, THERMAL_Y16_LEN, parse_runtime_block};
    use std::time::Instant;

    #[test]
    fn reads_ids_from_links_and_instances() {
        let link = r"\\?\usb#vid_2bdf&pid_0102&mi_00#7&38b9823d&0&0000#{e5323777-f976-4f5b-9b55-b94699c46e44}\global";
        assert_eq!(usb_ids(link), (0x2bdf, 0x0102));
        assert_eq!(
            serial_from_instance(r"USB\VID_2BDF&PID_0102\EA8014671"),
            "EA8014671"
        );
        assert_eq!(
            serial_from_instance(r"USB\VID_2BDF&PID_0102\7&38B9823D&0&1"),
            ""
        );
        assert_eq!(serial_from_instance(""), "");
    }

    #[test]
    fn reads_ports_from_the_pci_location() {
        let locations = "PCIROOT(0)#PCI(0803)#PCI(0003)#USBROOT(0)#USB(1)#USB(4)|\
            ACPI(_SB_)#ACPI(PCI0)#ACPI(GPPC)#ACPI(XHC3)#ACPI(RHUB)#ACPI(PRT1)#USB(4)";
        assert_eq!(port_numbers(locations), vec![1, 4]);
        assert_eq!(port_numbers(""), Vec::<u32>::new());
    }

    /// The production sequence on the Windows driver stack: discovery, USB
    /// descriptors, calibration over the extension unit, then the stream.
    #[test]
    #[ignore = "requires one connected 2bdf:0102 camera"]
    fn camera_calibration_and_compact_stream() {
        let cameras = discover_cameras().expect("camera discovery");
        assert_eq!(cameras.len(), 1, "connect exactly one HIKMICRO camera");
        let camera = &cameras[0];
        eprintln!("camera: {:?}", camera);
        let device_info = read_device_info(camera);
        let usb = device_info.usb.as_ref().unwrap();
        assert_eq!(
            usb.device_descriptor.len(),
            18,
            "USB descriptors: {:?}",
            usb
        );
        let calibration = device_info.calibration.as_ref().unwrap();
        assert!(calibration.ok, "calibration: {}", calibration.error);
        assert_eq!(calibration.factory_blob_length, 0x3800);
        eprintln!(
            "calibration: {} bytes in {} chunks",
            calibration.container.len(),
            calibration.chunks.len()
        );

        let _mf = MfThread::new().unwrap();
        let mut stream = Stream::open(camera).expect("compact stream");
        eprintln!("media type: {:?}", stream.format);
        let indices = usb
            .config_descriptors
            .iter()
            .find_map(|c| common::yuy2_frame_indices(c, COMPACT_UVC_WIDTH, COMPACT_UVC_HEIGHT));
        eprintln!("UVC format and frame index: {:?}", indices);
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut count = 0;
        while Instant::now() < deadline {
            let frame = match stream.read_frame() {
                Ok(Some(frame)) if frame.data.len() >= COMPACT_PAYLOAD_LEN => frame,
                Ok(Some(frame)) => {
                    eprintln!("short frame: {} bytes", frame.data.len());
                    continue;
                }
                Ok(None) => continue,
                Err(err) => panic!("frame poll failed: {}", err),
            };
            assert_eq!(frame.data.len(), COMPACT_PAYLOAD_LEN);
            let runtime = parse_runtime_block(&frame.data[THERMAL_Y16_LEN..COMPACT_PAYLOAD_LEN]);
            assert!(runtime.marker_ok, "wrong compact layout: {:?}", runtime);
            assert_eq!((runtime.frame_width, runtime.frame_height), (256, 192));
            count += 1;
            if count == 10 {
                if let Some(out) = std::env::var_os("HIKMICRO_PROBE_OUT") {
                    let out = std::path::PathBuf::from(out);
                    std::fs::create_dir(&out).expect("create new probe output directory");
                    std::fs::write(out.join("frame.bin"), &frame.data).unwrap();
                    std::fs::write(out.join("calibration.container"), &calibration.container)
                        .unwrap();
                    for (i, config) in usb.config_descriptors.iter().enumerate() {
                        std::fs::write(out.join(format!("config{i}.bin")), config).unwrap();
                    }
                }
                eprintln!(
                    "received {} complete frames with valid runtime metadata",
                    count
                );
                return;
            }
        }
        panic!("only {} complete frames within 5 seconds", count);
    }
}
