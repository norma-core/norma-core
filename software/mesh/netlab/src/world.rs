#![cfg(target_os = "linux")]

use std::net::SocketAddr;

use anyhow::{Result, anyhow};
use patchbay::{
    Device, Firewall, IpSupport, Lab, LinkCondition, LinkDirection, Nat, NatConfig, NatFiltering,
    NatMapping, Router, RouterPreset,
};

use crate::proc::{Node, NodeArgs, Relay};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Kind {
    Public,
    Open,
    Easy,
    EasyAf,
    Hard,
    Cgnat,
    CgnatHard,
    DoubleNat,
    UdpBlocked,
}

impl Kind {
    pub const ALL: [Kind; 9] = [
        Kind::Public,
        Kind::Open,
        Kind::Easy,
        Kind::EasyAf,
        Kind::Hard,
        Kind::Cgnat,
        Kind::CgnatHard,
        Kind::DoubleNat,
        Kind::UdpBlocked,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Kind::Public => "public",
            Kind::Open => "open",
            Kind::Easy => "easy",
            Kind::EasyAf => "easy-af",
            Kind::Hard => "hard",
            Kind::Cgnat => "cgnat",
            Kind::CgnatHard => "cgnat-hard",
            Kind::DoubleNat => "double-nat",
            Kind::UdpBlocked => "udp-blocked",
        }
    }
}

pub struct World {
    pub relay: Relay,
    pub dc: Router,
    pub lab: Lab,
}

impl World {
    pub async fn new(label: &str) -> Result<Self> {
        let lab = Lab::builder().label(label).build().await?;
        let dc = lab
            .add_router("dc")
            .preset(RouterPreset::PublicV4)
            .ip_support(IpSupport::V4Only)
            .build()
            .await?;
        let relay_dev = lab
            .add_device("relay")
            .iface("eth0", dc.id())
            .build()
            .await?;
        let relay = Relay::start(relay_dev, &[]).await?;
        Ok(Self { relay, dc, lab })
    }

    pub async fn add_site(&self, name: &str, kind: Kind) -> Result<Site> {
        match kind {
            Kind::Public => {
                let router = self
                    .lab
                    .add_router(name)
                    .preset(RouterPreset::PublicV4)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::Open => {
                let router = self
                    .lab
                    .add_router(name)
                    .nat(Nat::Open)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::Easy => {
                let router = self
                    .lab
                    .add_router(name)
                    .nat(Nat::Moderate)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::EasyAf => {
                let nat = NatConfig::builder()
                    .mapping(NatMapping::EndpointIndependent)
                    .filtering(NatFiltering::AddressDependent)
                    .build()?;
                let router = self
                    .lab
                    .add_router(name)
                    .nat(nat)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::Hard => {
                let router = self
                    .lab
                    .add_router(name)
                    .nat(Nat::Strict)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::Cgnat => {
                let router = self
                    .lab
                    .add_router(name)
                    .preset(RouterPreset::IspCgnat)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::CgnatHard => {
                let router = self
                    .lab
                    .add_router(name)
                    .preset(RouterPreset::IspCgnatSymmetric)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
            Kind::DoubleNat => {
                let outer = self
                    .lab
                    .add_router(&format!("{name}-outer"))
                    .preset(RouterPreset::IspCgnat)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                let router = self
                    .lab
                    .add_router(name)
                    .nat(Nat::Moderate)
                    .upstream(outer.id())
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: Some(outer),
                })
            }
            Kind::UdpBlocked => {
                let router = self
                    .lab
                    .add_router(name)
                    .nat(Nat::Moderate)
                    .firewall(Firewall::Corporate)
                    .ip_support(IpSupport::V4Only)
                    .build()
                    .await?;
                Ok(Site {
                    router,
                    outer: None,
                })
            }
        }
    }

    pub async fn add_relay(
        &self,
        name: &str,
        link: Option<LinkCondition>,
        extra_args: &[&str],
    ) -> Result<Relay> {
        let dev = self
            .lab
            .add_device(name)
            .iface("eth0", self.dc.id())
            .build()
            .await?;
        if let Some(cond) = link {
            dev.default_iface()
                .ok_or_else(|| anyhow!("relay {name} has no default interface"))?
                .set_condition(cond, LinkDirection::Egress)
                .await?;
        }
        Relay::start(dev, extra_args).await
    }
}

pub struct Site {
    pub router: Router,
    pub outer: Option<Router>,
}

impl Site {
    pub async fn add_peer(&self, world: &World, name: &str) -> Result<Device> {
        world
            .lab
            .add_device(name)
            .iface("eth0", self.router.id())
            .build()
            .await
    }
}

#[derive(Default)]
pub struct PairOpts {
    pub relays_a: Option<Vec<SocketAddr>>,
    pub tcp_relays_a: Option<Vec<SocketAddr>>,
    pub relays_b: Option<Vec<SocketAddr>>,
    pub tcp_relays_b: Option<Vec<SocketAddr>>,
    pub fast_keepalive: bool,
    pub no_direct_upgrade: bool,
}

pub async fn connect_pair(world: &World, a: &Device, b: &Device) -> Result<(Node, Node)> {
    connect_pair_with(world, a, b, PairOpts::default()).await
}

pub async fn connect_pair_with(
    world: &World,
    a: &Device,
    b: &Device,
    opts: PairOpts,
) -> Result<(Node, Node)> {
    let dir_a = tempfile::tempdir()?;
    let dir_b = tempfile::tempdir()?;
    let uri_a = Node::address(a, dir_a.path(), a.name()).await?;
    let relays_a = opts.relays_a.unwrap_or_else(|| vec![world.relay.udp()]);
    let tcp_relays_a = opts.tcp_relays_a.unwrap_or_else(|| vec![world.relay.tcp()]);
    let relays_b = opts.relays_b.unwrap_or_else(|| vec![world.relay.udp()]);
    let tcp_relays_b = opts.tcp_relays_b.unwrap_or_else(|| vec![world.relay.tcp()]);
    let node_a = Node::start(
        a,
        dir_a.path(),
        NodeArgs {
            name: a.name().to_string(),
            relays: relays_a,
            tcp_relays: tcp_relays_a,
            connect: None,
            open_peers: true,
            print_invite: false,
            message: "from-a".to_string(),
            fast_keepalive: opts.fast_keepalive,
            no_direct_upgrade: opts.no_direct_upgrade,
        },
    )
    .await?
    .with_owned_state(dir_a);
    let node_b = Node::start(
        b,
        dir_b.path(),
        NodeArgs {
            name: b.name().to_string(),
            relays: relays_b,
            tcp_relays: tcp_relays_b,
            connect: Some(uri_a),
            open_peers: false,
            print_invite: false,
            message: "from-b".to_string(),
            fast_keepalive: opts.fast_keepalive,
            no_direct_upgrade: opts.no_direct_upgrade,
        },
    )
    .await?
    .with_owned_state(dir_b);
    node_a.wait_message("from-b").await?;
    node_b.wait_message("from-a").await?;
    Ok((node_a, node_b))
}
