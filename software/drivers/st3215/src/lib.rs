pub mod presets;
pub mod protocol;

pub mod st3215_proto {
    include!("proto/st3215.rs");
}

mod driver;
mod port;
mod port_meta;

mod auto_calibrate;
mod calibrate;
mod state;

#[cfg(test)]
mod calibrate_test;
mod errors;

pub use driver::{start_st3215_driver, St3215Driver};
