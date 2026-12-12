use jiff::fmt::serde::unsigned_duration::friendly::compact::required as duration_serde;
use serde::{Deserialize, Deserializer, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Config {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cloud: Option<CloudConfig>,

    pub drivers: Drivers,

    #[serde(
        default,
        deserialize_with = "deserialize_inference_configs",
        skip_serializing_if = "Option::is_none"
    )]
    pub inference: Option<Vec<Inference>>,

    #[serde(rename = "cloud-offload", skip_serializing_if = "Option::is_none")]
    pub cloud_offload: Option<CloudOffloadConfig>,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mesh: Option<MeshConfig>,
}

fn deserialize_inference_configs<'de, D>(
    deserializer: D,
) -> Result<Option<Vec<Inference>>, D::Error>
where
    D: Deserializer<'de>,
{
    let inference = Option::<Vec<Inference>>::deserialize(deserializer)?;
    Ok(Some(inference.unwrap_or_default()))
}

impl Default for Config {
    fn default() -> Self {
        Self {
            drivers: Drivers::default(),
            inference: Some(vec![Inference::default_normvla()]),
            cloud_offload: None,
            cloud: None,
            mesh: None,
        }
    }
}

fn default_mesh_true() -> bool {
    true
}

fn default_mesh_listen() -> String {
    "0.0.0.0:0".to_string()
}

fn default_mesh_max_peers() -> usize {
    64
}

/// Post-quantum encrypted `mesh` remote access configuration for Station NormFS (`:8888`)
/// and Web UI + WebSocket (`:8889`).
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct MeshConfig {
    /// Enable the `mesh` service when this block is present (default `true`).
    #[serde(default = "default_mesh_true")]
    pub enabled: bool,

    /// Optional human label appended as `#<name>` to this Station's shareable `mesh://` URI.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,

    /// Local UDP socket address to bind for mesh transport (default `"0.0.0.0:0"`).
    #[serde(default = "default_mesh_listen")]
    pub listen: String,

    ///Relay server list (`"HOST:PORT"` or `"udp://HOST:PORT"` for Tier-2 UDP relays,
    /// and `"tcp://HOST:PORT"` for Tier-3 TCP fallback relays).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub relays: Vec<String>,

    /// Tier-3 open `mesh-relay` TCP fallback address(es) when outbound UDP is blocked.
    #[serde(
        default,
        rename = "tcp-relays",
        alias = "tcp_relays",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub tcp_relays: Vec<String>,

    /// Opt in to resolving `DEFAULT_RELAY_HOSTS` (`relay*.mesh.normacore.dev`) once provisioned.
    #[serde(default, rename = "use-default-relays", alias = "use_default_relays")]
    pub use_default_relays: bool,

    /// Pre-approved self-certifying `NodeId`s (64-char base64url or 96-char hex) allowed to connect
    /// without a pairing invite.
    #[serde(
        default,
        rename = "allow-ids",
        alias = "allow_ids",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub allow_ids: Vec<String>,

    /// Optional `mesh://...` peer addresses or invite URIs to initiate outbound connections to.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub connect: Vec<String>,

    /// Optional pinned peer public-key files (`<PUB_PATH>[@HOST:PORT]`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub peers: Vec<String>,

    /// Admit dynamic key exchange from any valid self-certifying `NodeId` up to `max-peers`
    /// (closed / `false` by default).
    #[serde(default, rename = "open-peers", alias = "open_peers")]
    pub open_peers: bool,

    /// Maximum concurrent enrolled mesh peers (default `64`).
    #[serde(
        default = "default_mesh_max_peers",
        rename = "max-peers",
        alias = "max_peers"
    )]
    pub max_peers: usize,

    /// Expose Station's NormFS binary protocol (`PORT_NORMFS = 1`) over `mesh` (default `true`).
    #[serde(
        default = "default_mesh_true",
        rename = "serve-normfs",
        alias = "serve_normfs"
    )]
    pub serve_normfs: bool,

    /// Expose Station's HTTP + WebSocket UI (`PORT_WEB = 2`) over `mesh` (default `true`).
    #[serde(
        default = "default_mesh_true",
        rename = "serve-web",
        alias = "serve_web"
    )]
    pub serve_web: bool,
}

impl Default for MeshConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            name: None,
            listen: default_mesh_listen(),
            relays: Vec::new(),
            tcp_relays: Vec::new(),
            use_default_relays: false,
            allow_ids: Vec::new(),
            connect: Vec::new(),
            peers: Vec::new(),
            open_peers: false,
            max_peers: default_mesh_max_peers(),
            serve_normfs: true,
            serve_web: true,
        }
    }
}

