#![cfg(target_os = "linux")]

use std::net::Ipv4Addr;
use std::time::{Duration, Instant};

use anyhow::{Result, anyhow, bail};
use patchbay::Device;

use crate::checks::Checks;
use crate::path::Path;
use crate::proc::{Flow, Node, Relay};
use crate::world::{Kind, PairOpts, Site, SiteOpts, World, connect_pair_with};

pub const SECOND: Duration = Duration::from_secs(1);
pub const RECOVERY_FAST: Duration = Duration::from_secs(5);
pub const RECOVERY_DEFAULT: Duration = Duration::from_secs(23);

pub async fn watch_health(
    nodes: &[&Node],
    relays: &[&Relay],
    checks: &mut Checks,
    until: Instant,
) -> Instant {
    loop {
        let mut health = Checks::new();
        for node in nodes {
            health.check("health", node.check_health().await);
        }
        for relay in relays {
            health.check("health", relay.check_health());
        }
        let now = Instant::now();
        if !health.is_clean() {
            for failure in health.failures() {
                checks.require(false, || failure.clone());
            }
            return now.min(until);
        }
        if now >= until {
            return until;
        }
        tokio::time::sleep((until - now).min(Duration::from_millis(250))).await;
    }
}

pub fn lan_ip(site: &Site, dev: &Device) -> Result<Ipv4Addr> {
    if site.router.ip_support() == Some(patchbay::IpSupport::V6Only) {
        Ok(Ipv4Addr::UNSPECIFIED)
    } else if site.router.nat_config().is_some() {
        dev.ip().ok_or_else(|| anyhow!("{} has no ip", dev.name()))
    } else {
        Ok(Ipv4Addr::UNSPECIFIED)
    }
}

pub struct Plan {
    pub dev_a: Device,
    pub dev_b: Device,
    pub site_a: Site,
    pub site_b: Site,
    pub world: World,
}

impl Plan {
    pub async fn new(label: &str, kind_a: Kind, kind_b: Kind) -> Result<Self> {
        Self::with_sites(
            label,
            kind_a,
            SiteOpts::default(),
            kind_b,
            SiteOpts::default(),
        )
        .await
    }

    pub async fn with_sites(
        label: &str,
        kind_a: Kind,
        opts_a: SiteOpts,
        kind_b: Kind,
        opts_b: SiteOpts,
    ) -> Result<Self> {
        let world = World::new(label).await?;
        let site_a = world.add_site_with("site-a", kind_a, opts_a).await?;
        let site_b = world.add_site_with("site-b", kind_b, opts_b).await?;
        let dev_a = site_a.add_peer(&world, "peer-a").await?;
        let dev_b = site_b.add_peer(&world, "peer-b").await?;
        Ok(Self {
            dev_a,
            dev_b,
            site_a,
            site_b,
            world,
        })
    }

    pub async fn same_lan(label: &str, kind: Kind, opts: SiteOpts) -> Result<Self> {
        let world = World::new(label).await?;
        let site_a = world.add_site_with("lan", kind, opts).await?;
        let site_b = site_a.clone();
        let dev_a = site_a.add_peer(&world, "peer-a").await?;
        let dev_b = site_b.add_peer(&world, "peer-b").await?;
        Ok(Self {
            dev_a,
            dev_b,
            site_a,
            site_b,
            world,
        })
    }

    pub async fn shared_isp(label: &str) -> Result<Self> {
        let world = World::new(label).await?;
        let isp = world.add_isp("isp").await?;
        let site_a = world.add_home_behind("home-a", &isp).await?;
        let site_b = world.add_home_behind("home-b", &isp).await?;
        let dev_a = site_a.add_peer(&world, "peer-a").await?;
        let dev_b = site_b.add_peer(&world, "peer-b").await?;
        Ok(Self {
            dev_a,
            dev_b,
            site_a,
            site_b,
            world,
        })
    }

    pub async fn connect(self, opts: PairOpts) -> Result<Pair> {
        let ip_a = lan_ip(&self.site_a, &self.dev_a)?;
        let ip_b = lan_ip(&self.site_b, &self.dev_b)?;
        let msg_a = opts
            .message_a
            .clone()
            .unwrap_or_else(|| "from-a".to_string());
        let msg_b = opts
            .message_b
            .clone()
            .unwrap_or_else(|| "from-b".to_string());
        let interval = Duration::from_millis(opts.send_interval_ms.unwrap_or(250));
        let (a, b) = connect_pair_with(&self.world, &self.dev_a, &self.dev_b, opts).await?;
        Ok(Pair {
            a,
            b,
            ip_a,
            ip_b,
            msg_a,
            msg_b,
            interval,
            site_a: self.site_a,
            site_b: self.site_b,
            world: self.world,
        })
    }
}

