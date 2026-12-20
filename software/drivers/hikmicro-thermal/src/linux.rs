use std::{ffi::CStr, mem::MaybeUninit, ptr, sync::atomic::AtomicBool, time::Duration};

use crate::Sink;
use bytes::Bytes;
use libc::{c_char, c_int, c_uchar};
use libusb1_sys as usb;
use norm_uvc_sys::*;

use crate::{
    COMPACT_FPS, COMPACT_UVC_HEIGHT, COMPACT_UVC_WIDTH, CameraIdentity,
    common::{
        self, CapturedFrame, FrameSource, HIK_PRODUCT_ID, HIK_VENDOR_ID, XU_UNIT_ID, XuControl,
    },
    compact_layout,
    hikmicro_proto::hikmicro,
};

const XU_INTERFACE: u8 = 0;
const XU_W_INDEX: u16 = (XU_UNIT_ID as u16) << 8;
const USB_TIMEOUT_MS: u32 = 1_000;
const FRAME_POLL_US: u32 = 200_000;

pub fn discover_cameras() -> Result<Vec<CameraIdentity>, String> {
    let ctx = UvcContext::new()?;
    let mut cameras = Vec::new();

    unsafe {
        let mut device_list = MaybeUninit::<*mut *mut uvc_device>::uninit();
        let err = uvc_get_device_list(ctx.ptr, device_list.as_mut_ptr());
        if err != uvc_error_UVC_SUCCESS {
            return Err(format!("uvc_get_device_list failed: {}", err));
        }

        let list = UvcDeviceList(device_list.assume_init());
        if list.0.is_null() {
            return Ok(cameras);
        }

        let mut i = 0;
        loop {
            let dev = *list.0.offset(i);
            if dev.is_null() {
                break;
            }

            let mut desc = MaybeUninit::<*mut uvc_device_descriptor>::uninit();
            let desc_err = uvc_get_device_descriptor(dev, desc.as_mut_ptr());
            if desc_err == uvc_error_UVC_SUCCESS {
                let desc = UvcDeviceDescriptor(desc.assume_init());
                if !desc.0.is_null() {
                    let d = &*desc.0;
                    if d.idVendor == HIK_VENDOR_ID && d.idProduct == HIK_PRODUCT_ID {
                        let bus_number = uvc_get_bus_number(dev) as u32;
                        let device_number = uvc_get_device_address(dev) as u32;
                        let serial_number = cstr_or_empty(d.serialNumber);
                        let unique_id = if serial_number.is_empty() {
                            format!(
                                "{:04x}:{:04x}:{}:{}",
                                d.idVendor, d.idProduct, bus_number, device_number
                            )
                        } else {
                            format!("{:04x}:{:04x}:{}", d.idVendor, d.idProduct, serial_number)
                        };

                        cameras.push(CameraIdentity {
                            vendor_id: d.idVendor as u32,
                            product_id: d.idProduct as u32,
                            bus_number,
                            device_number,
                            serial_number,
                            manufacturer: cstr_or_empty(d.manufacturer),
                            product: cstr_or_empty(d.product),
                            unique_id,
                            device_path: String::new(),
                        });
                    }
                }
            }

            i += 1;
        }
    }

    Ok(cameras)
}

