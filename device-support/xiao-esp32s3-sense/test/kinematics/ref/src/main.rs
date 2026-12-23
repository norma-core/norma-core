//! Reads commands (length as u32, then the bytes of kinematics.Command) and writes the station's answers in the same way. First comes the lamp's model.
#![allow(dead_code, unused_imports)]
use prost::Message;
use std::io::{Read, Write};
pub mod proto { include!(concat!(env!("OUT_DIR"), "/kinematics.rs")); }
mod normfs_time { pub fn monotonic_stamp_ns() -> u64 { 11 } pub fn local_stamp_ns() -> u64 { 22 } pub fn app_start_id() -> u64 { 33 } }
#[path = "wrap.rs"]
mod kinematics;
use kinematics::{Catalogue, queue};
fn out(b: Vec<u8>) { let mut o = std::io::stdout(); o.write_all(&(b.len() as u32).to_le_bytes()).unwrap(); o.write_all(&b).unwrap(); }
fn main() {
    let c = Catalogue::load().unwrap();
    out(queue::model_record(c.get("nc-lamp").unwrap()).encode_to_vec());
    let mut all = Vec::new();
    std::io::stdin().read_to_end(&mut all).unwrap();
    let mut at = &all[..];
    while !at.is_empty() {
        let n = u32::from_le_bytes(at[..4].try_into().unwrap()) as usize;
        let id = bytes::Bytes::from_static(b"\x01\x02");
        out(match proto::Command::decode(&at[4..4 + n]) {
            Ok(command) => queue::answer(&c, id, command),
            Err(e) => queue::unsolved(id, "", proto::Status::SRejected, format!("invalid kinematics command: {e}")),
        }.encode_to_vec());
        at = &at[4 + n..];
    }
}
