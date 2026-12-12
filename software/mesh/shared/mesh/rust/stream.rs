//! Reliable, ordered, flow-controlled multiplexed byte streams (`AsyncRead + AsyncWrite`)
//! over post-quantum `mesh` sessions.
//!
//! Wire parsing, canonical encoding, 7-state flag grammar enforcement, canonical R1 role-parity
//! stream-ID validation, non-wrapping sequence bounds (`< 2^30`), receive-window membership, and
//! 64-bit SACK bit translation are delegated to the Frama-C/WP-proved C11 core (`src/stream.c`).

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::io;
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll, Waker};
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt, ReadBuf};
use tokio::sync::{Notify, mpsc, oneshot};

use crate::service::{MeshEvent, MeshHandle};
use crate::{CHUNK_CAP, MeshError, NodeId, sys};

/// Well-known multiplexed stream service port for NormFS binary TCP protocol (`:8888`).
pub const PORT_NORMFS: u16 = 1;

/// Well-known multiplexed stream service port for Station HTTP + WebSocket UI (`:8889`).
pub const PORT_WEB: u16 = 2;

/// 4-byte wire discriminator for multiplexed stream segments carried inside R1 data chunks.
pub const STREAM_MAGIC: [u8; 4] = *b"MST1";

const SEG_HDR_LEN: usize = sys::MESH_STREAM_HEADER_SIZE;
const MAX_SEG_PAYLOAD: usize = sys::MESH_STREAM_MAX_PAYLOAD; // 988 (36 + 988 == 1024 == CHUNK_CAP)

const FLAG_SYN: u8 = sys::MESH_STREAM_FLAG_SYN;
const FLAG_SYN_ACK: u8 = sys::MESH_STREAM_FLAG_SYN_ACK;
const FLAG_DATA: u8 = sys::MESH_STREAM_FLAG_DATA;
const FLAG_ACK: u8 = sys::MESH_STREAM_FLAG_ACK;
const FLAG_FIN: u8 = sys::MESH_STREAM_FLAG_FIN;
const FLAG_RST: u8 = sys::MESH_STREAM_FLAG_RST;
const FLAG_WIN_PROBE: u8 = sys::MESH_STREAM_FLAG_WIN_PROBE;

const MAX_STREAMS_PER_PEER: usize = 32;
const MAX_TOMBSTONES_PER_PEER: usize = 64;
const MAX_WINDOW_SEGS: u32 = sys::MESH_STREAM_MAX_WINDOW; // 64
const MAX_STREAM_SEGS: u32 = sys::MESH_STREAM_MAX_SEGS; // 2^30
const INITIAL_CWND_SEGS: u32 = 16;
const MIN_CWND_SEGS: u32 = 4;
const MAX_BURST_PER_FLUSH: usize = 32;

/// Per-peer inbound `SYN` rate limiter (`32` burst, `1 SYN / 50 ms = 20 SYNs/s` sustained)
/// preventing rapid `SYN` + `RST` cycling from spawning unbounded server handler tasks.
const MAX_SYN_BURST_PER_PEER: u32 = 32;
const SYN_REFILL_INTERVAL_MS: u64 = 50;

const STREAM_RX_BUF_CAP: usize = 128 * 1024;
const STREAM_TX_BUF_CAP: usize = 128 * 1024;
const STREAM_MAX_TOTAL_RX_BYTES: usize =
    STREAM_RX_BUF_CAP + (MAX_WINDOW_SEGS as usize * MAX_SEG_PAYLOAD);

const MUX_TICK_MS: u64 = 15;
const INITIAL_RTO_MS: u64 = 120;
const MIN_RTO_MS: u64 = 35;
const MAX_RTO_MS: u64 = 2_000;
const WIN_PROBE_INTERVAL_MS: u64 = 200;
const MAX_UNACKED_STALL_MS: u64 = 30_000;
const TOMBSTONE_TTL_MS: u64 = 15_000;
const DEFAULT_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// Returns `true` iff `payload` begins with the 4-byte `"MST1"` discriminator and holds at least
/// the 36-byte fixed header (checked via Frama-C/WP-proved `mesh_stream_has_magic`).
pub fn is_stream_packet(payload: &[u8]) -> bool {
    let Ok(len) = u32::try_from(payload.len()) else {
        return false;
    };
    if len == 0 {
        return false;
    }
    unsafe { sys::mesh_stream_has_magic(payload.as_ptr(), len) == 1 }
}

#[derive(Clone, Debug)]
struct WireSegment {
    flags: u8,
    port: u16,
    stream_id: u64,
    seq: u32,
    ack_next: u32,
    sack_bits: u64,
    rwnd_segs: u32,
    payload: Vec<u8>,
}

impl WireSegment {
    fn try_encode(&self) -> Option<Vec<u8>> {
        let payload_len = u32::try_from(self.payload.len()).ok()?;
        let hdr = sys::mesh_stream_header {
            flags: self.flags,
            port: self.port,
            stream_id: self.stream_id,
            seq: self.seq,
            ack_next: self.ack_next,
            sack_bits: self.sack_bits,
            rwnd_segs: self.rwnd_segs,
            payload_len,
        };
        let mut out = vec![0u8; SEG_HDR_LEN + self.payload.len()];
        let rc = unsafe { sys::mesh_stream_header_encode(out.as_mut_ptr(), &hdr) };
        if rc != sys::MESH_OK {
            return None;
        }
        if !self.payload.is_empty() {
            out[SEG_HDR_LEN..].copy_from_slice(&self.payload);
        }
        debug_assert!(out.len() <= CHUNK_CAP);
        Some(out)
    }

    fn decode(raw: &[u8]) -> Option<Self> {
        let len = u32::try_from(raw.len()).ok()?;
        if len == 0 {
            return None;
        }
        let mut hdr = sys::mesh_stream_header::default();
        let rc = unsafe { sys::mesh_stream_header_decode(raw.as_ptr(), len, &mut hdr) };
        if rc != sys::MESH_OK {
            return None;
        }
        let payload = raw[SEG_HDR_LEN..].to_vec();
        debug_assert_eq!(payload.len(), hdr.payload_len as usize);
        Some(Self {
            flags: hdr.flags,
            port: hdr.port,
            stream_id: hdr.stream_id,
            seq: hdr.seq,
            ack_next: hdr.ack_next,
            sack_bits: hdr.sack_bits,
            rwnd_segs: hdr.rwnd_segs,
            payload,
        })
    }
}

#[derive(Clone, Copy, Debug)]
struct PeerSynBucket {
    tokens: u32,
    last_ms: u64,
}

impl PeerSynBucket {
    fn new(now: u64) -> Self {
        Self {
            tokens: MAX_SYN_BURST_PER_PEER,
            last_ms: now,
        }
    }

    fn try_take(&mut self, now: u64) -> bool {
        if now > self.last_ms {
            let elapsed = now - self.last_ms;
            let added = elapsed / SYN_REFILL_INTERVAL_MS;
            if added > 0 {
                let added_u32 = u32::try_from(added).unwrap_or(MAX_SYN_BURST_PER_PEER);
                self.tokens = self
                    .tokens
                    .saturating_add(added_u32)
                    .min(MAX_SYN_BURST_PER_PEER);
                self.last_ms = if self.tokens >= MAX_SYN_BURST_PER_PEER {
                    now
                } else {
                    self.last_ms
                        .saturating_add(added.saturating_mul(SYN_REFILL_INTERVAL_MS))
                };
            }
        }
        if self.tokens == 0 {
            return false;
        }
        self.tokens -= 1;
        true
    }
}

struct SharedStreamIo {
    rx_buf: VecDeque<u8>,
    remote_eof: bool,
    reset_err: Option<io::ErrorKind>,
    rx_waker: Option<Waker>,
    tx_buf: VecDeque<u8>,
    local_fin_requested: bool,
    local_fin_acked: bool,
    dropped: bool,
    tx_waker: Option<Waker>,
    zero_rwnd_advertised: bool,
}

impl SharedStreamIo {
    fn new() -> Self {
        Self {
            rx_buf: VecDeque::new(),
            remote_eof: false,
            reset_err: None,
            rx_waker: None,
            tx_buf: VecDeque::new(),
            local_fin_requested: false,
            local_fin_acked: false,
            dropped: false,
            tx_waker: None,
            zero_rwnd_advertised: false,
        }
    }

    fn current_rwnd_segs(&self, ooo_bytes: usize) -> u32 {
        if self.dropped {
            return MAX_WINDOW_SEGS;
        }
        let occupied = self.rx_buf.len().saturating_add(ooo_bytes);
        let free_bytes = STREAM_RX_BUF_CAP.saturating_sub(occupied);
        let segs = u32::try_from(free_bytes / MAX_SEG_PAYLOAD).unwrap_or(MAX_WINDOW_SEGS);
        segs.min(MAX_WINDOW_SEGS)
    }

    fn fail(&mut self, kind: io::ErrorKind) {
        if self.reset_err.is_none() {
            self.reset_err = Some(kind);
        }
        if let Some(w) = self.rx_waker.take() {
            w.wake();
        }
        if let Some(w) = self.tx_waker.take() {
            w.wake();
        }
    }
}

