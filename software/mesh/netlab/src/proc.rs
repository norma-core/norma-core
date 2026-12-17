#![cfg(target_os = "linux")]

use std::collections::HashMap;
use std::ffi::OsStr;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path as FsPath, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail};
use patchbay::Device;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

use crate::path::{Event, Path, Transport, parse_line};

pub const RELAY_UDP: u16 = 47620;
pub const RELAY_TCP: u16 = 443;
pub const EXPECT_TIMEOUT: Duration = Duration::from_secs(30);
pub const SETTLE_WINDOW: Duration = Duration::from_secs(10);

const POLL_INTERVAL: Duration = Duration::from_millis(50);
const TAIL_LINES: usize = 40;

fn find_binary(env_var: &str, name: &str) -> Result<PathBuf> {
    if let Some(raw) = std::env::var_os(env_var)
        && !raw.is_empty()
    {
        let p = PathBuf::from(raw);
        if p.is_file() {
            return Ok(p);
        }
        bail!(
            "{env_var} points to missing binary {}; build with: cargo build --release -p mesh-node -p mesh-relay",
            p.display()
        );
    }
    let exe = std::env::current_exe().context("resolve current test executable")?;
    let exe_dir = exe
        .parent()
        .ok_or_else(|| anyhow!("test executable has no parent directory"))?;
    let direct = exe_dir.join("..").join(name);
    if direct.is_file() {
        return Ok(direct);
    }
    for ancestor in exe_dir.ancestors().skip(1).take(6) {
        let candidate = ancestor.join(name);
        if candidate.is_file() {
            return Ok(candidate);
        }
        if ancestor.file_name() == Some(OsStr::new("debug"))
            && let Some(parent) = ancestor.parent()
        {
            let release_candidate = parent.join("release").join(name);
            if release_candidate.is_file() {
                return Ok(release_candidate);
            }
        }
    }
    bail!(
        "missing binary {name} near {}; build with: cargo build --release -p mesh-node -p mesh-relay",
        exe_dir.display()
    );
}

struct OwnedChild {
    child: Mutex<Child>,
    pid: u32,
}

impl OwnedChild {
    fn new(child: Child) -> Result<Self> {
        let pid = child
            .id()
            .ok_or_else(|| anyhow!("spawned child has no pid"))?;
        Ok(Self {
            child: Mutex::new(child),
            pid,
        })
    }

    fn pid(&self) -> u32 {
        self.pid
    }

    fn try_wait(&self) -> Result<Option<ExitStatus>> {
        let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
        Ok(guard.try_wait()?)
    }

    fn kill(&self) {
        let mut guard = self.child.lock().unwrap_or_else(|e| e.into_inner());
        let _ = guard.start_kill();
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline {
            match guard.try_wait() {
                Ok(Some(_)) | Err(_) => return,
                Ok(None) => std::thread::sleep(Duration::from_millis(5)),
            }
        }
    }

    fn signal_term(&self) -> Result<()> {
        let raw = i32::try_from(self.pid).context("pid out of range")?;
        let pid = rustix::process::Pid::from_raw(raw).ok_or_else(|| anyhow!("invalid pid"))?;
        rustix::process::kill_process(pid, rustix::process::Signal::TERM)?;
        Ok(())
    }
}

impl Drop for OwnedChild {
    fn drop(&mut self) {
        self.kill();
    }
}

#[derive(Default)]
struct ProcState {
    lines: Vec<String>,
    invite: Option<String>,
    transports: Vec<(Transport, Instant)>,
    connect_marks: Vec<usize>,
    connects: usize,
    messages: HashMap<String, Vec<Instant>>,
    closed: Vec<String>,
    problems: Vec<String>,
    errors: Vec<String>,
    peers: Vec<(String, Vec<Transport>)>,
    parse_error: Option<String>,
    stdout_done: bool,
    stderr_done: bool,
    exit_status: Option<ExitStatus>,
}

impl ProcState {
    fn tail(&self) -> String {
        let start = self.lines.len().saturating_sub(TAIL_LINES);
        self.lines[start..].join("\n")
    }
}

