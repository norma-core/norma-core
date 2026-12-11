use std::fmt;
use std::net::{Ipv6Addr, SocketAddr};

use crate::{MeshError, NodeId, canonicalize_socket_addr, random_bytes, sys};

/// Default public open Tier-2 UDP relays used when no explicit relay list is supplied.
pub const DEFAULT_RELAY_HOSTS: &[&str] = &[
    "relay1.mesh.normacore.dev:47610",
    "relay2.mesh.normacore.dev:47610",
];

/// Default public open Tier-3 TCP relays (`--tcp-listen`) for UDP-blocked networks.
pub const DEFAULT_TCP_RELAY_HOSTS: &[&str] = &[
    "relay1.mesh.normacore.dev:443",
    "relay2.mesh.normacore.dev:443",
];

const B64URL_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn encode_b64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity((bytes.len() * 4).div_ceil(3));
    let mut i = 0;
    while i + 3 <= bytes.len() {
        let n =
            (u32::from(bytes[i]) << 16) | (u32::from(bytes[i + 1]) << 8) | u32::from(bytes[i + 2]);
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[(n & 63) as usize] as char);
        i += 3;
    }
    let rem = bytes.len() - i;
    if rem == 1 {
        let n = u32::from(bytes[i]) << 16;
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
    } else if rem == 2 {
        let n = (u32::from(bytes[i]) << 16) | (u32::from(bytes[i + 1]) << 8);
        out.push(B64URL_ALPHABET[((n >> 18) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 12) & 63) as usize] as char);
        out.push(B64URL_ALPHABET[((n >> 6) & 63) as usize] as char);
    }
    out
}

fn b64url_val(b: u8) -> Result<u32, MeshError> {
    match b {
        b'A'..=b'Z' => Ok(u32::from(b - b'A')),
        b'a'..=b'z' => Ok(u32::from(b - b'a' + 26)),
        b'0'..=b'9' => Ok(u32::from(b - b'0' + 52)),
        b'-' => Ok(62),
        b'_' => Ok(63),
        _ => Err(MeshError::InvalidArgument("invalid base64url character")),
    }
}

pub fn decode_b64url(s: &str, out: &mut [u8]) -> Result<usize, MeshError> {
    let raw = s.trim().trim_end_matches('=').as_bytes();
    if raw.len() % 4 == 1 {
        return Err(MeshError::InvalidArgument("invalid base64url length"));
    }
    let full_quads = raw.len() / 4;
    let rem = raw.len() % 4;
    let expected_len = full_quads * 3
        + if rem == 2 {
            1
        } else if rem == 3 {
            2
        } else {
            0
        };
    if out.len() < expected_len {
        return Err(MeshError::InvalidArgument(
            "base64url output buffer too small",
        ));
    }

    let mut in_idx = 0usize;
    let mut out_idx = 0usize;
    for _ in 0..full_quads {
        let v = (b64url_val(raw[in_idx])? << 18)
            | (b64url_val(raw[in_idx + 1])? << 12)
            | (b64url_val(raw[in_idx + 2])? << 6)
            | b64url_val(raw[in_idx + 3])?;
        out[out_idx] = ((v >> 16) & 0xff) as u8;
        out[out_idx + 1] = ((v >> 8) & 0xff) as u8;
        out[out_idx + 2] = (v & 0xff) as u8;
        in_idx += 4;
        out_idx += 3;
    }
    if rem == 2 {
        let a = b64url_val(raw[in_idx])?;
        let b = b64url_val(raw[in_idx + 1])?;
        if (b & 0x0f) != 0 {
            return Err(MeshError::InvalidArgument(
                "non-canonical base64url trailing bits",
            ));
        }
        let v = (a << 18) | (b << 12);
        out[out_idx] = ((v >> 16) & 0xff) as u8;
        out_idx += 1;
    } else if rem == 3 {
        let a = b64url_val(raw[in_idx])?;
        let b = b64url_val(raw[in_idx + 1])?;
        let c = b64url_val(raw[in_idx + 2])?;
        if (c & 0x03) != 0 {
            return Err(MeshError::InvalidArgument(
                "non-canonical base64url trailing bits",
            ));
        }
        let v = (a << 18) | (b << 12) | (c << 6);
        out[out_idx] = ((v >> 16) & 0xff) as u8;
        out[out_idx + 1] = ((v >> 8) & 0xff) as u8;
        out_idx += 2;
    }
    Ok(out_idx)
}

/// 32-byte single-use or TTL-scoped pairing token for `mesh://...?invite=<token>`.
/// Hand-written `Drop` wipes the secret bytes; `Debug` is intentionally omitted.
pub struct InviteSecret([u8; sys::MESH_INVITE_SECRET_SIZE]);

impl Clone for InviteSecret {
    fn clone(&self) -> Self {
        Self(self.0)
    }
}

impl Drop for InviteSecret {
    fn drop(&mut self) {
        unsafe {
            sys::mesh_crypto_wipe(self.0.as_mut_ptr(), sys::MESH_INVITE_SECRET_SIZE as u32);
        }
    }
}