pub struct Pair {
    pub a: Node,
    pub b: Node,
    pub ip_a: Ipv4Addr,
    pub ip_b: Ipv4Addr,
    pub msg_a: String,
    pub msg_b: String,
    pub interval: Duration,
    pub site_a: Site,
    pub site_b: Site,
    pub world: World,
}

impl Pair {
    pub fn outputs(&self) -> String {
        format!(
            "--- peer-a transports={:?} ---\n{}\n--- peer-b transports={:?} ---\n{}",
            self.a.transports(),
            self.a.output(),
            self.b.transports(),
            self.b.output()
        )
    }

    pub fn gap_limit(&self) -> Duration {
        self.interval * 2 + Duration::from_millis(500)
    }

    async fn check_settled(&self, checks: &mut Checks, what: &str, want_a: Path, want_b: Path) {
        let (res_a, res_b) = tokio::join!(
            self.a.wait_stable(want_a, self.ip_b),
            self.b.wait_stable(want_b, self.ip_a)
        );
        let held = res_a.is_ok() && res_b.is_ok();
        checks.check(&format!("{what}peer-a path"), res_a);
        checks.check(&format!("{what}peer-b path"), res_b);
        checks.check(
            &format!("{what}peer-a churn"),
            self.a.assert_no_churn(self.ip_b),
        );
        checks.check(
            &format!("{what}peer-b churn"),
            self.b.assert_no_churn(self.ip_a),
        );
        if want_a != Path::RelayTcp {
            checks.check(what, self.a.assert_no_tcp_relay());
        }
        if want_b != Path::RelayTcp {
            checks.check(what, self.b.assert_no_tcp_relay());
        }
        self.check_logs(checks, &format!("{what}logs"));
        if held {
            let now = Instant::now();
            self.check_flows(
                checks,
                &format!("{what}traffic while holding {want_a} / {want_b}"),
                now - crate::proc::SETTLE_WINDOW,
                now,
                0.9,
                self.gap_limit(),
            );
        }
        self.check_health(checks).await;
    }

    pub async fn check_health(&self, checks: &mut Checks) {
        checks.check("health", self.a.check_health().await);
        checks.check("health", self.b.check_health().await);
        checks.check("health", self.world.relay.check_health());
    }

    pub async fn hold(&self, want_a: Path, want_b: Path) -> Result<()> {
        let mut checks = Checks::new();
        self.check_held(&mut checks, want_a, want_b).await;
        self.finish(checks).await
    }

    pub async fn check_held(&self, checks: &mut Checks, want_a: Path, want_b: Path) {
        self.check_settled(checks, "", want_a, want_b).await;
    }

    pub async fn settle_on(&self, checks: &mut Checks, want_a: Path, want_b: Path) -> Result<()> {
        self.check_settled(checks, "before the disturbance, ", want_a, want_b)
            .await;
        let (res_a, res_b) = tokio::join!(
            self.a
                .wait_path_within(want_a, self.ip_b, crate::proc::EXPECT_TIMEOUT),
            self.b
                .wait_path_within(want_b, self.ip_a, crate::proc::EXPECT_TIMEOUT)
        );
        if let Err(err) = res_a.and(res_b) {
            bail!(
                "pair never reached {want_a} / {want_b}, so the scenario cannot run: {err}\n{}",
                self.outputs()
            );
        }
        Ok(())
    }