impl MeshConfig {
    /// Resolves `relays` (`"ip:port"`, `"host:port"`, `"udp://host:port"`, `"tcp://host:port"`)
    /// and `tcp_relays` into deduplicated `(udp_relays, tcp_relays)` socket lists.
    pub fn resolve_relay_endpoints(
        &self,
    ) -> Result<(Vec<std::net::SocketAddr>, Vec<std::net::SocketAddr>), String> {
        use std::net::ToSocketAddrs;

        fn resolve_one(
            addr_str: &str,
            field: &str,
            raw: &str,
        ) -> Result<std::net::SocketAddr, String> {
            if let Ok(sock) = addr_str.parse::<std::net::SocketAddr>() {
                return Ok(sock);
            }
            let mut iter = addr_str
                .to_socket_addrs()
                .map_err(|e| format!("invalid endpoint in {field} entry {raw:?}: {e}"))?;
            iter.next().ok_or_else(|| {
                format!("endpoint in {field} entry {raw:?} resolved to no addresses")
            })
        }

        let mut udp_out = Vec::new();
        let mut tcp_out = Vec::new();

        for raw in &self.relays {
            let trimmed = raw.trim();
            let (is_tcp, addr_str) = if let Some(rest) = trimmed.strip_prefix("tcp://") {
                (true, rest)
            } else if let Some(rest) = trimmed.strip_prefix("udp://") {
                (false, rest)
            } else if trimmed.contains("://") {
                return Err(format!(
                    "unsupported scheme in mesh.relays entry {trimmed:?} (expected host:port, udp://host:port, or tcp://host:port)"
                ));
            } else {
                (false, trimmed)
            };
            let sock = resolve_one(addr_str, "mesh.relays", trimmed)?;
            let target = if is_tcp { &mut tcp_out } else { &mut udp_out };
            if !target.contains(&sock) {
                target.push(sock);
            }
        }

        for raw in &self.tcp_relays {
            let trimmed = raw.trim();
            let addr_str = trimmed.strip_prefix("tcp://").unwrap_or(trimmed);
            let sock = resolve_one(addr_str, "mesh.tcp-relays", trimmed)?;
            if !tcp_out.contains(&sock) {
                tcp_out.push(sock);
            }
        }

        Ok((udp_out, tcp_out))
    }
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct CloudConfig {
    pub origin: String,
    pub token: String,
    pub name: String,
    #[serde(default)]
    pub upload: bool,
    #[serde(default)]
    pub exclude: Vec<String>,
}

impl std::fmt::Debug for CloudConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CloudConfig")
            .field("name", &self.name)
            .field("upload", &self.upload)
            .field("exclude", &self.exclude)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct CloudOffloadConfig {
    /// Cloud storage bucket name
    pub bucket: String,

    /// Region (e.g., "us-east-1")
    pub region: String,

    /// Access key ID
    pub access_key_id: String,

    /// Secret access key
    pub secret_access_key: String,

    /// Optional endpoint URL for S3-compatible services (e.g., MinIO)
    pub endpoint: Option<String>,

    /// Station queue rule patterns whose queues are not uploaded
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Drivers {
    /// ST3215 servo bus configuration
    #[serde(skip_serializing_if = "Option::is_none")]
    pub st3215: Option<St3215Config>,

    /// Trampa VESC serial board configuration
    #[serde(rename = "vesc-trampa", skip_serializing_if = "Option::is_none")]
    pub vesc_trampa: Option<VescTrampaConfig>,

    /// Generic Linux PWM output configuration
    #[serde(
        rename = "pwm-output",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub pwm_output: Option<PwmOutputConfig>,

    /// Enable or disable system info monitoring
    #[serde(rename = "system-info")]
    pub system_info: bool,

    #[serde(rename = "usb-video", skip_serializing_if = "Option::is_none")]
    pub usb_video: Option<UsbVideoConfig>,

    #[serde(rename = "hikmicro-thermal", skip_serializing_if = "Option::is_none")]
    pub hikmicro_thermal: Option<HikmicroThermalConfig>,

    #[serde(
        rename = "yahboom-dogzilla-lite",
        skip_serializing_if = "Option::is_none"
    )]
    pub yahboom_dogzilla_lite: Option<YahboomDogzillaLiteConfig>,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ov5647: Option<Ov5647Config>,

    #[serde(
        rename = "arduino-nicla-sense-env",
        skip_serializing_if = "Option::is_none"
    )]
    pub arduino_nicla_sense_env: Option<ArduinoNiclaSenseEnvConfig>,

    #[serde(
        rename = "arduino-nicla-sense-me",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub arduino_nicla_sense_me: Option<ArduinoNiclaSenseMeConfig>,

    #[serde(rename = "ina226", skip_serializing_if = "Option::is_none")]
    pub ina226: Option<Ina226Config>,

    #[serde(
        rename = "airgradient-open-air-o-1pst",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub airgradient_open_air_o_1pst: Option<AirGradientOpenAirO1pstConfig>,

    #[serde(
        rename = "victron-smartsolar-mppt",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub victron_smartsolar_mppt: Option<VictronSmartSolarMpptConfig>,

    #[serde(rename = "dmesg", default, skip_serializing_if = "Option::is_none")]
    pub dmesg: Option<DmesgConfig>,

    /// Robot desk lamp with the XIAO ESP32-S3 head, over its WiFi REST API
    #[serde(rename = "wifi-lamp", default, skip_serializing_if = "Option::is_none")]
    pub wifi_lamp: Option<WifiLampConfig>,
}