/// Read before the stream opens; the negotiated format is filled in after.
pub fn read_device_info(camera: &CameraIdentity) -> hikmicro::DeviceInfo {
    let calibration = read_calibration_for_camera(camera);
    if !calibration.ok {
        log::warn!(
            "HIKMICRO {} calibration read failed: {}; frames will have no calibrated temperatures",
            camera.unique_id,
            calibration.error
        );
    }
    hikmicro::DeviceInfo {
        driver: "hikmicro-thermal/linux/libuvc+libusb".to_string(),
        usb: Some(usb_device_info(camera).unwrap_or_else(|e| {
            log::warn!("Failed to read HIKMICRO USB descriptors: {}", e);
            common::fallback_usb_info(camera)
        })),
        // The descriptor index is device-specific and is known only after negotiation.
        stream_format: None,
        layout: Some(compact_layout()),
        calibration: Some(calibration),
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
    let ctx = UvcContext::new()?;
    let mut stream = open_compact_stream(&ctx, camera)?;
    stream.start()?;
    device_info.stream_format = Some(compact_stream_format(&stream.ctrl));
    log::info!(
        "HIKMICRO {} stream started: format_index={}, frame_index={}, interval_100ns={}, max_frame_bytes={}, max_transfer_bytes={}, calibration_ok={}",
        camera.unique_id,
        stream.ctrl.bFormatIndex,
        stream.ctrl.bFrameIndex,
        stream.ctrl.dwFrameInterval,
        stream.ctrl.dwMaxVideoFrameSize,
        stream.ctrl.dwMaxPayloadTransferSize,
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

fn compact_stream_format(ctrl: &uvc_stream_ctrl_t) -> hikmicro::CompactStreamFormat {
    common::compact_stream_format(
        ctrl.bFormatIndex as u32,
        ctrl.bFrameIndex as u32,
        if ctrl.dwFrameInterval == 0 {
            0.0
        } else {
            10_000_000.0 / ctrl.dwFrameInterval as f32
        },
        uvc_frame_format_UVC_FRAME_FORMAT_YUYV,
    )
}

fn open_compact_stream(ctx: &UvcContext, camera: &CameraIdentity) -> Result<StreamHandle, String> {
    unsafe {
        let dev = find_uvc_device(ctx.ptr, camera)?;
        let mut handle = ptr::null_mut();
        let open_err = uvc_open(dev, &mut handle);
        if open_err != uvc_error_UVC_SUCCESS || handle.is_null() {
            uvc_unref_device(dev);
            return Err(format!("uvc_open failed: {}", open_err));
        }

        let mut ctrl = std::mem::zeroed::<uvc_stream_ctrl_t>();
        let ctrl_err = uvc_get_stream_ctrl_format_size(
            handle,
            &mut ctrl,
            uvc_frame_format_UVC_FRAME_FORMAT_YUYV,
            COMPACT_UVC_WIDTH as i32,
            COMPACT_UVC_HEIGHT as i32,
            COMPACT_FPS as i32,
        );
        if ctrl_err != uvc_error_UVC_SUCCESS {
            uvc_close(handle);
            uvc_unref_device(dev);
            return Err(format!(
                "uvc_get_stream_ctrl_format_size failed: {}",
                ctrl_err
            ));
        }

        Ok(StreamHandle {
            device: dev,
            handle,
            ctrl,
            stream: ptr::null_mut(),
        })
    }
}

unsafe fn find_uvc_device(
    ctx: *mut uvc_context,
    camera: &CameraIdentity,
) -> Result<*mut uvc_device, String> {
    let mut device_list = MaybeUninit::<*mut *mut uvc_device>::uninit();
    let err = unsafe { uvc_get_device_list(ctx, device_list.as_mut_ptr()) };
    if err != uvc_error_UVC_SUCCESS {
        return Err(format!("uvc_get_device_list failed: {}", err));
    }
    let list = UvcDeviceList(unsafe { device_list.assume_init() });

    let mut i = 0;
    loop {
        let dev = unsafe { *list.0.offset(i) };
        if dev.is_null() {
            break;
        }

        let mut desc = MaybeUninit::<*mut uvc_device_descriptor>::uninit();
        let desc_err = unsafe { uvc_get_device_descriptor(dev, desc.as_mut_ptr()) };
        if desc_err == uvc_error_UVC_SUCCESS {
            let desc = UvcDeviceDescriptor(unsafe { desc.assume_init() });
            if !desc.0.is_null() {
                let d = unsafe { &*desc.0 };
                let bus = unsafe { uvc_get_bus_number(dev) as u32 };
                let addr = unsafe { uvc_get_device_address(dev) as u32 };
                if d.idVendor as u32 == camera.vendor_id
                    && d.idProduct as u32 == camera.product_id
                    && bus == camera.bus_number
                    && addr == camera.device_number
                {
                    unsafe { uvc_ref_device(dev) };
                    return Ok(dev);
                }
            }
        }
        i += 1;
    }

    Err(format!("camera not found: {}", camera.unique_id))
}

fn read_calibration_for_camera(camera: &CameraIdentity) -> hikmicro::CalibrationData {
    match UsbDeviceHandle::open(camera).and_then(|mut dev| read_calibration(&mut dev)) {
        Ok(ok) => ok,
        Err(e) => common::failed_calibration(e),
    }
}

fn read_calibration(dev: &mut UsbDeviceHandle) -> Result<hikmicro::CalibrationData, String> {
    dev.claim_interface(XU_INTERFACE as c_int)?;
    let result = common::read_calibration(dev);
    let release = dev.release_interface(XU_INTERFACE as c_int);
    dev.reattach_if_needed(XU_INTERFACE as c_int);
    if let Err(e) = release {
        log::warn!("Failed to release HIKMICRO interface: {}", e);
    }
    result
}

impl XuControl for UsbDeviceHandle {
    fn get_len(&self, selector: u8) -> Result<u16, String> {
        let data = self.control_in(0xa1, 0x85, (selector as u16) << 8, XU_W_INDEX, 2)?;
        if data.len() != 2 {
            return Err(format!(
                "GET_LEN selector {} returned {} bytes",
                selector,
                data.len()
            ));
        }
        Ok(u16::from_le_bytes([data[0], data[1]]))
    }

    fn get_cur(&self, selector: u8, len: u16) -> Result<Vec<u8>, String> {
        self.control_in(0xa1, 0x81, (selector as u16) << 8, XU_W_INDEX, len)
    }

    fn set_cur(&self, selector: u8, payload: &[u8]) -> Result<(), String> {
        let status = self.control_out(0x21, 0x01, (selector as u16) << 8, XU_W_INDEX, payload)?;
        if status != payload.len() as i32 {
            return Err(format!(
                "SET_CUR selector {} wrote {} of {} bytes",
                selector,
                status,
                payload.len()
            ));
        }
        Ok(())
    }
}

fn usb_device_info(camera: &CameraIdentity) -> Result<hikmicro::UsbDeviceInfo, String> {
    let handle = UsbDeviceHandle::open(camera)?;
    common::usb_device_info(
        camera,
        handle.device_descriptor_bytes()?,
        handle.config_descriptor_bytes()?,
        handle.port_numbers(),
    )
}

struct UvcContext {
    ptr: *mut uvc_context,
}

impl UvcContext {
    fn new() -> Result<Self, String> {
        unsafe {
            let mut ptr = MaybeUninit::<*mut uvc_context>::uninit();
            let err = uvc_init(ptr.as_mut_ptr(), ptr::null_mut());
            if err == uvc_error_UVC_SUCCESS {
                Ok(Self {
                    ptr: ptr.assume_init(),
                })
            } else {
                Err(format!("uvc_init failed: {}", err))
            }
        }
    }
}

impl Drop for UvcContext {
    fn drop(&mut self) {
        unsafe {
            if !self.ptr.is_null() {
                uvc_exit(self.ptr);
            }
        }
    }
}

struct UvcDeviceList(*mut *mut uvc_device);

impl Drop for UvcDeviceList {
    fn drop(&mut self) {
        unsafe {
            if !self.0.is_null() {
                uvc_free_device_list(self.0, 1);
            }
        }
    }
}

struct UvcDeviceDescriptor(*mut uvc_device_descriptor);

impl Drop for UvcDeviceDescriptor {
    fn drop(&mut self) {
        unsafe {
            if !self.0.is_null() {
                uvc_free_device_descriptor(self.0);
            }
        }
    }
}

struct StreamHandle {
    device: *mut uvc_device,
    handle: *mut uvc_device_handle,
    ctrl: uvc_stream_ctrl_t,
    stream: *mut uvc_stream_handle,
}

impl StreamHandle {
    fn start(&mut self) -> Result<(), String> {
        unsafe {
            let mut stream = ptr::null_mut();
            let open_err = uvc_stream_open_ctrl(self.handle, &mut stream, &mut self.ctrl);
            if open_err != uvc_error_UVC_SUCCESS {
                return Err(format!("uvc_stream_open_ctrl failed: {}", open_err));
            }

            let start_err = uvc_stream_start(stream, None, ptr::null_mut(), 0);
            if start_err != uvc_error_UVC_SUCCESS {
                uvc_stream_close(stream);
                return Err(format!("uvc_stream_start failed: {}", start_err));
            }

            self.stream = stream;
            Ok(())
        }
    }

    fn read_frame(&self, timeout_us: u32) -> Result<CapturedFrame, uvc_error> {
        unsafe {
            let frame = self.next_frame(timeout_us)?;
            let f = &*frame;
            let bytes = std::slice::from_raw_parts(f.data as *const u8, f.data_bytes);
            Ok(CapturedFrame {
                sequence: f.sequence,
                monotonic_stamp_ns: f.capture_boottime_finished,
                local_stamp_ns: f.capture_realtime_finished,
                data: Bytes::copy_from_slice(bytes),
            })
        }
    }

    unsafe fn next_frame(&self, timeout_us: u32) -> Result<*mut uvc_frame, uvc_error> {
        if self.stream.is_null() {
            return Err(uvc_error_UVC_ERROR_INVALID_PARAM);
        }
        let mut frame = ptr::null_mut();
        let err = unsafe { uvc_stream_get_frame(self.stream, &mut frame, timeout_us as i32) };
        if err != uvc_error_UVC_SUCCESS {
            Err(err)
        } else {
            polled_frame(frame)
        }
    }
}

// libuvc can wake without a new sequence (including a spurious condition-variable
// wakeup). A successful call with NULL means no frame, not allocation failure.
fn polled_frame(frame: *mut uvc_frame) -> Result<*mut uvc_frame, uvc_error> {
    if frame.is_null() {
        Err(uvc_error_UVC_ERROR_TIMEOUT)
    } else {
        Ok(frame)
    }
}

impl Drop for StreamHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.stream.is_null() {
                uvc_stream_stop(self.stream);
                uvc_stream_close(self.stream);
            }
            if !self.handle.is_null() {
                uvc_close(self.handle);
            }
            if !self.device.is_null() {
                uvc_unref_device(self.device);
            }
        }
    }
}

