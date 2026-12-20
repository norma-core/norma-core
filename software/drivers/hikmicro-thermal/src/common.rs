//! What the Linux and Windows backends share: the calibration transaction over
//! the extension unit, the capture loop and what it writes to NormFS.

use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

use bytes::{Bytes, BytesMut};
use prost::Message;
use station_iface::WRITE_TIMEOUT;

use crate::{
    COMPACT_PAYLOAD_LEN, COMPACT_UVC_HEIGHT, COMPACT_UVC_WIDTH, CameraIdentity, FOURCC_YUY2,
    RUNTIME_BLOCK_LEN, SENSOR_WIDTH, Sink, THERMAL_Y16_LEN, compact_layout, enqueue_envelope,
    hikmicro_proto::hikmicro, parse_runtime_block, y16::Y16Encoder,
};

pub(crate) const HIK_VENDOR_ID: u16 = 0x2bdf;
pub(crate) const HIK_PRODUCT_ID: u16 = 0x0102;
/// The extension unit that holds the calibration.
pub(crate) const XU_UNIT_ID: u8 = 10;
/// The YUY2 GUID of a UVC uncompressed format descriptor.
pub(crate) const YUY2_GUID: &[u8; 16] = b"YUY2\0\0\x10\0\x80\0\0\xaa\0\x38\x9b\x71";
// Publish each captured frame immediately for the live thermal mirror.
const FRAMES_PER_RX_ENVELOPE: usize = 1;
const SHORT_FRAME_LOG_INTERVAL: Duration = Duration::from_secs(5);

pub(crate) struct CapturedFrame {
    pub(crate) sequence: u32,
    pub(crate) monotonic_stamp_ns: u64,
    pub(crate) local_stamp_ns: u64,
    pub(crate) data: Bytes,
}

/// A started compact stream.
pub(crate) trait FrameSource {
    /// Waits a short while for the next frame: `Ok(None)` when none came, so the
    /// caller can look at its stop flag.
    fn read_frame(&mut self) -> Result<Option<CapturedFrame>, String>;
}

/// UVC requests to the calibration extension unit.
pub(crate) trait XuControl {
    fn get_len(&self, selector: u8) -> Result<u16, String>;
    fn get_cur(&self, selector: u8, len: u16) -> Result<Vec<u8>, String>;
    fn set_cur(&self, selector: u8, payload: &[u8]) -> Result<(), String>;
}

/// `frame_skip` is the number of frames dropped after each kept frame,
/// so we keep 1 of every `frame_skip + 1`. `0` keeps every frame.
pub(crate) fn should_keep(count: u64, frame_skip: u32) -> bool {
    count.is_multiple_of(frame_skip as u64 + 1)
}

pub(crate) fn compact_stream_format(
    format_index: u32,
    frame_index: u32,
    frames_per_second: f32,
    source_format: u32,
) -> hikmicro::CompactStreamFormat {
    hikmicro::CompactStreamFormat {
        fourcc: FOURCC_YUY2,
        format_index,
        frame_index,
        uvc_width: COMPACT_UVC_WIDTH,
        uvc_height: COMPACT_UVC_HEIGHT,
        frames_per_second,
        guid: Bytes::from_static(YUY2_GUID),
        source_format,
    }
}

/// Writes the capture session's record once the format is negotiated and starts
/// landing it at once: it is a single small record, so its page would otherwise
/// stay open until the capture ends.
fn write_session_record(
    camera: &CameraIdentity,
    device_info: &hikmicro::DeviceInfo,
    sink: &Sink,
) -> Result<Option<hikmicro::DeviceInfoRef>, String> {
    let envelope = hikmicro::RxEnvelope {
        device_info: Some(device_info.clone()),
        ..Default::default()
    };
    let mut buf = BytesMut::new();
    envelope.encode(&mut buf).map_err(|e| e.to_string())?;
    // Bounded so shutdown can join this thread.
    let written = sink.runtime.block_on(sink.normfs.enqueue_timeout(
        &sink.device_info_queue_id,
        buf.freeze(),
        WRITE_TIMEOUT,
    ));
    let id = match written {
        Ok(id) => id,
        Err(normfs::Error::RecordTooLarge(len)) => {
            log::warn!(
                "HIKMICRO {} device info is {} bytes, too large for {}; frames will carry it inline",
                camera.unique_id,
                len,
                sink.device_info_queue_id
            );
            return Ok(None);
        }
        Err(e) => return Err(e.to_string()),
    };
    let normfs = sink.normfs.clone();
    let queue = sink.device_info_queue_id.clone();
    let unique_id = camera.unique_id.clone();
    sink.runtime.spawn(async move {
        if let Err(e) = normfs.flush_queue(&queue).await {
            log::warn!("HIKMICRO {} device info not flushed: {}", unique_id, e);
        }
    });

    Ok(Some(hikmicro::DeviceInfoRef {
        queue: sink.device_info_queue_id.as_str().to_string(),
        id: id.value_to_bytes(),
    }))
}