/// ST3215 servo bus configuration
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct St3215Config {
    /// Enable or disable the ST3215 driver
    #[serde(default = "default_st3215_enabled")]
    pub enabled: bool,

    /// Default current threshold for mirroring. When target motor's current exceeds this,
    /// set goal to current position to prevent overload. 0 means disabled. Default is 100.
    #[serde(rename = "current-threshold", default = "default_current_threshold")]
    pub current_threshold: u16,

    /// Per-motor current threshold overrides. Key is motor ID (0-255).
    /// Optional - if not specified, all motors use the default current-threshold.
    /// Example in YAML:
    /// ```yaml
    /// motor-current-thresholds:
    ///   8: 40   # Motor 8 has stricter limit
    ///   5: 60   # Motor 5 has more relaxed limit
    /// ```
    #[serde(
        rename = "motor-current-thresholds",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub motor_current_thresholds: Option<std::collections::HashMap<u8, u16>>,

    /// Deadband for mirroring. Minimum distance between current position
    /// and goal to trigger movement. Default is 20.
    #[serde(default = "default_deadband")]
    pub deadband: u16,
}

fn default_st3215_enabled() -> bool {
    true
}

fn default_current_threshold() -> u16 {
    100
}

fn default_deadband() -> u16 {
    20
}

impl Default for St3215Config {
    fn default() -> Self {
        Self {
            enabled: true,
            current_threshold: 100,
            motor_current_thresholds: None,
            deadband: 20,
        }
    }
}

/// Trampa VESC serial board configuration
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VescTrampaConfig {
    /// Enable or disable the VESC Trampa driver
    #[serde(default = "default_vesc_trampa_enabled")]
    pub enabled: bool,

    /// Serial baud rate used for matching VESC board ports.
    #[serde(
        rename = "port-baud-rate",
        default = "default_vesc_trampa_port_baud_rate"
    )]
    pub port_baud_rate: u32,
}

fn default_vesc_trampa_enabled() -> bool {
    true
}

fn default_vesc_trampa_port_baud_rate() -> u32 {
    115_200
}

impl Default for VescTrampaConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            port_baud_rate: default_vesc_trampa_port_baud_rate(),
        }
    }
}

/// Generic Linux PWM output configuration.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PwmOutputConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(rename = "device-path", default = "default_pwm_output_device_path")]
    pub device_path: PathBuf,

    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub outputs: Vec<PwmOutputDeviceConfig>,
}

impl Default for PwmOutputConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            device_path: default_pwm_output_device_path(),
            outputs: Vec::new(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PwmOutputDeviceConfig {
    pub id: String,
}

fn default_pwm_output_device_path() -> PathBuf {
    PathBuf::from("/dev/x8h7_ui")
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Inference {
    /// Queue ID for inference data (e.g., "inference/normvla")
    #[serde(rename = "queue-id")]
    pub queue_id: String,

    /// Shared memory path (e.g., "/var/run/normvla")
    pub shm: PathBuf,

    /// Shared memory size in megabytes (e.g., 12 for 12MB)
    #[serde(rename = "shm-size-mb")]
    pub shm_size_mb: u64,

    /// Output format (e.g., "normvla")
    pub format: String,

    /// ST3215 bus identifier (e.g., "5AB9068587" or "auto")
    /// Default: "auto" (automatically selects the single bus with torque enabled)
    #[serde(rename = "st3215-bus", default = "default_st3215_bus")]
    pub st3215_bus: String,

    /// Update interval for publishing (e.g., "100ms")
    #[serde(
        rename = "update-interval",
        with = "duration_serde",
        default = "default_update_interval"
    )]
    pub update_interval: std::time::Duration,
}

fn default_update_interval() -> std::time::Duration {
    std::time::Duration::from_millis(100)
}

fn default_st3215_bus() -> String {
    "auto".to_string()
}

