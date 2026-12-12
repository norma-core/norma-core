use anyhow::Result;
use clap::{Parser, ValueEnum};
use mesh_test::{Scenario, run_scenario};

/// Standalone end-to-end verification and test binary for NormaCore mesh + mesh-relay.
#[derive(Debug, Parser)]
#[command(name = "mesh-test", version, about)]
struct Cli {
    /// Scenario to run (`all` runs the complete end-to-end suite).
    #[arg(short = 's', long, value_enum, default_value_t = ScenarioFilter::All)]
    scenario: ScenarioFilter,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum ScenarioFilter {
    All,
    DurableStore,
    MultiChunk8k,
    RelayUpgrade,
    ThreeNodeRestart,
    SecurityRegressions,
    Tier3TcpFallback,
    DecentralizedDiscovery,
    SubprocessE2e,
}

impl ScenarioFilter {
    fn scenarios(self) -> &'static [Scenario] {
        match self {
            Self::All => Scenario::ALL,
            Self::DurableStore => &[Scenario::DurableStore],
            Self::MultiChunk8k => &[Scenario::MultiChunk8k],
            Self::RelayUpgrade => &[Scenario::RelayUpgrade],
            Self::ThreeNodeRestart => &[Scenario::ThreeNodeRestart],
            Self::SecurityRegressions => &[Scenario::SecurityRegressions],
            Self::Tier3TcpFallback => &[Scenario::Tier3TcpFallback],
            Self::DecentralizedDiscovery => &[Scenario::DecentralizedDiscovery],
            Self::SubprocessE2e => &[Scenario::SubprocessE2e],
        }
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn")).init();
    let cli = Cli::parse();

    let selected = cli.scenario.scenarios();
    println!(
        "running {} mesh verification scenario(s)...",
        selected.len()
    );
    for &sc in selected {
        print!("  [RUN ] {:<22} ... ", sc.name());
        let elapsed = run_scenario(sc).await?;
        println!("PASS ({:.1} ms)", elapsed.as_secs_f64() * 1000.0);
    }
    println!("all {} scenario(s) passed.", selected.len());
    Ok(())
}