/// Multiplexed reliable byte stream implementing `tokio::io::AsyncRead` and `AsyncWrite`.
pub struct MeshStream {
    peer_id: NodeId,
    stream_id: u64,
    port: u16,
    shared: Arc<Mutex<SharedStreamIo>>,
    mux_notify: Arc<Notify>,
}

impl MeshStream {
    pub fn peer_id(&self) -> NodeId {
        self.peer_id
    }

    pub fn stream_id(&self) -> u64 {
        self.stream_id
    }

    pub fn port(&self) -> u16 {
        self.port
    }
}

impl AsyncRead for MeshStream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        if buf.remaining() == 0 {
            return Poll::Ready(Ok(()));
        }
        let mut notify_mux = false;
        let poll = {
            let mut guard = self.shared.lock().unwrap();
            if !guard.rx_buf.is_empty() {
                let take = buf.remaining().min(guard.rx_buf.len());
                let (s1, s2) = guard.rx_buf.as_slices();
                if take <= s1.len() {
                    buf.put_slice(&s1[..take]);
                } else {
                    buf.put_slice(s1);
                    buf.put_slice(&s2[..take - s1.len()]);
                }
                guard.rx_buf.drain(..take);
                if guard.zero_rwnd_advertised && guard.current_rwnd_segs(0) > 0 {
                    notify_mux = true;
                }
                Poll::Ready(Ok(()))
            } else if let Some(kind) = guard.reset_err {
                Poll::Ready(Err(io::Error::from(kind)))
            } else if guard.remote_eof {
                Poll::Ready(Ok(()))
            } else {
                guard.rx_waker = Some(cx.waker().clone());
                Poll::Pending
            }
        };
        if notify_mux {
            self.mux_notify.notify_one();
        }
        poll
    }
}

impl AsyncWrite for MeshStream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<io::Result<usize>> {
        if data.is_empty() {
            return Poll::Ready(Ok(0));
        }
        let written = {
            let mut guard = self.shared.lock().unwrap();
            if let Some(kind) = guard.reset_err {
                return Poll::Ready(Err(io::Error::from(kind)));
            }
            if guard.local_fin_requested {
                return Poll::Ready(Err(io::Error::new(
                    io::ErrorKind::BrokenPipe,
                    "stream write half already shut down",
                )));
            }
            let room = STREAM_TX_BUF_CAP.saturating_sub(guard.tx_buf.len());
            if room == 0 {
                guard.tx_waker = Some(cx.waker().clone());
                return Poll::Pending;
            }
            let n = data.len().min(room);
            guard.tx_buf.extend(&data[..n]);
            n
        };
        self.mux_notify.notify_one();
        Poll::Ready(Ok(written))
    }

    fn poll_flush(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        let err = self.shared.lock().unwrap().reset_err;
        if let Some(kind) = err {
            return Poll::Ready(Err(io::Error::from(kind)));
        }
        self.mux_notify.notify_one();
        Poll::Ready(Ok(()))
    }

    fn poll_shutdown(self: Pin<&mut Self>, _cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        {
            let mut guard = self.shared.lock().unwrap();
            if let Some(kind) = guard.reset_err {
                return Poll::Ready(Err(io::Error::from(kind)));
            }
            guard.local_fin_requested = true;
        }
        self.mux_notify.notify_one();
        Poll::Ready(Ok(()))
    }
}

impl Drop for MeshStream {
    fn drop(&mut self) {
        {
            let mut guard = self.shared.lock().unwrap();
            guard.dropped = true;
            guard.local_fin_requested = true;
            guard.rx_buf.clear();
            guard.rx_waker = None;
            guard.tx_waker = None;
        }
        self.mux_notify.notify_one();
    }
}

/// Incoming stream listener bound to a `port` on [`MeshStreamMux`].
pub struct MeshStreamListener {
    port: u16,
    rx: mpsc::Receiver<(NodeId, MeshStream)>,
}

impl MeshStreamListener {
    pub fn port(&self) -> u16 {
        self.port
    }

    /// Accepts the next live incoming stream, automatically discarding any stream that was
    /// prematurely `RST` by the remote peer while queued in the listener backlog.
    pub async fn accept(&mut self) -> Option<(NodeId, MeshStream)> {
        while let Some((peer_id, stream)) = self.rx.recv().await {
            if stream.shared.lock().unwrap().reset_err.is_none() {
                return Some((peer_id, stream));
            }
        }
        None
    }
}

enum MuxCommand {
    Listen {
        port: u16,
        resp: oneshot::Sender<Result<MeshStreamListener, MeshError>>,
    },
    Connect {
        peer_id: NodeId,
        port: u16,
        resp: oneshot::Sender<Result<MeshStream, MeshError>>,
    },
    WaitPeerConnected {
        peer_id: NodeId,
        resp: oneshot::Sender<Result<(), MeshError>>,
    },
    Shutdown {
        resp: oneshot::Sender<()>,
    },
}

/// Handle to the background reliable stream multiplexer wrapping a [`MeshHandle`].
#[derive(Clone)]
pub struct MeshStreamMux {
    handle: MeshHandle,
    cmd_tx: mpsc::Sender<MuxCommand>,
    mux_notify: Arc<Notify>,
}

impl MeshStreamMux {
    /// Wraps `(handle, event_rx)` with a reliable stream multiplexer and returns
    /// `(mux, passthrough_event_rx)` carrying all lifecycle events and non-stream messages.
    pub fn new(
        handle: MeshHandle,
        event_rx: mpsc::Receiver<MeshEvent>,
    ) -> (Self, mpsc::Receiver<MeshEvent>) {
        let (cmd_tx, cmd_rx) = mpsc::channel(256);
        let (pass_tx, pass_rx) = mpsc::channel(512);
        let mux_notify = Arc::new(Notify::new());
        let worker = MuxWorker::new(
            handle.clone(),
            event_rx,
            pass_tx,
            cmd_rx,
            Arc::clone(&mux_notify),
        );
        tokio::spawn(worker.run());
        (
            Self {
                handle,
                cmd_tx,
                mux_notify,
            },
            pass_rx,
        )
    }

    pub fn handle(&self) -> &MeshHandle {
        &self.handle
    }

    pub async fn listen(&self, port: u16) -> Result<MeshStreamListener, MeshError> {
        if port == 0 {
            return Err(MeshError::InvalidArgument("stream port must be non-zero"));
        }
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(MuxCommand::Listen { port, resp: tx })
            .await
            .map_err(|_| MeshError::Rejected)?;
        rx.await.map_err(|_| MeshError::Rejected)?
    }

    pub async fn connect(&self, peer_id: NodeId, port: u16) -> Result<MeshStream, MeshError> {
        self.connect_timeout(peer_id, port, DEFAULT_CONNECT_TIMEOUT)
            .await
    }

    pub async fn connect_timeout(
        &self,
        peer_id: NodeId,
        port: u16,
        timeout: Duration,
    ) -> Result<MeshStream, MeshError> {
        if port == 0 {
            return Err(MeshError::InvalidArgument("stream port must be non-zero"));
        }
        let fut = async {
            self.wait_peer_connected(peer_id, timeout).await?;
            let (tx, rx) = oneshot::channel();
            self.cmd_tx
                .send(MuxCommand::Connect {
                    peer_id,
                    port,
                    resp: tx,
                })
                .await
                .map_err(|_| MeshError::Rejected)?;
            let res = rx.await.map_err(|_| MeshError::Rejected)?;
            self.mux_notify.notify_one();
            res
        };
        tokio::time::timeout(timeout, fut)
            .await
            .map_err(|_| MeshError::Timeout)?
    }

    /// Waits until `peer_id` has an active post-quantum R1 session.
    pub async fn wait_peer_connected(
        &self,
        peer_id: NodeId,
        timeout: Duration,
    ) -> Result<(), MeshError> {
        if let Some(st) = self.handle.peer_status(peer_id).await
            && st.connected
        {
            return Ok(());
        }
        let (tx, rx) = oneshot::channel();
        self.cmd_tx
            .send(MuxCommand::WaitPeerConnected { peer_id, resp: tx })
            .await
            .map_err(|_| MeshError::Rejected)?;
        if let Some(st) = self.handle.peer_status(peer_id).await
            && st.connected
        {
            return Ok(());
        }
        tokio::time::timeout(timeout, rx)
            .await
            .map_err(|_| MeshError::Timeout)?
            .map_err(|_| MeshError::Rejected)?
    }

    pub async fn shutdown(&self) {
        let (tx, rx) = oneshot::channel();
        if self
            .cmd_tx
            .send(MuxCommand::Shutdown { resp: tx })
            .await
            .is_ok()
        {
            let _ = rx.await;
        }
    }
}

