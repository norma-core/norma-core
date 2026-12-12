use std::env;

const C_SOURCES: &[&str] = &[
    "src/bytes.c",
    "src/tuple.c",
    "src/wire.c",
    "src/flight.c",
    "src/keys.c",
    "src/handshake.c",
    "src/state.c",
    "src/session.c",
    "src/admission.c",
    "src/link.c",
    "src/hub.c",
    "src/relay.c",
    "src/enroll.c",
    "src/stream.c",
    "src/backend_awslc.c",
    "rust/ffi_check.c",
];

const HEADERS: &[&str] = &[
    "include/mesh/mesh.h",
    "include/mesh/crypto.h",
    "src/internal.h",
];

fn main() {
    for h in HEADERS {
        println!("cargo:rerun-if-changed={h}");
    }
    for src in C_SOURCES {
        println!("cargo:rerun-if-changed={src}");
    }
    println!("cargo:rerun-if-env-changed=DEP_AWS_LC_0_47_0_INCLUDE");

    let mut build = cc::Build::new();
    build.std("c11").include("include").warnings(true);

    let awslc_inc = env::var_os("DEP_AWS_LC_0_47_0_INCLUDE").unwrap_or_else(|| {
        panic!("DEP_AWS_LC_0_47_0_INCLUDE not set by aws-lc-sys 0.47.0 build script")
    });
    for dir in env::split_paths(&awslc_inc) {
        if !dir.as_os_str().is_empty() {
            build.include(dir);
        }
    }

    for src in C_SOURCES {
        build.file(src);
    }

    build.compile("mesh_c");
}
