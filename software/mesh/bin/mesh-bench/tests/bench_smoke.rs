use mesh_bench::{BenchConfig, run_benchmarks};

#[tokio::test]
async fn benchmark_harness_smoke() {
    let report = run_benchmarks(BenchConfig::quick()).await.unwrap();
    assert_eq!(report.handshakes.len(), 3);
    assert!(!report.data_plane.is_empty());
    assert_eq!(report.live_udp.len(), 6);
}