/// Bridges an accepted local `TcpListener` (such as `127.0.0.1:8888` for NormFS TCP clients
/// or `127.0.0.1:8889` for Station HTTP + WebSocket UI) onto `remote_port` of `target_peer`
/// over `mux`, enforcing `max_connections` concurrent local sockets.
pub async fn proxy_tcp_listener(
    listener: tokio::net::TcpListener,
    mux: MeshStreamMux,
    target_peer: NodeId,
    remote_port: u16,
    max_connections: usize,
) -> io::Result<()> {
    let sem = Arc::new(tokio::sync::Semaphore::new(max_connections.max(1)));
    loop {
        let (mut tcp_stream, _) = listener.accept().await?;
        let Ok(permit) = Arc::clone(&sem).try_acquire_owned() else {
            drop(tcp_stream);
            continue;
        };
        let _ = tcp_stream.set_nodelay(true);
        let mux_clone = mux.clone();
        tokio::spawn(async move {
            let _permit = permit;
            if let Ok(mut mesh_stream) = mux_clone.connect(target_peer, remote_port).await {
                let _ = tokio::io::copy_bidirectional(&mut tcp_stream, &mut mesh_stream).await;
                let _ = mesh_stream.shutdown().await;
                let _ = tcp_stream.shutdown().await;
            }
        });
    }
}

struct InflightSeg {
    flags: u8,
    port: u16,
    payload: Vec<u8>,
    first_sent_ms: u64,
    last_sent_ms: u64,
    retransmits: u32,
    sacked: bool,
    needs_send: bool,
}

enum OutOfOrderItem {
    Data(Vec<u8>),
    Fin,
}

struct StreamEntry {
    peer_id: NodeId,
    stream_id: u64,
    port: u16,
    is_initiator: bool,
    shared: Arc<Mutex<SharedStreamIo>>,
    connect_waiter: Option<oneshot::Sender<Result<MeshStream, MeshError>>>,
    snd_una: u32,
    snd_nxt: u32,
    rcv_nxt: u32,
    peer_rwnd_segs: u32,
    cwnd_segs: u32,
    srtt_ms: u64,
    rto_ms: u64,
    local_fin_queued: bool,
    remote_fin_received: bool,
    ack_dirty: bool,
    force_win_probe_reply: bool,
    last_win_probe_sent_ms: u64,
    tx_inflight: BTreeMap<u32, InflightSeg>,
    ooo_rx: BTreeMap<u32, OutOfOrderItem>,
    ooo_bytes: usize,
}

impl StreamEntry {
    fn sack_bitmap(&self) -> u64 {
        let mut bits = 0u64;
        for &seq in self.ooo_rx.keys() {
            if seq > self.rcv_nxt {
                let delta = seq - self.rcv_nxt - 1;
                if delta < 64 {
                    bits |= 1u64 << delta;
                }
            }
        }
        bits
    }

    fn is_completely_done(&self) -> bool {
        self.remote_fin_received && self.local_fin_queued && self.tx_inflight.is_empty()
    }
}

#[derive(Clone, Copy)]
struct ClosedTombstone {
    last_rcv_nxt: u32,
    was_rst: bool,
    expires_ms: u64,
}

struct MuxWorker {
    handle: MeshHandle,
    local_id: NodeId,
    event_rx: mpsc::Receiver<MeshEvent>,
    pass_tx: mpsc::Sender<MeshEvent>,
    cmd_rx: mpsc::Receiver<MuxCommand>,
    mux_notify: Arc<Notify>,
    listeners: HashMap<u16, mpsc::Sender<(NodeId, MeshStream)>>,
    connected_peers: HashSet<NodeId>,
    peer_waiters: HashMap<NodeId, Vec<oneshot::Sender<Result<(), MeshError>>>>,
    syn_buckets: HashMap<NodeId, PeerSynBucket>,
    next_odd_id: u64,
    next_even_id: u64,
    streams: HashMap<(NodeId, u64), StreamEntry>,
    tombstones: HashMap<(NodeId, u64), ClosedTombstone>,
    immediate_ctrl: Vec<(NodeId, WireSegment)>,
}

impl MuxWorker {
    fn new(
        handle: MeshHandle,
        event_rx: mpsc::Receiver<MeshEvent>,
        pass_tx: mpsc::Sender<MeshEvent>,
        cmd_rx: mpsc::Receiver<MuxCommand>,
        mux_notify: Arc<Notify>,
    ) -> Self {
        let local_id = handle.local_node_id();
        Self {
            handle,
            local_id,
            event_rx,
            pass_tx,
            cmd_rx,
            mux_notify,
            listeners: HashMap::new(),
            connected_peers: HashSet::new(),
            peer_waiters: HashMap::new(),
            syn_buckets: HashMap::new(),
            next_odd_id: 1,
            next_even_id: 2,
            streams: HashMap::new(),
            tombstones: HashMap::new(),
            immediate_ctrl: Vec::new(),
        }
    }

    fn now_ms(&self) -> u64 {
        self.handle.clock().now_ms()
    }

    fn local_uses_odd_ids(&self, peer_id: NodeId) -> bool {
        self.local_id.as_bytes() < peer_id.as_bytes()
    }

    fn alloc_local_stream_id(&mut self, peer_id: NodeId) -> u64 {
        if self.local_uses_odd_ids(peer_id) {
            let id = self.next_odd_id;
            self.next_odd_id = self.next_odd_id.saturating_add(2);
            id
        } else {
            let id = self.next_even_id;
            self.next_even_id = self.next_even_id.saturating_add(2);
            id
        }
    }

    fn valid_remote_stream_id(&self, peer_id: NodeId, stream_id: u64) -> bool {
        unsafe {
            sys::mesh_stream_id_remote_ok(
                self.local_id.as_bytes().as_ptr(),
                peer_id.as_bytes().as_ptr(),
                stream_id,
            ) == 1
        }
    }

    fn count_peer_streams(&self, peer_id: NodeId) -> usize {
        self.streams
            .keys()
            .filter(|(pid, _)| *pid == peer_id)
            .count()
    }

    fn insert_tombstone(&mut self, peer_id: NodeId, stream_id: u64, tb: ClosedTombstone) {
        let peer_tb_count = self
            .tombstones
            .keys()
            .filter(|(pid, _)| *pid == peer_id)
            .count();
        if peer_tb_count >= MAX_TOMBSTONES_PER_PEER
            && let Some(oldest_key) = self
                .tombstones
                .iter()
                .filter(|((pid, _), _)| *pid == peer_id)
                .min_by_key(|(_, v)| v.expires_ms)
                .map(|(k, _)| *k)
        {
            self.tombstones.remove(&oldest_key);
        }
        self.tombstones.insert((peer_id, stream_id), tb);
    }

    async fn run(mut self) {
        let mut ticker = tokio::time::interval(Duration::from_millis(MUX_TICK_MS));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

        loop {
            let continue_flush = tokio::select! {
                maybe_ev = self.event_rx.recv() => {
                    let Some(ev) = maybe_ev else {
                        self.abort_all_streams(io::ErrorKind::ConnectionAborted);
                        break;
                    };
                    self.on_mesh_event(ev);
                    for _ in 0..63 {
                        match self.event_rx.try_recv() {
                            Ok(next_ev) => self.on_mesh_event(next_ev),
                            Err(_) => break,
                        }
                    }
                    self.flush_all()
                }
                maybe_cmd = self.cmd_rx.recv() => {
                    let Some(cmd) = maybe_cmd else {
                        self.abort_all_streams(io::ErrorKind::ConnectionAborted);
                        break;
                    };
                    if self.on_command(cmd) {
                        self.abort_all_streams(io::ErrorKind::ConnectionAborted);
                        break;
                    }
                    self.flush_all()
                }
                () = self.mux_notify.notified() => {
                    self.flush_all()
                }
                _ = ticker.tick() => {
                    self.on_tick();
                    self.flush_all()
                }
            };
            if continue_flush {
                tokio::task::yield_now().await;
                self.mux_notify.notify_one();
            }
        }
    }

    fn abort_all_streams(&mut self, kind: io::ErrorKind) {
        for (_, mut st) in self.streams.drain() {
            if let Some(waiter) = st.connect_waiter.take() {
                let _ = waiter.send(Err(MeshError::Rejected));
            }
            st.shared.lock().unwrap().fail(kind);
        }
        for (_, list) in self.peer_waiters.drain() {
            for w in list {
                let _ = w.send(Err(MeshError::Rejected));
            }
        }
    }

    fn abort_peer_streams(&mut self, peer_id: NodeId, kind: io::ErrorKind) {
        let keys: Vec<(NodeId, u64)> = self
            .streams
            .keys()
            .copied()
            .filter(|(pid, _)| *pid == peer_id)
            .collect();
        for key in keys {
            if let Some(mut st) = self.streams.remove(&key) {
                if let Some(waiter) = st.connect_waiter.take() {
                    let _ = waiter.send(Err(MeshError::Rejected));
                }
                st.shared.lock().unwrap().fail(kind);
            }
        }
        self.syn_buckets.remove(&peer_id);
    }

