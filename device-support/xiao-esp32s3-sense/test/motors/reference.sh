#!/bin/bash
# Builds a small station around the real ST3215 driver of norma-core, for motors.py: bash test/motors/reference.sh [norma-core folder]
# The driver is copied and gets one change: its ports come from ST3215_PORTS ("path=serial,...") and not from USB. Result: ~/st3215-ref/target/release/st3215-ref
set -e
cd "$(dirname "$0")/../.."; N=$(realpath "${1:-../..}"); O=${REFDIR:-$HOME/st3215-ref}; mkdir -p "$O/main/src"
for p in software/drivers/st3215 software/station/shared/station-iface protobufs; do mkdir -p "$O/$p"; cp -ru "$N/$p/." "$O/$p/"; done
mkdir -p "$O"/software/{drivers/st3215,station/shared/station-iface}/src/proto
python3 - "$O/software/drivers/st3215/src/driver.rs" <<'P'
import sys
f = sys.argv[1]; s = open(f).read()
if "ST3215_PORTS" not in s:
    s = s.replace("use tokio_serial::{available_ports, SerialPortInfo, SerialPortType};", """use tokio_serial::{SerialPortInfo, SerialPortType};

fn available_ports() -> std::io::Result<Vec<SerialPortInfo>> {
    Ok(std::env::var("ST3215_PORTS").unwrap_or_default().split(',').filter_map(|p| p.split_once('=')).filter(|p| std::path::Path::new(p.0).exists())
        .map(|(path, serial)| SerialPortInfo { port_name: path.to_string(), port_type: SerialPortType::UsbPort(tokio_serial::UsbPortInfo {
            vid: 0x1a86, pid: 0x55d3, serial_number: Some(serial.to_string()), manufacturer: Some("Maker".into()), product: Some("Prod".into()) }) }).collect())
}""")
    assert "ST3215_PORTS" in s
    open(f, "w").write(s)
P
cat > "$O/Cargo.toml" <<'T'
[workspace]
resolver = "3"
members = ["main", "software/drivers/st3215", "software/station/shared/station-iface"]
[workspace.package]
version = "0.1.0"
T
awk '/^\[/ { on = /^.workspace.dependencies/ } on' "$N/Cargo.toml" | tr -d '\r' >> "$O/Cargo.toml"
cat > "$O/main/Cargo.toml" <<'T'
[package]
name = "st3215-ref"
version = "0.1.0"
edition = "2021"
[dependencies]
normfs = { workspace = true }
tokio = { workspace = true }
bytes = { workspace = true }
st3215 = { path = "../software/drivers/st3215" }
station_iface = { path = "../software/station/shared/station-iface" }
env_logger = "0.11"
T
cat > "$O/main/src/main.rs" <<'R'
use std::sync::Arc;
struct Engine;
impl station_iface::StationEngine for Engine {
    fn register_queue(&self, _: &normfs::QueueId, _: station_iface::iface_proto::drivers::QueueDataType, _: Vec<station_iface::iface_proto::envelope::QueueOpt>) {}
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env_logger::init();
    let a: Vec<String> = std::env::args().collect();
    let fs = Arc::new(normfs::NormFS::new(std::path::PathBuf::from(&a[2]), normfs::NormFsSettings::default()).await?);
    for q in ["commands", "inference-states"] { fs.ensure_queue_exists_for_write(&fs.resolve(q)).await?; }
    let driver = st3215::start_st3215_driver(fs.clone(), Arc::new(Engine)).await?;
    let server = normfs::server::Server::new(format!("127.0.0.1:{}", a[1]).parse()?, fs.clone()).await?;
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    tokio::select! { r = server.run() => r?, _ = term.recv() => {} }
    driver.stop(std::time::Duration::from_secs(2)).await;
    fs.close().await?;
    Ok(())
}
R
cd "$O" && cargo build --release -q 2>&1 | tail -30; ls -la target/release/st3215-ref
