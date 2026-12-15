//! Closes a serial port on Windows without tokio's I/O thread ever being the
//! one that asks the USB-serial driver to close.
//!
//! tokio-serial runs the port as a mio named pipe, which always keeps a read in
//! flight. Dropping the stream cancels that read, and the handle is closed by
//! whichever thread takes the cancelled read from the completion port: the
//! tokio worker that also drives all I/O and timers. The WCH CH343 driver has
//! been seen to never return from that close when it came right after traffic,
//! which froze the whole runtime.
//!
//! So a second handle to the port is kept. tokio's own close then only drops a
//! handle, with no call into the driver; the last close, the one the driver
//! sees, is made here on a thread of its own, after the bus has gone quiet. If
//! the driver hangs in it, only that thread waits.

use log::{debug, info, warn};
use std::ffi::c_void;
use std::os::windows::io::{AsRawHandle, RawHandle};
use std::time::{Duration, Instant};

/// No request is sent for this long before the port is closed: enough for the
/// last bytes to leave the adapter and for a servo's reply to arrive.
const QUIET_BEFORE_CLOSE: Duration = Duration::from_millis(50);
/// How long tokio gets to let go of its handle, once the stream is dropped.
const RELEASE_TIMEOUT: Duration = Duration::from_secs(1);
/// From the cancelled read to the purge and close.
const SETTLE_BEFORE_CLOSE: Duration = Duration::from_millis(20);
/// How long the port worker waits for the close before going on without it.
pub(crate) const CLOSE_TIMEOUT: Duration = Duration::from_millis(1500);

const DUPLICATE_SAME_ACCESS: u32 = 2;
const PURGE_TXABORT: u32 = 1;
const PURGE_RXABORT: u32 = 2;
const PURGE_TXCLEAR: u32 = 4;
const PURGE_RXCLEAR: u32 = 8;
const OBJECT_BASIC_INFORMATION: u32 = 0;

/// PUBLIC_OBJECT_BASIC_INFORMATION.
#[repr(C)]
#[derive(Default)]
struct ObjectBasicInformation {
    attributes: u32,
    granted_access: u32,
    handle_count: u32,
    pointer_count: u32,
    reserved: [u32; 10],
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn DuplicateHandle(
        source_process: *mut c_void,
        source: *mut c_void,
        target_process: *mut c_void,
        target: *mut *mut c_void,
        access: u32,
        inherit: i32,
        options: u32,
    ) -> i32;
    fn PurgeComm(handle: *mut c_void, flags: u32) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
}

#[link(name = "ntdll")]
unsafe extern "system" {
    fn NtQueryObject(
        handle: *mut c_void,
        class: u32,
        information: *mut c_void,
        length: u32,
        return_length: *mut u32,
    ) -> i32;
}

/// The second handle to the port. Whoever holds it closes it, once.
struct PortHandle(RawHandle);

// SAFETY: a handle is a process-wide value, usable from any thread.
unsafe impl Send for PortHandle {}

impl PortHandle {
    /// How many handles the port has open, this one included.
    fn open_handles(&self) -> Option<u32> {
        let mut info = ObjectBasicInformation::default();
        // SAFETY: the handle is open, and info is a buffer of the given size.
        let status = unsafe {
            NtQueryObject(
                self.0,
                OBJECT_BASIC_INFORMATION,
                (&raw mut info).cast(),
                size_of::<ObjectBasicInformation>() as u32,
                std::ptr::null_mut(),
            )
        };
        (status >= 0).then_some(info.handle_count)
    }
}

#[derive(Debug, PartialEq)]
enum Closed {
    Yes,
    /// tokio still held its handle: closing ours would have left the driver's
    /// close to tokio's I/O thread. The handle stays open until the process
    /// exits.
    StillShared,
}