    fn on_command(&mut self, cmd: MuxCommand) -> bool {
        let now = self.now_ms();
        match cmd {
            MuxCommand::Listen { port, resp } => {
                if let Some(existing) = self.listeners.get(&port)
                    && !existing.is_closed()
                {
                    let _ = resp.send(Err(MeshError::Busy));
                    return false;
                }
                let (tx, rx) = mpsc::channel(64);
                self.listeners.insert(port, tx);
                let _ = resp.send(Ok(MeshStreamListener { port, rx }));
                false
            }
            MuxCommand::Connect {
                peer_id,
                port,
                resp,
            } => {
                if self.count_peer_streams(peer_id) >= MAX_STREAMS_PER_PEER {
                    let _ = resp.send(Err(MeshError::Busy));
                    return false;
                }
                let stream_id = self.alloc_local_stream_id(peer_id);
                let shared = Arc::new(Mutex::new(SharedStreamIo::new()));
                let mut tx_inflight = BTreeMap::new();
                tx_inflight.insert(
                    0,
                    InflightSeg {
                        flags: FLAG_SYN,
                        port,
                        payload: Vec::new(),
                        first_sent_ms: now,
                        last_sent_ms: 0,
                        retransmits: 0,
                        sacked: false,
                        needs_send: true,
                    },
                );
                let entry = StreamEntry {
                    peer_id,
                    stream_id,
                    port,
                    is_initiator: true,
                    shared,
                    connect_waiter: Some(resp),
                    snd_una: 0,
                    snd_nxt: 1,
                    rcv_nxt: 0,
                    peer_rwnd_segs: MAX_WINDOW_SEGS,
                    cwnd_segs: INITIAL_CWND_SEGS,
                    srtt_ms: 0,
                    rto_ms: INITIAL_RTO_MS,
                    local_fin_queued: false,
                    remote_fin_received: false,
                    ack_dirty: false,
                    force_win_probe_reply: false,
                    last_win_probe_sent_ms: 0,
                    tx_inflight,
                    ooo_rx: BTreeMap::new(),
                    ooo_bytes: 0,
                };
                self.streams.insert((peer_id, stream_id), entry);
                false
            }
            MuxCommand::WaitPeerConnected { peer_id, resp } => {
                if self.connected_peers.contains(&peer_id) {
                    let _ = resp.send(Ok(()));
                } else {
                    self.peer_waiters.entry(peer_id).or_default().push(resp);
                }
                false
            }
            MuxCommand::Shutdown { resp } => {
                let _ = resp.send(());
                true
            }
        }
    }

    fn on_mesh_event(&mut self, ev: MeshEvent) {
        match &ev {
            MeshEvent::PeerConnected { peer_id, .. } => {
                self.connected_peers.insert(*peer_id);
                if let Some(waiters) = self.peer_waiters.remove(peer_id) {
                    for w in waiters {
                        let _ = w.send(Ok(()));
                    }
                }
                let _ = self.pass_tx.try_send(ev);
            }
            MeshEvent::PeerMigrated { .. } => {
                let _ = self.pass_tx.try_send(ev);
            }
            MeshEvent::PeerClosed { peer_id, .. } => {
                let pid = *peer_id;
                self.connected_peers.remove(&pid);
                let _ = self.pass_tx.try_send(ev);
                self.abort_peer_streams(pid, io::ErrorKind::ConnectionReset);
            }
            MeshEvent::MessageReceived { peer_id, payload } => {
                if is_stream_packet(payload) {
                    if let Some(seg) = WireSegment::decode(payload) {
                        self.on_wire_segment(*peer_id, seg);
                    }
                } else {
                    let _ = self.pass_tx.try_send(ev);
                }
            }
        }
    }

    fn queue_rst(&mut self, peer_id: NodeId, stream_id: u64) {
        if stream_id == 0 {
            return;
        }
        self.immediate_ctrl.push((
            peer_id,
            WireSegment {
                flags: FLAG_RST,
                port: 0,
                stream_id,
                seq: 0,
                ack_next: 0,
                sack_bits: 0,
                rwnd_segs: 0,
                payload: Vec::new(),
            },
        ));
    }