impl Inference {
    /// Create a default normvla inference configuration
    pub fn default_normvla() -> Self {
        // Use OS-appropriate path: /dev/shm for Linux (tmpfs, world-writable), /tmp for macOS
        let shm_path = if cfg!(target_os = "linux") {
            PathBuf::from("/dev/shm/normvla")
        } else {
            PathBuf::from("/tmp/normvla")
        };

        Self {
            queue_id: "inference/normvla".to_string(),
            shm: shm_path,
            shm_size_mb: 12,
            format: "normvla".to_string(),
            st3215_bus: "auto".to_string(),
            update_interval: default_update_interval(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UsbVideoConfig {
    pub enabled: bool,

    /// Target size for resizing frames (shortest dimension). Default: 224
    /// Set to 0 to disable resizing.
    #[serde(default = "default_resize_target", alias = "resize-target")]
    pub resize_target: u32,

    /// Ordered camera capture format preferences. Each entry's `format` field
    /// must use "<resolution>@<fps>,<format>", for example
    /// "1024x768@20fps,mjpeg". An empty list uses automatic format selection.
    #[serde(default)]
    pub formats: Vec<UsbVideoFormatConfig>,

    /// Drop this many frames after each frame that is kept, so 1 of every
    /// `frame_skip + 1` frames is recorded. Default 0 keeps every frame.
    #[serde(rename = "frame-skip", default)]
    pub frame_skip: u32,

    /// How kept frames are stored: `vp8` (default), one VP8 frame per entry
    /// with a keyframe every `keyframe-interval`, or `jpeg`, one JPEG per entry.
    #[serde(default)]
    pub codec: UsbVideoCodec,

    /// Longest gap between VP8 keyframes, e.g. `5s`. Default `1s`, at most
    /// `5s`. A longer one stores less but makes a jump to a frame decode more
    /// of its chain.
    #[serde(
        rename = "keyframe-interval",
        with = "duration_serde",
        default = "default_usb_video_keyframe_interval"
    )]
    pub keyframe_interval: std::time::Duration,
}

fn default_usb_video_keyframe_interval() -> std::time::Duration {
    std::time::Duration::from_secs(1)
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UsbVideoCodec {
    Jpeg,
    #[default]
    Vp8,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq, Eq)]
pub struct UsbVideoFormatConfig {
    /// Complete capture format preference. Kept as a string for now so the
    /// per-entry object can grow additional fields later.
    #[serde(default)]
    pub format: String,
}

fn default_resize_target() -> u32 {
    224
}

impl Default for UsbVideoConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            resize_target: 224,
            formats: Vec::new(),
            frame_skip: 0,
            codec: UsbVideoCodec::Vp8,
            keyframe_interval: default_usb_video_keyframe_interval(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HikmicroThermalConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(
        rename = "frame-timeout",
        with = "duration_serde",
        default = "default_hikmicro_thermal_frame_timeout"
    )]
    pub frame_timeout: std::time::Duration,

    /// Drop this many frames after each frame that is kept, so 1 of every
    /// `frame_skip + 1` frames is recorded. Default 0 keeps every frame.
    #[serde(rename = "frame-skip", default)]
    pub frame_skip: u32,
}

fn default_hikmicro_thermal_frame_timeout() -> std::time::Duration {
    std::time::Duration::from_secs(5)
}

impl Default for HikmicroThermalConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            frame_timeout: default_hikmicro_thermal_frame_timeout(),
            frame_skip: 0,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HikvisionConfig {
    /// List of RTSP URLs for Hikvision cameras
    pub rtsp: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum YahboomDogzillaLiteMode {
    Real,
    Simulation,
}

fn default_yahboom_dogzilla_lite_mode() -> YahboomDogzillaLiteMode {
    YahboomDogzillaLiteMode::Real
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct YahboomDogzillaLiteConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(default = "default_yahboom_dogzilla_lite_mode")]
    pub mode: YahboomDogzillaLiteMode,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Ov5647Config {
    #[serde(default)]
    pub enabled: bool,

    #[serde(default = "default_ov5647_dimension", rename = "dimension")]
    pub dimension: String,

    #[serde(default = "default_ov5647_fps", rename = "frames-per-second")]
    pub frames_per_second: u16,

    /// Target size for resizing frames (shortest dimension). Default: 0 (no resize).
    #[serde(default, alias = "resize-target")]
    pub resize_target: u32,

    /// Drop this many frames after each frame that is kept, so 1 of every
    /// `frame_skip + 1` frames is recorded. Default 0 keeps every frame.
    #[serde(rename = "frame-skip", default)]
    pub frame_skip: u32,

    /// Same as `usb-video`: `vp8` (default) or `jpeg`.
    #[serde(default)]
    pub codec: UsbVideoCodec,

    #[serde(
        rename = "keyframe-interval",
        with = "duration_serde",
        default = "default_usb_video_keyframe_interval"
    )]
    pub keyframe_interval: std::time::Duration,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ArduinoNiclaSenseEnvConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub boards: Vec<ArduinoNiclaSenseEnvBoardConfig>,

    #[serde(
        default = "default_arduino_nicla_sense_env_poll_interval",
        rename = "poll-interval",
        with = "duration_serde"
    )]
    pub poll_interval: std::time::Duration,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ArduinoNiclaSenseEnvBoardConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,

    #[serde(rename = "i2c-bus")]
    pub i2c_bus: u32,
}

fn default_arduino_nicla_sense_env_poll_interval() -> std::time::Duration {
    std::time::Duration::from_secs(1)
}

impl Default for ArduinoNiclaSenseEnvConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            boards: Vec::new(),
            poll_interval: default_arduino_nicla_sense_env_poll_interval(),
        }
    }
}

