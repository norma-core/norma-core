use mesh_test::{Scenario, run_scenario};

#[tokio::test]
async fn durable_store_scenario() {
    run_scenario(Scenario::DurableStore).await.unwrap();
}

#[tokio::test]
async fn multi_chunk_8k_scenario() {
    run_scenario(Scenario::MultiChunk8k).await.unwrap();
}

#[tokio::test]
async fn relay_upgrade_scenario() {
    run_scenario(Scenario::RelayUpgrade).await.unwrap();
}

#[tokio::test]
async fn three_node_restart_scenario() {
    run_scenario(Scenario::ThreeNodeRestart).await.unwrap();
}

#[tokio::test]
async fn security_regressions_scenario() {
    run_scenario(Scenario::SecurityRegressions).await.unwrap();
}

#[tokio::test]
async fn tier3_tcp_fallback_scenario() {
    run_scenario(Scenario::Tier3TcpFallback).await.unwrap();
}

#[tokio::test]
async fn decentralized_discovery_scenario() {
    run_scenario(Scenario::DecentralizedDiscovery)
        .await
        .unwrap();
}
