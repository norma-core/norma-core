//! Takes the solver out of a norma-core folder (NORMA_CORE) as it is, without the station round it.
use std::{env, fs, path::Path};
fn main() {
    let nc = env::var("NORMA_CORE").expect("NORMA_CORE: the norma-core folder");
    let (nc, out) = (Path::new(&nc), env::var("OUT_DIR").unwrap());
    let k = nc.join("software/station/shared/kinematics");
    let mut c = cc::Build::new();
    c.include(k.join("include")).std("c99").flag("-fno-fast-math").flag("-ffp-contract=off").warnings(false);
    for n in ["math", "solver", "box", "acceptance", "collision", "motion", "clear"] { c.file(k.join(format!("src/nc_{n}.c"))); }
    c.compile("station_ik");
    let p = nc.join("protobufs/station");
    prost_build::Config::new().bytes(["."]).compile_protos(&[p.join("kinematics.proto")], &[p]).unwrap();
    let src = nc.join("software/station/bin/station/src");
    let main = fs::read_to_string(src.join("kinematics.rs")).unwrap().replace("\r\n", "\n");
    let queue = fs::read_to_string(src.join("kinematics/queue.rs")).unwrap().replace("\r\n", "\n");
    // From the queue's file: everything between a decoded command and its result.
    let part = &queue[queue.find("fn answer(").unwrap()..queue.find("impl Results {").unwrap()];
    let part = part.replace("\nfn ", "\npub fn ").replacen("fn answer(", "pub fn answer(", 1);
    let root = nc.canonicalize().unwrap().display().to_string();
    let main = main[..main.find("#[cfg(test)]\nmod tests").unwrap()]
        .replace("mod queue;\npub use queue::start;", "#[path = \"queue_part.rs\"]\npub mod queue;")
        .replace("../../../../../hardware", &format!("{root}/hardware"))
        .replace("\"../../../clients", &format!("\"{root}/software/station/clients"));
    fs::write(format!("{out}/solver.rs"), main).unwrap();
    fs::write(format!("{out}/queue_part.rs"), format!("use super::*;\nuse crate::proto;\nuse crate::normfs_time;\nuse anyhow::{{Result, ensure}};\nuse bytes::Bytes;\n{part}")).unwrap();
    // Written by hand from nc_ik.h, nc_motion.h and nc_clear.h: bindgen needs libclang.
    fs::copy("src/station_ik.rs", format!("{out}/station_ik.rs")).unwrap();
    println!("cargo:rerun-if-changed=src/station_ik.rs");
    println!("cargo:rerun-if-env-changed=NORMA_CORE");
}
