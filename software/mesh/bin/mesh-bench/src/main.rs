use anyhow::Result;
use clap::Parser;
use mesh_bench::{BenchConfig, format_markdown_report, run_benchmarks};

/// Benchmark NormaCore `mesh` & `mesh-relay` against WireGuard and raw UDP.
#[derive(Debug, Parser)]
#[command(name = "mesh-bench", version, about)]
struct Cli {
    /// Run a fast smoke-sized iteration count instead of the full benchmark.
    #[arg(long)]
    quick: bool,
}

#[tokio::main]
async fn main() -> Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn")).init();
    let cli = Cli::parse();
    let cfg = if cli.quick {
        BenchConfig::quick()
    } else {
        BenchConfig::standard()
    };

    let report = run_benchmarks(cfg).await?;
    println!("{}", format_markdown_report(&report));
    Ok(())
}
