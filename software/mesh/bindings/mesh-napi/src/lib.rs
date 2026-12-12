mod napi_sys;

use std::collections::HashMap;
use std::ffi::c_void;
use std::net::{SocketAddr, ToSocketAddrs};
use std::path::PathBuf;
use std::ptr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use mesh::service::{MeshEvent, MeshHandle, MeshService, MeshServiceConfig, TransportKind};
use mesh::store::DurableStore;
use mesh::stream::{MeshStreamMux, PORT_NORMFS, PORT_WEB, proxy_tcp_listener};
use mesh::{
    EncodedPath, MeshAddress, MonotonicClock, NodeId, PublicKey, RelayState, UDP_CAP,
    decode_b64url, encode_b64url,
};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, UdpSocket};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

use crate::napi_sys::{
    NAPI_OK, export_fn, extract_string, js_string, napi_callback_info, napi_env, napi_get_cb_info,
    napi_value, promise_from_oneshot, throw_js_error,
};

struct TunnelEntry {
    tunnel_id: u64,
    node_id: NodeId,
    label: String,
    clean_uri: String,
    web_listen_addr: SocketAddr,
    normfs_listen_addr: Option<SocketAddr>,
    tasks: Vec<JoinHandle<()>>,
}

struct ClientContext {
    id: u64,
    runtime: Mutex<Option<tokio::runtime::Runtime>>,
    handle: MeshHandle,
    mux: MeshStreamMux,
    has_explicit_relays: bool,
    service_join: Mutex<Option<JoinHandle<()>>>,
    bg_tasks: Mutex<Vec<JoinHandle<()>>>,
    tunnels: Mutex<HashMap<NodeId, TunnelEntry>>,
    closed: AtomicBool,
}

