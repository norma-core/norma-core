use std::mem::MaybeUninit;
use std::ptr;

use anyhow::{Result, bail, ensure};

/// WireGuard Type-4 transport packet overhead:
/// `[type=4 (1B), reserved=0 (3B), receiver_index (4B LE), counter (8B LE), ciphertext (N), poly1305_tag (16B)]`
pub const WG_HEADER_SIZE: usize = 16;
pub const WG_TAG_SIZE: usize = 16;
pub const WG_OVERHEAD: usize = WG_HEADER_SIZE + WG_TAG_SIZE;
pub const WG_HANDSHAKE_INIT_SIZE: usize = 148;
pub const WG_HANDSHAKE_RESP_SIZE: usize = 92;
pub const WG_HANDSHAKE_TOTAL_BYTES: usize = WG_HANDSHAKE_INIT_SIZE + WG_HANDSHAKE_RESP_SIZE;

struct WgAead {
    ctx: aws_lc_sys::EVP_AEAD_CTX,
}

// AWS-LC `aead.h` explicitly guarantees `EVP_aead_chacha20_poly1305` is safe across threads.
unsafe impl Send for WgAead {}

impl WgAead {
    fn new(key: &[u8; 32]) -> Result<Self> {
        let mut ctx = MaybeUninit::<aws_lc_sys::EVP_AEAD_CTX>::zeroed();
        let ok = unsafe {
            aws_lc_sys::EVP_AEAD_CTX_init(
                ctx.as_mut_ptr(),
                aws_lc_sys::EVP_aead_chacha20_poly1305(),
                key.as_ptr(),
                32,
                WG_TAG_SIZE,
                ptr::null_mut(),
            )
        };
        if ok != 1 {
            bail!("EVP_AEAD_CTX_init failed");
        }
        Ok(Self {
            ctx: unsafe { ctx.assume_init() },
        })
    }

    #[inline]
    fn seal(&self, nonce: &[u8; 12], aad: &[u8], pt: &[u8], out: &mut [u8]) -> Result<usize> {
        let mut out_len = 0usize;
        let in_ptr = if pt.is_empty() {
            [0u8; 1].as_ptr()
        } else {
            pt.as_ptr()
        };
        let ad_ptr = if aad.is_empty() {
            [0u8; 1].as_ptr()
        } else {
            aad.as_ptr()
        };
        let ok = unsafe {
            aws_lc_sys::EVP_AEAD_CTX_seal(
                &self.ctx,
                out.as_mut_ptr(),
                &mut out_len,
                out.len(),
                nonce.as_ptr(),
                12,
                in_ptr,
                pt.len(),
                ad_ptr,
                aad.len(),
            )
        };
        if ok != 1 {
            bail!("EVP_AEAD_CTX_seal failed");
        }
        Ok(out_len)
    }

    #[inline]
    fn open(
        &self,
        nonce: &[u8; 12],
        aad: &[u8],
        ct_and_tag: &[u8],
        out: &mut [u8],
    ) -> Result<usize> {
        let mut out_len = 0usize;
        let ad_ptr = if aad.is_empty() {
            [0u8; 1].as_ptr()
        } else {
            aad.as_ptr()
        };
        let ok = unsafe {
            aws_lc_sys::EVP_AEAD_CTX_open(
                &self.ctx,
                out.as_mut_ptr(),
                &mut out_len,
                out.len(),
                nonce.as_ptr(),
                12,
                ct_and_tag.as_ptr(),
                ct_and_tag.len(),
                ad_ptr,
                aad.len(),
            )
        };
        if ok != 1 {
            bail!("EVP_AEAD_CTX_open rejected");
        }
        Ok(out_len)
    }
}

impl Drop for WgAead {
    fn drop(&mut self) {
        unsafe {
            aws_lc_sys::EVP_AEAD_CTX_cleanup(&mut self.ctx);
        }
    }
}

/// Standard 64-packet sliding bitmap anti-replay window (RFC 6479 / WireGuard).
#[derive(Default)]
pub struct WgReplayWindow {
    highest: u64,
    bitmap: u64,
    initialized: bool,
}

impl WgReplayWindow {
    #[inline]
    pub fn check_and_accept(&mut self, seq: u64) -> bool {
        if !self.initialized {
            self.initialized = true;
            self.highest = seq;
            self.bitmap = 1;
            return true;
        }
        if seq > self.highest {
            let shift = seq - self.highest;
            if shift >= 64 {
                self.bitmap = 1;
            } else {
                self.bitmap = (self.bitmap << shift) | 1;
            }
            self.highest = seq;
            true
        } else {
            let diff = self.highest - seq;
            if diff >= 64 {
                return false;
            }
            let mask = 1u64 << diff;
            if (self.bitmap & mask) != 0 {
                return false;
            }
            self.bitmap |= mask;
            true
        }
    }
}

