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
fn mesh_flag_uses_the_public_relay_and_accepts_a_port_or_address() {
    for (options, expected) in [
        (&["--mesh", "--tcp", "--web"][..], "0.0.0.0:0"),
        (&["--mesh", "47621"], "0.0.0.0:47621"),
        (&["--mesh", LISTEN], LISTEN),
        (&["--mesh=[::]:0"], "[::]:0"),
    ] {
        let config = args(options).resolve(None).unwrap().unwrap();
        assert_eq!(config.listen, expected.parse().unwrap());
        assert_eq!(config.relays, ["mesh.normacore.dev:443"]);
        assert_eq!(config.tcp_relays, ["mesh.normacore.dev:443"]);
        assert!(config.self_relay.is_none());
    }
    assert!(Args::try_parse_from(["station", "--mesh", "65536"]).is_err());
    assert!(Args::try_parse_from(["station", "--mesh", "--no-mesh"]).is_err());
    assert!(Args::try_parse_from(["station", "--mesh", "--mesh-listen", LISTEN]).is_err());
}

#[test]
fn bare_mesh_keeps_yaml_listener_and_access_rules() {
    let file: FileConfig =
        serde_saphyr::from_str("listen: '127.0.0.1:3000'\nallow-peers: []").unwrap();
    let direct = args(&[]).resolve(Some(&file)).unwrap().unwrap();
    assert!(direct.relays.is_empty() && direct.tcp_relays.is_empty());
    let config = args(&["--mesh"]).resolve(Some(&file)).unwrap().unwrap();
    assert_eq!(config.listen, direct.listen);
    assert_eq!(config.access, MeshAccess::Only(vec![]));
    assert_eq!(config.relays, [DEFAULT_RELAY]);
    assert_eq!(config.tcp_relays, [DEFAULT_RELAY]);
    let explicit = args(&["--mesh", LISTEN])
        .resolve(Some(&file))
        .unwrap()
        .unwrap();
    assert_eq!(explicit.listen, LISTEN.parse().unwrap());
}

#[test]
fn any_configured_relay_replaces_both_public_defaults() {
    let udp = args(&["--mesh", "--mesh-relay", "private.example:443"])
        .resolve(None)
        .unwrap()
        .unwrap();
    assert_eq!(udp.relays, ["private.example:443"]);
    assert!(udp.tcp_relays.is_empty());

    let file: FileConfig =
        serde_saphyr::from_str("listen: '127.0.0.1:0'\ntcp-relays: ['private.example:443']")
            .unwrap();
    let tcp = args(&["--mesh"]).resolve(Some(&file)).unwrap().unwrap();
    assert!(tcp.relays.is_empty());
    assert_eq!(tcp.tcp_relays, ["private.example:443"]);

    let local = args(&["--mesh", "--mesh-self-relay", LISTEN])
        .resolve(None)
        .unwrap()
        .unwrap();
    assert_eq!(local.self_relay, Some(LISTEN.parse().unwrap()));
    assert!(local.relays.is_empty() && local.tcp_relays.is_empty());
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