/// Boards are not configured: the driver autodetects every Nicla Sense ME
/// on USB (vid 2341 pid 0060) and streams each into its own queue named by
/// the board's serial number.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq, Default)]
pub struct ArduinoNiclaSenseMeConfig {
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct Ina226Config {
    #[serde(default)]
    pub enabled: bool,

    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub devices: Vec<Ina226DeviceConfig>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Ina226DeviceConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,

    #[serde(rename = "i2c-bus")]
    pub i2c_bus: u32,

    #[serde(rename = "i2c-address")]
    pub i2c_address: u16,

    #[serde(
        rename = "shunt-resistance-ohms",
        alias = "r",
        alias = "R",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub shunt_resistance_ohms: Option<f64>,
}

/// AirGradient Open Air O-1PST air-quality sensor (USB serial).
/// The sensor is located by USB auto-detection.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AirGradientOpenAirO1pstConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(
        rename = "read-timeout",
        with = "duration_serde",
        default = "default_airgradient_open_air_o_1pst_read_timeout"
    )]
    pub read_timeout: std::time::Duration,
}

fn default_airgradient_open_air_o_1pst_read_timeout() -> std::time::Duration {
    std::time::Duration::from_secs(10)
}

impl Default for AirGradientOpenAirO1pstConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            read_timeout: default_airgradient_open_air_o_1pst_read_timeout(),
        }
    }
}

/// Robot desk lamp (XIAO ESP32-S3 head) read and driven over its WiFi REST API.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WifiLampConfig {
    #[serde(default)]
    pub enabled: bool,

    /// The lamps to read and drive. Needed only when the driver is enabled.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub lamps: Vec<WifiLampDeviceConfig>,

    /// How often the lamp state is read and recorded. Default 15s, at least 1s.
    #[serde(
        rename = "update-interval",
        with = "duration_serde",
        default = "default_wifi_lamp_update_interval"
    )]
    pub update_interval: std::time::Duration,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WifiLampDeviceConfig {
    /// Lamp address, e.g. `192.168.0.56` (optionally `host:port`; plain http).
    /// It is also the lamp's id: in its queue name and as a command target.
    pub ip: String,
}

fn default_wifi_lamp_update_interval() -> std::time::Duration {
    std::time::Duration::from_secs(15)
}

/// Victron SmartSolar MPPT solar charge controller (VE.Direct over USB).
/// The charger is located by USB auto-detection.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VictronSmartSolarMpptConfig {
    #[serde(default)]
    pub enabled: bool,

    #[serde(
        rename = "read-timeout",
        with = "duration_serde",
        default = "default_victron_smartsolar_mppt_read_timeout"
    )]
    pub read_timeout: std::time::Duration,
}

fn default_victron_smartsolar_mppt_read_timeout() -> std::time::Duration {
    std::time::Duration::from_secs(10)
}

impl Default for VictronSmartSolarMpptConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            read_timeout: default_victron_smartsolar_mppt_read_timeout(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct DmesgConfig {
    #[serde(default)]
    pub enabled: bool,
}

fn default_ov5647_dimension() -> String {
    "320x240".to_string()
}

fn default_ov5647_fps() -> u16 {
    30
}

pub fn parse_ov5647_dimension(value: &str) -> Option<(u32, u32)> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }

    let (width, height) = trimmed.split_once('x')?;
    let width = width.trim().parse::<u32>().ok()?;
    let height = height.trim().parse::<u32>().ok()?;
    if width == 0 || height == 0 {
        return None;
    }
    Some((width, height))
}

impl Default for Drivers {
    fn default() -> Self {
        Self {
            st3215: Some(St3215Config::default()),
            vesc_trampa: Some(VescTrampaConfig::default()),
            pwm_output: None,
            system_info: true,
            usb_video: Some(UsbVideoConfig::default()),
            hikmicro_thermal: None,
            yahboom_dogzilla_lite: None,
            ov5647: None,
            arduino_nicla_sense_env: None,
            arduino_nicla_sense_me: None,
            ina226: None,
            airgradient_open_air_o_1pst: None,
            victron_smartsolar_mppt: None,
            dmesg: None,
            wifi_lamp: None,
        }
    }
}

impl Config {
    /// Load configuration from a YAML file
    pub fn from_file<P: AsRef<Path>>(path: P) -> Result<Self, Box<dyn std::error::Error>> {
        let contents = std::fs::read_to_string(path)?;
        let config: Config = serde_saphyr::from_str(&contents)?;
        Ok(config)
    }

    /// Save configuration to a YAML file
    pub fn to_file<P: AsRef<Path>>(&self, path: P) -> Result<(), Box<dyn std::error::Error>> {
        let yaml = serde_saphyr::to_string(self)?;
        std::fs::write(path, yaml)?;
        Ok(())
    }

    /// Load configuration from file or create default if file doesn't exist
    pub fn load_or_default<P: AsRef<Path>>(path: P) -> Result<Self, Box<dyn std::error::Error>> {
        let path = path.as_ref();
        if path.exists() {
            Self::from_file(path)
        } else {
            let config = Self::default();
            config.to_file(path)?;
            Ok(config)
        }
    }
}

