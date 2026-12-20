//! Bindings to hik_shim.c.

use std::os::raw::{c_char, c_int};

#[repr(C)]
#[derive(Clone)]
pub struct Device {
    pub id: [c_char; 512],
    pub name: [c_char; 256],
}

impl Default for Device {
    fn default() -> Self {
        Self {
            id: [0; 512],
            name: [0; 256],
        }
    }
}

#[repr(C)]
pub struct Usb {
    pub instance: [c_char; 256],
    pub hub: [c_char; 256],
    pub locations: [c_char; 2048],
    pub port: u32,
}

impl Default for Usb {
    fn default() -> Self {
        Self {
            instance: [0; 256],
            hub: [0; 256],
            locations: [0; 2048],
            port: 0,
        }
    }
}

#[repr(C)]
#[derive(Clone, Debug, Default)]
pub struct Format {
    pub index: u32,
    pub fourcc: u32,
    pub width: u32,
    pub height: u32,
    pub fps_num: u32,
    pub fps_den: u32,
}

#[repr(C)]
pub struct Frame {
    pub data: *const u8,
    pub len: u32,
}

impl Default for Frame {
    fn default() -> Self {
        Self {
            data: std::ptr::null(),
            len: 0,
        }
    }
}

#[repr(C)]
pub struct Capture {
    _private: [u8; 0],
}

#[repr(C)]
pub struct Xu {
    _private: [u8; 0],
}

unsafe extern "C" {
    pub fn nc_hik_thread_init() -> c_int;
    pub fn nc_hik_thread_done();
    pub fn nc_hik_list(out: *mut Device, cap: c_int) -> c_int;
    pub fn nc_hik_usb_device(link: *const c_char, out: *mut Usb) -> c_int;
    pub fn nc_hik_device_descriptor(link: *const c_char, out: *mut u8, cap: c_int) -> c_int;
    pub fn nc_hik_descriptor(
        link: *const c_char,
        kind: u8,
        index: u8,
        lang: u16,
        out: *mut u8,
        cap: c_int,
    ) -> c_int;
    pub fn nc_hik_xu_open(
        link: *const c_char,
        guid: *const u8,
        probe: u8,
        err: *mut c_int,
    ) -> *mut Xu;
    pub fn nc_hik_xu_close(xu: *mut Xu);
    pub fn nc_hik_xu_len(xu: *mut Xu, selector: u8, len: *mut u32) -> c_int;
    pub fn nc_hik_xu_get(xu: *mut Xu, selector: u8, data: *mut u8, len: u32) -> c_int;
    pub fn nc_hik_xu_set(xu: *mut Xu, selector: u8, data: *const u8, len: u32) -> c_int;
    pub fn nc_hik_open(
        link: *const c_char,
        fourcc: u32,
        width: u32,
        height: u32,
        fps: f64,
        chosen: *mut Format,
        err: *mut c_int,
    ) -> *mut Capture;
    pub fn nc_hik_read(c: *mut Capture, frame: *mut Frame) -> c_int;
    pub fn nc_hik_close(c: *mut Capture);
}