fn record_peer(state: &mut ProcState, line: &str, transport: Transport) {
    let Some(peer) = line
        .split_whitespace()
        .find_map(|token| token.strip_prefix("peer="))
    else {
        return;
    };
    match state.peers.iter_mut().find(|(id, _)| id == peer) {
        Some((_, seen)) => seen.push(transport),
        None => state.peers.push((peer.to_string(), vec![transport])),
    }
}

fn spawn_readers(
    child: &mut Child,
    state: Arc<Mutex<ProcState>>,
    parse_stdout: bool,
) -> Vec<tokio::task::JoinHandle<()>> {
    let mut tasks = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let st = Arc::clone(&state);
        tasks.push(tokio::spawn(async move {
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let mut guard = st.lock().unwrap_or_else(|e| e.into_inner());
                guard.lines.push(line.clone());
                if parse_stdout {
                    match parse_line(&line) {
                        Ok(Some(Event::Invite(uri))) => {
                            guard.invite = Some(uri);
                        }
                        Ok(Some(Event::Connected(t))) => {
                            guard.connects += 1;
                            let mark = guard.transports.len();
                            guard.connect_marks.push(mark);
                            guard.transports.push((t, Instant::now()));
                            record_peer(&mut guard, &line, t);
                        }
                        Ok(Some(Event::Migrated(t))) => {
                            guard.transports.push((t, Instant::now()));
                            record_peer(&mut guard, &line, t);
                        }
                        Ok(Some(Event::Message(text))) => {
                            guard.messages.entry(text).or_default().push(Instant::now());
                        }
                        Ok(Some(Event::Closed(reason))) => {
                            guard.closed.push(reason);
                        }
                        Ok(None) => {}
                        Err(raw) => {
                            if guard.parse_error.is_none() {
                                guard.parse_error = Some(raw);
                            }
                        }
                    }
                }
            }
            let mut guard = st.lock().unwrap_or_else(|e| e.into_inner());
            guard.stdout_done = true;
        }));
    } else {
        state.lock().unwrap_or_else(|e| e.into_inner()).stdout_done = true;
    }

    if let Some(stderr) = child.stderr.take() {
        let st = Arc::clone(&state);
        tasks.push(tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                let mut guard = st.lock().unwrap_or_else(|e| e.into_inner());
                if line.contains("ERROR") || line.contains("panicked") {
                    guard.errors.push(line.clone());
                }
                if line.contains("WARN") || line.contains("ERROR") || line.contains("panicked") {
                    guard.problems.push(line.clone());
                }
                guard.lines.push(line);
            }
            let mut guard = st.lock().unwrap_or_else(|e| e.into_inner());
            guard.stderr_done = true;
        }));
    } else {
        state.lock().unwrap_or_else(|e| e.into_inner()).stderr_done = true;
    }

    tasks
}

