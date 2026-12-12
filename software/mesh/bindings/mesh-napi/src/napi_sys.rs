#![allow(non_camel_case_types)]

use std::ffi::{CString, c_char, c_int, c_void};
use std::ptr;

pub type napi_env = *mut c_void;
pub type napi_value = *mut c_void;
pub type napi_callback_info = *mut c_void;
pub type napi_deferred = *mut c_void;
pub type napi_async_work = *mut c_void;
pub type napi_status = c_int;

pub const NAPI_OK: napi_status = 0;
pub const NAPI_AUTO_LENGTH: usize = usize::MAX;

pub type napi_callback =
    Option<unsafe extern "C" fn(env: napi_env, info: napi_callback_info) -> napi_value>;
pub type napi_async_execute_callback =
    Option<unsafe extern "C" fn(env: napi_env, data: *mut c_void)>;
pub type napi_async_complete_callback =
    Option<unsafe extern "C" fn(env: napi_env, status: napi_status, data: *mut c_void)>;

unsafe extern "C" {
    pub fn napi_create_function(
        env: napi_env,
        utf8name: *const c_char,
        length: usize,
        cb: napi_callback,
        data: *mut c_void,
        result: *mut napi_value,
    ) -> napi_status;

    pub fn napi_set_named_property(
        env: napi_env,
        object: napi_value,
        utf8name: *const c_char,
        value: napi_value,
    ) -> napi_status;

    pub fn napi_get_cb_info(
        env: napi_env,
        cbinfo: napi_callback_info,
        argc: *mut usize,
        argv: *mut napi_value,
        this_arg: *mut napi_value,
        data: *mut *mut c_void,
    ) -> napi_status;

    pub fn napi_create_string_utf8(
        env: napi_env,
        str_: *const c_char,
        length: usize,
        result: *mut napi_value,
    ) -> napi_status;

    pub fn napi_get_value_string_utf8(
        env: napi_env,
        value: napi_value,
        buf: *mut c_char,
        bufsize: usize,
        result: *mut usize,
    ) -> napi_status;

    pub fn napi_get_undefined(env: napi_env, result: *mut napi_value) -> napi_status;

    pub fn napi_create_error(
        env: napi_env,
        code: napi_value,
        msg: napi_value,
        result: *mut napi_value,
    ) -> napi_status;

    pub fn napi_throw_error(env: napi_env, code: *const c_char, msg: *const c_char) -> napi_status;

    pub fn napi_create_promise(
        env: napi_env,
        deferred: *mut napi_deferred,
        promise: *mut napi_value,
    ) -> napi_status;

    pub fn napi_resolve_deferred(
        env: napi_env,
        deferred: napi_deferred,
        resolution: napi_value,
    ) -> napi_status;

    pub fn napi_reject_deferred(
        env: napi_env,
        deferred: napi_deferred,
        rejection: napi_value,
    ) -> napi_status;

    pub fn napi_create_async_work(
        env: napi_env,
        async_resource: napi_value,
        async_resource_name: napi_value,
        execute: napi_async_execute_callback,
        complete: napi_async_complete_callback,
        data: *mut c_void,
        result: *mut napi_async_work,
    ) -> napi_status;

    pub fn napi_queue_async_work(env: napi_env, work: napi_async_work) -> napi_status;

    pub fn napi_delete_async_work(env: napi_env, work: napi_async_work) -> napi_status;
}

pub unsafe fn js_undefined(env: napi_env) -> napi_value {
    let mut val = ptr::null_mut();
    unsafe {
        let _ = napi_get_undefined(env, &mut val);
    }
    val
}

pub unsafe fn js_string(env: napi_env, s: &str) -> Result<napi_value, &'static str> {
    let mut val = ptr::null_mut();
    let rc =
        unsafe { napi_create_string_utf8(env, s.as_ptr().cast::<c_char>(), s.len(), &mut val) };
    if rc == NAPI_OK {
        Ok(val)
    } else {
        Err("napi_create_string_utf8 failed")
    }
}

pub unsafe fn extract_string(env: napi_env, val: napi_value) -> Result<String, String> {
    let mut len = 0usize;
    let rc1 = unsafe { napi_get_value_string_utf8(env, val, ptr::null_mut(), 0, &mut len) };
    if rc1 != NAPI_OK {
        return Err("expected a UTF-8 string argument".into());
    }
    let mut buf = vec![0u8; len + 1];
    let mut written = 0usize;
    let rc2 = unsafe {
        napi_get_value_string_utf8(
            env,
            val,
            buf.as_mut_ptr().cast::<c_char>(),
            buf.len(),
            &mut written,
        )
    };
    if rc2 != NAPI_OK {
        return Err("failed to read UTF-8 string argument".into());
    }
    buf.truncate(written);
    String::from_utf8(buf).map_err(|_| "argument contained invalid UTF-8".into())
}