    fn on_wire_segment(&mut self, peer_id: NodeId, seg: WireSegment) {
        let now = self.now_ms();
        let key = (peer_id, seg.stream_id);

        if seg.flags == FLAG_RST {
            if let Some(mut st) = self.streams.remove(&key) {
                if let Some(waiter) = st.connect_waiter.take() {
                    let _ = waiter.send(Err(MeshError::Rejected));
                }
                st.shared
                    .lock()
                    .unwrap()
                    .fail(io::ErrorKind::ConnectionReset);
                self.insert_tombstone(
                    peer_id,
                    seg.stream_id,
                    ClosedTombstone {
                        last_rcv_nxt: st.rcv_nxt,
                        was_rst: true,
                        expires_ms: now.saturating_add(TOMBSTONE_TTL_MS),
                    },
                );
            }
            return;
        }

        if !self.streams.contains_key(&key) {
            if let Some(&tb) = self.tombstones.get(&key) {
                if !tb.was_rst
                    && (seg.flags & (FLAG_DATA | FLAG_FIN | FLAG_SYN | FLAG_SYN_ACK)) != 0
                {
                    self.immediate_ctrl.push((
                        peer_id,
                        WireSegment {
                            flags: FLAG_ACK,
                            port: 0,
                            stream_id: seg.stream_id,
                            seq: 0,
                            ack_next: tb.last_rcv_nxt,
                            sack_bits: 0,
                            rwnd_segs: MAX_WINDOW_SEGS,
                            payload: Vec::new(),
                        },
                    ));
                }
                return;
            }

            // Fresh inbound SYN (`flags == FLAG_SYN`, `seq == 0`, `port >= 1` guaranteed by C11).
            if seg.flags == FLAG_SYN && self.valid_remote_stream_id(peer_id, seg.stream_id) {
                if self.count_peer_streams(peer_id) >= MAX_STREAMS_PER_PEER {
                    self.queue_rst(peer_id, seg.stream_id);
                    return;
                }
                let syn_allowed = self
                    .syn_buckets
                    .entry(peer_id)
                    .or_insert_with(|| PeerSynBucket::new(now))
                    .try_take(now);
                if !syn_allowed {
                    self.queue_rst(peer_id, seg.stream_id);
                    return;
                }
                let Some(listener_tx) = self.listeners.get(&seg.port) else {
                    self.queue_rst(peer_id, seg.stream_id);
                    return;
                };
                if listener_tx.is_closed() {
                    self.listeners.remove(&seg.port);
                    self.queue_rst(peer_id, seg.stream_id);
                    return;
                }

                let shared = Arc::new(Mutex::new(SharedStreamIo::new()));
                let stream_handle = MeshStream {
                    peer_id,
                    stream_id: seg.stream_id,
                    port: seg.port,
                    shared: Arc::clone(&shared),
                    mux_notify: Arc::clone(&self.mux_notify),
                };
                if listener_tx.try_send((peer_id, stream_handle)).is_err() {
                    self.queue_rst(peer_id, seg.stream_id);
                    return;
                }

                let mut tx_inflight = BTreeMap::new();
                tx_inflight.insert(
                    0,
                    InflightSeg {
                        flags: FLAG_SYN_ACK | FLAG_ACK,
                        port: seg.port,
                        payload: Vec::new(),
                        first_sent_ms: now,
                        last_sent_ms: 0,
                        retransmits: 0,
                        sacked: false,
                        needs_send: true,
                    },
                );
                let entry = StreamEntry {
                    peer_id,
                    stream_id: seg.stream_id,
                    port: seg.port,
                    is_initiator: false,
                    shared,
                    connect_waiter: None,
                    snd_una: 0,
                    snd_nxt: 1,
                    rcv_nxt: 1, // SYN consumed seq 0
                    peer_rwnd_segs: seg.rwnd_segs.min(MAX_WINDOW_SEGS),
                    cwnd_segs: INITIAL_CWND_SEGS,
                    srtt_ms: 0,
                    rto_ms: INITIAL_RTO_MS,
                    local_fin_queued: false,
                    remote_fin_received: false,
                    ack_dirty: false,
                    force_win_probe_reply: false,
                    last_win_probe_sent_ms: 0,
                    tx_inflight,
                    ooo_rx: BTreeMap::new(),
                    ooo_bytes: 0,
                };
                self.streams.insert(key, entry);
                return;
            }

            self.queue_rst(peer_id, seg.stream_id);
            return;
        }

        let mut close_now = false;
        let mut abort_protocol_violation = false;
        let mut last_rcv_nxt = 0u32;

        if let Some(st) = self.streams.get_mut(&key) {
            // Strict role isolation on SYN and SYN_ACK:
            // - Responder streams (`!is_initiator`) never accept SYN_ACK.
            // - Initiator streams (`is_initiator`) never accept SYN, and require SYN_ACK (`rcv_nxt == 1`)
            //   before accepting any post-handshake DATA/FIN/ACK.
            if (seg.flags & FLAG_SYN_ACK) != 0 {
                if !st.is_initiator || st.port != seg.port {
                    abort_protocol_violation = true;
                } else if st.rcv_nxt == 0 {
                    st.rcv_nxt = 1;
                    st.ack_dirty = true;
                } else {
                    st.ack_dirty = true;
                }
            } else if seg.flags == FLAG_SYN {
                if st.is_initiator || st.port != seg.port {
                    abort_protocol_violation = true;
                } else if let Some(syn_ack) = st.tx_inflight.get_mut(&0) {
                    syn_ack.needs_send = true;
                } else {
                    st.ack_dirty = true;
                }
            } else if st.rcv_nxt == 0 {
                // Initiator received DATA/FIN/ACK before SYN_ACK: ignore until SYN_ACK completes handshake.
                return;
            }

            if !abort_protocol_violation {
                st.peer_rwnd_segs = seg.rwnd_segs.min(MAX_WINDOW_SEGS);

                if (seg.flags & FLAG_WIN_PROBE) != 0 {
                    st.ack_dirty = true;
                    st.force_win_probe_reply = true;
                }

                // Process cumulative ACK & 64-bit SACK bitmap via proved C11 `mesh_stream_sack_seq`.
                if (seg.flags & FLAG_ACK) != 0 {
                    let ack = seg.ack_next.min(st.snd_nxt);
                    if ack > st.snd_una {
                        let mut newly_acked = 0u32;
                        let mut rtt_sample = None;
                        while let Some((&first_seq, _)) = st.tx_inflight.first_key_value() {
                            if first_seq >= ack {
                                break;
                            }
                            if let Some(done) = st.tx_inflight.remove(&first_seq) {
                                newly_acked += 1;
                                if done.retransmits == 0 && done.last_sent_ms > 0 {
                                    rtt_sample =
                                        Some(now.saturating_sub(done.first_sent_ms).max(1));
                                }
                            }
                        }
                        st.snd_una = ack;
                        if newly_acked > 0 {
                            st.cwnd_segs = st
                                .cwnd_segs
                                .saturating_add(newly_acked)
                                .min(MAX_WINDOW_SEGS);
                        }
                        if let Some(sample) = rtt_sample {
                            st.srtt_ms = if st.srtt_ms == 0 {
                                sample
                            } else {
                                (st.srtt_ms * 7 + sample) / 8
                            };
                            st.rto_ms = (st.srtt_ms * 3).clamp(MIN_RTO_MS, MAX_RTO_MS);
                        }
                    }

                    if st.is_initiator
                        && st.snd_una >= 1
                        && st.rcv_nxt >= 1
                        && let Some(waiter) = st.connect_waiter.take()
                    {
                        let stream = MeshStream {
                            peer_id,
                            stream_id: st.stream_id,
                            port: st.port,
                            shared: Arc::clone(&st.shared),
                            mux_notify: Arc::clone(&self.mux_notify),
                        };
                        let _ = waiter.send(Ok(stream));
                    }

                    if seg.sack_bits != 0 {
                        let mut highest_sacked = ack;
                        for bit in 0..64u32 {
                            if (seg.sack_bits & (1u64 << bit)) != 0 {
                                let s_seq =
                                    unsafe { sys::mesh_stream_sack_seq(ack, bit, st.snd_nxt) };
                                if s_seq != 0
                                    && let Some(inf) = st.tx_inflight.get_mut(&s_seq)
                                {
                                    inf.sacked = true;
                                    highest_sacked = highest_sacked.max(s_seq);
                                }
                            }
                        }
                        let fast_thresh = (st.rto_ms / 2).max(10);
                        for (&s_seq, inf) in &mut st.tx_inflight {
                            if s_seq >= highest_sacked {
                                break;
                            }
                            if !inf.sacked
                                && highest_sacked >= s_seq.saturating_add(3)
                                && inf.last_sent_ms > 0
                                && now.saturating_sub(inf.last_sent_ms) >= fast_thresh
                            {
                                inf.needs_send = true;
                                inf.retransmits = inf.retransmits.saturating_add(1);
                            }
                        }
                    }

                    if st.local_fin_queued && st.tx_inflight.is_empty() {
                        let mut guard = st.shared.lock().unwrap();
                        guard.local_fin_acked = true;
                        if let Some(w) = guard.tx_waker.take() {
                            w.wake();
                        }
                    }
                }

                // Process incoming DATA or FIN (disjoint in proved C11 grammar; 1 packet == 1 seq).
                let has_data = (seg.flags & FLAG_DATA) != 0;
                let has_fin = (seg.flags & FLAG_FIN) != 0;
                if has_data || has_fin {
                    st.ack_dirty = true;
                    let in_win = unsafe { sys::mesh_stream_rx_in_window(st.rcv_nxt, seg.seq) == 1 };
                    if in_win && !st.ooo_rx.contains_key(&seg.seq) {
                        if has_data {
                            let room_ok = {
                                let guard = st.shared.lock().unwrap();
                                guard.dropped
                                    || guard
                                        .rx_buf
                                        .len()
                                        .saturating_add(st.ooo_bytes)
                                        .saturating_add(seg.payload.len())
                                        <= STREAM_MAX_TOTAL_RX_BYTES
                            };
                            if room_ok {
                                st.ooo_bytes = st.ooo_bytes.saturating_add(seg.payload.len());
                                st.ooo_rx.insert(seg.seq, OutOfOrderItem::Data(seg.payload));
                            }
                        } else {
                            st.ooo_rx.insert(seg.seq, OutOfOrderItem::Fin);
                        }

                        // Drain contiguous segments starting at `st.rcv_nxt` (`< MAX_STREAM_SEGS`).
                        let mut wake_reader = false;
                        while let Some(item) = st.ooo_rx.remove(&st.rcv_nxt) {
                            st.rcv_nxt += 1;
                            match item {
                                OutOfOrderItem::Data(bytes) => {
                                    st.ooo_bytes = st.ooo_bytes.saturating_sub(bytes.len());
                                    let mut guard = st.shared.lock().unwrap();
                                    if !guard.dropped {
                                        guard.rx_buf.extend(&bytes);
                                        wake_reader = true;
                                    }
                                }
                                OutOfOrderItem::Fin => {
                                    st.remote_fin_received = true;
                                    let mut guard = st.shared.lock().unwrap();
                                    guard.remote_eof = true;
                                    wake_reader = true;
                                    break;
                                }
                            }
                        }
                        if wake_reader && let Some(w) = st.shared.lock().unwrap().rx_waker.take() {
                            w.wake();
                        }
                    }
                }

                if st.is_completely_done() && !st.ack_dirty {
                    close_now = true;
                    last_rcv_nxt = st.rcv_nxt;
                }
            }
        }

        if abort_protocol_violation {
            if let Some(mut st) = self.streams.remove(&key) {
                if let Some(waiter) = st.connect_waiter.take() {
                    let _ = waiter.send(Err(MeshError::Rejected));
                }
                st.shared.lock().unwrap().fail(io::ErrorKind::InvalidData);
                self.insert_tombstone(
                    peer_id,
                    seg.stream_id,
                    ClosedTombstone {
                        last_rcv_nxt: st.rcv_nxt,
                        was_rst: true,
                        expires_ms: now.saturating_add(TOMBSTONE_TTL_MS),
                    },
                );
            }
            self.queue_rst(peer_id, seg.stream_id);
        } else if close_now {
            self.streams.remove(&key);
            self.insert_tombstone(
                peer_id,
                seg.stream_id,
                ClosedTombstone {
                    last_rcv_nxt,
                    was_rst: false,
                    expires_ms: now.saturating_add(TOMBSTONE_TTL_MS),
                },
            );
        }
    }

    fn on_tick(&mut self) {
        let now = self.now_ms();
        self.tombstones.retain(|_, tb| now < tb.expires_ms);
        self.syn_buckets.retain(|pid, b| {
            self.connected_peers.contains(pid) || now.saturating_sub(b.last_ms) < 60_000
        });

        let mut timed_out_keys = Vec::new();
        for (&key, st) in &mut self.streams {
            let mut rto_fired = false;
            for inf in st.tx_inflight.values_mut() {
                if inf.sacked || inf.needs_send || inf.last_sent_ms == 0 {
                    continue;
                }
                if now.saturating_sub(inf.first_sent_ms) >= MAX_UNACKED_STALL_MS {
                    timed_out_keys.push(key);
                    break;
                }
                let backoff_shift = inf.retransmits.min(4);
                let deadline = (st.rto_ms << backoff_shift).min(MAX_RTO_MS);
                if now.saturating_sub(inf.last_sent_ms) >= deadline {
                    inf.needs_send = true;
                    inf.retransmits = inf.retransmits.saturating_add(1);
                    rto_fired = true;
                    break;
                }
            }
            if rto_fired {
                st.cwnd_segs = (st.cwnd_segs / 2).max(MIN_CWND_SEGS);
            }

            if st.peer_rwnd_segs == 0
                && st.tx_inflight.is_empty()
                && st.rcv_nxt >= 1
                && now.saturating_sub(st.last_win_probe_sent_ms) >= WIN_PROBE_INTERVAL_MS
            {
                let (has_pending_tx, rwnd) = {
                    let guard = st.shared.lock().unwrap();
                    (
                        !guard.tx_buf.is_empty(),
                        guard.current_rwnd_segs(st.ooo_bytes),
                    )
                };
                if has_pending_tx {
                    st.last_win_probe_sent_ms = now;
                    self.immediate_ctrl.push((
                        st.peer_id,
                        WireSegment {
                            flags: FLAG_ACK | FLAG_WIN_PROBE,
                            port: 0,
                            stream_id: st.stream_id,
                            seq: st.snd_nxt.min(MAX_STREAM_SEGS),
                            ack_next: st.rcv_nxt,
                            sack_bits: st.sack_bitmap(),
                            rwnd_segs: rwnd,
                            payload: Vec::new(),
                        },
                    ));
                }
            }
        }

        for key in timed_out_keys {
            if let Some(mut st) = self.streams.remove(&key) {
                if let Some(waiter) = st.connect_waiter.take() {
                    let _ = waiter.send(Err(MeshError::Timeout));
                }
                st.shared.lock().unwrap().fail(io::ErrorKind::TimedOut);
                self.queue_rst(key.0, key.1);
            }
        }
    }

