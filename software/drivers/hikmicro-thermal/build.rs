use std::{env, io::Result, path::PathBuf};

fn main() -> Result<()> {
    let out_dir = PathBuf::from("src/proto");

    prost_build::Config::new()
        .out_dir(&out_dir)
        .bytes(["."])
        .compile_protos(
            &["../../../protobufs/drivers/hikmicro/hikmicro.proto"],
            &["../../../protobufs/drivers"],
        )?;

    println!("cargo:rerun-if-changed=../../../protobufs/drivers/hikmicro/hikmicro.proto");

    let target = env::var("TARGET").unwrap_or_default();
    if target.contains("windows") {
        cc::Build::new()
            .file("src/windows/hik_shim.c")
            .warnings(true)
            .compile("nc_hik");
        println!("cargo:rerun-if-changed=src/windows/hik_shim.c");
        for lib in ["mf", "mfplat", "mfreadwrite", "mfuuid", "ole32", "cfgmgr32"] {
            println!("cargo:rustc-link-lib={lib}");
        }
    } else if !target.contains("linux") {
        println!("cargo:warning=hikmicro-thermal only captures on Linux and Windows");
    }

    Ok(())
}
