# HIKMICRO thermal acquisition

Enable `drivers.hikmicro-thermal.enabled: true` in the configuration passed to
station. The driver runs on Linux and Windows. It discovers USB `2bdf:0102` and publishes
`hikmicro-thermal/<serial>`, with device information in
`hikmicro-thermal/device-info/<serial>`. The generic USB video driver excludes vendor `2bdf`
on both.

`src/common.rs` holds what both share: the calibration transaction, the capture
loop and the records. `src/linux.rs` and `src/windows/` only reach the camera.

Station's `libuvc` and `v4l2` Cargo features control the generic USB video driver.
Disabling `libuvc` there does not disable this dedicated thermal driver or its
direct USB access requirements; it does not use the generic V4L2 fallback.

## Production flow (Linux)

1. Discover through libuvc and register the thermal queue.
2. Open through libusb, claim control interface 0 (detach the kernel driver if
   needed), and prime extension-unit 10 selectors 1–6.
3. Write `03 0e` to selector 5. Read selector 3's length header, then its chunks
   using GET_LEN/GET_CUR. Extract the factory blob from the returned container.
4. Release the control interface and reattach its kernel driver. Failed
   calibration permits raw imagery; it cannot produce calibrated Celsius readings.
5. Open through libuvc, select YUYV 256×196 at 25 FPS by descriptor dimensions,
   then probe, commit and start the stream. The negotiated format/frame indices
   differ between camera models.
6. Publish the capture session's record to the device-info queue and flush it
   at once: USB descriptors, negotiated format, payload layout and calibration.
7. Poll at 200 ms intervals. Wait up to `frame-timeout` (default 5 seconds) for
   complete payloads. Publish the retained frames with a reference to the
   session record and without its format and layout. Records written before
   carry the device information inline and the format and layout per block.
   The first 98304 bytes, 256×192 little-endian detector counts, are packed
   losslessly into `y16`, each frame on its own; the following 2048 bytes go
   to `runtime_block` unchanged. A payload of any other length is kept whole in
   `payload`, as in entries written before. Packing, in row-major order:
   - prediction: 0 for the first pixel, the left neighbour in the first row,
     the one above in the first column; elsewhere MED of a = left, b = above,
     c = above-left: min(a, b) if c >= max(a, b), max(a, b) if c <= min(a, b),
     else a + b - c;
   - residual: pixel − prediction mod 2^16, read as int16 and zigzagged
     ((r << 1) ^ (r >> 15));
   - the low bytes of all residuals, then the high bytes, compressed as one
     zstd frame (level 1) with its content size set.
8. The viewer unpacks the counts and reads the runtime block as calibration
   state. It combines these with the 14336-byte factory blob to calculate
   per-pixel Celsius values.

This is not the TC001 `raw / 64 - 273.15` wire format.

## Camera EA6343104 flow audit (2026-09-10)

The successful standalone experiment used the kernel V4L2 interface, captured
25 frames, and then retrieved calibration using UVC extension-unit ioctls.
That proves the camera protocol and payload decoding, but it does **not** test
station's libusb/libuvc access, calibration-before-stream ordering, queue
publication or live UI delivery.

Observed camera facts:

- USB `2bdf:0102`, firmware descriptor `4.09`, serial `EA6343104`.
- Compact 256×196 stream at descriptor index **6**, format index 1, 25 FPS.
- Complete payload size 100352 bytes, runtime marker `aabbccdd`, dimensions 256×192.
- Calibration container 14404 bytes, factory blob at offset 68, length 14336.
- Replaying captured frames 0, 12 and 24 through the actual viewer's
  `renderThermalFrame` succeeds with `usedCalibration=true` and `error=null`.
  Frame 24 yields min 27.078125°C, max 28.59375°C, center 27.546875°C, matching
  the standalone Go decoder. This checks decoder agreement, not physical accuracy.

The audit corrected a hardcoded **metadata** frame index of 2; stream negotiation
already selected by dimensions, so that metadata bug alone does not explain a
failure to capture. It also corrected successful empty polls being treated as
out-of-memory errors, rejected calibration chunks that cannot advance the read,
and added explicit calibration/negotiation/first-frame diagnostics.

The working kernel ioctl probe needed a 512-byte GET_CUR buffer because Linux
caches the control size while this camera changes GET_LEN responses during the
calibration transaction. This requirement must not be copied blindly into the
direct libusb path, which does not use that kernel control cache.

The remaining live failure is not yet reproduced: the camera was disconnected
during this audit. No firmware update or new temperature formula is established
as necessary by the saved data.

## Verify the production acquisition sequence

With exactly one camera connected and no competing capture process:

```sh
cargo test -p hikmicro-thermal camera_calibration_and_compact_stream -- --ignored --nocapture
```

This opt-in hardware test uses the production discovery, calibration and stream
functions in their production order and requires ten complete frames with valid
runtime metadata. It fails at the relevant acquisition stage. It does not test
NormFS publication or the viewer connection.

Optionally set `HIKMICRO_PROBE_OUT` to a new directory to save the last frame and
its matching camera calibration for decoder replay. Direct libusb access requires
read/write permission on `/dev/bus/usb/<bus>/<device>`; access to `/dev/videoN`
alone does not establish this.

## Windows

The camera stays on Windows' own UVC driver (`usbvideo.sys`), as other camera
programs expect, so no driver change (Zadig, WinUSB) is needed, and libusb cannot
claim its control interface. The same production flow runs through other paths:

1. Discover through Media Foundation: video capture devices whose symbolic link
   names `vid_2bdf&pid_0102`. The serial number is the USB device's instance
   id (`USB\VID_2BDF&PID_0102\<serial>`), so the queue names match Linux.
2. Read the device and configuration descriptors from the hub the camera is
   plugged into (`IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION`), which needs
   no administrator rights.
3. Run the calibration transaction on extension unit 10 through the media
   source's `IKsControl`: the unit is the vendor-specific topology node that
   answers the GUID from unit 10's descriptor. A property GET of no data is
   GET_LEN. Windows asks the camera for the length on every call (it changes
   from 5 to 512 during the transaction), so the Linux kernel's cached size is
   no issue here.
4. Open a Media Foundation source reader with converters disabled and select
   the native YUY2 256×196 type nearest 25 FPS. The UVC format and frame
   indices in the session record come from the configuration descriptor.
5. From there on the shared capture loop runs, as on Linux. Frame stamps are
   taken when Media Foundation hands the frame over.

Checked on 2026-12-20 with camera EA8014671 on Windows 11: calibration 14404
bytes in 29 chunks, factory blob 14336 bytes at offset 68; YUY2 256×196 at
25 FPS, UVC format 1, frame **3**; complete 100352-byte frames with runtime
marker `aabbccdd`. The viewer's `renderThermalFrame` decoded a captured frame
with `usedCalibration=true`, 23.9–27.0 °C in a room.

With exactly one camera connected and no other program using it:

```sh
cargo test -p hikmicro-thermal camera_calibration_and_compact_stream -- --ignored --nocapture
```

`HIKMICRO_PROBE_OUT` works as on Linux and also saves the configuration descriptors.