    fn flush_all(&mut self) -> bool {
        let now = self.now_ms();
        let mut by_peer: HashMap<NodeId, Vec<Vec<u8>>> = HashMap::new();
        let mut just_queued: HashMap<NodeId, Vec<(u64, u32, bool)>> = HashMap::new();

        for (pid, seg) in self.immediate_ctrl.drain(..) {
            if let Some(enc) = seg.try_encode() {
                by_peer.entry(pid).or_default().push(enc);
            }
        }

        let mut completed_keys = Vec::new();
        let mut ceiling_exceeded_keys = Vec::new();
        let mut active_tx_streams_by_peer: HashMap<NodeId, usize> = HashMap::new();

        // Phase 1: drain stream write buffers into `tx_inflight` up to each stream's window
        // and count active transmitting streams per peer for fair burst slicing.
        for (&key, st) in &mut self.streams {
            let handshake_ready = st.connect_waiter.is_none() && st.rcv_nxt >= 1;
            let eff_win = st.cwnd_segs.min(st.peer_rwnd_segs) as usize;

            if handshake_ready {
                let mut guard = st.shared.lock().unwrap();
                if guard.zero_rwnd_advertised && guard.current_rwnd_segs(st.ooo_bytes) > 0 {
                    guard.zero_rwnd_advertised = false;
                    st.ack_dirty = true;
                }
                let mut drained_any = false;
                while st.tx_inflight.len() < eff_win && !guard.tx_buf.is_empty() {
                    if st.snd_nxt >= MAX_STREAM_SEGS {
                        ceiling_exceeded_keys.push(key);
                        break;
                    }
                    let take = guard.tx_buf.len().min(MAX_SEG_PAYLOAD);
                    let mut payload = Vec::with_capacity(take);
                    let (s1, s2) = guard.tx_buf.as_slices();
                    if take <= s1.len() {
                        payload.extend_from_slice(&s1[..take]);
                    } else {
                        payload.extend_from_slice(s1);
                        payload.extend_from_slice(&s2[..take - s1.len()]);
                    }
                    guard.tx_buf.drain(..take);
                    drained_any = true;

                    let seq = st.snd_nxt;
                    st.snd_nxt += 1;
                    st.tx_inflight.insert(
                        seq,
                        InflightSeg {
                            flags: FLAG_DATA | FLAG_ACK,
                            port: 0,
                            payload,
                            first_sent_ms: now,
                            last_sent_ms: 0,
                            retransmits: 0,
                            sacked: false,
                            needs_send: true,
                        },
                    );
                }

                if guard.local_fin_requested
                    && guard.tx_buf.is_empty()
                    && !st.local_fin_queued
                    && st.tx_inflight.len() < eff_win.max(1)
                {
                    if st.snd_nxt >= MAX_STREAM_SEGS {
                        ceiling_exceeded_keys.push(key);
                    } else {
                        let seq = st.snd_nxt;
                        st.snd_nxt += 1;
                        st.local_fin_queued = true;
                        st.tx_inflight.insert(
                            seq,
                            InflightSeg {
                                flags: FLAG_FIN | FLAG_ACK,
                                port: 0,
                                payload: Vec::new(),
                                first_sent_ms: now,
                                last_sent_ms: 0,
                                retransmits: 0,
                                sacked: false,
                                needs_send: true,
                            },
                        );
                    }
                }

                if drained_any && let Some(w) = guard.tx_waker.take() {
                    w.wake();
                }
            }

            if st.tx_inflight.values().any(|inf| inf.needs_send) {
                *active_tx_streams_by_peer.entry(st.peer_id).or_insert(0) += 1;
            }
        }

        // Phase 2: emit fair per-stream slices up to `MAX_BURST_PER_FLUSH` data segments per peer,
        // and never starve pure ACKs behind data bursts.
        let mut more_needs_send = false;
        for (&key, st) in &mut self.streams {
            let rwnd_segs = {
                let mut guard = st.shared.lock().unwrap();
                let r = guard.current_rwnd_segs(st.ooo_bytes);
                if r == 0 {
                    guard.zero_rwnd_advertised = true;
                }
                r
            };
            let sack_bits = st.sack_bitmap();
            let ack_next = st.rcv_nxt;

            let active_n = active_tx_streams_by_peer
                .get(&st.peer_id)
                .copied()
                .unwrap_or(1)
                .max(1);
            let stream_quota = (MAX_BURST_PER_FLUSH / active_n).max(1);

            let peer_queue = by_peer.entry(st.peer_id).or_default();
            let peer_queued_meta = just_queued.entry(st.peer_id).or_default();
            let mut sent_for_stream = 0usize;
            for (&seq, inf) in &mut st.tx_inflight {
                if !inf.needs_send {
                    continue;
                }
                if sent_for_stream >= stream_quota || peer_queue.len() >= MAX_BURST_PER_FLUSH {
                    more_needs_send = true;
                    break;
                }
                let wire = if inf.flags == FLAG_SYN {
                    WireSegment {
                        flags: FLAG_SYN,
                        port: inf.port,
                        stream_id: st.stream_id,
                        seq: 0,
                        ack_next: 0,
                        sack_bits: 0,
                        rwnd_segs,
                        payload: Vec::new(),
                    }
                } else if inf.flags == (FLAG_SYN_ACK | FLAG_ACK) {
                    WireSegment {
                        flags: FLAG_SYN_ACK | FLAG_ACK,
                        port: inf.port,
                        stream_id: st.stream_id,
                        seq: 0,
                        ack_next: 1,
                        sack_bits: 0,
                        rwnd_segs,
                        payload: Vec::new(),
                    }
                } else {
                    WireSegment {
                        flags: inf.flags | FLAG_ACK,
                        port: 0,
                        stream_id: st.stream_id,
                        seq,
                        ack_next,
                        sack_bits,
                        rwnd_segs,
                        payload: inf.payload.clone(),
                    }
                };
                if let Some(enc) = wire.try_encode() {
                    let was_first_send = inf.last_sent_ms == 0;
                    peer_queue.push(enc);
                    peer_queued_meta.push((st.stream_id, seq, was_first_send));
                    inf.needs_send = false;
                    if was_first_send {
                        inf.first_sent_ms = now;
                    }
                    inf.last_sent_ms = now;
                    sent_for_stream += 1;
                    if (wire.flags & FLAG_ACK) != 0 {
                        st.ack_dirty = false;
                        st.force_win_probe_reply = false;
                    }
                }
            }

            if (st.ack_dirty || st.force_win_probe_reply)
                && sent_for_stream == 0
                && peer_queue.len() < MAX_BURST_PER_FLUSH + MAX_STREAMS_PER_PEER
            {
                let wire = WireSegment {
                    flags: FLAG_ACK,
                    port: 0,
                    stream_id: st.stream_id,
                    seq: st.snd_nxt.min(MAX_STREAM_SEGS),
                    ack_next,
                    sack_bits,
                    rwnd_segs,
                    payload: Vec::new(),
                };
                if let Some(enc) = wire.try_encode() {
                    peer_queue.push(enc);
                    st.ack_dirty = false;
                    st.force_win_probe_reply = false;
                }
            }

            if st.is_completely_done() && !st.ack_dirty {
                completed_keys.push((key, st.rcv_nxt));
            }
        }

        for key in ceiling_exceeded_keys {
            if let Some(st) = self.streams.remove(&key) {
                st.shared.lock().unwrap().fail(io::ErrorKind::WriteZero);
                let mut rst = WireSegment {
                    flags: FLAG_RST,
                    port: 0,
                    stream_id: key.1,
                    seq: 0,
                    ack_next: 0,
                    sack_bits: 0,
                    rwnd_segs: 0,
                    payload: Vec::new(),
                };
                if let Some(enc) = rst.try_encode() {
                    by_peer.entry(key.0).or_default().push(enc);
                }
                rst.stream_id = 0;
            }
        }

        let mut all_flushed = true;
        for (pid, batch) in by_peer {
            if batch.is_empty() {
                continue;
            }
            if self.handle.try_send_batch(pid, batch).is_err() {
                all_flushed = false;
                if let Some(rolled_back) = just_queued.remove(&pid) {
                    for (sid, seq, was_first_send) in rolled_back {
                        if let Some(st) = self.streams.get_mut(&(pid, sid))
                            && let Some(inf) = st.tx_inflight.get_mut(&seq)
                        {
                            inf.needs_send = true;
                            if was_first_send {
                                inf.last_sent_ms = 0;
                            }
                        }
                    }
                }
            }
        }

        if all_flushed {
            for (key, last_rcv_nxt) in completed_keys {
                self.streams.remove(&key);
                self.insert_tombstone(
                    key.0,
                    key.1,
                    ClosedTombstone {
                        last_rcv_nxt,
                        was_rst: false,
                        expires_ms: now.saturating_add(TOMBSTONE_TTL_MS),
                    },
                );
            }
        }

        more_needs_send && all_flushed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::service::{MeshService, MeshServiceConfig, PeerConfig};
    use crate::store::DurableStore;
    use tokio::io::AsyncReadExt;

    fn make_ordered_pair_dirs(
        tag: &str,
    ) -> (
        std::path::PathBuf,
        crate::PublicKey,
        std::path::PathBuf,
        crate::PublicKey,
    ) {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir_1 = std::env::temp_dir().join(format!("mesh_stream_{tag}_1_{ts}"));
        let dir_2 = std::env::temp_dir().join(format!("mesh_stream_{tag}_2_{ts}"));
        let pk_1 = {
            let s = DurableStore::open(&dir_1).unwrap();
            s.load_or_generate_identity().unwrap().1
        };
        let pk_2 = {
            let s = DurableStore::open(&dir_2).unwrap();
            s.load_or_generate_identity().unwrap().1
        };
        if pk_1.node_id().as_bytes() < pk_2.node_id().as_bytes() {
            (dir_1, pk_1, dir_2, pk_2)
        } else {
            (dir_2, pk_2, dir_1, pk_1)
        }
    }

    #[tokio::test]
    async fn multiplexed_large_streams_and_concurrent_ports_roundtrip() {
        let (dir_a, pk_a, dir_b, pk_b) = make_ordered_pair_dirs("large");

        let mut cfg_b = MeshServiceConfig::new(&dir_b, "127.0.0.1:0".parse().unwrap());
        cfg_b.peers = vec![PeerConfig {
            public_key: pk_a,
            direct_addr: None,
            name: Some("client-a".into()),
        }];
        let (h_b, ev_b, j_b) = MeshService::start(cfg_b).await.unwrap();
        let addr_b = h_b.local_addr();
        let id_b = h_b.local_node_id();

        let mut cfg_a = MeshServiceConfig::new(&dir_a, "127.0.0.1:0".parse().unwrap());
        cfg_a.peers = vec![PeerConfig {
            public_key: pk_b,
            direct_addr: Some(addr_b),
            name: Some("server-b".into()),
        }];
        let (h_a, ev_a, j_a) = MeshService::start(cfg_a).await.unwrap();

        let (mux_b, _pass_b) = MeshStreamMux::new(h_b.clone(), ev_b);
        let (mux_a, _pass_a) = MeshStreamMux::new(h_a.clone(), ev_a);

        let mut normfs_listener = mux_b.listen(PORT_NORMFS).await.unwrap();
        let mut web_listener = mux_b.listen(PORT_WEB).await.unwrap();

        let srv_normfs = tokio::spawn(async move {
            let (_peer, mut stream) = normfs_listener.accept().await.unwrap();
            let mut len_buf = [0u8; 8];
            stream.read_exact(&mut len_buf).await.unwrap();
            let total = usize::try_from(u64::from_le_bytes(len_buf)).unwrap();
            let mut payload = vec![0u8; total];
            stream.read_exact(&mut payload).await.unwrap();
            payload.reverse();
            stream.write_all(&len_buf).await.unwrap();
            stream.write_all(&payload).await.unwrap();
            stream.shutdown().await.unwrap();
        });

        let srv_web = tokio::spawn(async move {
            let (_peer, mut stream) = web_listener.accept().await.unwrap();
            let mut req = Vec::new();
            stream.read_to_end(&mut req).await.unwrap();
            assert_eq!(req, b"GET / HTTP/1.1\r\n\r\n");
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello")
                .await
                .unwrap();
            stream.shutdown().await.unwrap();
        });

        let mut cli_normfs = mux_a.connect(id_b, PORT_NORMFS).await.unwrap();
        let mut cli_web = mux_a.connect(id_b, PORT_WEB).await.unwrap();

        let big_len: usize = 1_200_000;
        let big_data: Vec<u8> = (0..big_len).map(|i| ((i * 37 + 11) & 0xff) as u8).collect();
        let expected_rev: Vec<u8> = big_data.iter().copied().rev().collect();

        let t_normfs = tokio::spawn(async move {
            cli_normfs
                .write_all(&(big_len as u64).to_le_bytes())
                .await
                .unwrap();
            cli_normfs.write_all(&big_data).await.unwrap();

            let mut rlen = [0u8; 8];
            cli_normfs.read_exact(&mut rlen).await.unwrap();
            assert_eq!(u64::from_le_bytes(rlen), big_len as u64);
            let mut got = vec![0u8; big_len];
            cli_normfs.read_exact(&mut got).await.unwrap();
            assert_eq!(got, expected_rev);
        });

        let t_web = tokio::spawn(async move {
            cli_web.write_all(b"GET / HTTP/1.1\r\n\r\n").await.unwrap();
            cli_web.shutdown().await.unwrap();
            let mut resp = Vec::new();
            cli_web.read_to_end(&mut resp).await.unwrap();
            assert_eq!(resp, b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello");
        });

        t_normfs.await.unwrap();
        t_web.await.unwrap();
        srv_normfs.await.unwrap();
        srv_web.await.unwrap();

        assert!(mux_a.connect(id_b, 99).await.is_err());

        mux_a.shutdown().await;
        mux_b.shutdown().await;
        h_a.shutdown().await;
        h_b.shutdown().await;
        let _ = j_a.await;
        let _ = j_b.await;
        let _ = std::fs::remove_dir_all(&dir_a);
        let _ = std::fs::remove_dir_all(&dir_b);
    }

    #[tokio::test]
    async fn lossy_and_reordered_udp_link_recovers_200k_stream_via_sack_and_rto() {
        let (dir_a, pk_a, dir_b, pk_b) = make_ordered_pair_dirs("lossy");

        let mut cfg_b = MeshServiceConfig::new(&dir_b, "127.0.0.1:0".parse().unwrap());
        cfg_b.auto_upgrade_direct = false;
        cfg_b.peers = vec![PeerConfig {
            public_key: pk_a,
            direct_addr: None,
            name: Some("lossy-a".into()),
        }];
        let (h_b, ev_b, j_b) = MeshService::start(cfg_b).await.unwrap();
        let real_b_addr = h_b.local_addr();
        let id_b = h_b.local_node_id();

        // Spawn an impaired UDP middlebox dropping ~14% of post-handshake records and swapping
        // adjacent packets ~20% of the time!
        let proxy_sock = Arc::new(tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap());
        let proxy_addr = proxy_sock.local_addr().unwrap();
        let proxy_stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let p_sock = Arc::clone(&proxy_sock);
        let p_stop = Arc::clone(&proxy_stop);
        let proxy_task = tokio::spawn(async move {
            let mut buf = [0u8; 1500];
            let mut client_addr: Option<std::net::SocketAddr> = None;
            let mut held_to_b: Option<Vec<u8>> = None;
            let mut prng: u64 = 0x9e37_79b9_7f4a_7c15;
            let mut pkt_idx: u64 = 0;
            loop {
                if p_stop.load(std::sync::atomic::Ordering::Relaxed) {
                    break;
                }
                let Ok(Ok((n, src))) =
                    tokio::time::timeout(Duration::from_millis(25), p_sock.recv_from(&mut buf))
                        .await
                else {
                    if let Some(delayed) = held_to_b.take() {
                        let _ = p_sock.send_to(&delayed, real_b_addr).await;
                    }
                    continue;
                };
                pkt_idx += 1;
                prng ^= prng << 13;
                prng ^= prng >> 7;
                prng ^= prng << 17;
                // Let the initial 16 handshake packets pass cleanly, then impair encrypted data records!
                let impair = pkt_idx > 16;
                if src == real_b_addr {
                    if let Some(ca) = client_addr {
                        if impair && prng.is_multiple_of(7) {
                            continue; // ~14% drop B -> A
                        }
                        let _ = p_sock.send_to(&buf[..n], ca).await;
                    }
                } else {
                    client_addr = Some(src);
                    if impair && prng.is_multiple_of(7) {
                        continue; // ~14% drop A -> B
                    }
                    if impair && held_to_b.is_none() && prng.is_multiple_of(5) {
                        held_to_b = Some(buf[..n].to_vec());
                        continue; // hold 1 packet to deliver out-of-order behind the next packet!
                    }
                    let _ = p_sock.send_to(&buf[..n], real_b_addr).await;
                    if let Some(delayed) = held_to_b.take() {
                        let _ = p_sock.send_to(&delayed, real_b_addr).await;
                    }
                }
            }
        });

        let mut cfg_a = MeshServiceConfig::new(&dir_a, "127.0.0.1:0".parse().unwrap());
        cfg_a.auto_upgrade_direct = false;
        cfg_a.peers = vec![PeerConfig {
            public_key: pk_b,
            direct_addr: Some(proxy_addr),
            name: Some("lossy-b".into()),
        }];
        let (h_a, ev_a, j_a) = MeshService::start(cfg_a).await.unwrap();

        let (mux_b, _pass_b) = MeshStreamMux::new(h_b.clone(), ev_b);
        let (mux_a, _pass_a) = MeshStreamMux::new(h_a.clone(), ev_a);
        let mut listener = mux_b.listen(PORT_NORMFS).await.unwrap();

        let payload_len = 200_000usize;
        let tx_data: Vec<u8> = (0..payload_len)
            .map(|i| ((i * 73 + 19) & 0xff) as u8)
            .collect();
        let expected = tx_data.clone();

        let srv = tokio::spawn(async move {
            let (_pid, mut s) = listener.accept().await.unwrap();
            let mut rx = vec![0u8; payload_len];
            s.read_exact(&mut rx).await.unwrap();
            assert_eq!(rx, expected);
            s.write_all(&rx).await.unwrap();
            s.shutdown().await.unwrap();
        });

        let mut cli = mux_a.connect(id_b, PORT_NORMFS).await.unwrap();
        cli.write_all(&tx_data).await.unwrap();
        cli.shutdown().await.unwrap();

        let mut echoed = vec![0u8; payload_len];
        cli.read_exact(&mut echoed).await.unwrap();
        assert_eq!(echoed, tx_data);
        srv.await.unwrap();

        proxy_stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = proxy_task.await;
        mux_a.shutdown().await;
        mux_b.shutdown().await;
        h_a.shutdown().await;
        h_b.shutdown().await;
        let _ = j_a.await;
        let _ = j_b.await;
        let _ = std::fs::remove_dir_all(&dir_a);
        let _ = std::fs::remove_dir_all(&dir_b);
    }

    #[tokio::test]
    async fn adversarial_fuzzed_segments_parity_and_syn_rst_churn_are_contained() {
        // 1. Proved C11 wire decoder rejects all malformed flag combinations, non-zero reserved
        //    bytes, zero stream_id, wrapped/overflowing seq >= 2^30, and oversize windows.
        let mut prng: u64 = 0x1234_5678_9abc_def0;
        let mut valid_count = 0usize;
        for _ in 0..5_000 {
            prng = prng.wrapping_mul(6364136223846793005).wrapping_add(1);
            let len = 36 + ((prng as usize) % 64);
            let mut raw = vec![0u8; len];
            raw[..4].copy_from_slice(&STREAM_MAGIC);
            for b in &mut raw[4..] {
                prng = prng.wrapping_mul(6364136223846793005).wrapping_add(1);
                *b = (prng >> 32) as u8;
            }
            if let Some(seg) = WireSegment::decode(&raw) {
                valid_count += 1;
                // Every accepted random packet must re-encode identically!
                assert_eq!(seg.try_encode().as_deref(), Some(raw.as_slice()));
            }
        }
        assert_eq!(
            valid_count, 0,
            "random garbage headers must never pass strict 7-flag grammar"
        );

        // Explicit boundary rejections:
        let bad_cases = [
            // SYN | DATA with payload
            (
                FLAG_SYN | FLAG_DATA,
                1u16,
                1u64,
                0u32,
                0u32,
                0u64,
                16u32,
                vec![1u8],
            ),
            // SYN | RST
            (FLAG_SYN | FLAG_RST, 1, 1, 0, 0, 0, 0, vec![]),
            // SYN_ACK with ack_next == 0 (must be 1!)
            (FLAG_SYN_ACK | FLAG_ACK, 1, 1, 0, 0, 0, 16, vec![]),
            // DATA with seq == MAX_STREAM_SEGS (must be < 2^30!)
            (
                FLAG_DATA | FLAG_ACK,
                0,
                1,
                MAX_STREAM_SEGS,
                1,
                0,
                16,
                vec![0xaa],
            ),
            // ACK with rwnd_segs == 65 (> MAX_WINDOW_SEGS)
            (FLAG_ACK, 0, 1, 1, 1, 0, MAX_WINDOW_SEGS + 1, vec![]),
            // stream_id == 0
            (FLAG_SYN, 1, 0, 0, 0, 0, 16, vec![]),
        ];
        for (flags, port, stream_id, seq, ack_next, sack_bits, rwnd_segs, payload) in bad_cases {
            let seg = WireSegment {
                flags,
                port,
                stream_id,
                seq,
                ack_next,
                sack_bits,
                rwnd_segs,
                payload,
            };
            assert!(
                seg.try_encode().is_none(),
                "illegal segment {seg:?} must be rejected by C11"
            );
        }

        // 2. Live SYN+RST flood + wrong-parity SYN injection against a real `MeshStreamMux`:
        //    - Wrong-parity SYN (`even` from Side A!) is rejected immediately.
        //    - Rapid burst of 120 SYN+RST pairs in <5 ms:
        //      * Per-peer `PeerSynBucket` (`MAX_SYN_BURST_PER_PEER = 32`) rejects SYNs #33..#120!
        //      * Pre-reset stream skipping in `listener.accept()` skips all 32 immediately-RSTed
        //        streams so the server application spawns ZERO tasks for the flood, and a genuine
        //        stream after the burst (`+60 ms` for 1 token refill) succeeds cleanly!
        let (dir_a, pk_a, dir_b, pk_b) = make_ordered_pair_dirs("dos");
        let mut cfg_b = MeshServiceConfig::new(&dir_b, "127.0.0.1:0".parse().unwrap());
        cfg_b.peers = vec![PeerConfig {
            public_key: pk_a,
            direct_addr: None,
            name: Some("attacker-a".into()),
        }];
        let (h_b, ev_b, j_b) = MeshService::start(cfg_b).await.unwrap();
        let addr_b = h_b.local_addr();
        let id_b = h_b.local_node_id();

        let mut cfg_a = MeshServiceConfig::new(&dir_a, "127.0.0.1:0".parse().unwrap());
        cfg_a.peers = vec![PeerConfig {
            public_key: pk_b,
            direct_addr: Some(addr_b),
            name: Some("victim-b".into()),
        }];
        let (h_a, ev_a, j_a) = MeshService::start(cfg_a).await.unwrap();

        let (mux_b, _pass_b) = MeshStreamMux::new(h_b.clone(), ev_b);
        let (mux_a, _pass_a) = MeshStreamMux::new(h_a.clone(), ev_a);
        let mut listener = mux_b.listen(PORT_NORMFS).await.unwrap();
        mux_a
            .wait_peer_connected(id_b, Duration::from_secs(3))
            .await
            .unwrap();

        // Inject wrong-parity SYN (Side A owns odd IDs, so even `stream_id = 2` from A is illegal!)
        // plus 120 rapid SYN+RST pairs (`stream_id = 1001, 1003, ...`).
        let mut evil_batch = Vec::new();
        evil_batch.push(
            WireSegment {
                flags: FLAG_SYN,
                port: PORT_NORMFS,
                stream_id: 2, // illegal even parity from Side A!
                seq: 0,
                ack_next: 0,
                sack_bits: 0,
                rwnd_segs: 64,
                payload: Vec::new(),
            }
            .try_encode()
            .unwrap(),
        );
        for k in 0..120u64 {
            let sid = 1001 + k * 2;
            evil_batch.push(
                WireSegment {
                    flags: FLAG_SYN,
                    port: PORT_NORMFS,
                    stream_id: sid,
                    seq: 0,
                    ack_next: 0,
                    sack_bits: 0,
                    rwnd_segs: 64,
                    payload: Vec::new(),
                }
                .try_encode()
                .unwrap(),
            );
            evil_batch.push(
                WireSegment {
                    flags: FLAG_RST,
                    port: 0,
                    stream_id: sid,
                    seq: 0,
                    ack_next: 0,
                    sack_bits: 0,
                    rwnd_segs: 0,
                    payload: Vec::new(),
                }
                .try_encode()
                .unwrap(),
            );
            if evil_batch.len() >= 24 {
                let chunk = std::mem::take(&mut evil_batch);
                let _ = h_a.try_send_batch(id_b, chunk);
                tokio::task::yield_now().await;
            }
        }
        if !evil_batch.is_empty() {
            let _ = h_a.try_send_batch(id_b, evil_batch);
        }

        tokio::time::sleep(Duration::from_millis(80)).await;

        // None of the 120 SYN+RST pairs should surface as a live stream from `accept()`,
        // while a legitimate `mux_a.connect` after 1 refill interval (`50 ms`) succeeds!
        let srv_task = tokio::spawn(async move {
            let (_pid, mut s) = listener.accept().await.unwrap();
            let mut msg = [0u8; 4];
            s.read_exact(&mut msg).await.unwrap();
            assert_eq!(&msg, b"ping");
            s.write_all(b"pong").await.unwrap();
            s.shutdown().await.unwrap();
        });

        let mut good = mux_a.connect(id_b, PORT_NORMFS).await.unwrap();
        good.write_all(b"ping").await.unwrap();
        let mut reply = [0u8; 4];
        good.read_exact(&mut reply).await.unwrap();
        assert_eq!(&reply, b"pong");
        srv_task.await.unwrap();

        mux_a.shutdown().await;
        mux_b.shutdown().await;
        h_a.shutdown().await;
        h_b.shutdown().await;
        let _ = j_a.await;
        let _ = j_b.await;
        let _ = std::fs::remove_dir_all(&dir_a);
        let _ = std::fs::remove_dir_all(&dir_b);
    }
}