/// Publishes the session record, then the frames of a started stream until
/// `stop` is set or no complete frame came for `frame_timeout`.
/// `device_info.stream_format` is the negotiated format.
pub(crate) fn run_capture(
    camera: &CameraIdentity,
    device_info: &hikmicro::DeviceInfo,
    sink: &Sink,
    stop: &AtomicBool,
    frame_timeout: Duration,
    frame_skip: u32,
    source: &mut impl FrameSource,
) -> Result<(), String> {
    let mut y16 = Y16Encoder::new().map_err(|e| format!("Y16 encoder: {}", e))?;
    let device_info_ref = write_session_record(camera, device_info, sink)?;
    // Frames that reference the session record do not repeat what it holds.
    let session = match device_info_ref {
        Some(device_info_ref) => Session {
            stream_format: None,
            layout: None,
            device_info_ref: Some(device_info_ref),
            inline_device_info: None,
        },
        None => Session {
            stream_format: device_info.stream_format.clone(),
            layout: Some(compact_layout()),
            device_info_ref: None,
            inline_device_info: Some(device_info.clone()),
        },
    };

    let mut block_sequence = 0u32;
    let mut last_valid_frame = Instant::now();
    let mut short_frame_count = 0u64;
    let mut last_short_frame_warn = None;
    let mut valid_frame_count = 0u64;
    let mut frames = Vec::with_capacity(FRAMES_PER_RX_ENVELOPE);
    while !stop.load(Ordering::Acquire) {
        if last_valid_frame.elapsed() > frame_timeout {
            flush_frames_block(sink, &session, &mut block_sequence, &mut frames)?;
            return Err(format!(
                "no complete HIKMICRO frames for {:.1}s",
                frame_timeout.as_secs_f32()
            ));
        }

        let frame = match source.read_frame() {
            Ok(Some(frame)) => frame,
            Ok(None) => continue,
            Err(e) => {
                flush_frames_block(sink, &session, &mut block_sequence, &mut frames)?;
                return Err(e);
            }
        };
        let now = Instant::now();
        if frame.data.len() < COMPACT_PAYLOAD_LEN {
            short_frame_count = short_frame_count.wrapping_add(1);
            let should_warn = match last_short_frame_warn {
                Some(last_warn) => now.duration_since(last_warn) >= SHORT_FRAME_LOG_INTERVAL,
                None => true,
            };
            if should_warn {
                log::warn!(
                    "Skipping short HIKMICRO frames: latest={} bytes, expected={} bytes, count_since_valid={}",
                    frame.data.len(),
                    COMPACT_PAYLOAD_LEN,
                    short_frame_count
                );
                last_short_frame_warn = Some(now);
            }
            continue;
        }

        last_valid_frame = now;
        short_frame_count = 0;
        last_short_frame_warn = None;

        if valid_frame_count == 0 {
            let runtime = parse_runtime_block(&frame.data[THERMAL_Y16_LEN..COMPACT_PAYLOAD_LEN]);
            log::info!(
                "HIKMICRO {} first complete frame: bytes={}, runtime_marker_ok={}, sensor={}x{}",
                camera.unique_id,
                frame.data.len(),
                runtime.marker_ok,
                runtime.frame_width,
                runtime.frame_height
            );
        }

        let count = valid_frame_count;
        valid_frame_count = valid_frame_count.wrapping_add(1);
        if !should_keep(count, frame_skip) {
            continue;
        }

        frames.push(thermal_frame_from_capture(frame, &mut y16));
        if frames.len() >= FRAMES_PER_RX_ENVELOPE {
            flush_frames_block(sink, &session, &mut block_sequence, &mut frames)?;
        }
    }

    flush_frames_block(sink, &session, &mut block_sequence, &mut frames)?;

    Ok(())
}

