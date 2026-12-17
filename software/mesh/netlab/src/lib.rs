pub mod checks;
#[cfg(target_os = "linux")]
pub mod fault;
pub mod path;
#[cfg(target_os = "linux")]
pub mod proc;
#[cfg(target_os = "linux")]
pub mod scenario;
#[cfg(target_os = "linux")]
pub mod world;

pub use checks::Checks;
pub use path::{Event, Path, Transport, parse_line};
#[cfg(target_os = "linux")]
pub use proc::{
    EXPECT_TIMEOUT, Flow, Node, NodeArgs, RELAY_TCP, RELAY_UDP, Relay, SETTLE_WINDOW, Steps,
};
#[cfg(target_os = "linux")]
pub use scenario::{Pair, Plan, RECOVERY_DEFAULT, RECOVERY_FAST, SECOND, lan_ip, watch_health};
#[cfg(target_os = "linux")]
pub use world::{Kind, PairOpts, Site, SiteOpts, World, connect_pair, connect_pair_with};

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
