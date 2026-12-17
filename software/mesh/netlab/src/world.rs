#![cfg(target_os = "linux")]

use std::net::SocketAddr;

use anyhow::{Result, anyhow, bail};
use patchbay::{
    DefaultRegions, Device, Firewall, IpSupport, Ipv4Net, Lab, LinkCondition, LinkDirection, Nat,
    NatConfig, NatFiltering, NatMapping, Region, Router, RouterBuilder, RouterPreset,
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
    pub regions: Option<DefaultRegions>,
}

impl World {
    pub async fn new(label: &str) -> Result<Self> {
        Self::build(label, false, false).await
    }

    pub async fn with_regions(label: &str) -> Result<Self> {
        Self::build(label, true, false).await
    }

    pub async fn dual_stack(label: &str) -> Result<Self> {
        Self::build(label, false, true).await
    }

    async fn build(label: &str, regions: bool, v6: bool) -> Result<Self> {
        let lab = Lab::builder().label(label).build().await?;
        let regions = if regions {
            Some(lab.add_default_regions().await?)
        } else {
            None
        };
        let mut dc = lab.add_router("dc");
        dc = if v6 {
            dc.preset(RouterPreset::Public)
        } else {
            dc.preset(RouterPreset::PublicV4)
                .ip_support(IpSupport::V4Only)
        };
        if let Some(regions) = &regions {
            dc = dc.region(&regions.us);
        }
        let dc = dc.build().await?;
        let relay_dev = lab
            .add_device("relay")
            .iface("eth0", dc.id())
            .build()
            .await?;
        let relay = Relay::start_on(relay_dev, v6, &[]).await?;
        Ok(Self {
            relay,
            dc,
            lab,
            regions,
        })
    }

    pub async fn add_dc(&self, name: &str, region: &Region) -> Result<Router> {
        self.lab
            .add_router(name)
            .preset(RouterPreset::PublicV4)
            .ip_support(IpSupport::V4Only)
            .region(region)
            .build()
            .await
    }

    pub async fn add_relay_at(&self, name: &str, dc: &Router) -> Result<Relay> {
        let dev = self
            .lab
            .add_device(name)
            .iface("eth0", dc.id())
            .build()
            .await?;
        Relay::start(dev, &[]).await
    }

    pub async fn add_v6_site(&self, name: &str, preset: RouterPreset) -> Result<Site> {
        let router = self.lab.add_router(name).preset(preset).build().await?;
        Ok(Site {
            router,
            outer: None,
        })
    }

    pub async fn add_site(&self, name: &str, kind: Kind) -> Result<Site> {
        self.add_site_with(name, kind, SiteOpts::default()).await
    }

    pub async fn add_site_with(&self, name: &str, kind: Kind, opts: SiteOpts) -> Result<Site> {
        if kind == Kind::DoubleNat && (opts.transit_mtu.is_some() || opts.region.is_some()) {
            bail!("transit_mtu and region are not supported for double-nat sites");
        }
        let outer = if kind == Kind::DoubleNat {
            Some(self.add_isp(&format!("{name}-outer")).await?)
        } else if let Some(mtu) = opts.transit_mtu {
            let mut transit = self
                .lab
                .add_router(&format!("{name}-transit"))
                .preset(RouterPreset::PublicV4)
                .ip_support(IpSupport::V4Only)
                .mtu(mtu);
            if let Some(region) = &opts.region {
                transit = transit.region(region);
            }
            Some(transit.build().await?)
        } else {
            None
        };
        let builder = self.lab.add_router(name);
        if opts.tcp_timeout.is_some() && kind != Kind::UdpBlocked {
            bail!("tcp_timeout is only supported for udp-blocked sites");
        }
        let mut builder = match (kind, opts.udp_timeouts) {
            (Kind::UdpBlocked, None) if opts.tcp_timeout.is_some() => builder
                .nat(
                    NatConfig::builder()
                        .mapping(NatMapping::EndpointIndependent)
                        .filtering(NatFiltering::AddressAndPortDependent)
                        .tcp_established_timeout(opts.tcp_timeout.unwrap_or_default())
                        .build()?,
                )
                .firewall(Firewall::Corporate),
            (Kind::Easy | Kind::Hard, Some((single, stream))) => builder.nat(
                NatConfig::builder()
                    .mapping(if kind == Kind::Easy {
                        NatMapping::EndpointIndependent
                    } else {
                        NatMapping::EndpointDependent
                    })
                    .filtering(NatFiltering::AddressAndPortDependent)
                    .udp_timeout(single)
                    .udp_stream_timeout(stream)
                    .build()?,
            ),
            (_, Some(_)) => bail!("udp_timeouts is only supported for easy and hard sites"),
            (_, None) => self.plain_site(builder, kind)?,
        };
        if let Some(outer) = &outer {
            builder = builder.upstream(outer.id());
        }
        if let Some(mtu) = opts.mtu {
            builder = builder.mtu(mtu);
        }
        if let Some(cidr) = opts.downstream_cidr {
            builder = builder.downstream_cidr(cidr);
        }
        if opts.pmtu_blackhole {
            builder = builder.block_icmp_frag_needed();
        }
        if let Some(region) = &opts.region
            && outer.is_none()
        {
            builder = builder.region(region);
        }
        let router = builder.ip_support(IpSupport::V4Only).build().await?;
        if opts.pmtu_blackhole {
            crate::fault::install_pmtu_blackhole(&router).await?;
            if let Some(outer) = &outer {
                crate::fault::install_pmtu_blackhole(outer).await?;
            }
        }
        Ok(Site { router, outer })
    }