impl FrameSource for StreamHandle {
    fn read_frame(&mut self) -> Result<Option<CapturedFrame>, String> {
        match StreamHandle::read_frame(self, FRAME_POLL_US) {
            Ok(frame) => Ok(Some(frame)),
            Err(e) if e == uvc_error_UVC_ERROR_TIMEOUT => Ok(None),
            Err(e) => Err(format!("uvc_stream_get_frame failed: {}", e)),
        }
    }
}

struct UsbContext {
    ptr: *mut usb::libusb_context,
}

impl UsbContext {
    fn new() -> Result<Self, String> {
        unsafe {
            let mut ptr = ptr::null_mut();
            let err = usb::libusb_init(&mut ptr);
            if err == 0 {
                Ok(Self { ptr })
            } else {
                Err(format!("libusb_init failed: {}", usb_error(err)))
            }
        }
    }
}

impl Drop for UsbContext {
    fn drop(&mut self) {
        unsafe {
            if !self.ptr.is_null() {
                usb::libusb_exit(self.ptr);
            }
        }
    }
}

struct UsbDeviceHandle {
    _ctx: UsbContext,
    handle: *mut usb::libusb_device_handle,
    detached: bool,
}

impl UsbDeviceHandle {
    fn open(camera: &CameraIdentity) -> Result<Self, String> {
        let ctx = UsbContext::new()?;
        unsafe {
            let mut devices: *const *mut usb::libusb_device = ptr::null();
            let count = usb::libusb_get_device_list(ctx.ptr, &mut devices);
            if count < 0 {
                return Err(format!(
                    "libusb_get_device_list failed: {}",
                    usb_error(count as i32)
                ));
            }
            if devices.is_null() {
                return Err("libusb_get_device_list returned null".to_string());
            }

            let mut open_err = 0;
            let mut handle = ptr::null_mut();
            for idx in 0..count {
                let dev = *devices.offset(idx as isize);
                if dev.is_null() {
                    continue;
                }

                let mut desc = std::mem::zeroed::<usb::libusb_device_descriptor>();
                let desc_err = usb::libusb_get_device_descriptor(dev, &mut desc);
                if desc_err != 0 {
                    continue;
                }

                if desc.idVendor as u32 == camera.vendor_id
                    && desc.idProduct as u32 == camera.product_id
                    && usb::libusb_get_bus_number(dev) as u32 == camera.bus_number
                    && usb::libusb_get_device_address(dev) as u32 == camera.device_number
                {
                    open_err = usb::libusb_open(dev, &mut handle);
                    break;
                }
            }
            usb::libusb_free_device_list(devices, 1);

            if open_err != 0 {
                return Err(format!("libusb_open failed: {}", usb_error(open_err)));
            }
            if handle.is_null() {
                return Err(format!("HIKMICRO device not found: {}", camera.unique_id));
            }

            Ok(Self {
                _ctx: ctx,
                handle,
                detached: false,
            })
        }
    }