    pub async fn settle_both(&self) -> Result<(Path, Path)> {
        let deadline = Instant::now() + crate::proc::EXPECT_TIMEOUT + crate::proc::SETTLE_WINDOW;
        loop {
            self.a.check_health().await?;
            self.b.check_health().await?;
            self.world.relay.check_health()?;
            let mark = (self.a.transport_count(), self.b.transport_count());
            if let (Ok(path_a), Ok(path_b)) = (
                self.a.settled_path(self.ip_b),
                self.b.settled_path(self.ip_a),
            ) && mark == (self.a.transport_count(), self.b.transport_count())
            {
                return Ok((path_a, path_b));
            }
            if Instant::now() >= deadline {
                bail!(
                    "pair did not settle: a={:?} b={:?}",
                    self.a.transports(),
                    self.b.transports()
                );
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    pub async fn reach(&self, want: Path) -> Result<()> {
        self.reach_within(want, crate::proc::EXPECT_TIMEOUT).await
    }

    pub async fn reach_within(&self, want: Path, timeout: Duration) -> Result<()> {
        let (res_a, res_b) = tokio::join!(
            self.a.wait_path_within(want, self.ip_b, timeout),
            self.b.wait_path_within(want, self.ip_a, timeout)
        );
        res_a.and(res_b)
    }

    pub fn paths(&self) -> (Option<Path>, Option<Path>) {
        (
            self.a.current_path(self.ip_b),
            self.b.current_path(self.ip_a),
        )
    }

    pub fn check_paths(&self, checks: &mut Checks, what: &str, want_a: Path, want_b: Path) {
        let got = self.paths();
        checks.require(got == (Some(want_a), Some(want_b)), || {
            format!(
                "{what}: paths are {:?} / {:?}, expected {want_a} / {want_b}; a={:?} b={:?}",
                got.0,
                got.1,
                self.a.transports(),
                self.b.transports()
            )
        });
    }

    pub fn check_undisturbed(&self, checks: &mut Checks, what: &str) {
        checks.check(what, self.a.assert_undisturbed(self.ip_b));
        checks.check(what, self.b.assert_undisturbed(self.ip_a));
    }

    pub fn check_sessions(&self, checks: &mut Checks, what: &str) {
        checks.check(what, self.a.assert_single_session());
        checks.check(what, self.b.assert_single_session());
    }

    pub fn check_peer_address(
        &self,
        checks: &mut Checks,
        what: &str,
        node: &Node,
        expected: Ipv4Addr,
    ) {
        let latest = node.transports().last().copied();
        let ok = matches!(latest, Some(crate::path::Transport::Direct(addr)) if addr.ip() == std::net::IpAddr::V4(expected));
        checks.require(ok, || {
            format!(
                "{what}: {} is not direct to {expected}; transports={:?}",
                node.dev.name(),
                node.transports()
            )
        });
    }

    pub async fn finish(&self, mut checks: Checks) -> Result<()> {
        self.check_health(&mut checks).await;
        checks.check("errors", self.a.assert_no_errors());
        checks.check("errors", self.b.assert_no_errors());
        if let Err(err) = checks.finish() {
            bail!("{err}\n{}", self.outputs());
        }
        Ok(())
    }

    async fn watch(&self, checks: &mut Checks, until: Instant) -> Instant {
        watch_health(&[&self.a, &self.b], &[&self.world.relay], checks, until).await
    }

    pub async fn hold_from(&self, checks: &mut Checks, what: &str, window: Duration) {
        let from_a = self.a.transport_count();
        let from_b = self.b.transport_count();
        let start = Instant::now();
        let end = self.watch(checks, start + window).await;
        self.check_flows(
            checks,
            &format!("{what}, traffic"),
            start,
            end,
            0.9,
            self.gap_limit(),
        );
        for (node, from, peer_ip) in [(&self.a, from_a, self.ip_b), (&self.b, from_b, self.ip_a)] {
            let moves = node.transport_count().saturating_sub(from);
            checks.require(moves == 0, || {
                format!(
                    "{what}: {} changed path {moves} more time(s) within {window:?} ({} downgrade(s)); transports={:?}",
                    node.dev.name(),
                    node.downgrades_since(from.saturating_sub(1), peer_ip).len(),
                    node.transports()
                )
            });
        }
    }

    pub fn check_logs(&self, checks: &mut Checks, what: &str) {
        checks.check(what, self.a.assert_clean_logs());
        checks.check(what, self.b.assert_clean_logs());
    }

    pub fn flows(&self, from: Instant, to: Instant) -> (Flow, Flow) {
        (
            self.b.flow(&self.msg_a, from, to),
            self.a.flow(&self.msg_b, from, to),
        )
    }

    pub fn check_flows(
        &self,
        checks: &mut Checks,
        what: &str,
        from: Instant,
        to: Instant,
        min_ratio: f64,
        max_gap: Duration,
    ) {
        let expected = to.duration_since(from).as_secs_f64() / self.interval.as_secs_f64();
        let (a_to_b, b_to_a) = self.flows(from, to);
        for (direction, flow) in [("a->b", a_to_b), ("b->a", b_to_a)] {
            checks.require(flow.max_gap <= max_gap, || {
                format!(
                    "{what}: {direction} had no messages for {:?} (limit {max_gap:?}), {} of ~{expected:.0} delivered",
                    flow.max_gap, flow.count
                )
            });
            checks.require(flow.count as f64 >= (expected * min_ratio).floor(), || {
                format!(
                    "{what}: {direction} delivered {} of ~{expected:.0} messages (minimum {:.0}%)",
                    flow.count,
                    min_ratio * 100.0
                )
            });
        }
    }

    pub async fn observe(
        &self,
        checks: &mut Checks,
        what: &str,
        from: Instant,
        window: Duration,
        min_ratio: f64,
        max_gap: Duration,
    ) {
        let to = self.watch(checks, from + window).await;
        self.check_flows(checks, what, from, to, min_ratio, max_gap);
    }

    pub async fn observe_since(
        &self,
        checks: &mut Checks,
        what: &str,
        from: Instant,
        at_least: Duration,
        min_ratio: f64,
        max_gap: Duration,
    ) {
        let window = Instant::now().duration_since(from).max(at_least);
        self.observe(checks, what, from, window, min_ratio, max_gap)
            .await;
    }
}
