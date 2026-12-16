//! Closes a serial port on Windows off tokio's I/O thread.
//!
//! tokio-serial keeps a read in flight. Dropping the stream cancels it, and the
//! tokio worker that drives all I/O and timers closes the handle. The WCH CH343
//! driver may never return from a close right after traffic, which froze the
//! whole runtime.
//!
//! So a second handle is kept, and tokio's close does not reach the driver. The
//! last close is made here, on its own thread, once the bus is quiet.

use log::{debug, info, warn};
use std::ffi::c_void;
use std::os::windows::io::{AsRawHandle, RawHandle};
use std::time::{Duration, Instant};

/// Enough for the last bytes to leave and for a servo's reply to arrive.
const QUIET_BEFORE_CLOSE: Duration = Duration::from_millis(50);
/// How long tokio gets to let go of its handle.
const RELEASE_TIMEOUT: Duration = Duration::from_secs(1);
const SETTLE_BEFORE_CLOSE: Duration = Duration::from_millis(20);
pub(crate) const CLOSE_TIMEOUT: Duration = Duration::from_millis(1500);

const DUPLICATE_SAME_ACCESS: u32 = 2;
const PURGE_TXABORT: u32 = 1;
const PURGE_RXABORT: u32 = 2;
const PURGE_TXCLEAR: u32 = 4;
const PURGE_RXCLEAR: u32 = 8;
const OBJECT_BASIC_INFORMATION: u32 = 0;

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
    /// tokio still held its handle. Ours stays open until the process exits, or
    /// tokio's I/O thread would make the driver's close.
    StillShared,
}

/// Waits until this is the port's only handle, then purges and closes it.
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
                // Closing now is no worse than without this module.
                warn!("ST3215 port {port_name}: cannot count the port's handles, closing now");
                break;
            }
        }
    }
    std::thread::sleep(SETTLE_BEFORE_CLOSE);

    debug!("ST3215 port {port_name}: purging");
    // SAFETY: the handle is open. A failed purge does not matter.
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
    // SAFETY: the handle is open, owned here and not used afterwards.
    if unsafe { CloseHandle(handle.0) } == 0 {
        warn!(
            "ST3215 port {port_name}: close failed: {}",
            std::io::Error::last_os_error()
        );
    }
    Closed::Yes
}

/// Holds the second handle. Dropping the guard also closes it off tokio's threads.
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

    /// Returns false if the driver has not closed the port after CLOSE_TIMEOUT. The
    /// port then stays busy until the adapter is replugged.
    pub(crate) async fn close<P>(mut self, port: P) -> bool {
        let port_name = std::mem::take(&mut self.port_name);
        let Some(handle) = self.handle.take() else {
            return true;
        };
        let started = Instant::now();

        tokio::time::sleep(QUIET_BEFORE_CLOSE).await;
        // tokio's I/O thread now closes tokio's handle, which is not the last one.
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
        // Not closed here: this may be a tokio thread.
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