pub unsafe fn throw_js_error(env: napi_env, msg: &str) -> napi_value {
    let clean: String = msg.chars().filter(|&c| c != '\0').collect();
    if let Ok(cstr) = CString::new(clean) {
        unsafe {
            let _ = napi_throw_error(env, ptr::null(), cstr.as_ptr());
        }
    }
    unsafe { js_undefined(env) }
}

pub unsafe fn make_js_error(env: napi_env, msg: &str) -> napi_value {
    let msg_val = match unsafe { js_string(env, msg) } {
        Ok(v) => v,
        Err(_) => return unsafe { js_undefined(env) },
    };
    let mut err_obj = ptr::null_mut();
    let rc = unsafe { napi_create_error(env, ptr::null_mut(), msg_val, &mut err_obj) };
    if rc == NAPI_OK { err_obj } else { msg_val }
}

pub unsafe fn export_fn(
    env: napi_env,
    exports: napi_value,
    name: &str,
    cb: unsafe extern "C" fn(napi_env, napi_callback_info) -> napi_value,
) -> Result<(), &'static str> {
    let cname = CString::new(name).map_err(|_| "invalid function name")?;
    let mut fn_val = ptr::null_mut();
    let rc1 = unsafe {
        napi_create_function(
            env,
            cname.as_ptr(),
            NAPI_AUTO_LENGTH,
            Some(cb),
            ptr::null_mut(),
            &mut fn_val,
        )
    };
    if rc1 != NAPI_OK {
        return Err("napi_create_function failed");
    }
    let rc2 = unsafe { napi_set_named_property(env, exports, cname.as_ptr(), fn_val) };
    if rc2 != NAPI_OK {
        return Err("napi_set_named_property failed");
    }
    Ok(())
}

struct PromiseJob {
    deferred: napi_deferred,
    work: napi_async_work,
    rx: Option<tokio::sync::oneshot::Receiver<Result<String, String>>>,
    result: Option<Result<String, String>>,
}

unsafe extern "C" fn execute_promise_job(_env: napi_env, data: *mut c_void) {
    let job = unsafe { &mut *data.cast::<PromiseJob>() };
    let outcome = match job.rx.take() {
        Some(rx) => match rx.blocking_recv() {
            Ok(res) => res,
            Err(_) => Err("mesh runtime task cancelled before completion".into()),
        },
        None => Err("missing async receiver".into()),
    };
    job.result = Some(outcome);
}

unsafe extern "C" fn complete_promise_job(env: napi_env, _status: napi_status, data: *mut c_void) {
    let mut job = unsafe { Box::from_raw(data.cast::<PromiseJob>()) };
    match job
        .result
        .take()
        .unwrap_or_else(|| Err("async job produced no result".into()))
    {
        Ok(json_str) => match unsafe { js_string(env, &json_str) } {
            Ok(val) => unsafe {
                let _ = napi_resolve_deferred(env, job.deferred, val);
            },
            Err(e) => {
                let err_val = unsafe { make_js_error(env, e) };
                unsafe {
                    let _ = napi_reject_deferred(env, job.deferred, err_val);
                }
            }
        },
        Err(err_msg) => {
            let err_val = unsafe { make_js_error(env, &err_msg) };
            unsafe {
                let _ = napi_reject_deferred(env, job.deferred, err_val);
            }
        }
    }
    if !job.work.is_null() {
        unsafe {
            let _ = napi_delete_async_work(env, job.work);
        }
    }
}

/// Bridges any Rust `Future<Output = Result<String, String>>` spawned onto a Tokio runtime
/// into a native JavaScript `Promise<string>` via ABI-stable `napi_create_async_work`.
pub unsafe fn promise_from_oneshot(
    env: napi_env,
    op_name: &str,
    rx: tokio::sync::oneshot::Receiver<Result<String, String>>,
) -> napi_value {
    let mut deferred = ptr::null_mut();
    let mut promise = ptr::null_mut();
    if unsafe { napi_create_promise(env, &mut deferred, &mut promise) } != NAPI_OK {
        return unsafe { throw_js_error(env, "napi_create_promise failed") };
    }
    let res_name = match unsafe { js_string(env, op_name) } {
        Ok(v) => v,
        Err(e) => return unsafe { throw_js_error(env, e) },
    };
    let mut job = Box::new(PromiseJob {
        deferred,
        work: ptr::null_mut(),
        rx: Some(rx),
        result: None,
    });
    let mut work = ptr::null_mut();
    let job_ptr = (&raw mut *job).cast::<c_void>();
    if unsafe {
        napi_create_async_work(
            env,
            ptr::null_mut(),
            res_name,
            Some(execute_promise_job),
            Some(complete_promise_job),
            job_ptr,
            &mut work,
        )
    } != NAPI_OK
    {
        return unsafe { throw_js_error(env, "napi_create_async_work failed") };
    }
    job.work = work;
    let raw_job = Box::into_raw(job);
    if unsafe { napi_queue_async_work(env, work) } != NAPI_OK {
        unsafe {
            let _ = napi_delete_async_work(env, work);
            drop(Box::from_raw(raw_job));
        }
        return unsafe { throw_js_error(env, "napi_queue_async_work failed") };
    }
    promise
}