impl InviteSecret {
    pub fn generate() -> Result<Self, MeshError> {
        let mut s = Self([0u8; sys::MESH_INVITE_SECRET_SIZE]);
        random_bytes(&mut s.0)?;
        if s.0.iter().all(|&b| b == 0) {
            s.0[0] = 1;
        }
        Ok(s)
    }

    pub fn from_bytes(bytes: [u8; sys::MESH_INVITE_SECRET_SIZE]) -> Self {
        Self(bytes)
    }

    pub fn from_b64url(s: &str) -> Result<Self, MeshError> {
        let mut out = Self([0u8; sys::MESH_INVITE_SECRET_SIZE]);
        let n = decode_b64url(s, &mut out.0)?;
        if n != sys::MESH_INVITE_SECRET_SIZE {
            return Err(MeshError::InvalidArgument(
                "invite token must decode to 32 bytes",
            ));
        }
        Ok(out)
    }

    pub fn to_b64url(&self) -> String {
        encode_b64url(&self.0)
    }

    pub fn as_bytes(&self) -> &[u8; sys::MESH_INVITE_SECRET_SIZE] {
        &self.0
    }
}

impl NodeId {
    /// Compact 64-character URL-safe base64 representation (no padding).
    pub fn to_b64url(&self) -> String {
        encode_b64url(&self.0)
    }

    /// Parses either a 64-char base64url `NodeId` or a 96-char hex `NodeId`.
    pub fn from_b64url_or_hex(s: &str) -> Result<Self, MeshError> {
        let trimmed = s.trim();
        if trimmed.len() == sys::MESH_ID_SIZE * 2 && trimmed.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Self::from_hex(trimmed);
        }
        let mut buf = [0u8; sys::MESH_ID_SIZE];
        let n = decode_b64url(trimmed, &mut buf)?;
        if n != sys::MESH_ID_SIZE {
            return Err(MeshError::InvalidArgument(
                "NodeId must be 64 base64url chars or 96 hex chars",
            ));
        }
        if buf == [0u8; sys::MESH_ID_SIZE] {
            return Err(MeshError::InvalidArgument("NodeId must not be all-zero"));
        }
        Ok(Self(buf))
    }

    /// Short 6-character prefix for qualified display (`name#prefix`).
    pub fn short_prefix(&self) -> String {
        let b64 = self.to_b64url();
        b64[..6].to_string()
    }

    /// Deterministic `/128` ULA IPv6 overlay address (`fd00::/8 + SHA-384("mesh/overlay/v1|" || id)[..14]`),
    /// requiring zero allocator or central coordination.
    pub fn overlay_ipv6(&self) -> Ipv6Addr {
        const PREFIX: &[u8] = b"mesh/overlay/v1|";
        let mut input = [0u8; 16 + sys::MESH_ID_SIZE];
        input[..16].copy_from_slice(PREFIX);
        input[16..].copy_from_slice(&self.0);
        let mut digest = [0u8; 48];
        unsafe {
            sys::mesh_crypto_sha384(digest.as_mut_ptr(), input.as_ptr(), input.len() as u32);
        }
        let mut octets = [0u8; 16];
        octets[0] = 0xfd;
        octets[1] = 0x00;
        octets[2..16].copy_from_slice(&digest[..14]);
        Ipv6Addr::from(octets)
    }
}

/// Shareable decentralized Station / peer address (`mesh://<id>[?relay=...&tcp=...&direct=...&invite=...][#<name>]`).
///
/// When `relays` and `tcp_relays` are empty, callers discover the target via their
/// default / configured open relays; optional relay and direct hints allow
/// out-of-list private relay and offline LAN bootstrap.
#[derive(Clone)]
pub struct MeshAddress {
    pub node_id: NodeId,
    pub relays: Vec<SocketAddr>,
    pub tcp_relays: Vec<SocketAddr>,
    pub direct_addrs: Vec<SocketAddr>,
    pub invite: Option<InviteSecret>,
    pub name: Option<String>,
}

impl MeshAddress {
    pub fn new(node_id: NodeId) -> Self {
        Self {
            node_id,
            relays: Vec::new(),
            tcp_relays: Vec::new(),
            direct_addrs: Vec::new(),
            invite: None,
            name: None,
        }
    }

    pub fn with_relays(mut self, relays: impl IntoIterator<Item = SocketAddr>) -> Self {
        for addr in relays {
            push_unique_addr(&mut self.relays, canonicalize_socket_addr(addr));
        }
        self
    }

    pub fn with_tcp_relays(mut self, relays: impl IntoIterator<Item = SocketAddr>) -> Self {
        for addr in relays {
            push_unique_addr(&mut self.tcp_relays, canonicalize_socket_addr(addr));
        }
        self
    }

    pub fn with_direct_addrs(mut self, addrs: impl IntoIterator<Item = SocketAddr>) -> Self {
        for addr in addrs {
            push_unique_addr(&mut self.direct_addrs, canonicalize_socket_addr(addr));
        }
        self
    }

