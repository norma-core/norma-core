#![cfg(target_os = "linux")]

use std::net::{IpAddr, SocketAddr};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

#[tokio::test(flavor = "current_thread")]
async fn udp_crosses_easy_nat() -> anyhow::Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let lab = patchbay::Lab::new().await?;
    let dc = lab
        .add_router("dc")
        .preset(patchbay::RouterPreset::PublicV4)
        .ip_support(patchbay::IpSupport::V4Only)
        .build()
        .await?;
    let home = lab
        .add_router("home")
        .nat(patchbay::Nat::Moderate)
        .ip_support(patchbay::IpSupport::V4Only)
        .build()
        .await?;
    let srv = lab.add_device("srv").iface("eth0", dc.id()).build().await?;
    let cli = lab
        .add_device("cli")
        .iface("eth0", home.id())
        .build()
        .await?;
    let srv_ip = srv.ip().ok_or_else(|| anyhow::anyhow!("srv has no ip"))?;
    let reflector = SocketAddr::new(IpAddr::V4(srv_ip), 3478);
    let _guard = srv.spawn_reflector(reflector).await?;
    let mapped = cli.probe_udp_mapping(reflector)?;
    assert_eq!(mapped.ip(), IpAddr::V4(home.uplink_ip().unwrap()));
    assert_ne!(mapped.ip(), IpAddr::V4(cli.ip().unwrap()));
    Ok(())
}