struct LocalRelayEntry {
    addr: SocketAddr,
    runtime: Mutex<Option<tokio::runtime::Runtime>>,
    task: Mutex<Option<JoinHandle<()>>>,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static CLIENTS: LazyLock<Mutex<HashMap<u64, Arc<ClientContext>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static LOCAL_RELAYS: LazyLock<Mutex<HashMap<u64, Arc<LocalRelayEntry>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn redact_uri_for_diag(uri: &str) -> String {
    let trimmed = uri.trim();
    let (before_frag, frag_opt) = match trimmed.split_once('#') {
        Some((b, f)) => (b, Some(f)),
        None => (trimmed, None),
    };
    let Some((base, _query)) = before_frag.split_once('?') else {
        return trimmed.to_string();
    };
    match frag_opt {
        Some(f) => format!("{base}?<redacted>#{f}"),
        None => format!("{base}?<redacted>"),
    }
}

fn resolve_endpoint_str(addr_str: &str, field: &str) -> Result<SocketAddr, String> {
    if let Ok(sock) = addr_str.parse::<SocketAddr>() {
        return Ok(sock);
    }
    let mut iter = addr_str
        .to_socket_addrs()
        .map_err(|e| format!("invalid endpoint in {field} ({addr_str:?}): {e}"))?;
    iter.next()
        .ok_or_else(|| format!("endpoint in {field} ({addr_str:?}) resolved to no addresses"))
}

fn parse_relay_specs(
    relays: &[String],
    tcp_relays: &[String],
) -> Result<(Vec<SocketAddr>, Vec<SocketAddr>), String> {
    let mut udp_out = Vec::new();
    let mut tcp_out = Vec::new();
    for raw in relays {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (is_tcp, addr_str) = if let Some(rest) = trimmed.strip_prefix("tcp://") {
            (true, rest)
        } else if let Some(rest) = trimmed.strip_prefix("udp://") {
            (false, rest)
        } else if trimmed.contains("://") {
            return Err(format!(
                "unsupported scheme in relays entry {trimmed:?} (expected host:port, udp://host:port, or tcp://host:port)"
            ));
        } else {
            (false, trimmed)
        };
        let sock = resolve_endpoint_str(addr_str, "relays")?;
        let target = if is_tcp { &mut tcp_out } else { &mut udp_out };
        if !target.contains(&sock) {
            target.push(sock);
        }
    }
    for raw in tcp_relays {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let addr_str = trimmed.strip_prefix("tcp://").unwrap_or(trimmed);
        let sock = resolve_endpoint_str(addr_str, "tcpRelays")?;
        if !tcp_out.contains(&sock) {
            tcp_out.push(sock);
        }
    }
    Ok((udp_out, tcp_out))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ParsedAddressOut {
    uri: String,
    clean_uri: String,
    node_id: String,
    short_prefix: String,
    label: String,
    name: Option<String>,
    overlay_ipv6: String,
    relays: Vec<String>,
    tcp_relays: Vec<String>,
    direct_addrs: Vec<String>,
    has_invite: bool,
}

fn address_to_parsed_out(addr: &MeshAddress) -> ParsedAddressOut {
    ParsedAddressOut {
        uri: addr.to_uri(),
        clean_uri: addr.without_invite().to_uri(),
        node_id: addr.node_id.to_b64url(),
        short_prefix: addr.node_id.short_prefix(),
        label: addr.qualified_name(),
        name: addr.name.clone(),
        overlay_ipv6: addr.node_id.overlay_ipv6().to_string(),
        relays: addr.relays.iter().map(ToString::to_string).collect(),
        tcp_relays: addr.tcp_relays.iter().map(ToString::to_string).collect(),
        direct_addrs: addr.direct_addrs.iter().map(ToString::to_string).collect(),
        has_invite: addr.invite.is_some(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeriveFromSeedArgs {
    state_dir: String,
    seed_dir: Option<String>,
    name: Option<String>,
    #[serde(default)]
    relays: Vec<String>,
    #[serde(default)]
    tcp_relays: Vec<String>,
    #[serde(default)]
    direct_addrs: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DerivedIdentityOut {
    #[serde(flatten)]
    address: ParsedAddressOut,
    public_key_b64_url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeriveFromPkArgs {
    public_key_b64_url: String,
    name: Option<String>,
    #[serde(default)]
    relays: Vec<String>,
    #[serde(default)]
    tcp_relays: Vec<String>,
    #[serde(default)]
    direct_addrs: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StartClientConfig {
    state_dir: String,
    seed_dir: Option<String>,
    name: Option<String>,
    listen: Option<String>,
    #[serde(default)]
    relays: Vec<String>,
    #[serde(default)]
    tcp_relays: Vec<String>,
    #[serde(default)]
    use_default_relays: bool,
    #[serde(default)]
    allow_ids: Vec<String>,
    #[serde(default)]
    open_peers: bool,
    max_peers: Option<usize>,
    auto_upgrade_direct: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClientStartedOut {
    client_id: u64,
    node_id: String,
    short_prefix: String,
    overlay_ipv6: String,
    listen_addr: String,
    shareable_uri: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateInviteArgs {
    client_id: u64,
    ttl_secs: Option<u64>,
    single_use: Option<bool>,
    include_relays: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenTunnelArgs {
    client_id: u64,
    uri: String,
    #[serde(default)]
    open_normfs: bool,
    #[serde(default)]
    wait_connected: bool,
    connect_timeout_ms: Option<u64>,
    max_connections: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TunnelInfoOut {
    tunnel_id: u64,
    node_id: String,
    short_prefix: String,
    label: String,
    clean_uri: String,
    web_listen_addr: String,
    ws_url: String,
    web_url: String,
    normfs_listen_addr: Option<String>,
}

impl TunnelEntry {
    fn to_out(&self) -> TunnelInfoOut {
        let web_str = self.web_listen_addr.to_string();
        TunnelInfoOut {
            tunnel_id: self.tunnel_id,
            node_id: self.node_id.to_b64url(),
            short_prefix: self.node_id.short_prefix(),
            label: self.label.clone(),
            clean_uri: self.clean_uri.clone(),
            ws_url: format!("ws://{web_str}/api"),
            web_url: format!("http://{web_str}/"),
            web_listen_addr: web_str,
            normfs_listen_addr: self.normfs_listen_addr.map(|a| a.to_string()),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloseTunnelArgs {
    client_id: u64,
    target: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClientIdArgs {
    client_id: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PeerStatusOut {
    peer_id: String,
    short_prefix: String,
    connected: bool,
    is_initiator: bool,
    floor: u64,
    transport: String,
}

fn format_transport(t: Option<TransportKind>) -> String {
    match t {
        Some(TransportKind::Direct(addr)) => format!("direct:{addr}"),
        Some(TransportKind::Relayed { relay, .. }) => format!("relay-udp:{relay}"),
        Some(TransportKind::RelayedTcp { relay, .. }) => format!("relay-tcp:{relay}"),
        None => "none".into(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EchoListenerArgs {
    client_id: u64,
    port: u16,
}

unsafe fn extract_first_string_arg(
    env: napi_env,
    info: napi_callback_info,
) -> Result<String, String> {
    let mut argc = 1usize;
    let mut argv = [ptr::null_mut(); 1];
    let rc = unsafe {
        napi_get_cb_info(
            env,
            info,
            &mut argc,
            argv.as_mut_ptr(),
            ptr::null_mut(),
            ptr::null_mut(),
        )
    };
    if rc != NAPI_OK || argc < 1 {
        return Err("expected 1 JSON string argument".into());
    }
    unsafe { extract_string(env, argv[0]) }
}

fn get_client(client_id: u64) -> Result<Arc<ClientContext>, String> {
    CLIENTS
        .lock()
        .unwrap()
        .get(&client_id)
        .cloned()
        .ok_or_else(|| format!("unknown or closed mesh client_id {client_id}"))
}

// -------------------- Synchronous N-API exports

unsafe extern "C" fn napi_parse_address_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let parsed = match MeshAddress::parse(&raw) {
        Ok(a) => a,
        Err(e) => {
            let msg = format!(
                "Invalid mesh station address {:?}: {e}",
                redact_uri_for_diag(&raw)
            );
            return unsafe { throw_js_error(env, &msg) };
        }
    };
    let out = address_to_parsed_out(&parsed);
    match serde_json::to_string(&out) {
        Ok(json) => match unsafe { js_string(env, &json) } {
            Ok(v) => v,
            Err(e) => unsafe { throw_js_error(env, e) },
        },
        Err(e) => unsafe { throw_js_error(env, &e.to_string()) },
    }
}

unsafe extern "C" fn napi_derive_address_from_seed_dir_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let res = (|| -> Result<String, String> {
        let args: DeriveFromSeedArgs =
            serde_json::from_str(&raw).map_err(|e| format!("invalid JSON: {e}"))?;
        let state_path = PathBuf::from(&args.state_dir);
        let seed_path = args.seed_dir.as_deref().map(PathBuf::from);
        let pk = match DurableStore::read_only_identity(&state_path, seed_path.as_deref())
            .map_err(|e| format!("failed to read identity: {e}"))?
        {
            Some(existing) => existing,
            None => {
                let store = match &seed_path {
                    Some(sd) => DurableStore::open_with_seed_dir(&state_path, sd),
                    None => DurableStore::open(&state_path),
                }
                .map_err(|e| format!("failed to open durable store: {e}"))?;
                store
                    .load_or_generate_identity()
                    .map_err(|e| format!("failed to derive identity: {e}"))?
                    .1
            }
        };
        let (udp_relays, tcp_relays) = parse_relay_specs(&args.relays, &args.tcp_relays)?;
        let mut direct = Vec::new();
        for d in &args.direct_addrs {
            direct.push(resolve_endpoint_str(d.trim(), "directAddrs")?);
        }
        let mut addr = MeshAddress::new(pk.node_id())
            .with_relays(udp_relays)
            .with_tcp_relays(tcp_relays)
            .with_direct_addrs(direct);
        if let Some(name) = args.name {
            addr = addr.with_name(name);
        }
        let out = DerivedIdentityOut {
            address: address_to_parsed_out(&addr),
            public_key_b64_url: encode_b64url(pk.as_bytes()),
        };
        serde_json::to_string(&out).map_err(|e| e.to_string())
    })();
    match res {
        Ok(json) => match unsafe { js_string(env, &json) } {
            Ok(v) => v,
            Err(e) => unsafe { throw_js_error(env, e) },
        },
        Err(e) => unsafe { throw_js_error(env, &e) },
    }
}

unsafe extern "C" fn napi_derive_address_from_public_key_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let res = (|| -> Result<String, String> {
        let args: DeriveFromPkArgs =
            serde_json::from_str(&raw).map_err(|e| format!("invalid JSON: {e}"))?;
        let mut pk_bytes = [0u8; mesh::sys::MESH_PK_SIZE];
        let decoded_len = decode_b64url(&args.public_key_b64_url, &mut pk_bytes)
            .map_err(|e| format!("invalid base64url public key: {e}"))?;
        let pk = PublicKey::try_from_slice(&pk_bytes[..decoded_len])
            .map_err(|e| format!("invalid 1,952-byte ML-DSA-65 public key: {e}"))?;
        let (udp_relays, tcp_relays) = parse_relay_specs(&args.relays, &args.tcp_relays)?;
        let mut direct = Vec::new();
        for d in &args.direct_addrs {
            direct.push(resolve_endpoint_str(d.trim(), "directAddrs")?);
        }
        let mut addr = MeshAddress::new(pk.node_id())
            .with_relays(udp_relays)
            .with_tcp_relays(tcp_relays)
            .with_direct_addrs(direct);
        if let Some(name) = args.name {
            addr = addr.with_name(name);
        }
        serde_json::to_string(&address_to_parsed_out(&addr)).map_err(|e| e.to_string())
    })();
    match res {
        Ok(json) => match unsafe { js_string(env, &json) } {
            Ok(v) => v,
            Err(e) => unsafe { throw_js_error(env, e) },
        },
        Err(e) => unsafe { throw_js_error(env, &e) },
    }
}

// -------------------- Asynchronous N-API exports

unsafe extern "C" fn napi_start_client_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    std::thread::spawn(move || {
        let res = (|| -> Result<String, String> {
            let cfg: StartClientConfig =
                serde_json::from_str(&raw).map_err(|e| format!("invalid config JSON: {e}"))?;
            let listen_str = cfg.listen.as_deref().unwrap_or("0.0.0.0:0");
            let listen_addr: SocketAddr = listen_str
                .parse()
                .map_err(|e| format!("invalid listen SocketAddr {listen_str:?}: {e}"))?;
            let (udp_relays, tcp_relays) = parse_relay_specs(&cfg.relays, &cfg.tcp_relays)?;
            let mut allow_ids = Vec::with_capacity(cfg.allow_ids.len());
            for raw_id in &cfg.allow_ids {
                let id = NodeId::from_b64url_or_hex(raw_id)
                    .map_err(|e| format!("invalid allowIds entry {raw_id:?}: {e}"))?;
                if !allow_ids.contains(&id) {
                    allow_ids.push(id);
                }
            }

            let rt = tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .thread_name("mesh-napi-rt")
                .build()
                .map_err(|e| format!("failed to build mesh tokio runtime: {e}"))?;

            let has_explicit_relays =
                !udp_relays.is_empty() || !tcp_relays.is_empty() || cfg.use_default_relays;
            let mut svc_cfg = MeshServiceConfig::new(&cfg.state_dir, listen_addr);
            svc_cfg.root_seed_dir = cfg.seed_dir.map(PathBuf::from);
            svc_cfg.node_name = cfg.name;
            svc_cfg.relays = udp_relays;
            svc_cfg.tcp_relays = tcp_relays;
            svc_cfg.use_default_relays = cfg.use_default_relays;
            svc_cfg.allowed_peer_ids = allow_ids;
            svc_cfg.open_peers = cfg.open_peers;
            if let Some(mp) = cfg.max_peers {
                svc_cfg.max_peers = mp.max(1);
            }
            if let Some(auto_up) = cfg.auto_upgrade_direct {
                svc_cfg.auto_upgrade_direct = auto_up;
            }

            let (handle, mux, service_join, drain_task, shareable_uri) =
                rt.block_on(async move {
                    let (handle, events, service_join) = MeshService::start(svc_cfg)
                        .await
                        .map_err(|e| format!("failed to start MeshService: {e}"))?;
                    let shareable = handle
                        .shareable_address(has_explicit_relays)
                        .await
                        .map_err(|e| format!("failed to build shareable address: {e}"))?;
                    let (mux, mut pass_rx) = MeshStreamMux::new(handle.clone(), events);
                    let drain = tokio::spawn(async move {
                        while let Some(ev) = pass_rx.recv().await {
                            let _ = matches!(ev, MeshEvent::PeerConnected { .. });
                        }
                    });
                    Ok::<_, String>((handle, mux, service_join, drain, shareable.to_uri()))
                })?;

            let client_id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let out = ClientStartedOut {
                client_id,
                node_id: handle.local_node_id().to_b64url(),
                short_prefix: handle.local_node_id().short_prefix(),
                overlay_ipv6: handle.local_node_id().overlay_ipv6().to_string(),
                listen_addr: handle.local_addr().to_string(),
                shareable_uri,
            };

            let ctx = Arc::new(ClientContext {
                id: client_id,
                runtime: Mutex::new(Some(rt)),
                handle,
                mux,
                has_explicit_relays,
                service_join: Mutex::new(Some(service_join)),
                bg_tasks: Mutex::new(vec![drain_task]),
                tunnels: Mutex::new(HashMap::new()),
                closed: AtomicBool::new(false),
            });
            CLIENTS.lock().unwrap().insert(client_id, ctx);
            serde_json::to_string(&out).map_err(|e| e.to_string())
        })();
        let _ = tx.send(res);
    });
    unsafe { promise_from_oneshot(env, "mesh:startClient", rx) }
}

unsafe extern "C" fn napi_create_invite_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: CreateInviteArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let ctx = match get_client(args.client_id) {
        Ok(c) => c,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    let rt_handle = {
        let guard = ctx.runtime.lock().unwrap();
        match guard.as_ref() {
            Some(rt) => rt.handle().clone(),
            None => return unsafe { throw_js_error(env, "mesh client is closed") },
        }
    };
    rt_handle.spawn(async move {
        let ttl = Duration::from_secs(args.ttl_secs.unwrap_or(3600).max(1));
        let single = args.single_use.unwrap_or(true);
        let inc_relays = args.include_relays.unwrap_or(ctx.has_explicit_relays);
        let res = match ctx.handle.create_invite(ttl, single, inc_relays).await {
            Ok(inv) => {
                serde_json::to_string(&address_to_parsed_out(&inv)).map_err(|e| e.to_string())
            }
            Err(e) => Err(format!("create_invite failed: {e}")),
        };
        let _ = tx.send(res);
    });
    unsafe { promise_from_oneshot(env, "mesh:createInvite", rx) }
}

unsafe extern "C" fn napi_open_tunnel_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: OpenTunnelArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let ctx = match get_client(args.client_id) {
        Ok(c) => c,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let parsed_addr = match MeshAddress::parse(&args.uri) {
        Ok(a) => a,
        Err(e) => {
            let msg = format!(
                "Invalid mesh station address {:?}: {e}",
                redact_uri_for_diag(&args.uri)
            );
            return unsafe { throw_js_error(env, &msg) };
        }
    };
    let rt_handle = {
        let guard = ctx.runtime.lock().unwrap();
        match guard.as_ref() {
            Some(rt) => rt.handle().clone(),
            None => return unsafe { throw_js_error(env, "mesh client is closed") },
        }
    };

    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    rt_handle.spawn(async move {
        let res = async {
            if ctx.closed.load(Ordering::Relaxed) {
                return Err("mesh client is closed".into());
            }
            let target_id = parsed_addr.node_id;
            let label = parsed_addr.qualified_name();
            let clean_uri = parsed_addr.without_invite().to_uri();

            ctx.handle
                .connect_address(parsed_addr)
                .await
                .map_err(|e| format!("failed to register target station address: {e}"))?;

            if args.wait_connected {
                let timeout =
                    Duration::from_millis(args.connect_timeout_ms.unwrap_or(10_000).max(100));
                ctx.mux
                    .wait_peer_connected(target_id, timeout)
                    .await
                    .map_err(|e| format!("timed out establishing R1 session to {label}: {e}"))?;
            }

            {
                let mut guard = ctx.tunnels.lock().unwrap();
                if let Some(existing) = guard.get_mut(&target_id)
                    && (!args.open_normfs || existing.normfs_listen_addr.is_some())
                {
                    existing.label = label;
                    existing.clean_uri = clean_uri;
                    return serde_json::to_string(&existing.to_out()).map_err(|e| e.to_string());
                }
            }

            let max_conns = args.max_connections.unwrap_or(32).max(1);
            let web_listener = TcpListener::bind("127.0.0.1:0")
                .await
                .map_err(|e| format!("failed to bind loopback web proxy: {e}"))?;
            let web_listen_addr = web_listener
                .local_addr()
                .map_err(|e| format!("local_addr failed: {e}"))?;

            let mut tasks = Vec::new();
            let mux_web = ctx.mux.clone();
            tasks.push(tokio::spawn(async move {
                let _ =
                    proxy_tcp_listener(web_listener, mux_web, target_id, PORT_WEB, max_conns).await;
            }));

            let normfs_listen_addr = if args.open_normfs {
                let nf_listener = TcpListener::bind("127.0.0.1:0")
                    .await
                    .map_err(|e| format!("failed to bind loopback NormFS proxy: {e}"))?;
                let nf_addr = nf_listener
                    .local_addr()
                    .map_err(|e| format!("local_addr failed: {e}"))?;
                let mux_nf = ctx.mux.clone();
                tasks.push(tokio::spawn(async move {
                    let _ =
                        proxy_tcp_listener(nf_listener, mux_nf, target_id, PORT_NORMFS, max_conns)
                            .await;
                }));
                Some(nf_addr)
            } else {
                None
            };

            let tunnel_id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let entry = TunnelEntry {
                tunnel_id,
                node_id: target_id,
                label,
                clean_uri,
                web_listen_addr,
                normfs_listen_addr,
                tasks,
            };
            let out = entry.to_out();

            let mut guard = ctx.tunnels.lock().unwrap();
            if let Some(prev) = guard.insert(target_id, entry) {
                for t in prev.tasks {
                    t.abort();
                }
            }
            serde_json::to_string(&out).map_err(|e| e.to_string())
        }
        .await;
        let _ = tx.send(res);
    });
    unsafe { promise_from_oneshot(env, "mesh:openTunnel", rx) }
}

unsafe extern "C" fn napi_close_tunnel_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: CloseTunnelArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let ctx = match get_client(args.client_id) {
        Ok(c) => c,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    let removed = {
        let mut guard = ctx.tunnels.lock().unwrap();
        let target_node = MeshAddress::parse(&args.target)
            .map(|a| a.node_id)
            .or_else(|_| NodeId::from_b64url_or_hex(&args.target))
            .ok();
        let key_opt = if let Some(nid) = target_node {
            guard.contains_key(&nid).then_some(nid)
        } else if let Ok(tid) = args.target.parse::<u64>() {
            guard
                .iter()
                .find(|(_, v)| v.tunnel_id == tid)
                .map(|(&k, _)| k)
        } else {
            None
        };
        if let Some(k) = key_opt {
            if let Some(entry) = guard.remove(&k) {
                for t in entry.tasks {
                    t.abort();
                }
                true
            } else {
                false
            }
        } else {
            false
        }
    };
    let _ = tx.send(Ok(if removed {
        "{\"closed\":true}".into()
    } else {
        "{\"closed\":false}".into()
    }));
    unsafe { promise_from_oneshot(env, "mesh:closeTunnel", rx) }
}

unsafe extern "C" fn napi_peer_statuses_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: ClientIdArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let ctx = match get_client(args.client_id) {
        Ok(c) => c,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let rt_handle = {
        let guard = ctx.runtime.lock().unwrap();
        match guard.as_ref() {
            Some(rt) => rt.handle().clone(),
            None => return unsafe { throw_js_error(env, "mesh client is closed") },
        }
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    rt_handle.spawn(async move {
        let list: Vec<PeerStatusOut> = ctx
            .handle
            .all_statuses()
            .await
            .into_iter()
            .map(|s| PeerStatusOut {
                peer_id: s.peer_id.to_b64url(),
                short_prefix: s.peer_id.short_prefix(),
                connected: s.connected,
                is_initiator: s.is_initiator,
                floor: s.floor,
                transport: format_transport(s.transport),
            })
            .collect();
        let _ = tx.send(serde_json::to_string(&list).map_err(|e| e.to_string()));
    });
    unsafe { promise_from_oneshot(env, "mesh:peerStatuses", rx) }
}

unsafe extern "C" fn napi_start_echo_listener_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: EchoListenerArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let ctx = match get_client(args.client_id) {
        Ok(c) => c,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let rt_handle = {
        let guard = ctx.runtime.lock().unwrap();
        match guard.as_ref() {
            Some(rt) => rt.handle().clone(),
            None => return unsafe { throw_js_error(env, "mesh client is closed") },
        }
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    rt_handle.spawn(async move {
        let res = async {
            let mut listener =
                ctx.mux.listen(args.port).await.map_err(|e| {
                    format!("failed to listen on mesh stream port {}: {e}", args.port)
                })?;
            let task = tokio::spawn(async move {
                while let Some((_peer, mut stream)) = listener.accept().await {
                    tokio::spawn(async move {
                        let mut buf = vec![0u8; 32 * 1024];
                        loop {
                            match stream.read(&mut buf).await {
                                Ok(0) | Err(_) => break,
                                Ok(n) => {
                                    if stream.write_all(&buf[..n]).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        }
                        let _ = stream.shutdown().await;
                    });
                }
            });
            ctx.bg_tasks.lock().unwrap().push(task);
            Ok::<_, String>(format!("{{\"listeningPort\":{}}}", args.port))
        }
        .await;
        let _ = tx.send(res);
    });
    unsafe { promise_from_oneshot(env, "mesh:startEchoListener", rx) }
}

unsafe extern "C" fn napi_close_client_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let args: ClientIdArgs = match serde_json::from_str(&raw) {
        Ok(a) => a,
        Err(e) => return unsafe { throw_js_error(env, &format!("invalid JSON: {e}")) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    let maybe_ctx = CLIENTS.lock().unwrap().remove(&args.client_id);
    std::thread::spawn(move || {
        if let Some(ctx) = maybe_ctx {
            ctx.closed.store(true, Ordering::Relaxed);
            {
                let mut tunnels = ctx.tunnels.lock().unwrap();
                for (_, entry) in tunnels.drain() {
                    for t in entry.tasks {
                        t.abort();
                    }
                }
            }
            {
                let mut bg = ctx.bg_tasks.lock().unwrap();
                for t in bg.drain(..) {
                    t.abort();
                }
            }
            let rt_opt = ctx.runtime.lock().unwrap().take();
            let join_opt = ctx.service_join.lock().unwrap().take();
            if let Some(rt) = rt_opt {
                rt.block_on(async {
                    ctx.mux.shutdown().await;
                    ctx.handle.shutdown().await;
                    if let Some(j) = join_opt {
                        let _ = j.await;
                    }
                });
                rt.shutdown_timeout(Duration::from_secs(2));
            }
            let _ = ctx.id;
            let _ = tx.send(Ok("{\"closed\":true}".into()));
        } else {
            let _ = tx.send(Ok("{\"closed\":false}".into()));
        }
    });
    unsafe { promise_from_oneshot(env, "mesh:closeClient", rx) }
}

unsafe extern "C" fn napi_start_local_relay_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    std::thread::spawn(move || {
        let res = (|| -> Result<String, String> {
            let listen_str = if raw.trim().is_empty() {
                "127.0.0.1:0"
            } else {
                raw.trim()
            };
            let bind_addr: SocketAddr = listen_str
                .parse()
                .map_err(|e| format!("invalid relay listen addr {listen_str:?}: {e}"))?;
            let rt = tokio::runtime::Builder::new_multi_thread()
                .worker_threads(1)
                .enable_all()
                .thread_name("mesh-napi-relay")
                .build()
                .map_err(|e| format!("failed to build relay runtime: {e}"))?;
            let (addr, task) = rt.block_on(async move {
                let sock = UdpSocket::bind(bind_addr)
                    .await
                    .map_err(|e| format!("failed to bind relay UDP {bind_addr}: {e}"))?;
                let local = sock.local_addr().map_err(|e| e.to_string())?;
                let clock = MonotonicClock::new();
                let mut relay =
                    RelayState::new(512, 64, 4096, 1, clock.now_ms()).map_err(|e| e.to_string())?;
                let sock_id = [7u8; 16];
                let t = tokio::spawn(async move {
                    let mut in_buf = [0u8; UDP_CAP];
                    let mut out_buf = [0u8; UDP_CAP];
                    while let Ok((n, peer)) = sock.recv_from(&mut in_buf).await {
                        let Ok(in_path) = EncodedPath::from_sockets(&sock_id, 1, local, peer, &[])
                        else {
                            continue;
                        };
                        if let Ok((out_len, dst_path)) =
                            relay.receive(&in_buf[..n], &in_path, &mut out_buf, clock.now_ms())
                            && let Ok(dec) = dst_path.decode()
                        {
                            let _ = sock.send_to(&out_buf[..out_len], dec.remote).await;
                        }
                    }
                });
                Ok::<_, String>((local, t))
            })?;
            let relay_id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let entry = Arc::new(LocalRelayEntry {
                addr,
                runtime: Mutex::new(Some(rt)),
                task: Mutex::new(Some(task)),
            });
            LOCAL_RELAYS.lock().unwrap().insert(relay_id, entry);
            Ok(format!(
                "{{\"relayId\":{relay_id},\"listenAddr\":\"{addr}\"}}"
            ))
        })();
        let _ = tx.send(res);
    });
    unsafe { promise_from_oneshot(env, "mesh:startLocalRelay", rx) }
}

unsafe extern "C" fn napi_stop_local_relay_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let raw = match unsafe { extract_first_string_arg(env, info) } {
        Ok(s) => s,
        Err(e) => return unsafe { throw_js_error(env, &e) },
    };
    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    let relay_id = raw.trim().parse::<u64>().unwrap_or(0);
    if let Some(entry) = LOCAL_RELAYS.lock().unwrap().remove(&relay_id) {
        let _ = entry.addr;
        if let Some(t) = entry.task.lock().unwrap().take() {
            t.abort();
        }
        if let Some(rt) = entry.runtime.lock().unwrap().take() {
            rt.shutdown_background();
        }
        let _ = tx.send(Ok("{\"stopped\":true}".into()));
    } else {
        let _ = tx.send(Ok("{\"stopped\":false}".into()));
    }
    unsafe { promise_from_oneshot(env, "mesh:stopLocalRelay", rx) }
}

/// Node-API module registration entrypoint invoked by `process.dlopen` in Node.js and Electron.
///
/// # Safety
/// Must be called by a valid Node-API host runtime passing valid `env` and `exports` handles.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn napi_register_module_v1(env: napi_env, exports: napi_value) -> napi_value {
    let fns: &[(
        &str,
        unsafe extern "C" fn(napi_env, napi_callback_info) -> napi_value,
    )] = &[
        ("parseAddressJson", napi_parse_address_json),
        (
            "deriveAddressFromSeedDirJson",
            napi_derive_address_from_seed_dir_json,
        ),
        (
            "deriveAddressFromPublicKeyJson",
            napi_derive_address_from_public_key_json,
        ),
        ("startClientJson", napi_start_client_json),
        ("createInviteJson", napi_create_invite_json),
        ("openTunnelJson", napi_open_tunnel_json),
        ("closeTunnelJson", napi_close_tunnel_json),
        ("peerStatusesJson", napi_peer_statuses_json),
        ("startEchoListenerJson", napi_start_echo_listener_json),
        ("closeClientJson", napi_close_client_json),
        ("startLocalRelayJson", napi_start_local_relay_json),
        ("stopLocalRelayJson", napi_stop_local_relay_json),
    ];
    for &(name, cb) in fns {
        if let Err(err) = unsafe { export_fn(env, exports, name, cb) } {
            let _ = err as *const _ as *const c_void;
            return unsafe { throw_js_error(env, err) };
        }
    }
    exports
}
