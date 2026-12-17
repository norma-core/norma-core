pub mod path;

pub use path::{Event, Path, Transport, parse_line};

#[cfg(target_os = "linux")]
pub fn enabled() -> bool {
    std::env::var("MESH_NETLAB").as_deref() == Ok("1")
}

#[cfg(target_os = "linux")]
pub fn init() {
    if !enabled() {
        return;
    }
    if let Err(err) = patchbay::init_userns() {
        panic!(
            "patchbay::init_userns() failed ({err}); ensure unprivileged user namespaces are enabled (sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0)"
        );
    }
}