/// What every frames record of one capture session repeats.
struct Session {
    stream_format: Option<hikmicro::CompactStreamFormat>,
    layout: Option<hikmicro::CompactPayloadLayout>,
    device_info_ref: Option<hikmicro::DeviceInfoRef>,
    // Set only when the device-info queue refused the record.
    inline_device_info: Option<hikmicro::DeviceInfo>,
}

fn flush_frames_block(
    sink: &Sink,
    session: &Session,
    block_sequence: &mut u32,
    frames: &mut Vec<hikmicro::ThermalFrame>,
) -> Result<(), String> {
    if frames.is_empty() {
        return Ok(());
    }

    enqueue_frames_block(sink, session, *block_sequence, std::mem::take(frames))?;
    *block_sequence = block_sequence.wrapping_add(1);
    frames.reserve(FRAMES_PER_RX_ENVELOPE);
    Ok(())
}

fn enqueue_frames_block(
    sink: &Sink,
    session: &Session,
    block_sequence: u32,
    frames: Vec<hikmicro::ThermalFrame>,
) -> Result<(), String> {
    let first = frames.first().expect("non-empty frames block");
    let last = frames.last().expect("non-empty frames block");
    let block = hikmicro::ThermalFramesBlock {
        sequence: block_sequence,
        frame_count: frames.len() as u32,
        monotonic_start_ns: first.monotonic_stamp_ns,
        monotonic_end_ns: last.monotonic_stamp_ns,
        local_start_ns: first.local_stamp_ns,
        local_end_ns: last.local_stamp_ns,
        stream_format: session.stream_format.clone(),
        layout: session.layout.clone(),
        frames,
    };

    enqueue_envelope(
        sink,
        hikmicro::RxEnvelope {
            device_info: session.inline_device_info.clone(),
            frames: Some(block),
            device_info_ref: session.device_info_ref.clone(),
        },
    )
}

pub(crate) fn thermal_frame_from_capture(
    frame: CapturedFrame,
    y16: &mut Y16Encoder,
) -> hikmicro::ThermalFrame {
    let runtime = frame
        .data
        .get(THERMAL_Y16_LEN..THERMAL_Y16_LEN + RUNTIME_BLOCK_LEN)
        .map(parse_runtime_block)
        .unwrap_or_default();

    let mut thermal = hikmicro::ThermalFrame {
        sequence: frame.sequence,
        monotonic_stamp_ns: frame.monotonic_stamp_ns,
        local_stamp_ns: frame.local_stamp_ns,
        runtime: Some(runtime),
        ..Default::default()
    };
    // Any other length is kept whole, so no captured byte is dropped.
    if frame.data.len() == COMPACT_PAYLOAD_LEN {
        match y16.encode(&frame.data[..THERMAL_Y16_LEN], SENSOR_WIDTH as usize) {
            Ok(encoded) => {
                thermal.set_y16_encoding(hikmicro::Y16Encoding::Y16MedSplitZstd);
                thermal.y16 = Bytes::from(encoded);
                thermal.runtime_block = frame.data.slice(THERMAL_Y16_LEN..);
                return thermal;
            }
            Err(e) => log::warn!("HIKMICRO Y16 encoding failed, storing raw: {}", e),
        }
    }
    thermal.payload = frame.data;
    thermal
}