    fn claim_interface(&mut self, iface: c_int) -> Result<(), String> {
        unsafe {
            let active = usb::libusb_kernel_driver_active(self.handle, iface);
            if active == 1 {
                let detach = usb::libusb_detach_kernel_driver(self.handle, iface);
                if detach != 0 {
                    return Err(format!(
                        "libusb_detach_kernel_driver failed: {}",
                        usb_error(detach)
                    ));
                }
                self.detached = true;
            }
            let claim = usb::libusb_claim_interface(self.handle, iface);
            if claim != 0 {
                return Err(format!(
                    "libusb_claim_interface failed: {}",
                    usb_error(claim)
                ));
            }
            Ok(())
        }
    }

    fn release_interface(&self, iface: c_int) -> Result<(), String> {
        unsafe {
            let err = usb::libusb_release_interface(self.handle, iface);
            if err == 0 {
                Ok(())
            } else {
                Err(usb_error(err))
            }
        }
    }

    fn reattach_if_needed(&mut self, iface: c_int) {
        if self.detached {
            unsafe {
                let err = usb::libusb_attach_kernel_driver(self.handle, iface);
                if err != 0 && err != usb::constants::LIBUSB_ERROR_NOT_FOUND {
                    log::warn!("libusb_attach_kernel_driver failed: {}", usb_error(err));
                }
            }
            self.detached = false;
        }
    }