#[cfg(test)]
mod config_tests {
    use super::Config;
    use std::path::PathBuf;

    const MINIMAL_CONFIG: &str = "drivers:\n  system-info: true\n";

    #[test]
    fn shipped_and_default_configs_round_trip() {
        let shipped = include_str!("../../../bin/station/station.yaml");
        for config in [
            serde_saphyr::from_str::<Config>(shipped).unwrap(),
            Config::default(),
        ] {
            let yaml = serde_saphyr::to_string(&config).unwrap();
            let decoded: Config = serde_saphyr::from_str(&yaml).unwrap();
            assert_eq!(serde_saphyr::to_string(&decoded).unwrap(), yaml);
        }
    }

    #[test]
    fn yaml_aliases_and_existing_duration_strings_still_parse() {
        let yaml = "drivers:\n  system-info: true\n  usb-video:\n    enabled: true\n    keyframe-interval: &interval 1s 500ms\n    resize_target: 128\n  hikmicro-thermal:\n    enabled: true\n    frame-timeout: *interval\ninference: []\n";
        let config: Config = serde_saphyr::from_str(yaml).unwrap();
        let video = config.drivers.usb_video.unwrap();
        let thermal = config.drivers.hikmicro_thermal.unwrap();
        assert_eq!(
            video.keyframe_interval,
            std::time::Duration::from_millis(1500)
        );
        assert_eq!(thermal.frame_timeout, video.keyframe_interval);
        assert_eq!(video.resize_target, 128);
        assert!(config.inference.unwrap().is_empty());
    }

    #[test]
    fn timeout_precision_and_compound_values_round_trip() {
        use super::HikmicroThermalConfig;
        use std::time::Duration;

        for (text, expected) in [
            ("0s", Duration::ZERO),
            ("1ns", Duration::from_nanos(1)),
            ("1us", Duration::from_micros(1)),
            ("100ms", Duration::from_millis(100)),
            ("1.5s", Duration::from_millis(1500)),
            ("2s 500ms", Duration::from_millis(2500)),
            ("1min 30s", Duration::from_secs(90)),
        ] {
            let config: HikmicroThermalConfig =
                serde_saphyr::from_str(&format!("enabled: true\nframe-timeout: {text}\n")).unwrap();
            assert_eq!(config.frame_timeout, expected, "{text}");
            let yaml = serde_saphyr::to_string(&config).unwrap();
            let decoded: HikmicroThermalConfig = serde_saphyr::from_str(&yaml).unwrap();
            assert_eq!(decoded.frame_timeout, expected, "{yaml}");
        }
    }

    #[test]
    fn invalid_timeout_values_are_rejected() {
        use super::HikmicroThermalConfig;

        for text in [
            "-1s",
            "-0.1s",
            "nonsense",
            "1",
            "1day",
            "1month",
            "18446744073709551616s",
        ] {
            let result = serde_saphyr::from_str::<HikmicroThermalConfig>(&format!(
                "enabled: true\nframe-timeout: '{text}'\n"
            ));
            assert!(result.is_err(), "accepted invalid timeout {text}");
        }
    }

    #[test]
    fn omitted_inference_config_stays_unspecified() {
        let cfg: Config = serde_saphyr::from_str(MINIMAL_CONFIG).unwrap();
        assert!(cfg.inference.is_none());
    }