/// The calibration transaction: prime selectors 1–6, ask for the container on
/// selector 5, then read its length and its chunks from selector 3.
pub(crate) fn read_calibration(dev: &impl XuControl) -> Result<hikmicro::CalibrationData, String> {
    prime_xu(dev);
    dev.set_cur(5, &[0x03, 0x0e])?;

    let first_len = dev.get_len(3)?;
    let length_header = dev.get_cur(3, first_len.clamp(5, 512))?;
    if length_header.len() < 5 || length_header[0] != 0x01 {
        return Err(format!(
            "unexpected calibration length header: {}",
            hex_prefix(&length_header, 16)
        ));
    }

    let declared = u32::from_le_bytes([
        length_header[1],
        length_header[2],
        length_header[3],
        length_header[4],
    ]) as usize;
    if declared == 0 || declared > 1024 * 1024 {
        return Err(format!("invalid calibration length: {}", declared));
    }

    let mut container = Vec::with_capacity(declared);
    let mut chunks = Vec::new();
    while container.len() < declared {
        let len = dev.get_len(3)?;
        let chunk = dev.get_cur(3, len)?;
        if chunk.len() <= 5 {
            return Err(format!("short calibration chunk: {}", chunk.len()));
        }

        let index = u32::from_le_bytes([chunk[1], chunk[2], chunk[3], chunk[4]]);
        let payload_len = (declared - container.len()).min(chunk.len() - 5);
        let payload = chunk[5..5 + payload_len].to_vec();
        container.extend_from_slice(&payload);
        chunks.push(hikmicro::CalibrationChunk {
            index,
            header: Bytes::copy_from_slice(&chunk[..5]),
            payload: Bytes::from(payload),
        });
    }

    let (blob_offset, blob_len) = parse_factory_blob_range(&container);
    if blob_len == 0 {
        return Err("calibration container has no valid factory blob".to_string());
    }
    Ok(hikmicro::CalibrationData {
        attempted: true,
        ok: true,
        error: String::new(),
        length_header: Bytes::from(length_header),
        declared_length: declared as u32,
        container: Bytes::from(container),
        factory_blob_offset: blob_offset as u32,
        factory_blob_length: blob_len as u32,
        chunks,
    })
}

/// A failed calibration as the device info records it.
pub(crate) fn failed_calibration(error: String) -> hikmicro::CalibrationData {
    hikmicro::CalibrationData {
        attempted: true,
        error,
        ..Default::default()
    }
}

fn parse_factory_blob_range(container: &[u8]) -> (usize, usize) {
    if container.len() >= 0x44 {
        let len = u32::from_le_bytes([
            container[0x40],
            container[0x41],
            container[0x42],
            container[0x43],
        ]) as usize;
        if len > 0 && 0x44 + len <= container.len() {
            return (0x44, len);
        }
    }
    (0, 0)
}

fn prime_xu(dev: &impl XuControl) {
    for selector in 1..=6 {
        if let Ok(len) = dev.get_len(selector) {
            let len = len.clamp(1, 512);
            let _ = dev.get_cur(selector, len);
        }
    }
}

/// The device info's USB part from the raw descriptors.
pub(crate) fn usb_device_info(
    camera: &CameraIdentity,
    device_descriptor: Vec<u8>,
    config_descriptors: Vec<Vec<u8>>,
    port_numbers: Vec<u32>,
) -> Result<hikmicro::UsbDeviceInfo, String> {
    if device_descriptor.len() < 18 {
        return Err(format!(
            "short USB device descriptor: {} bytes",
            device_descriptor.len()
        ));
    }
    let usb_bcd = u16::from_le_bytes([device_descriptor[2], device_descriptor[3]]) as u32;
    let device_bcd = u16::from_le_bytes([device_descriptor[12], device_descriptor[13]]) as u32;

    Ok(hikmicro::UsbDeviceInfo {
        vendor_id: camera.vendor_id,
        product_id: camera.product_id,
        bus_number: camera.bus_number,
        device_number: camera.device_number,
        port_numbers,
        unique_id: camera.unique_id.clone(),
        manufacturer: camera.manufacturer.clone(),
        product: camera.product.clone(),
        serial_number: camera.serial_number.clone(),
        usb_bcd,
        device_bcd,
        device_class: device_descriptor[4] as u32,
        device_subclass: device_descriptor[5] as u32,
        device_protocol: device_descriptor[6] as u32,
        max_packet_size0: device_descriptor[7] as u32,
        num_configurations: device_descriptor[17] as u32,
        device_descriptor: Bytes::from(device_descriptor),
        config_descriptors: config_descriptors.into_iter().map(Bytes::from).collect(),
    })
}

pub(crate) fn fallback_usb_info(camera: &CameraIdentity) -> hikmicro::UsbDeviceInfo {
    hikmicro::UsbDeviceInfo {
        vendor_id: camera.vendor_id,
        product_id: camera.product_id,
        bus_number: camera.bus_number,
        device_number: camera.device_number,
        unique_id: camera.unique_id.clone(),
        manufacturer: camera.manufacturer.clone(),
        product: camera.product.clone(),
        serial_number: camera.serial_number.clone(),
        ..Default::default()
    }
}