async fn drain_output(state: &Arc<Mutex<ProcState>>) {
    let deadline = Instant::now() + Duration::from_millis(500);
    while Instant::now() < deadline {
        let done = {
            let guard = state.lock().unwrap_or_else(|e| e.into_inner());
            guard.stdout_done && guard.stderr_done
        };
        if done {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

pub struct Relay {
    pub dev: Device,
    child: OwnedChild,
    state: Arc<Mutex<ProcState>>,
    tasks: Vec<tokio::task::JoinHandle<()>>,
    killed: AtomicBool,
}

impl Drop for Relay {
    fn drop(&mut self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

impl Relay {
    pub(crate) async fn start(dev: Device, extra_args: &[&str]) -> Result<Self> {
        Self::start_on(dev, false, extra_args).await
    }

    pub(crate) async fn start_on(dev: Device, v6: bool, extra_args: &[&str]) -> Result<Self> {
        let any = if v6 { "[::]" } else { "0.0.0.0" };
        let bin = find_binary("MESH_RELAY_BIN", "mesh-relay")?;
        let mut cmd = Command::new(&bin);
        cmd.env("RUST_LOG", "info")
            .arg("--listen")
            .arg(format!("{any}:{RELAY_UDP}"))
            .arg("--tcp-listen")
            .arg(format!("{any}:{RELAY_TCP}"))
            .arg("--stats-interval-secs")
            .arg("0")
            .args(extra_args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = dev
            .spawn_command(cmd)
            .with_context(|| format!("spawn {}", bin.display()))?;
        let state = Arc::new(Mutex::new(ProcState::default()));
        let tasks = spawn_readers(&mut child, Arc::clone(&state), false);
        let owned = OwnedChild::new(child)?;
        let relay = Self {
            dev,
            child: owned,
            state,
            tasks,
            killed: AtomicBool::new(false),
        };
        relay.wait_ready().await?;
        Ok(relay)
    }

    async fn wait_ready(&self) -> Result<()> {
        let deadline = Instant::now() + EXPECT_TIMEOUT;
        loop {
            {
                let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
                if guard
                    .lines
                    .iter()
                    .any(|l| l.contains("mesh-relay listening on"))
                {
                    return Ok(());
                }
            }
            if let Some(status) = self.child.try_wait()? {
                drain_output(&self.state).await;
                let tail = self.output();
                bail!(
                    "mesh-relay ({}) exited early with {status}\n{tail}",
                    self.dev.name()
                );
            }
            if Instant::now() >= deadline {
                let tail = self.output();
                bail!(
                    "timed out waiting for mesh-relay ({}) to listen\n{tail}",
                    self.dev.name()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub fn udp_v6(&self) -> Result<SocketAddr> {
        let ip = self
            .dev
            .ip6()
            .ok_or_else(|| anyhow!("relay device has no IPv6 address"))?;
        Ok(SocketAddr::new(IpAddr::V6(ip), RELAY_UDP))
    }

    pub fn tcp_v6(&self) -> Result<SocketAddr> {
        let ip = self
            .dev
            .ip6()
            .ok_or_else(|| anyhow!("relay device has no IPv6 address"))?;
        Ok(SocketAddr::new(IpAddr::V6(ip), RELAY_TCP))
    }

    pub fn udp(&self) -> SocketAddr {
        SocketAddr::new(
            IpAddr::V4(self.dev.ip().expect("relay device has no IPv4 address")),
            RELAY_UDP,
        )
    }

    pub fn tcp(&self) -> SocketAddr {
        SocketAddr::new(
            IpAddr::V4(self.dev.ip().expect("relay device has no IPv4 address")),
            RELAY_TCP,
        )
    }

    pub fn pid(&self) -> u32 {
        self.child.pid()
    }

    pub fn kill(&self) {
        self.killed.store(true, Ordering::SeqCst);
        self.child.kill();
    }

    pub fn check_health(&self) -> Result<()> {
        if !self.killed.load(Ordering::SeqCst)
            && let Some(status) = self.child.try_wait()?
        {
            bail!(
                "mesh-relay ({}) exited with {status}\n{}",
                self.dev.name(),
                self.output()
            );
        }
        let errors = self
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .errors
            .clone();
        if let Some(first) = errors.first() {
            bail!(
                "mesh-relay ({}) logged {} error line(s), first: {first}",
                self.dev.name(),
                errors.len()
            );
        }
        Ok(())
    }

    pub fn output(&self) -> String {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).tail()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Steps {
    pub downgrades: usize,
    pub churn: usize,
    pub tcp_relay: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Flow {
    pub count: usize,
    pub max_gap: Duration,
}

#[derive(Clone)]
pub struct NodeArgs {
    pub name: String,
    pub relays: Vec<SocketAddr>,
    pub tcp_relays: Vec<SocketAddr>,
    pub connect: Option<String>,
    pub open_peers: bool,
    pub print_invite: bool,
    pub message: String,
    pub send_interval_ms: u64,
    pub fast_keepalive: bool,
    pub no_direct_upgrade: bool,
    pub listen_v6: bool,
    pub also_connect: Vec<String>,
}

pub struct Node {
    pub dev: Device,
    args: NodeArgs,
    state_path: PathBuf,
    child: OwnedChild,
    state: Arc<Mutex<ProcState>>,
    tasks: Vec<tokio::task::JoinHandle<()>>,
    owned_state: Option<tempfile::TempDir>,
    started_at: Instant,
    stopped: AtomicBool,
}

impl Drop for Node {
    fn drop(&mut self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

impl Node {
    pub async fn address(dev: &Device, state: &FsPath, name: &str) -> Result<String> {
        let bin = find_binary("MESH_NODE_BIN", "mesh-node")?;
        let mut cmd = Command::new(&bin);
        cmd.arg("address")
            .arg("--state-dir")
            .arg(state)
            .arg("--name")
            .arg(name)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let child = dev
            .spawn_command(cmd)
            .with_context(|| format!("spawn {} address", bin.display()))?;
        let out = child.wait_with_output().await?;
        if !out.status.success() {
            bail!(
                "mesh-node address failed with {}: {}",
                out.status,
                String::from_utf8_lossy(&out.stderr)
            );
        }
        let uri = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !uri.starts_with("mesh://") {
            bail!("unexpected mesh-node address output: {uri:?}");
        }
        Ok(uri)
    }

    pub async fn start(dev: &Device, state: &FsPath, args: NodeArgs) -> Result<Self> {
        let bin = find_binary("MESH_NODE_BIN", "mesh-node")?;
        let mut cmd = Command::new(&bin);
        cmd.arg("run")
            .arg("--state-dir")
            .arg(state)
            .arg("--name")
            .arg(&args.name)
            .arg("--no-default-relays")
            .arg("--send-message")
            .arg(&args.message)
            .arg("--send-interval-ms")
            .arg(args.send_interval_ms.to_string());
        for relay in &args.relays {
            cmd.arg("--relay").arg(relay.to_string());
        }
        for tcp_relay in &args.tcp_relays {
            cmd.arg("--tcp-relay").arg(tcp_relay.to_string());
        }
        if let Some(uri) = &args.connect {
            cmd.arg("--connect").arg(uri);
        }
        for uri in &args.also_connect {
            cmd.arg("--connect").arg(uri);
        }
        if args.listen_v6 {
            cmd.arg("--listen").arg("[::]:0");
        }
        if args.open_peers {
            cmd.arg("--open-peers");
        }
        if args.print_invite {
            cmd.arg("--print-invite");
        }
        if args.no_direct_upgrade {
            cmd.arg("--no-direct-upgrade");
        }
        if args.fast_keepalive {
            cmd.arg("--direct-keepalive-ms")
                .arg("500")
                .arg("--direct-dead-ms")
                .arg("1200")
                .arg("--discovery-keepalive-ms")
                .arg("700");
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = dev
            .spawn_command(cmd)
            .with_context(|| format!("spawn {} run", bin.display()))?;
        let proc_state = Arc::new(Mutex::new(ProcState::default()));
        let tasks = spawn_readers(&mut child, Arc::clone(&proc_state), true);
        let owned = OwnedChild::new(child)?;
        Ok(Self {
            dev: dev.clone(),
            args,
            state_path: state.to_path_buf(),
            child: owned,
            state: proc_state,
            tasks,
            owned_state: None,
            started_at: Instant::now(),
            stopped: AtomicBool::new(false),
        })
    }

    pub(crate) fn with_owned_state(mut self, dir: tempfile::TempDir) -> Self {
        self.owned_state = Some(dir);
        self
    }

    pub async fn check_health(&self) -> Result<()> {
        let parse_error = self
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .parse_error
            .clone();
        if let Some(raw) = parse_error {
            let tail = self.output();
            bail!(
                "mesh-node ({}) printed unrecognised line: {raw}\n{tail}",
                self.dev.name()
            );
        }
        let exited = {
            let stored = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .exit_status;
            match stored {
                Some(status) => Some(status),
                None => {
                    let status = self.child.try_wait()?;
                    if let Some(s) = status {
                        self.state
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .exit_status = Some(s);
                    }
                    status
                }
            }
        };
        if let Some(status) = exited
            && !self.stopped.load(Ordering::SeqCst)
        {
            drain_output(&self.state).await;
            let tail = self.output();
            bail!(
                "mesh-node ({}) exited early with {status}\n{tail}",
                self.dev.name()
            );
        }
        Ok(())
    }

    pub async fn invite(&self) -> Result<String> {
        let deadline = Instant::now() + EXPECT_TIMEOUT;
        loop {
            if let Some(uri) = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .invite
                .clone()
            {
                return Ok(uri);
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                let tail = self.output();
                bail!(
                    "timed out waiting for INVITE from {}\n{tail}",
                    self.dev.name()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn wait_path(&self, want: Path, peer_lan_ip: Ipv4Addr) -> Result<()> {
        self.wait_path_within(want, peer_lan_ip, EXPECT_TIMEOUT)
            .await
    }

    pub fn current_path(&self, peer_lan_ip: Ipv4Addr) -> Option<Path> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .transports
            .last()
            .map(|(t, _)| t.path(peer_lan_ip))
    }

    pub async fn wait_path_within(
        &self,
        want: Path,
        peer_lan_ip: Ipv4Addr,
        timeout: Duration,
    ) -> Result<()> {
        let deadline = Instant::now() + timeout;
        loop {
            let current = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .transports
                .last()
                .map(|(t, _)| t.path(peer_lan_ip));
            if current == Some(want) {
                return Ok(());
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                let tail = self.output();
                bail!(
                    "{} did not reach path {want} within {timeout:?} (last={current:?}); transports={:?}\n{tail}",
                    self.dev.name(),
                    self.transports()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn wait_new_path(
        &self,
        want: Path,
        peer_lan_ip: Ipv4Addr,
        since: Instant,
        timeout: Duration,
    ) -> Result<()> {
        let deadline = since + timeout;
        loop {
            self.check_health().await?;
            let latest = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .transports
                .last()
                .copied();
            if let Some((transport, at)) = latest
                && at >= since
                && transport.path(peer_lan_ip) == want
            {
                return Ok(());
            }
            if Instant::now() >= deadline {
                bail!(
                    "{} did not move to a new {want} path within {timeout:?}; transports={:?}",
                    self.dev.name(),
                    self.transports()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn wait_transport(&self, want: Transport) -> Result<()> {
        let deadline = Instant::now() + EXPECT_TIMEOUT;
        loop {
            let current = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .transports
                .last()
                .map(|(t, _)| *t);
            if current == Some(want) {
                return Ok(());
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                let tail = self.output();
                bail!(
                    "timed out waiting for {} to reach transport {want:?} (last={current:?})\n{tail}",
                    self.dev.name()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn settle(&self, peer_lan_ip: Ipv4Addr) -> Result<Path> {
        let deadline = Instant::now() + EXPECT_TIMEOUT + SETTLE_WINDOW;
        loop {
            let latest = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .transports
                .last()
                .copied();
            if let Some((transport, at)) = latest
                && at.elapsed() >= SETTLE_WINDOW
            {
                return Ok(transport.path(peer_lan_ip));
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                let tail = self.output();
                bail!(
                    "timed out waiting for {} to settle (last={latest:?})\n{tail}",
                    self.dev.name()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub fn settled_path(&self, peer_lan_ip: Ipv4Addr) -> Result<Path> {
        let latest = self
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .transports
            .last()
            .copied();
        match latest {
            Some((transport, at)) if at.elapsed() >= SETTLE_WINDOW => {
                Ok(transport.path(peer_lan_ip))
            }
            _ => bail!("{} has not settled", self.dev.name()),
        }
    }

    pub fn saw(&self, path: Path, peer_lan_ip: Ipv4Addr) -> bool {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .transports
            .iter()
            .any(|(t, _)| t.path(peer_lan_ip) == path)
    }

    pub fn transport_count(&self) -> usize {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .transports
            .len()
    }

    pub fn downgrades_since(
        &self,
        start: usize,
        peer_lan_ip: Ipv4Addr,
    ) -> Vec<(Transport, Transport)> {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let history = guard.transports.get(start..).unwrap_or(&[]);
        history
            .windows(2)
            .filter(|pair| pair[1].0.path(peer_lan_ip).tier() > pair[0].0.path(peer_lan_ip).tier())
            .map(|pair| (pair[0].0, pair[1].0))
            .collect()
    }

    pub fn downgrades(&self, peer_lan_ip: Ipv4Addr) -> Vec<(Transport, Transport)> {
        self.downgrades_since(0, peer_lan_ip)
    }

    pub fn churn(&self, peer_lan_ip: Ipv4Addr) -> usize {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .transports
            .windows(2)
            .filter(|pair| pair[0].0.path(peer_lan_ip).tier() == pair[1].0.path(peer_lan_ip).tier())
            .count()
    }

    pub fn steps_since(&self, since: Instant, peer_lan_ip: Ipv4Addr) -> Steps {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let mut steps = Steps {
            downgrades: 0,
            churn: 0,
            tcp_relay: false,
        };
        for (index, (transport, at)) in guard.transports.iter().enumerate() {
            if *at < since {
                continue;
            }
            if matches!(transport, Transport::RelayedTcp(_)) {
                steps.tcp_relay = true;
            }
            let Some((previous, _)) = index.checked_sub(1).and_then(|i| guard.transports.get(i))
            else {
                continue;
            };
            let from = previous.path(peer_lan_ip).tier();
            let to = transport.path(peer_lan_ip).tier();
            if to > from {
                steps.downgrades += 1;
            } else if to == from && !guard.connect_marks.contains(&index) {
                steps.churn += 1;
            }
        }
        steps
    }

    pub fn node_id(&self) -> Result<String> {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .lines
            .iter()
            .filter(|line| line.contains("shareable="))
            .find_map(|line| {
                let mut tokens = line.split_whitespace();
                tokens.find(|token| *token == "mesh-node")?;
                tokens.next().map(str::to_string)
            })
            .ok_or_else(|| anyhow!("{} did not log its node id", self.dev.name()))
    }

    pub fn peer_history(&self, peer_id: &str) -> Vec<Transport> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .peers
            .iter()
            .find(|(id, _)| id == peer_id)
            .map(|(_, seen)| seen.clone())
            .unwrap_or_default()
    }

    pub fn connect_count(&self) -> usize {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .connects
    }

    pub fn closed(&self) -> Vec<String> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .closed
            .clone()
    }

    pub fn problems(&self) -> Vec<String> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .problems
            .clone()
    }

    pub fn shareable_uri(&self) -> Result<String> {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .lines
            .iter()
            .find_map(|line| {
                line.split_whitespace()
                    .find_map(|token| token.strip_prefix("shareable="))
            })
            .map(str::to_string)
            .ok_or_else(|| anyhow!("{} did not log its shareable address", self.dev.name()))
    }

    pub fn kill(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.child.kill();
    }

    pub fn started_at(&self) -> Instant {
        self.started_at
    }

    pub fn errors(&self) -> Vec<String> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .errors
            .clone()
    }

    pub fn assert_no_errors(&self) -> Result<()> {
        let errors = self.errors();
        if let Some(first) = errors.first() {
            bail!(
                "{} logged {} error line(s), first: {first}",
                self.dev.name(),
                errors.len()
            );
        }
        Ok(())
    }

    pub fn assert_no_tcp_relay(&self) -> Result<()> {
        let seen = self.transports();
        if seen.iter().any(|t| matches!(t, Transport::RelayedTcp(_))) {
            bail!(
                "{} used the TCP relay although its network does not block UDP; transports={seen:?}",
                self.dev.name()
            );
        }
        Ok(())
    }

    pub fn peer_transports(&self) -> Vec<Vec<Transport>> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .peers
            .iter()
            .map(|(_, seen)| seen.clone())
            .collect()
    }

    pub fn assert_clean_logs(&self) -> Result<()> {
        let problems = self.problems();
        if let Some(first) = problems.first() {
            bail!(
                "{} logged {} warning/error line(s), first: {first}",
                self.dev.name(),
                problems.len()
            );
        }
        Ok(())
    }

    pub fn assert_single_session(&self) -> Result<()> {
        let connects = self.connect_count();
        let closed = self.closed();
        if connects > 1 || !closed.is_empty() {
            bail!(
                "{} re-established its session with no network change: connected {connects} time(s), closed={closed:?}",
                self.dev.name()
            );
        }
        Ok(())
    }

    pub fn assert_undisturbed(&self, peer_lan_ip: Ipv4Addr) -> Result<()> {
        self.assert_no_downgrades(peer_lan_ip)?;
        self.assert_no_churn(peer_lan_ip)?;
        self.assert_single_session()?;
        self.assert_clean_logs()
    }

    pub fn assert_no_churn(&self, peer_lan_ip: Ipv4Addr) -> Result<()> {
        let churn = self.churn(peer_lan_ip);
        if churn > 0 {
            bail!(
                "{} migrated {churn} time(s) within the same tier with no network change; transports={:?}",
                self.dev.name(),
                self.transports()
            );
        }
        Ok(())
    }

    pub fn assert_no_downgrades(&self, peer_lan_ip: Ipv4Addr) -> Result<()> {
        let downgrades = self.downgrades(peer_lan_ip);
        if let Some((from, to)) = downgrades.first() {
            bail!(
                "{} downgraded its path {} time(s) with no network change, first {from:?} -> {to:?}; transports={:?}",
                self.dev.name(),
                downgrades.len(),
                self.transports()
            );
        }
        Ok(())
    }

    pub async fn wait_stable(&self, want: Path, peer_lan_ip: Ipv4Addr) -> Result<()> {
        let deadline = Instant::now() + EXPECT_TIMEOUT + SETTLE_WINDOW;
        loop {
            self.assert_no_downgrades(peer_lan_ip)?;
            self.assert_single_session()?;
            let latest = self
                .state
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .transports
                .last()
                .copied();
            if let Some((transport, at)) = latest
                && transport.path(peer_lan_ip) == want
                && at.elapsed() >= SETTLE_WINDOW
            {
                return Ok(());
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                bail!(
                    "{} did not hold path {want} for {SETTLE_WINDOW:?}; transports={:?}\n{}",
                    self.dev.name(),
                    self.transports(),
                    self.output()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub fn transports(&self) -> Vec<Transport> {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .transports
            .iter()
            .map(|(t, _)| *t)
            .collect()
    }

    pub async fn wait_message(&self, text: &str) -> Result<()> {
        self.wait_message_count(text, 1).await
    }

    pub async fn wait_message_count(&self, text: &str, min_count: usize) -> Result<()> {
        let deadline = Instant::now() + EXPECT_TIMEOUT;
        loop {
            if self.message_count(text) >= min_count {
                return Ok(());
            }
            self.check_health().await?;
            if Instant::now() >= deadline {
                let tail = self.output();
                let shown: String = text.chars().take(32).collect();
                bail!(
                    "timed out waiting for {min_count} {shown:?} ({} bytes) messages on {} (got {})\n{tail}",
                    text.len(),
                    self.dev.name(),
                    self.message_count(text)
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub fn message_count(&self, text: &str) -> usize {
        self.state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .messages
            .get(text)
            .map_or(0, Vec::len)
    }

    pub fn flow(&self, text: &str, from: Instant, to: Instant) -> Flow {
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let mut count = 0;
        let mut max_gap = Duration::ZERO;
        let mut previous = from;
        for &at in guard.messages.get(text).map_or(&[][..], Vec::as_slice) {
            if at < from || at > to {
                continue;
            }
            count += 1;
            max_gap = max_gap.max(at.duration_since(previous));
            previous = at;
        }
        max_gap = max_gap.max(to.duration_since(previous));
        Flow { count, max_gap }
    }

    pub async fn terminate(&self) -> Result<ExitStatus> {
        self.stopped.store(true, Ordering::SeqCst);
        self.child.signal_term()?;
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Some(status) = self.child.try_wait()? {
                drain_output(&self.state).await;
                return Ok(status);
            }
            if Instant::now() >= deadline {
                bail!(
                    "{} did not exit within 5s of SIGTERM\n{}",
                    self.dev.name(),
                    self.output()
                );
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    pub async fn restart(self) -> Result<Node> {
        self.restart_with(|_| {}).await
    }

    pub async fn restart_with(mut self, edit: impl FnOnce(&mut NodeArgs)) -> Result<Node> {
        self.child.kill();
        tokio::time::sleep(Duration::from_millis(150)).await;
        let dev = self.dev.clone();
        let mut args = self.args.clone();
        edit(&mut args);
        let state_path = self.state_path.clone();
        let owned = self.owned_state.take();
        drop(self);
        let node = Node::start(&dev, &state_path, args).await?;
        Ok(match owned {
            Some(dir) => node.with_owned_state(dir),
            None => node,
        })
    }

    pub fn pid(&self) -> u32 {
        self.child.pid()
    }

    pub fn output(&self) -> String {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).tail()
    }
}