    #[test]
    fn bare_inference_config_is_explicitly_empty() {
        let cfg: Config =
            serde_saphyr::from_str("drivers:\n  system-info: true\ninference:\n").unwrap();
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(0));
    }

    #[test]
    fn empty_inference_list_is_explicitly_empty() {
        let cfg: Config =
            serde_saphyr::from_str("drivers:\n  system-info: true\ninference: []\n").unwrap();
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(0));
    }

    #[test]
    fn default_config_still_creates_normvla_inference() {
        let cfg = Config::default();
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(1));
    }

    #[test]
    fn parses_airgradient_open_air_o_1pst_config() {
        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  airgradient-open-air-o-1pst:\n    enabled: true\ninference:\n",
        )
        .unwrap();
        let airgradient = cfg.drivers.airgradient_open_air_o_1pst.unwrap();
        assert!(airgradient.enabled);
        assert_eq!(airgradient.read_timeout, std::time::Duration::from_secs(10));
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(0));
    }

    #[test]
    fn parses_victron_smartsolar_mppt_config() {
        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  victron-smartsolar-mppt:\n    enabled: true\n    read-timeout: 30s\ninference:\n",
        )
        .unwrap();
        let victron = cfg.drivers.victron_smartsolar_mppt.unwrap();
        assert!(victron.enabled);
        assert_eq!(victron.read_timeout, std::time::Duration::from_secs(30));
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(0));
    }

    #[test]
    fn parses_wifi_lamp_config() {
        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  wifi-lamp:\n    enabled: true\n    lamps:\n      - ip: 192.168.0.56\n      - ip: 192.168.0.57\ninference:\n",
        )
        .unwrap();
        let lamp = cfg.drivers.wifi_lamp.unwrap();
        assert!(lamp.enabled);
        let ips: Vec<_> = lamp.lamps.iter().map(|lamp| lamp.ip.as_str()).collect();
        assert_eq!(ips, ["192.168.0.56", "192.168.0.57"]);
        assert_eq!(lamp.update_interval, std::time::Duration::from_secs(15));

        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  wifi-lamp:\n    enabled: true\n    lamps:\n      - ip: 192.168.0.56\n    update-interval: 5s\n",
        )
        .unwrap();
        assert_eq!(
            cfg.drivers.wifi_lamp.unwrap().update_interval,
            std::time::Duration::from_secs(5)
        );
    }

    #[test]
    fn a_disabled_wifi_lamp_needs_no_address() {
        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  wifi-lamp:\n    enabled: false\n",
        )
        .unwrap();
        let lamp = cfg.drivers.wifi_lamp.unwrap();
        assert!(!lamp.enabled);
        assert!(lamp.lamps.is_empty());
    }

    #[test]
    fn parses_pwm_output_config() {
        let cfg: Config = serde_saphyr::from_str(
            "drivers:\n  system-info: true\n  pwm-output:\n    enabled: true\n    device-path: /dev/x8h7_ui\n    outputs:\n      - id: steering\ninference:\n",
        )
        .unwrap();
        let pwm_output = cfg.drivers.pwm_output.unwrap();
        assert!(pwm_output.enabled);
        assert_eq!(pwm_output.device_path, PathBuf::from("/dev/x8h7_ui"));
        assert_eq!(pwm_output.outputs.len(), 1);
        let steering = &pwm_output.outputs[0];
        assert_eq!(steering.id, "steering");
        assert_eq!(cfg.inference.as_ref().map(Vec::len), Some(0));
    }

    #[test]
    fn parses_cloud_offload_exclude() {
        let parse = |yaml: &str| {
            serde_saphyr::from_str::<Config>(&format!(
                "drivers:\n  system-info: true\ncloud-offload:\n  bucket: \"\"\n  region: \"\"\n  access_key_id: \"\"\n  secret_access_key: \"\"\n{yaml}"
            ))
        };
        let cloud = |yaml: &str| parse(yaml).unwrap().cloud_offload.unwrap();
        assert!(cloud("").exclude.is_empty());
        for typo in ["  exlude: []\n", "  local-only: []\n"] {
            assert!(parse(typo).is_err(), "{typo}");
        }
        assert_eq!(
            cloud("  exclude:\n    - \"*video/*\"\n    - \"*/hikmicro-thermal/*\"\n").exclude,
            ["*video/*", "*/hikmicro-thermal/*"]
        );
    }
}

#[cfg(test)]
mod usb_video_config_tests {
    use super::{UsbVideoCodec, UsbVideoConfig, UsbVideoFormatConfig};

    #[test]
    fn test_defaults_when_only_enabled_is_given() {
        let cfg: UsbVideoConfig = serde_saphyr::from_str("enabled: true").unwrap();
        assert!(cfg.enabled);
        assert_eq!(cfg.resize_target, 224);
        assert!(cfg.formats.is_empty());
        assert_eq!(cfg.frame_skip, 0);
    }

    #[test]
    fn test_parses_formats_and_frame_skip() {
        let yaml = "enabled: true\nformats:\n  - format: \"1280x720@30fps,mjpeg\"\nframe-skip: 2\n";
        let cfg: UsbVideoConfig = serde_saphyr::from_str(yaml).unwrap();
        assert_eq!(
            cfg.formats,
            vec![UsbVideoFormatConfig {
                format: "1280x720@30fps,mjpeg".to_string(),
            }]
        );
        assert_eq!(cfg.frame_skip, 2);
    }

    #[test]
    fn test_codec_defaults_to_vp8_and_parses_jpeg() {
        let cfg: UsbVideoConfig = serde_saphyr::from_str("enabled: true\n").unwrap();
        assert_eq!(cfg.codec, UsbVideoCodec::Vp8);
        let cfg: UsbVideoConfig = serde_saphyr::from_str("enabled: true\ncodec: jpeg\n").unwrap();
        assert_eq!(cfg.codec, UsbVideoCodec::Jpeg);
        assert!(serde_saphyr::from_str::<UsbVideoConfig>("enabled: true\ncodec: h264\n").is_err());
    }

    #[test]
    fn test_resize_target_accepts_both_spellings() {
        let snake: UsbVideoConfig =
            serde_saphyr::from_str("enabled: true\nresize_target: 128\n").unwrap();
        assert_eq!(snake.resize_target, 128);

        let kebab: UsbVideoConfig =
            serde_saphyr::from_str("enabled: true\nresize-target: 128\n").unwrap();
        assert_eq!(kebab.resize_target, 128);
    }