/// User-space WireGuard Type-4 transport session over the exact same `aws-lc-sys`
/// `ChaCha20-Poly1305` implementation used by `mesh`.
pub struct WgPeer {
    receiver_index: u32,
    tx_aead: WgAead,
    rx_aead: WgAead,
    tx_counter: u64,
    replay: WgReplayWindow,
}

impl WgPeer {
    pub fn pair(key_ab: &[u8; 32], key_ba: &[u8; 32]) -> Result<(Self, Self)> {
        let a = Self {
            receiver_index: 0x0102_0304,
            tx_aead: WgAead::new(key_ab)?,
            rx_aead: WgAead::new(key_ba)?,
            tx_counter: 0,
            replay: WgReplayWindow::default(),
        };
        let b = Self {
            receiver_index: 0x0102_0304,
            tx_aead: WgAead::new(key_ba)?,
            rx_aead: WgAead::new(key_ab)?,
            tx_counter: 0,
            replay: WgReplayWindow::default(),
        };
        Ok((a, b))
    }

    #[inline]
    pub fn encapsulate(&mut self, payload: &[u8], out: &mut [u8]) -> Result<usize> {
        let needed = WG_OVERHEAD + payload.len();
        ensure!(out.len() >= needed, "WG output buffer too small");
        let counter = self.tx_counter;
        self.tx_counter += 1;

        out[0] = 4;
        out[1] = 0;
        out[2] = 0;
        out[3] = 0;
        out[4..8].copy_from_slice(&self.receiver_index.to_le_bytes());
        out[8..16].copy_from_slice(&counter.to_le_bytes());

        let mut nonce = [0u8; 12];
        nonce[4..12].copy_from_slice(&counter.to_le_bytes());
        let written = self
            .tx_aead
            .seal(&nonce, &[], payload, &mut out[WG_HEADER_SIZE..needed])?;
        Ok(WG_HEADER_SIZE + written)
    }

    #[inline]
    pub fn decapsulate(&mut self, packet: &[u8], out: &mut [u8]) -> Result<usize> {
        ensure!(packet.len() >= WG_OVERHEAD, "WG packet too short");
        ensure!(
            packet[0] == 4 && packet[1] == 0 && packet[2] == 0 && packet[3] == 0,
            "invalid WG Type-4 header"
        );
        let idx = u32::from_le_bytes([packet[4], packet[5], packet[6], packet[7]]);
        ensure!(idx == self.receiver_index, "WG receiver_index mismatch");
        let counter = u64::from_le_bytes([
            packet[8], packet[9], packet[10], packet[11], packet[12], packet[13], packet[14],
            packet[15],
        ]);
        let mut nonce = [0u8; 12];
        nonce[4..12].copy_from_slice(&counter.to_le_bytes());
        let pt_len = self
            .rx_aead
            .open(&nonce, &[], &packet[WG_HEADER_SIZE..], out)?;
        ensure!(self.replay.check_and_accept(counter), "WG replay rejected");
        Ok(pt_len)
    }
}

pub struct WgStaticIdentity {
    pub priv_key: [u8; 32],
    pub pub_key: [u8; 32],
}

impl WgStaticIdentity {
    pub fn generate() -> Self {
        let mut pub_key = [0u8; 32];
        let mut priv_key = [0u8; 32];
        unsafe {
            aws_lc_sys::X25519_keypair(pub_key.as_mut_ptr(), priv_key.as_mut_ptr());
        }
        Self { priv_key, pub_key }
    }
}

#[inline]
fn x25519_dh(priv_key: &[u8; 32], peer_pub: &[u8; 32]) -> Result<[u8; 32]> {
    let mut shared = [0u8; 32];
    let ok =
        unsafe { aws_lc_sys::X25519(shared.as_mut_ptr(), priv_key.as_ptr(), peer_pub.as_ptr()) };
    if ok != 1 {
        bail!("X25519 failed");
    }
    Ok(shared)
}

#[inline]
fn kdf_mix(chain: &[u8; 32], input: &[u8]) -> ([u8; 32], [u8; 32]) {
    let mut buf = [0u8; 64];
    buf[..32].copy_from_slice(chain);
    let n = input.len().min(32);
    buf[32..32 + n].copy_from_slice(&input[..n]);
    let mut next_chain = [0u8; 32];
    let mut out_key = [0u8; 32];
    unsafe {
        aws_lc_sys::SHA256(buf.as_ptr(), 32 + n, next_chain.as_mut_ptr());
        buf[..32].copy_from_slice(&next_chain);
        buf[32] = 1;
        aws_lc_sys::SHA256(buf.as_ptr(), 33, out_key.as_mut_ptr());
    }
    (next_chain, out_key)
}