    pub fn with_invite(mut self, invite: InviteSecret) -> Self {
        self.invite = Some(invite);
        self
    }

    pub fn with_name(mut self, name: impl Into<String>) -> Self {
        let clean: String = name
            .into()
            .trim()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            .take(64)
            .collect();
        if !clean.is_empty() {
            self.name = Some(clean);
        }
        self
    }

    /// Formats a public shareable version of this address (stripping any secret `invite` token).
    pub fn without_invite(&self) -> Self {
        Self {
            node_id: self.node_id,
            relays: self.relays.clone(),
            tcp_relays: self.tcp_relays.clone(),
            direct_addrs: self.direct_addrs.clone(),
            invite: None,
            name: self.name.clone(),
        }
    }

    /// Qualified human display label (`dogzilla#Ab3x9Q` or `Ab3x9Q...`).
    pub fn qualified_name(&self) -> String {
        match &self.name {
            Some(n) => format!("{n}#{}", self.node_id.short_prefix()),
            None => self.node_id.short_prefix(),
        }
    }

    /// Renders `mesh://<64-char-id>[@relay][?relay=...&tcp=...&direct=...&invite=...][#name]`.
    pub fn to_uri(&self) -> String {
        let mut out = format!("mesh://{}", self.node_id.to_b64url());
        let mut params: Vec<String> = Vec::new();

        if self.relays.len() == 1 {
            out.push('@');
            out.push_str(&self.relays[0].to_string());
        } else {
            for r in &self.relays {
                params.push(format!("relay={r}"));
            }
        }
        for tr in &self.tcp_relays {
            params.push(format!("tcp={tr}"));
        }
        for d in &self.direct_addrs {
            params.push(format!("direct={d}"));
        }
        if let Some(inv) = &self.invite {
            params.push(format!("invite={}", inv.to_b64url()));
        }
        if !params.is_empty() {
            out.push('?');
            out.push_str(&params.join("&"));
        }
        if let Some(name) = &self.name {
            out.push('#');
            out.push_str(name);
        }
        out
    }

    /// Parses a `mesh://...` URI or bare `<node_id>[#name]`.
    pub fn parse(input: &str) -> Result<Self, MeshError> {
        let raw = input.trim();
        let body = raw.strip_prefix("mesh://").unwrap_or(raw);

        let (before_frag, frag_opt) = match body.split_once('#') {
            Some((b, f)) => (b, Some(f)),
            None => (body, None),
        };
        let (authority, query_opt) = match before_frag.split_once('?') {
            Some((a, q)) => (a, Some(q)),
            None => (before_frag, None),
        };
        let authority = authority.trim_end_matches('/');
        let (id_part, at_relay_opt) = match authority.split_once('@') {
            Some((id_s, r_s)) => (id_s, Some(r_s)),
            None => (authority, None),
        };

        let node_id = NodeId::from_b64url_or_hex(id_part)?;
        let mut addr = Self::new(node_id);

        if let Some(r_str) = at_relay_opt {
            let sock: SocketAddr = r_str.parse().map_err(|_| {
                MeshError::InvalidArgument("invalid @relay SocketAddr in mesh:// URI")
            })?;
            push_unique_addr(&mut addr.relays, canonicalize_socket_addr(sock));
        }

        if let Some(query) = query_opt
            && !query.is_empty()
        {
            for pair in query.split('&') {
                if pair.is_empty() {
                    continue;
                }
                let (k, v) = pair.split_once('=').ok_or(MeshError::InvalidArgument(
                    "malformed query parameter in mesh:// URI",
                ))?;
                match k {
                    "relay" => {
                        let sock: SocketAddr = v.parse().map_err(|_| {
                            MeshError::InvalidArgument("invalid relay= SocketAddr in mesh:// URI")
                        })?;
                        push_unique_addr(&mut addr.relays, canonicalize_socket_addr(sock));
                    }
                    "tcp" => {
                        let sock: SocketAddr = v.parse().map_err(|_| {
                            MeshError::InvalidArgument("invalid tcp= SocketAddr in mesh:// URI")
                        })?;
                        push_unique_addr(&mut addr.tcp_relays, canonicalize_socket_addr(sock));
                    }
                    "direct" | "lan" => {
                        let sock: SocketAddr = v.parse().map_err(|_| {
                            MeshError::InvalidArgument("invalid direct= SocketAddr in mesh:// URI")
                        })?;
                        push_unique_addr(&mut addr.direct_addrs, canonicalize_socket_addr(sock));
                    }
                    "invite" | "token" => {
                        addr.invite = Some(InviteSecret::from_b64url(v)?);
                    }
                    _ => {}
                }
            }
        }

        if let Some(frag) = frag_opt {
            addr = addr.with_name(frag);
        }
        Ok(addr)
    }
}

impl fmt::Display for MeshAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_uri())
    }
}

fn push_unique_addr(list: &mut Vec<SocketAddr>, addr: SocketAddr) {
    if !list.contains(&addr) {
        list.push(addr);
    }
}