#[cfg(any(target_os = "windows", test))]
/// The GUID of extension unit `unit_id`, as its descriptor in a configuration
/// descriptor gives it.
pub(crate) fn extension_unit_guid(config: &[u8], unit_id: u8) -> Option<[u8; 16]> {
    video_descriptors(config)
        .find(|&(subclass, d)| {
            // VC_EXTENSION_UNIT: bUnitID, then guidExtensionCode.
            subclass == VIDEO_CONTROL && d.len() >= 20 && d[2] == 0x06 && d[3] == unit_id
        })
        .map(|(_, d)| d[4..20].try_into().unwrap())
}

#[cfg(any(target_os = "windows", test))]
/// The UVC format and frame indices of the YUY2 frame of this size: the
/// numbers a UVC probe sends, which differ between camera models.
pub(crate) fn yuy2_frame_indices(config: &[u8], width: u32, height: u32) -> Option<(u32, u32)> {
    let mut yuy2_format = None;
    for (subclass, d) in video_descriptors(config) {
        if subclass != VIDEO_STREAMING {
            continue;
        }
        match d[2] {
            // VS_FORMAT_UNCOMPRESSED: bFormatIndex, bNumFrameDescriptors, guidFormat.
            0x04 if d.len() >= 21 => {
                yuy2_format = (&d[5..21] == YUY2_GUID).then_some(d[3] as u32);
            }
            // VS_FRAME_UNCOMPRESSED: bFrameIndex, bmCapabilities, wWidth, wHeight.
            0x05 if d.len() >= 9 => {
                let w = u16::from_le_bytes([d[5], d[6]]) as u32;
                let h = u16::from_le_bytes([d[7], d[8]]) as u32;
                if let Some(format) = yuy2_format
                    && (w, h) == (width, height)
                {
                    return Some((format, d[3] as u32));
                }
            }
            // The frames that follow belong to another format.
            0x06 | 0x0a | 0x0c | 0x10 | 0x12 | 0x13 | 0x16 => yuy2_format = None,
            _ => {}
        }
    }
    None
}

#[cfg(any(target_os = "windows", test))]
const VIDEO_CONTROL: u8 = 1;
#[cfg(any(target_os = "windows", test))]
const VIDEO_STREAMING: u8 = 2;

#[cfg(any(target_os = "windows", test))]
/// The class-specific video descriptors (CS_INTERFACE) of a configuration
/// descriptor, with the subclass of the video interface they follow: their
/// subtypes mean one thing in a control interface and another in a streaming one.
fn video_descriptors(config: &[u8]) -> impl Iterator<Item = (u8, &[u8])> {
    let mut subclass = 0u8;
    descriptors(config).filter_map(move |d| match d[1] {
        // INTERFACE: bInterfaceClass 0x0e is video.
        0x04 if d.len() >= 9 => {
            subclass = if d[5] == 0x0e { d[6] } else { 0 };
            None
        }
        0x24 if d.len() >= 4 && subclass != 0 => Some((subclass, d)),
        _ => None,
    })
}

#[cfg(any(target_os = "windows", test))]
/// The descriptors of a configuration descriptor, each with its length byte.
fn descriptors(config: &[u8]) -> impl Iterator<Item = &[u8]> {
    let mut rest = config;
    std::iter::from_fn(move || {
        let len = *rest.first()? as usize;
        if len < 2 || len > rest.len() {
            return None;
        }
        let (d, tail) = rest.split_at(len);
        rest = tail;
        Some(d)
    })
}