/// Waits until this is the port's only handle, then purges and closes it. Runs
/// on its own thread: the purge and the close are calls into the driver.
fn close_last_handle(handle: PortHandle, port_name: &str) -> Closed {
    let started = Instant::now();
    loop {
        match handle.open_handles() {
            Some(1) => break,
            Some(_) if started.elapsed() < RELEASE_TIMEOUT => {
                std::thread::sleep(Duration::from_millis(2));
            }
            Some(count) => {
                warn!(
                    "ST3215 port {port_name}: still {count} handles open after {:?}, left for process exit to close",
                    RELEASE_TIMEOUT
                );
                return Closed::StillShared;
            }
            None => {
                // Cannot tell: closing now is no worse than not having this
                // module at all, and frees the port.
                warn!("ST3215 port {port_name}: cannot count the port's handles, closing now");
                break;
            }
        }
    }
    std::thread::sleep(SETTLE_BEFORE_CLOSE);

    debug!("ST3215 port {port_name}: purging");
    // SAFETY: the handle is open. A purge that fails, as on an unplugged
    // adapter, changes nothing for the close.
    if unsafe {
        PurgeComm(
            handle.0,
            PURGE_TXABORT | PURGE_RXABORT | PURGE_TXCLEAR | PURGE_RXCLEAR,
        )
    } == 0
    {
        debug!(
            "ST3215 port {port_name}: purge failed: {}",
            std::io::Error::last_os_error()
        );
    }

    debug!("ST3215 port {port_name}: closing");
    // SAFETY: the handle is open and owned here, nothing uses it afterwards.
    if unsafe { CloseHandle(handle.0) } == 0 {
        warn!(
            "ST3215 port {port_name}: close failed: {}",
            std::io::Error::last_os_error()
        );
    }
    Closed::Yes
}

/// Owns the second handle of an open port. `close` is the orderly way out;
/// dropping the guard, as when the worker task itself is dropped, still gets
/// the port closed off tokio's threads.
pub(crate) struct PortCloseGuard {
    handle: Option<PortHandle>,
    port_name: String,
}

impl PortCloseGuard {
    pub(crate) fn new(port: &tokio_serial::SerialStream, port_name: &str) -> std::io::Result<Self> {
        Self::for_handle(port.as_raw_handle(), port_name)
    }