    #[test]
    fn test_bad_format_string_still_deserializes() {
        // Validation happens at the usbvideo boundary, not in serde,
        // so a typo must never block startup.
        let cfg: UsbVideoConfig =
            serde_saphyr::from_str("enabled: true\nformats:\n  - format: \"720p\"\n").unwrap();
        assert_eq!(
            cfg.formats,
            vec![UsbVideoFormatConfig {
                format: "720p".to_string(),
            }]
        );
    }
}

#[cfg(test)]
mod hikmicro_thermal_config_tests {
    use super::HikmicroThermalConfig;

    #[test]
    fn test_defaults_when_only_enabled_is_given() {
        let cfg: HikmicroThermalConfig = serde_saphyr::from_str("enabled: true").unwrap();
        assert!(cfg.enabled);
        assert_eq!(cfg.frame_timeout, std::time::Duration::from_secs(5));
        assert_eq!(cfg.frame_skip, 0);
    }

    #[test]
    fn test_parses_frame_timeout_and_frame_skip() {
        let yaml = "enabled: true\nframe-timeout: 2s\nframe-skip: 3\n";
        let cfg: HikmicroThermalConfig = serde_saphyr::from_str(yaml).unwrap();
        assert_eq!(cfg.frame_timeout, std::time::Duration::from_secs(2));
        assert_eq!(cfg.frame_skip, 3);
    }
}

#[cfg(test)]
mod arduino_nicla_sense_me_tests {
    use super::*;

    #[test]
    fn parses_arduino_nicla_sense_me_drivers_block() {
        // Deserialize the Drivers struct directly so the test doesn't depend on
        // unrelated required fields of the top-level Config.
        let yaml = r#"
system-info: false
arduino-nicla-sense-me:
  enabled: true
"#;
        let drivers: Drivers = serde_saphyr::from_str(yaml).expect("drivers block parses");
        let me = drivers
            .arduino_nicla_sense_me
            .expect("nicla sense me block present");
        assert!(me.enabled);
        assert_eq!(me, ArduinoNiclaSenseMeConfig { enabled: true });
    }

    #[test]
    fn arduino_nicla_sense_me_defaults_to_disabled() {
        let yaml = r#"
system-info: false
arduino-nicla-sense-me: {}
"#;
        let drivers: Drivers = serde_saphyr::from_str(yaml).expect("drivers block parses");
        assert_eq!(
            drivers.arduino_nicla_sense_me,
            Some(ArduinoNiclaSenseMeConfig { enabled: false })
        );
    }
}

#[cfg(test)]
mod mesh_config_tests {
    use super::MeshConfig;

    #[test]
    fn mesh_config_defaults_to_closed_admission_and_serves_normfs_and_web() {
        let yaml = r#"
relays:
  - 192.168.1.10:47610
allow-ids:
  - k7vX2mN9pQ4rS8tU1vW5xY0zA3bC6dE9fG2hJ5kL8mN1pQ4rS7tU0vW3xY6zA9bC
"#;
        let cfg: MeshConfig = serde_saphyr::from_str(yaml).expect("mesh block parses");
        assert!(cfg.enabled);
        assert_eq!(cfg.listen, "0.0.0.0:0");
        assert_eq!(cfg.relays, vec!["192.168.1.10:47610"]);
        assert!(!cfg.open_peers);
        assert!(!cfg.use_default_relays);
        assert_eq!(cfg.max_peers, 64);
        assert!(cfg.serve_normfs);
        assert!(cfg.serve_web);
    }

    #[test]
    fn mesh_config_accepts_snake_and_kebab_aliases() {
        let yaml = r#"
enabled: true
name: dogzilla
tcp_relays:
  - 127.0.0.1:47611
open_peers: false
serve_normfs: true
serve_web: false
"#;
        let cfg: MeshConfig = serde_saphyr::from_str(yaml).expect("snake_case aliases parse");
        assert_eq!(cfg.name.as_deref(), Some("dogzilla"));
        assert_eq!(cfg.tcp_relays, vec!["127.0.0.1:47611"]);
        assert!(cfg.serve_normfs);
        assert!(!cfg.serve_web);
    }

    #[test]
    fn mesh_relays_list_supports_udp_and_tcp_schemes() {
        let yaml = r#"
relays:
  - 192.168.1.10:47610
  - udp://192.168.1.11:47610
  - tcp://192.168.1.10:47611
"#;
        let cfg: MeshConfig = serde_saphyr::from_str(yaml).expect("relays list parses");
        let (udp, tcp) = cfg.resolve_relay_endpoints().expect("endpoints resolve");
        assert_eq!(
            udp,
            vec![
                "192.168.1.10:47610".parse().unwrap(),
                "192.168.1.11:47610".parse().unwrap(),
            ]
        );
        assert_eq!(tcp, vec!["192.168.1.10:47611".parse().unwrap()]);

        let bad: MeshConfig = serde_saphyr::from_str("relays:\n  - http://127.0.0.1:80\n").unwrap();
        assert!(bad.resolve_relay_endpoints().is_err());
    }
}
