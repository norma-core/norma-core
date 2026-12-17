#![cfg(target_os = "linux")]

use std::collections::HashMap;
use std::fmt::Write as _;
use std::net::Ipv4Addr;
use std::path::PathBuf;

use anyhow::{Result, anyhow, bail};
use mesh_netlab::{Kind, Path, World, connect_pair};

#[ctor::ctor(unsafe)]
fn init() {
    mesh_netlab::init();
}

fn expected_pair(a: Kind, b: Kind) -> Option<(Path, Path)> {
    let is_easy_group = |k: Kind| {
        matches!(
            k,
            Kind::Public | Kind::Open | Kind::Easy | Kind::EasyAf | Kind::Cgnat | Kind::DoubleNat
        )
    };
    let is_hard = |k: Kind| matches!(k, Kind::Hard | Kind::CgnatHard);
    let is_hard_unasserted = |k: Kind| matches!(k, Kind::Public | Kind::Open | Kind::EasyAf);

    if a == Kind::UdpBlocked && b == Kind::UdpBlocked {
        return Some((Path::RelayTcp, Path::RelayTcp));
    }
    if a == Kind::UdpBlocked {
        return Some((Path::RelayTcp, Path::Relay));
    }
    if b == Kind::UdpBlocked {
        return Some((Path::Relay, Path::RelayTcp));
    }
    if is_easy_group(a) && is_easy_group(b) {
        return Some((Path::Direct, Path::Direct));
    }
    if (is_hard(a) && is_hard_unasserted(b)) || (is_hard(b) && is_hard_unasserted(a)) {
        return None;
    }
    if is_hard(a) || is_hard(b) {
        return Some((Path::Relay, Path::Relay));
    }
    None
}

async fn run_pair(a: Kind, b: Kind) -> Result<(Path, Path)> {
    let label = format!("grid_{}_{}", a.name(), b.name());
    let world = World::new(&label).await?;
    let site_a = world.add_site("site-a", a).await?;
    let site_b = world.add_site("site-b", b).await?;
    let dev_a = site_a.add_peer(&world, "peer-a").await?;
    let dev_b = site_b.add_peer(&world, "peer-b").await?;
    let ip_a = if site_a.router.nat_config().is_some() {
        dev_a.ip().ok_or_else(|| anyhow!("peer-a has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let ip_b = if site_b.router.nat_config().is_some() {
        dev_b.ip().ok_or_else(|| anyhow!("peer-b has no ip"))?
    } else {
        Ipv4Addr::UNSPECIFIED
    };
    let (node_a, node_b) = connect_pair(&world, &dev_a, &dev_b).await?;
    let (path_a, path_b) = tokio::try_join!(node_a.settle(ip_b), node_b.settle(ip_a))?;
    Ok((path_a, path_b))
}

fn grid_output_path() -> PathBuf {
    let base = match std::env::var_os("CARGO_TARGET_DIR") {
        Some(dir) if !dir.is_empty() => PathBuf::from(dir),
        _ => PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("..")
            .join("target"),
    };
    base.join("mesh-netlab").join("grid.md")
}

type PairOutcome = Result<(Path, Path), String>;
type GridResults = HashMap<(Kind, Kind), PairOutcome>;

fn render_markdown(results: &GridResults) -> String {
    let mut md = String::new();
    md.push_str("| a \\ b |");
    for col in Kind::ALL {
        let _ = write!(md, " {} |", col.name());
    }
    md.push('\n');
    md.push_str("|---|");
    for _ in Kind::ALL {
        md.push_str("---|");
    }
    md.push('\n');
    for (i, row) in Kind::ALL.iter().copied().enumerate() {
        let _ = write!(md, "| {} |", row.name());
        for (j, col) in Kind::ALL.iter().copied().enumerate() {
            let cell = if i <= j {
                match results.get(&(row, col)) {
                    Some(Ok((pa, pb))) => format!("{pa} / {pb}"),
                    Some(Err(_)) => "error".to_string(),
                    None => "-".to_string(),
                }
            } else {
                match results.get(&(col, row)) {
                    Some(Ok((pa, pb))) => format!("{pb} / {pa}"),
                    Some(Err(_)) => "error".to_string(),
                    None => "-".to_string(),
                }
            };
            let _ = write!(md, " {cell} |");
        }
        md.push('\n');
    }

    let mut errors = Vec::new();
    for (i, &a) in Kind::ALL.iter().enumerate() {
        for &b in &Kind::ALL[i..] {
            if let Some(Err(err)) = results.get(&(a, b)) {
                errors.push((a, b, err));
            }
        }
    }
    if !errors.is_empty() {
        md.push_str("\n## Errors\n\n");
        for (a, b, err) in errors {
            let first_line = err.lines().next().unwrap_or(err.as_str());
            let _ = writeln!(md, "- ({}, {}): {first_line}", a.name(), b.name());
        }
    }
    md
}

#[tokio::test(flavor = "current_thread")]
async fn nat_grid() -> Result<()> {
    if !mesh_netlab::enabled() {
        return Ok(());
    }
    let record_mode = std::env::var("MESH_NETLAB_GRID").as_deref() == Ok("record");
    let mut results: GridResults = HashMap::new();
    let mut mismatches = Vec::new();

    for (i, &a) in Kind::ALL.iter().enumerate() {
        for &b in &Kind::ALL[i..] {
            let outcome = match run_pair(a, b).await {
                Ok(paths) => {
                    eprintln!(
                        "grid ({}, {}) -> {} / {}",
                        a.name(),
                        b.name(),
                        paths.0,
                        paths.1
                    );
                    Ok(paths)
                }
                Err(err) => {
                    eprintln!("grid ({}, {}) -> error: {err}", a.name(), b.name());
                    Err(err.to_string())
                }
            };
            if !record_mode {
                match (&outcome, expected_pair(a, b)) {
                    (Err(err), _) => {
                        mismatches.push(format!("({}, {}): error: {err}", a.name(), b.name()));
                    }
                    (Ok((pa, pb)), Some((ea, eb))) if (*pa, *pb) != (ea, eb) => {
                        mismatches.push(format!(
                            "({}, {}): got {pa} / {pb}, expected {ea} / {eb}",
                            a.name(),
                            b.name()
                        ));
                    }
                    _ => {}
                }
            }
            results.insert((a, b), outcome);
        }
    }

    let md = render_markdown(&results);
    let out_path = grid_output_path();
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&out_path, &md)?;
    println!("\n{md}");
    println!("wrote {}", out_path.display());

    if !record_mode && !mismatches.is_empty() {
        bail!(
            "nat_grid mismatches ({}):\n{}",
            mismatches.len(),
            mismatches.join("\n")
        );
    }
    Ok(())
}