    fn for_handle(handle: RawHandle, port_name: &str) -> std::io::Result<Self> {
        let mut duplicate = std::ptr::null_mut();
        // SAFETY: the source handle is open, and duplicate is written before
        // a successful return.
        let ok = unsafe {
            let process = GetCurrentProcess();
            DuplicateHandle(
                process,
                handle,
                process,
                &mut duplicate,
                0,
                0,
                DUPLICATE_SAME_ACCESS,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(Self {
            handle: Some(PortHandle(duplicate)),
            port_name: port_name.to_string(),
        })
    }

    /// Closes `port`. Returns once the port is closed, or after CLOSE_TIMEOUT
    /// if the driver does not return from the close: then the port stays busy
    /// until the adapter is replugged, and only the closing thread is lost.
    /// Returns false in that case only.
    pub(crate) async fn close<P>(mut self, port: P) -> bool {
        let port_name = std::mem::take(&mut self.port_name);
        let Some(handle) = self.handle.take() else {
            return true;
        };
        let started = Instant::now();

        // Nothing is sent or read from here on.
        tokio::time::sleep(QUIET_BEFORE_CLOSE).await;
        // Cancels the read mio keeps in flight; tokio's I/O thread then closes
        // tokio's handle, which is not the last one.
        drop(port);

        let (done_tx, done_rx) = tokio::sync::oneshot::channel();
        let thread_port_name = port_name.clone();
        let spawned = std::thread::Builder::new()
            .name(format!("st3215-close-{port_name}"))
            .spawn(move || {
                let _ = done_tx.send(close_last_handle(handle, &thread_port_name));
            });
        if let Err(e) = spawned {
            // The handle went with the closure and stays open until exit.
            warn!("ST3215 port {port_name}: cannot start the closing thread: {e}");
            return true;
        }

        match tokio::time::timeout(CLOSE_TIMEOUT, done_rx).await {
            Ok(Ok(Closed::Yes)) => {
                info!(
                    "ST3215 port {port_name} closed in {} ms",
                    started.elapsed().as_millis()
                );
            }
            Ok(Ok(Closed::StillShared)) | Ok(Err(_)) => {}
            Err(_) => {
                warn!(
                    "ST3215 port {port_name}: the driver has not closed the port after {:?}; going on without it, the port may stay busy until the adapter is replugged",
                    CLOSE_TIMEOUT
                );
                return false;
            }
        }
        true
    }
}

impl Drop for PortCloseGuard {
    fn drop(&mut self) {
        let Some(handle) = self.handle.take() else {
            return;
        };
        let port_name = std::mem::take(&mut self.port_name);
        // Not closed here: this may be a tokio thread, or the thread shutting
        // the runtime down. If the thread cannot start, the handle stays open
        // until the process exits.
        let _ = std::thread::Builder::new()
            .name(format!("st3215-close-{port_name}"))
            .spawn(move || {
                close_last_handle(handle, &port_name);
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::{Path, PathBuf};

    fn temp_file(name: &str) -> (PathBuf, std::fs::File) {
        let path = std::env::temp_dir().join(format!("st3215-{}-{name}", std::process::id()));
        let file = std::fs::File::create(&path).unwrap();
        (path, file)
    }

    /// Opening a file unshared works only once all its handles are closed.
    fn all_handles_closed(path: &Path) -> bool {
        std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(path)
            .is_ok()
    }

    #[test]
    fn counts_the_handles_of_a_file() {
        let (path, file) = temp_file("count");
        let mut guard = PortCloseGuard::for_handle(file.as_raw_handle(), "test").unwrap();
        let handle = guard.handle.take().unwrap();

        assert_eq!(handle.open_handles(), Some(2));
        drop(file);
        assert_eq!(handle.open_handles(), Some(1));
        assert!(!all_handles_closed(&path));

        assert_eq!(close_last_handle(handle, "test"), Closed::Yes);
        assert!(all_handles_closed(&path));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn a_shared_handle_is_left_open() {
        let (path, file) = temp_file("shared");
        let mut guard = PortCloseGuard::for_handle(file.as_raw_handle(), "test").unwrap();
        let handle = guard.handle.take().unwrap();

        assert_eq!(close_last_handle(handle, "test"), Closed::StillShared);
        drop(file);
        assert!(!all_handles_closed(&path));
        // Left open for good, as in station: Windows deletes the file when the
        // test process exits.
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn close_drops_the_port_then_closes_the_last_handle() {
        let (path, file) = temp_file("close");
        let guard = PortCloseGuard::for_handle(file.as_raw_handle(), "test").unwrap();

        guard.close(file).await;

        assert!(all_handles_closed(&path));
        std::fs::remove_file(path).unwrap();
    }

    /// The way tokio-serial holds a port: a mio named pipe with a read in
    /// flight, whose handle tokio's I/O thread closes after the stream is
    /// dropped.
    #[tokio::test]
    async fn close_takes_the_last_close_from_a_tokio_pipe_with_a_read_in_flight() {
        use tokio::io::AsyncReadExt;
        use tokio::net::windows::named_pipe::{ClientOptions, ServerOptions};

        let name = format!(r"\\.\pipe\st3215-close-test-{}", std::process::id());
        let mut server = ServerOptions::new().create(&name).unwrap();
        let mut client = ClientOptions::new().open(&name).unwrap();
        server.connect().await.unwrap();

        let guard = PortCloseGuard::for_handle(client.as_raw_handle(), "test").unwrap();
        let mut byte = [0u8; 1];
        let read = tokio::time::timeout(Duration::from_millis(50), client.read(&mut byte));
        assert!(read.await.is_err(), "nothing was sent");

        guard.close(client).await;

        // The server reads the end of the pipe only once every handle of the
        // client is closed.
        let end = tokio::time::timeout(Duration::from_millis(50), server.read(&mut byte));
        assert!(matches!(end.await, Ok(Ok(0)) | Ok(Err(_))));
    }

    #[test]
    fn a_dropped_guard_closes_its_handle_once_the_port_is_dropped() {
        let (path, file) = temp_file("drop");
        let guard = PortCloseGuard::for_handle(file.as_raw_handle(), "test").unwrap();

        drop(guard);
        std::thread::sleep(Duration::from_millis(100));
        assert!(!all_handles_closed(&path));

        drop(file);
        let started = Instant::now();
        while !all_handles_closed(&path) {
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "handle left open"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
        std::fs::remove_file(path).unwrap();
    }
}
