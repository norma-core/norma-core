use std::io::Result;
use std::path::{Path, PathBuf};
use std::process::Command;

fn build_kinematics() -> Result<()> {
    let core = Path::new("../../shared/kinematics");
    let header = core.join("include/nc_clear.h");
    let mut compiler = cc::Build::new();
    compiler
        .include(core.join("include"))
        .std("c99")
        .flag_if_supported("-fno-fast-math")
        .flag_if_supported("-ffp-contract=off");
    for name in [
        "nc_math.c",
        "nc_solver.c",
        "nc_box.c",
        "nc_acceptance.c",
        "nc_collision.c",
        "nc_motion.c",
        "nc_clear.c",
    ] {
        let path = core.join("src").join(name);
        println!("cargo:rerun-if-changed={}", path.display());
        compiler.file(path);
    }
    for path in [
        &header,
        &core.join("include/nc_ik.h"),
        &core.join("include/nc_motion.h"),
        &core.join("include/nc_batch.h"),
        &core.join("src/nc_internal.h"),
        &core.join("src/nc_libm.h"),
        &core.join("src/nc_trig.h"),
    ] {
        println!("cargo:rerun-if-changed={}", path.display());
    }
    compiler.compile("station_ik");
    // MSVC has the math functions in its C runtime and no library of that name.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        println!("cargo:rustc-link-lib=m");
    }

    bindgen::Builder::default()
        .header(header.to_string_lossy())
        .allowlist_type(
            "nc_(model|pose|joint|joint_kind|ik_status|ik_options|ik_workspace|ik_result|shape|shape_kind|scene|collision_pair|collision_status|clear_status|clear_workspace|clear_result)",
        )
        .allowlist_function("nc_(model_valid|pose_valid|ik_options_default|ik_solve|ik_solve_clear|scene_check|fk)")
        .allowlist_var("NC_(IK_MAX_DOF|CLEAR_MAX_SEEDS)")
        .prepend_enum_name(false)
        .derive_default(true)
        .generate()
        .map_err(std::io::Error::other)?
        .write_to_file(PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("station_ik.rs"))
}

fn main() -> Result<()> {
    build_kinematics()?;
    let out_dir = PathBuf::from("src/proto");

    prost_build::Config::new().bytes(["."]).compile_protos(
        &[
            "../../../../protobufs/cloud/station.proto",
            "../../../../protobufs/cloud/viewer.proto",
            "../../../../protobufs/cloud/onboarding.proto",
        ],
        &["../../../../protobufs/cloud"],
    )?;
    println!("cargo:rerun-if-changed=../../../../protobufs/cloud/station.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/cloud/viewer.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/cloud/onboarding.proto");

    // Build station protobufs
    prost_build::Config::new()
        .out_dir(&out_dir)
        .bytes(["."])
        .compile_protos(
            &[
                "../../../../protobufs/station/opts.proto",
                "../../../../protobufs/station/drivers.proto",
                "../../../../protobufs/station/commands.proto",
                "../../../../protobufs/station/startups.proto",
                "../../../../protobufs/station/inference_tags.proto",
                "../../../../protobufs/station/kinematics.proto",
            ],
            &["../../../../protobufs/station/"],
        )?;

    // Rerun if station protobufs change
    println!("cargo:rerun-if-changed=../../../../protobufs/station/opts.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/station/drivers.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/station/commands.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/station/startups.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/station/inference_tags.proto");
    println!("cargo:rerun-if-changed=../../../../protobufs/station/kinematics.proto");

    // Rerun if client files change
    let client_index = Path::new("../../clients/station-viewer/dist/index.html");
    if client_index.exists() {
        println!("cargo:rerun-if-changed=../../clients/station-viewer/dist/index.html");
    }

    // Get git commit hash
    let git_hash = Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .output()
        .ok()
        .and_then(|output| {
            if output.status.success() {
                String::from_utf8(output.stdout).ok()
            } else {
                None
            }
        })
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| "unknown".to_string());

    println!("cargo:rustc-env=GIT_HASH={}", git_hash);

    // Rerun when HEAD or a branch moves so the hash stays current. Paths come
    // from git, which knows worktrees; a missing one would rerun every build.
    for name in ["HEAD", "refs/heads", "packed-refs"] {
        let path = Command::new("git")
            .args(["rev-parse", "--git-path", name])
            .output()
            .ok()
            .filter(|output| output.status.success())
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .map(|s| s.trim().to_string());
        if let Some(path) = path.filter(|p| Path::new(p).exists()) {
            println!("cargo:rerun-if-changed={}", path);
        }
    }

    if std::env::var("CARGO_CFG_TARGET_VENDOR").as_deref() == Ok("apple") {
        let plist = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("Info.plist");
        println!(
            "cargo:rustc-link-arg-bins=-Wl,-sectcreate,__TEXT,__info_plist,{}",
            plist.display()
        );
        println!("cargo:rerun-if-changed={}", plist.display());
    }

    Ok(())
}
