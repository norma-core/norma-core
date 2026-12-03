pub mod wifi_lamp_proto {
    include!("proto/wifi_lamp.rs");
}

mod driver;
mod service;

pub use driver::{
    RX_QUEUE_ID, TX_QUEUE_ID, WifiLampDriver, WifiLampDriverConfig, start_wifi_lamp_driver,
};