pub(crate) fn hex_prefix(data: &[u8], max: usize) -> String {
    data.iter()
        .take(max)
        .map(|b| format!("{:02x}", b))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compact_frames_are_stored_encoded_and_lossless() {
        let mut y16 = Y16Encoder::new().unwrap();
        let mut seed = 1u32;
        let data: Vec<u8> = (0..COMPACT_PAYLOAD_LEN)
            .map(|_| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                (seed >> 16) as u8
            })
            .collect();
        let capture = |data: Vec<u8>| CapturedFrame {
            sequence: 7,
            monotonic_stamp_ns: 1,
            local_stamp_ns: 2,
            data: Bytes::from(data),
        };

        let frame = thermal_frame_from_capture(capture(data.clone()), &mut y16);
        assert_eq!(frame.y16_encoding(), hikmicro::Y16Encoding::Y16MedSplitZstd);
        assert!(frame.payload.is_empty());
        let mut restored = crate::y16::decode(
            &frame.y16,
            SENSOR_WIDTH as usize,
            crate::SENSOR_HEIGHT as usize,
        )
        .unwrap();
        restored.extend_from_slice(&frame.runtime_block);
        assert_eq!(restored, data);

        let mut long = data;
        long.push(0xab);
        let frame = thermal_frame_from_capture(capture(long.clone()), &mut y16);
        assert_eq!(frame.y16_encoding(), hikmicro::Y16Encoding::Y16Raw);
        assert!(frame.y16.is_empty() && frame.runtime_block.is_empty());
        assert_eq!(frame.payload, long);
    }

    #[test]
    fn should_keep_zero_skip_keeps_every_frame() {
        assert!(should_keep(0, 0));
        assert!(should_keep(1, 0));
        assert!(should_keep(2, 0));
    }

    #[test]
    fn should_keep_skip_one_keeps_every_other_frame() {
        assert!(should_keep(0, 1));
        assert!(!should_keep(1, 1));
        assert!(should_keep(2, 1));
        assert!(!should_keep(3, 1));
    }

    #[test]
    fn should_keep_skip_two_keeps_one_of_every_three() {
        assert!(should_keep(0, 2));
        assert!(!should_keep(1, 2));
        assert!(!should_keep(2, 2));
        assert!(should_keep(3, 2));
    }

    const XU_GUID: [u8; 16] = [
        0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f,
        0x10,
    ];

    fn interface(subclass: u8) -> Vec<u8> {
        vec![9, 0x04, 0, 0, 0, 0x0e, subclass, 0, 0]
    }

    fn frame(index: u8, width: u16, height: u16) -> Vec<u8> {
        let mut d = vec![30, 0x24, 0x05, index, 0];
        d.extend_from_slice(&width.to_le_bytes());
        d.extend_from_slice(&height.to_le_bytes());
        d.resize(30, 0);
        d
    }

    fn uncompressed_format(index: u8, guid: &[u8; 16]) -> Vec<u8> {
        let mut d = vec![27, 0x24, 0x04, index, 1];
        d.extend_from_slice(guid);
        d.resize(27, 0);
        d
    }

    /// A camera with an extension unit, then an MJPEG format whose header looks
    /// like that unit, and a YUY2 format whose frames come after an NV12 one.
    fn config() -> Vec<u8> {
        let mut c = vec![9, 0x02, 0, 0, 2, 1, 0, 0x80, 250];
        c.extend(interface(1));
        let mut xu = vec![26, 0x24, 0x06, 10];
        xu.extend_from_slice(&XU_GUID);
        xu.resize(26, 0);
        c.extend(xu);
        c.extend(interface(2));
        // VS_FORMAT_MJPEG with bFormatIndex 10, then its 256x196 frame.
        c.extend([11, 0x24, 0x06, 10, 1, 0, 0, 0, 0, 0, 0]);
        let mut mjpeg_frame = frame(1, 256, 196);
        mjpeg_frame[2] = 0x07;
        c.extend(mjpeg_frame);
        let mut nv12 = *YUY2_GUID;
        nv12[..4].copy_from_slice(b"NV12");
        c.extend(uncompressed_format(1, &nv12));
        c.extend(frame(1, 256, 196));
        c.extend(uncompressed_format(2, YUY2_GUID));
        c.extend(frame(1, 256, 192));
        c.extend(frame(6, 256, 196));
        let total = c.len() as u16;
        c[2..4].copy_from_slice(&total.to_le_bytes());
        c
    }

    #[test]
    fn finds_the_extension_unit_in_the_control_interface() {
        assert_eq!(extension_unit_guid(&config(), 10), Some(XU_GUID));
        assert_eq!(extension_unit_guid(&config(), 11), None);
    }

    #[test]
    fn finds_the_yuy2_frame_by_size() {
        assert_eq!(yuy2_frame_indices(&config(), 256, 196), Some((2, 6)));
        assert_eq!(yuy2_frame_indices(&config(), 256, 192), Some((2, 1)));
        assert_eq!(yuy2_frame_indices(&config(), 640, 480), None);
    }

    #[test]
    fn stops_at_a_truncated_descriptor() {
        let mut c = config();
        c.truncate(40);
        assert_eq!(yuy2_frame_indices(&c, 256, 196), None);
        assert_eq!(descriptors(&[5, 0x24]).count(), 0);
    }
}