    fn plain_site(&self, builder: RouterBuilder, kind: Kind) -> Result<RouterBuilder> {
        Ok(match kind {
            Kind::Public => builder.preset(RouterPreset::PublicV4),
            Kind::Open => builder.nat(Nat::Open),
            Kind::Easy => builder.nat(Nat::Moderate),
            Kind::EasyAf => builder.nat(
                NatConfig::builder()
                    .mapping(NatMapping::EndpointIndependent)
                    .filtering(NatFiltering::AddressDependent)
                    .build()?,
            ),
            Kind::Hard => builder.nat(Nat::Strict),
            Kind::Cgnat => builder.preset(RouterPreset::IspCgnat),
            Kind::CgnatHard => builder.preset(RouterPreset::IspCgnatSymmetric),
            Kind::DoubleNat => builder.nat(Nat::Moderate),
            Kind::UdpBlocked => builder.nat(Nat::Moderate).firewall(Firewall::Corporate),
        })
    }

    pub async fn add_isp(&self, name: &str) -> Result<Router> {
        self.lab
            .add_router(name)
            .preset(RouterPreset::IspCgnat)
            .ip_support(IpSupport::V4Only)
            .build()
            .await
    }

    pub async fn add_home_behind(&self, name: &str, isp: &Router) -> Result<Site> {
        let router = self
            .lab
            .add_router(name)
            .nat(Nat::Moderate)
            .upstream(isp.id())
            .ip_support(IpSupport::V4Only)
            .build()
            .await?;
        Ok(Site {
            router,
            outer: None,
        })
    }

    pub async fn add_dc_host(&self, name: &str) -> Result<Device> {
        self.lab
            .add_device(name)
            .iface("eth0", self.dc.id())
            .build()
            .await
    }

    pub async fn add_relay(
        &self,
        name: &str,
        link: Option<LinkCondition>,
        extra_args: &[&str],
    ) -> Result<Relay> {
        self.add_relay_with(name, link, LinkDirection::Egress, extra_args)
            .await
    }

    pub async fn add_relay_with(
        &self,
        name: &str,
        link: Option<LinkCondition>,
        direction: LinkDirection,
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
                .set_condition(cond, direction)
                .await?;
        }
        Relay::start(dev, extra_args).await
    }
}

#[derive(Default)]
pub struct SiteOpts {
    pub mtu: Option<u32>,
    pub downstream_cidr: Option<Ipv4Net>,
    pub udp_timeouts: Option<(u32, u32)>,
    pub tcp_timeout: Option<u32>,
    pub pmtu_blackhole: bool,
    pub transit_mtu: Option<u32>,
    pub region: Option<Region>,
}

#[derive(Clone)]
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
    pub invite: bool,
    pub mutual: bool,
    pub listen_v6: bool,
    pub send_interval_ms: Option<u64>,
    pub message_a: Option<String>,
    pub message_b: Option<String>,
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
    let relays_a = opts.relays_a.unwrap_or_else(|| vec![world.relay.udp()]);
    let tcp_relays_a = opts.tcp_relays_a.unwrap_or_else(|| vec![world.relay.tcp()]);
    let relays_b = opts.relays_b.unwrap_or_else(|| vec![world.relay.udp()]);
    let tcp_relays_b = opts.tcp_relays_b.unwrap_or_else(|| vec![world.relay.tcp()]);
    let message_a = opts.message_a.unwrap_or_else(|| "from-a".to_string());
    let message_b = opts.message_b.unwrap_or_else(|| "from-b".to_string());
    let send_interval_ms = opts.send_interval_ms.unwrap_or(250);
    let bare_uri = if opts.invite {
        None
    } else {
        Some(Node::address(a, dir_a.path(), a.name()).await?)
    };
    let uri_b = if opts.mutual {
        Some(Node::address(b, dir_b.path(), b.name()).await?)
    } else {
        None
    };
    let node_a = Node::start(
        a,
        dir_a.path(),
        NodeArgs {
            name: a.name().to_string(),
            relays: relays_a,
            tcp_relays: tcp_relays_a,
            connect: uri_b,
            open_peers: !opts.invite,
            print_invite: opts.invite,
            message: message_a.clone(),
            send_interval_ms,
            fast_keepalive: opts.fast_keepalive,
            no_direct_upgrade: opts.no_direct_upgrade,
            listen_v6: opts.listen_v6,
            also_connect: Vec::new(),
        },
    )
    .await?
    .with_owned_state(dir_a);
    let uri_a = match bare_uri {
        Some(uri) => uri,
        None => node_a.invite().await?,
    };
    let node_b = Node::start(
        b,
        dir_b.path(),
        NodeArgs {
            name: b.name().to_string(),
            relays: relays_b,
            tcp_relays: tcp_relays_b,
            connect: Some(uri_a),
            open_peers: opts.mutual,
            print_invite: false,
            message: message_b.clone(),
            send_interval_ms,
            fast_keepalive: opts.fast_keepalive,
            no_direct_upgrade: opts.no_direct_upgrade,
            listen_v6: opts.listen_v6,
            also_connect: Vec::new(),
        },
    )
    .await?
    .with_owned_state(dir_b);
    node_a.wait_message(&message_b).await?;
    node_b.wait_message(&message_a).await?;
    Ok((node_a, node_b))
}