    fn control_in(
        &self,
        request_type: u8,
        request: u8,
        value: u16,
        index: u16,
        len: u16,
    ) -> Result<Vec<u8>, String> {
        let mut data = vec![0u8; len as usize];
        unsafe {
            let got = usb::libusb_control_transfer(
                self.handle,
                request_type,
                request,
                value,
                index,
                data.as_mut_ptr() as *mut c_uchar,
                len,
                USB_TIMEOUT_MS,
            );
            if got < 0 {
                Err(usb_error(got))
            } else {
                data.truncate(got as usize);
                Ok(data)
            }
        }
    }

    fn control_out(
        &self,
        request_type: u8,
        request: u8,
        value: u16,
        index: u16,
        payload: &[u8],
    ) -> Result<i32, String> {
        let mut data = payload.to_vec();
        unsafe {
            let wrote = usb::libusb_control_transfer(
                self.handle,
                request_type,
                request,
                value,
                index,
                data.as_mut_ptr() as *mut c_uchar,
                data.len() as u16,
                USB_TIMEOUT_MS,
            );
            if wrote < 0 {
                Err(usb_error(wrote))
            } else {
                Ok(wrote)
            }
        }
    }

    fn device_descriptor_bytes(&self) -> Result<Vec<u8>, String> {
        unsafe {
            let dev = usb::libusb_get_device(self.handle);
            let mut desc = std::mem::zeroed::<usb::libusb_device_descriptor>();
            let err = usb::libusb_get_device_descriptor(dev, &mut desc);
            if err != 0 {
                return Err(usb_error(err));
            }
            Ok(vec![
                desc.bLength,
                desc.bDescriptorType,
                (desc.bcdUSB & 0xff) as u8,
                (desc.bcdUSB >> 8) as u8,
                desc.bDeviceClass,
                desc.bDeviceSubClass,
                desc.bDeviceProtocol,
                desc.bMaxPacketSize0,
                (desc.idVendor & 0xff) as u8,
                (desc.idVendor >> 8) as u8,
                (desc.idProduct & 0xff) as u8,
                (desc.idProduct >> 8) as u8,
                (desc.bcdDevice & 0xff) as u8,
                (desc.bcdDevice >> 8) as u8,
                desc.iManufacturer,
                desc.iProduct,
                desc.iSerialNumber,
                desc.bNumConfigurations,
            ])
        }
    }