/// Executes the full cryptographic workload of a 1-RTT WireGuard `Noise_IKpsk2`
/// handshake on `aws-lc-sys` (2 ephemeral `X25519` keygens, 4 initiator and 4 responder
/// `X25519` DH operations (`es`, `ss`, `ee`, `se`), chaining KDF mixes, and 3 AEAD seals
/// plus 3 AEAD opens over static public key, timestamp, and empty responder payload),
/// returning derived `(key_ab, key_ba)`.
pub fn run_wireguard_noise_ik_handshake(
    init_static: &WgStaticIdentity,
    resp_static: &WgStaticIdentity,
) -> Result<([u8; 32], [u8; 32])> {
    let zero_nonce = [0u8; 12];
    let init_chain = [0x61u8; 32];

    // Initiator builds Type-1 Handshake Initiation (148 B):
    // 1. Ephemeral X25519 keygen
    let mut e_i_pub = [0u8; 32];
    let mut e_i_priv = [0u8; 32];
    unsafe {
        aws_lc_sys::X25519_keypair(e_i_pub.as_mut_ptr(), e_i_priv.as_mut_ptr());
    }
    // 2. DH(e_i, S_r) -> seal initiator static pubkey (32 + 16 = 48 B)
    let dh_es_i = x25519_dh(&e_i_priv, &resp_static.pub_key)?;
    let (ck1_i, k1_i) = kdf_mix(&init_chain, &dh_es_i);
    let mut enc_static = [0u8; 48];
    let _ =
        WgAead::new(&k1_i)?.seal(&zero_nonce, &e_i_pub, &init_static.pub_key, &mut enc_static)?;

    // 3. DH(S_i, S_r) -> seal TAI64N timestamp (12 + 16 = 28 B)
    let dh_ss_i = x25519_dh(&init_static.priv_key, &resp_static.pub_key)?;
    let (ck2_i, k2_i) = kdf_mix(&ck1_i, &dh_ss_i);
    let tai64n = [0x40u8; 12];
    let mut enc_ts = [0u8; 28];
    let _ = WgAead::new(&k2_i)?.seal(&zero_nonce, &enc_static, &tai64n, &mut enc_ts)?;

    // Responder processes Type-1 Initiation & builds Type-2 Response (92 B):
    let dh_es_r = x25519_dh(&resp_static.priv_key, &e_i_pub)?;
    let (ck1_r, k1_r) = kdf_mix(&init_chain, &dh_es_r);
    let mut dec_static = [0u8; 32];
    let _ = WgAead::new(&k1_r)?.open(&zero_nonce, &e_i_pub, &enc_static, &mut dec_static)?;
    ensure!(dec_static == init_static.pub_key);

    let dh_ss_r = x25519_dh(&resp_static.priv_key, &dec_static)?;
    let (ck2_r, k2_r) = kdf_mix(&ck1_r, &dh_ss_r);
    let mut dec_ts = [0u8; 12];
    let _ = WgAead::new(&k2_r)?.open(&zero_nonce, &enc_static, &enc_ts, &mut dec_ts)?;
    ensure!(dec_ts == tai64n);

    // Responder ephemeral keygen + DH(e_r, e_i) + DH(e_r, S_i) + seal empty (16 B tag)
    let mut e_r_pub = [0u8; 32];
    let mut e_r_priv = [0u8; 32];
    unsafe {
        aws_lc_sys::X25519_keypair(e_r_pub.as_mut_ptr(), e_r_priv.as_mut_ptr());
    }
    let dh_ee_r = x25519_dh(&e_r_priv, &e_i_pub)?;
    let (ck3_r, _) = kdf_mix(&ck2_r, &dh_ee_r);
    let dh_se_r = x25519_dh(&e_r_priv, &dec_static)?;
    let (ck4_r, k3_r) = kdf_mix(&ck3_r, &dh_se_r);
    let mut enc_empty = [0u8; 16];
    let _ = WgAead::new(&k3_r)?.seal(&zero_nonce, &e_r_pub, &[], &mut enc_empty)?;

    // Initiator processes Type-2 Response:
    let dh_ee_i = x25519_dh(&e_i_priv, &e_r_pub)?;
    let (ck3_i, _) = kdf_mix(&ck2_i, &dh_ee_i);
    let dh_se_i = x25519_dh(&init_static.priv_key, &e_r_pub)?;
    let (ck4_i, k3_i) = kdf_mix(&ck3_i, &dh_se_i);
    let mut dec_empty = [0u8; 0];
    let _ = WgAead::new(&k3_i)?.open(&zero_nonce, &e_r_pub, &enc_empty, &mut dec_empty)?;

    ensure!(ck4_i == ck4_r);
    let (key_ab, key_ba) = kdf_mix(&ck4_i, b"transport");
    Ok((key_ab, key_ba))
}
