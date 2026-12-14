use super::*;
use crate::Args;
use clap::Parser;
use station_iface::config::Config;

const LISTEN: &str = "127.0.0.1:0";

fn args(options: &[&str]) -> MeshArgs {
    Args::try_parse_from(std::iter::once("station").chain(options.iter().copied()))
        .unwrap()
        .mesh
}

#[test]
fn mesh_is_opt_in_and_independent_of_web_and_tcp() {
    assert!(args(&["--web", "--tcp"]).resolve(None).unwrap().is_none());
    let config = args(&["--mesh-listen", LISTEN])
        .resolve(None)
        .unwrap()
        .unwrap();
    assert_eq!(config.listen, LISTEN.parse().unwrap());
    assert_eq!(config.access, MeshAccess::All);
    assert!(config.relays.is_empty() && config.tcp_relays.is_empty());
    assert!(config.self_relay.is_none());
    assert!(
        args(&["--mesh-relay", "relay.example:443"])
            .resolve(None)
            .is_err()
    );
    assert!(Args::try_parse_from(["station", "--no-mesh", "--mesh-listen", LISTEN]).is_err());
}

#[test]
fn cli_overrides_the_peer_list_and_appends_relays() {
    let yaml = r#"
drivers: { system-info: false }
mesh:
  listen: "127.0.0.1:3000"
  relays: ["one.example:1234"]
  tcp-relays: ["two.example:443"]
  allow-peers: ["*"]
  self-relay: "127.0.0.1:0"
"#;
    let station: Config = serde_saphyr::from_str(yaml).unwrap();
    let file = station.mesh.as_ref();
    assert!(args(&["--no-mesh"]).resolve(file).unwrap().is_none());
    let original = args(&[]).resolve(file).unwrap().unwrap();
    assert_eq!(original.listen.port(), 3000);
    assert_eq!(original.access, MeshAccess::All);
    let config = args(&[
        "--mesh-listen",
        LISTEN,
        "--mesh-relay",
        "three.example:1234",
        "--mesh-tcp-relay",
        "four.example:443",
        "--mesh-allow-peer",
        &"12".repeat(48),
        "--mesh-allow-peer",
        &"34".repeat(48),
    ])
    .resolve(file)
    .unwrap()
    .unwrap();
    assert_eq!(config.listen.port(), 0);
    assert_eq!(config.relays, ["one.example:1234", "three.example:1234"]);
    assert_eq!(config.tcp_relays, ["two.example:443", "four.example:443"]);
    assert_eq!(config.self_relay, Some(LISTEN.parse().unwrap()));
    assert_eq!(
        config.access,
        MeshAccess::Only(vec![NodeId([0x12; 48]), NodeId([0x34; 48])])
    );
}

#[test]
fn base64url_peer_ids_can_start_with_a_hyphen() {
    let peer = NodeId([0xf8; 48]);
    let id = peer.to_b64url();
    assert!(id.starts_with('-'));
    let config = args(&["--mesh-listen", LISTEN, "--mesh-allow-peer", &id])
        .resolve(None)
        .unwrap()
        .unwrap();
    assert_eq!(config.access, MeshAccess::Only(vec![peer]));
}

#[test]
fn a_bad_allow_list_cannot_open_access() {
    let yaml = r#"listen: "127.0.0.1:0"
allow-peers: []"#;
    let file: FileConfig = serde_saphyr::from_str(yaml).unwrap();
    assert_eq!(
        args(&[]).resolve(Some(&file)).unwrap().unwrap().access,
        MeshAccess::Only(vec![])
    );
    assert!(
        serde_saphyr::from_str::<FileConfig>(&yaml.replace("allow-peers", "allow-peer")).is_err()
    );
    for id in ["bad".to_string(), "00".repeat(48)] {
        assert!(
            args(&["--mesh-allow-peer", &id])
                .resolve(Some(&file))
                .is_err()
        );
    }
    assert!(
        args(&[
            "--mesh-allow-peer",
            "*",
            "--mesh-allow-peer",
            &"11".repeat(48)
        ])
        .resolve(Some(&file))
        .is_err()
    );
}