    fn config_descriptor_bytes(&self) -> Result<Vec<Vec<u8>>, String> {
        let device_descriptor = self.device_descriptor_bytes()?;
        let num_configurations = device_descriptor
            .get(17)
            .copied()
            .ok_or_else(|| "short USB device descriptor".to_string())?;

        let mut out = Vec::new();
        for idx in 0..num_configurations {
            let header = self.control_in(0x80, 0x06, (2 << 8) | idx as u16, 0, 9)?;
            if header.len() < 9 {
                continue;
            }

            let total = u16::from_le_bytes([header[2], header[3]]);
            if total < 9 {
                continue;
            }

            let full = self.control_in(0x80, 0x06, (2 << 8) | idx as u16, 0, total)?;
            out.push(full);
        }
        Ok(out)
    }

    fn port_numbers(&self) -> Vec<u32> {
        unsafe {
            let dev = usb::libusb_get_device(self.handle);
            let mut ports = [0u8; 16];
            let got = usb::libusb_get_port_numbers(dev, ports.as_mut_ptr(), ports.len() as c_int);
            if got <= 0 {
                Vec::new()
            } else {
                ports[..got as usize].iter().map(|v| *v as u32).collect()
            }
        }
    }
}

impl Drop for UsbDeviceHandle {
    fn drop(&mut self) {
        unsafe {
            if !self.handle.is_null() {
                usb::libusb_close(self.handle);
            }
        }
    }
}

fn cstr_or_empty(ptr: *const c_char) -> String {
    if ptr.is_null() {
        String::new()
    } else {
        unsafe { CStr::from_ptr(ptr).to_string_lossy().into_owned() }
    }
}

fn usb_error(err: i32) -> String {
    unsafe {
        let name = usb::libusb_error_name(err);
        if name.is_null() {
            format!("LIBUSB_ERROR({})", err)
        } else {
            format!("{} ({})", CStr::from_ptr(name).to_string_lossy(), err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{COMPACT_PAYLOAD_LEN, THERMAL_Y16_LEN, parse_runtime_block};
    use std::time::Instant;

    #[test]
    fn reports_negotiated_descriptor_index_for_each_camera() {
        let mut ctrl: uvc_stream_ctrl_t = unsafe { std::mem::zeroed() };
        ctrl.bFormatIndex = 1;
        ctrl.dwFrameInterval = 400_000;
        for index in [2, 6] {
            ctrl.bFrameIndex = index;
            let format = compact_stream_format(&ctrl);
            assert_eq!(format.frame_index, index as u32);
            assert_eq!(format.format_index, 1);
            assert_eq!(format.frames_per_second, 25.0);
        }
    }

    #[test]
    fn successful_poll_without_frame_is_retryable() {
        assert_eq!(
            polled_frame(ptr::null_mut()),
            Err(uvc_error_UVC_ERROR_TIMEOUT)
        );
        let mut frame = MaybeUninit::<uvc_frame>::uninit();
        assert_eq!(polled_frame(frame.as_mut_ptr()), Ok(frame.as_mut_ptr()));
    }

    /// Exercise the production USB sequence, rather than the separate V4L2 probe.
    #[test]
    #[ignore = "requires one connected 2bdf:0102 camera and USB access"]
    fn camera_calibration_and_compact_stream() {
        let cameras = discover_cameras().expect("camera discovery");
        assert_eq!(cameras.len(), 1, "connect exactly one HIKMICRO camera");
        let camera = &cameras[0];
        eprintln!("camera: {:?}", camera);
        let calibration = read_calibration_for_camera(camera);
        assert!(calibration.ok, "calibration: {}", calibration.error);
        assert_eq!(calibration.factory_blob_length, 0x3800);
        let ctx = UvcContext::new().expect("UVC context");
        let mut stream = open_compact_stream(&ctx, camera).expect("compact negotiation");
        stream.start().expect("start stream");
        eprintln!("negotiated: {:?}", compact_stream_format(&stream.ctrl));
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut count = 0;
        while Instant::now() < deadline {
            let frame = match stream.read_frame(FRAME_POLL_US) {
                Ok(frame) if frame.data.len() >= COMPACT_PAYLOAD_LEN => frame,
                Ok(_) => continue,
                Err(err) if err == uvc_error_UVC_ERROR_TIMEOUT => continue,
                Err(err) => panic!("frame poll failed: {}", err),
            };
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
