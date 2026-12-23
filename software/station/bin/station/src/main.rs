use crate::queues::MainQueue;
use clap::{Parser, ValueEnum};
use normfs::{
    BearerSettings, CloudSettings, NormFS, NormFsSettings, Persist, PoolKind, QueueConfig,
    QueueSettings, S3Settings,
};
use normfs_types::{CompressionType, EncryptionType};
use parking_lot::Mutex;
use station_iface::StationEngine;
use std::collections::BTreeSet;
use std::io;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

pub mod station_proto {
    pub mod opts {
        include!("proto/opts.rs");
    }
    pub mod drivers {
        pub use station_iface::iface_proto::drivers::QueueDataType;
    }
    pub mod commands {
        pub use station_iface::iface_proto::commands::{DriverCommand, StationCommandsPack};
    }
    pub mod inference {
        pub use station_iface::iface_proto::inference::*;
    }
    pub mod startups {
        include!("proto/startups.rs");
    }
    pub mod inference_tags {
        include!("proto/inference_tags.rs");
    }
    pub mod kinematics {
        include!("proto/kinematics.rs");
    }
}

mod cloud;
mod inference;
mod kinematics;
mod mesh;
mod queues;
mod size;
mod tags;
mod web;

const VERSION: &str = concat!(env!("CARGO_PKG_VERSION"), " (", env!("GIT_HASH"), ")");

#[derive(Clone, Copy, Debug, ValueEnum)]
#[clap(rename_all = "kebab-case")]
enum NormFsPersistenceMode {
    Durable,
    CloudOnly,
    MemoryOnly,
}

impl NormFsPersistenceMode {
    /// Persistence for most queues, then for the video and thermal ones.
    /// Video and thermal frames skip the WAL: a crash loses at most the open
    /// page of frames, and the WAL would double their disk writes.
    fn persist(self, cloud: bool) -> (Persist, Persist) {
        match self {
            Self::Durable => (
                Persist {
                    cloud,
                    ..Persist::WAL_STORE
                },
                Persist {
                    cloud,
                    ..Persist::STORE
                },
            ),
            Self::CloudOnly if cloud => (Persist::CLOUD, Persist::CLOUD),
            Self::CloudOnly | Self::MemoryOnly => (Persist::MEMORY, Persist::MEMORY),
        }
    }
}

/// Page size of the active pool, and with it the largest record.
const ACTIVE_PAGE_SIZE: usize = 4 * 1024 * 1024;
/// How long a record can sit in memory before the WAL writes it. A full page
/// and the close write at once.
const WAL_WRITE_INTERVAL: std::time::Duration = std::time::Duration::from_secs(2);
const CLOUD_FLUSH_INTERVAL: std::time::Duration = std::time::Duration::from_secs(60);
/// A clean close takes about 0.1 s; a hung USB-serial driver is not waited for.
#[cfg(windows)]
const ST3215_STOP_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(2);

/// NormaCore.Dev station: physical operations platform
#[derive(Parser, Debug)]
#[command(name = "NormaCore.Dev station", author, version = VERSION, about, long_about = None)]
struct Args {
    /// Maximum queue disk size, e.g. `2G`, `512M`, or a plain byte count
    #[arg(long, default_value = "2G", value_parser = size::parse_size::<u64>)]
    max_queue_disk_size: u64,

    /// Maximum in-memory buffer size, e.g. `256M`, `1.5G`, or a plain byte count
    #[arg(long, default_value = "256M", value_parser = size::parse_size::<usize>)]
    max_memory_usage: usize,

    /// Maximum NormFS WAL file size before rotation, e.g. `128M`, `1G`, or a plain byte count
    #[arg(long, default_value = "4M", value_parser = size::parse_size::<usize>)]
    normfs_file_size: usize,

    /// Base folder for normfs storage
    #[arg(long, default_value = "./station_data")]
    normfs_base_folder: PathBuf,

    /// Durable stores data locally. Cloud-only sends application queues to the bucket when configured and keeps system and connection logs on disk. Memory-only keeps queues in RAM and disables offload
    #[arg(long, value_enum, default_value = "durable")]
    normfs_persistence_mode: NormFsPersistenceMode,

    /// Path to configuration file
    #[arg(short, long, default_value = "station.yaml")]
    config: PathBuf,

    /// Addr to listen for normfs TCP server. If provided without a value, it will listen on 0.0.0.0:8888.
    #[arg(short, long, num_args = 0..=1, default_missing_value = "0.0.0.0:8888")]
    tcp: Option<String>,

    /// Addr to listen for websocket server. If provided without a value, it will listen on 0.0.0.0:8889.
    #[arg(long, num_args = 0..=1, default_missing_value = "0.0.0.0:8889")]
    web: Option<String>,

    #[command(flatten)]
    mesh: mesh::MeshArgs,

    /// NormaCore Cloud origin for local sign-in and station setup.
    #[arg(long, default_value = cloud::enrollment::CLOUD_ORIGIN)]
    cloud_origin: String,

    /// Local filesystem directory whose contents are served in place of the
    /// matching path embedded into this binary at build time (e.g. an
    /// override at `<DIR>/devices/elrobot/elrobot_follower.urdf` replaces the
    /// baked-in ElRobot URDF). Useful for iterating on any robot's assets
    /// (URDFs, meshes, ...) without rebuilding station-viewer and station.
    #[arg(long, value_parser = parse_existing_dir)]
    static_path: Option<PathBuf>,

    /// Stop cleanly once standard input closes, for a program that runs station
    /// and keeps a pipe to it: on Windows it has no signal to send, only a kill.
    #[arg(long)]
    stop_on_stdin_close: bool,
}

fn validate_normfs_file_size(args: &Args) -> Result<(), io::Error> {
    if args.normfs_file_size == 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "--normfs-file-size must be greater than 0",
        ));
    }

    let file_size = u64::try_from(args.normfs_file_size).map_err(|_| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "--normfs-file-size is too large for NormFS disk-limit validation",
        )
    })?;
    let min_queue_disk_size = file_size.checked_mul(3).ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "--normfs-file-size is too large for NormFS disk-limit validation",
        )
    })?;

    if args.max_queue_disk_size < min_queue_disk_size {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!(
                "--max-queue-disk-size must be at least 3x --normfs-file-size ({} bytes)",
                min_queue_disk_size
            ),
        ));
    }

    Ok(())
}

const BIND_ATTEMPTS: u32 = 30;
const BIND_RETRY_INTERVAL: std::time::Duration = std::time::Duration::from_millis(100);

/// Retries `AddrInUse`; macOS refuses a just-closed port briefly.
async fn bind_retrying<T, F, Fut>(what: &str, addr: SocketAddr, mut bind: F) -> Result<T, String>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = std::io::Result<T>>,
{
    for attempt in 1..=BIND_ATTEMPTS {
        match bind().await {
            Ok(bound) => return Ok(bound),
            Err(e) if e.kind() == io::ErrorKind::AddrInUse && attempt < BIND_ATTEMPTS => {
                tokio::time::sleep(BIND_RETRY_INTERVAL).await;
            }
            Err(e) => return Err(format!("{what} cannot bind {addr}: {e}")),
        }
    }
    unreachable!("the last attempt returns")
}

/// Rejects the CLI value up front (clap fails `Args::parse()` with a clear
/// message) rather than letting a typo'd `--static-path` silently fall back
/// to embedded assets on every request.
fn parse_existing_dir(s: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(s);
    if !path.is_dir() {
        return Err(format!("directory not found: {}", path.display()));
    }
    Ok(path)
}

struct Station {
    cloud: Option<Arc<cloud::Client>>,
    normfs: Arc<NormFS>,
    config: station_iface::config::Config,
    base_path: PathBuf,

    engine: Arc<Engine>,
    flush_to_cloud: bool,
    cloud_flush: parking_lot::Mutex<Option<tokio::task::JoinHandle<()>>>,

    video_control_hub: tokio::sync::Mutex<Option<Arc<usbvideo::VideoControlHub>>>,

    #[cfg(target_os = "macos")]
    usbvideo_instances: parking_lot::Mutex<
        Vec<Arc<usbvideo::pipeline::USBVideoManager<usbvideo::osx::CameraMacDriver>>>,
    >,
    #[cfg(target_os = "linux")]
    usbvideo_instances: parking_lot::Mutex<
        Vec<Arc<usbvideo::pipeline::USBVideoManager<usbvideo::linux::CameraLinuxDriver>>>,
    >,
    #[cfg(target_os = "windows")]
    usbvideo_instances: parking_lot::Mutex<
        Vec<Arc<usbvideo::pipeline::USBVideoManager<usbvideo::windows::CameraWindowsDriver>>>,
    >,

    #[cfg(target_os = "linux")]
    hikmicro_thermal_handle: Mutex<Option<hikmicro_thermal::HikmicroThermalHandle>>,

    #[cfg(feature = "ov5647")]
    ov5647_handle: Mutex<Option<ov5647::Ov5647Handle>>,

    #[cfg(windows)]
    st3215_driver: Mutex<Option<Arc<st3215::St3215Driver>>>,
}

struct Engine {
    main_queue: Option<MainQueue>,
    inference: Mutex<Option<inference::Inference>>,
    queues: parking_lot::Mutex<BTreeSet<normfs::QueueId>>,
    snapshot_gate: station_iface::SnapshotGate,
}

/// A cloud-offload section with a bucket turns uploads on; its empty fields
/// fall back to the AWS_* variables. None without a bucket, so an image that
/// ships an empty section still starts; a bucket without an endpoint is an
/// error, not uploads that can never land.
fn cloud_settings(
    config: &station_iface::config::CloudOffloadConfig,
) -> Result<Option<CloudSettings>, String> {
    let get_or_env = |config_val: &str, env_var: &str| -> String {
        if config_val.is_empty() {
            std::env::var(env_var).unwrap_or_default()
        } else {
            config_val.to_string()
        }
    };

    let bucket = get_or_env(&config.bucket, "AWS_S3_BUCKET");
    if bucket.is_empty() {
        return Ok(None);
    }
    let endpoint = get_or_env(
        config.endpoint.as_deref().unwrap_or_default(),
        "AWS_ENDPOINT_URL",
    );
    if endpoint.is_empty() {
        return Err(
            "cloud-offload needs an endpoint: set cloud-offload.endpoint or AWS_ENDPOINT_URL"
                .into(),
        );
    }

    let endpoint = s3_endpoint(&endpoint)?;
    log::info!("Cloud offload enabled for bucket: {}", bucket);
    Ok(Some(
        S3Settings {
            endpoint,
            bucket,
            region: get_or_env(&config.region, "AWS_REGION"),
            access_key: get_or_env(&config.access_key_id, "AWS_ACCESS_KEY_ID"),
            secret_key: get_or_env(&config.secret_access_key, "AWS_SECRET_ACCESS_KEY"),
            prefix: String::new(), // NormFS will use instance_id as prefix automatically
        }
        .into(),
    ))
}

fn s3_endpoint(endpoint: &str) -> Result<String, String> {
    let mut url = url::Url::parse(endpoint).map_err(|_| "S3 endpoint must be a valid HTTPS URL")?;
    if url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "S3 endpoint must use HTTPS and contain no credentials, query or fragment".into(),
        );
    }
    if !url.path().ends_with('/') {
        url.path_segments_mut()
            .map_err(|_| "S3 endpoint must accept path segments")?
            .push("");
    }
    Ok(url.into())
}

/// The bucket settings, and a warning to log once when there is no bucket, so an
/// image that ships without keys still starts.
fn offload_settings(
    mode: NormFsPersistenceMode,
    config: Option<&station_iface::config::CloudOffloadConfig>,
) -> Result<(Option<CloudSettings>, Option<&'static str>), String> {
    if let NormFsPersistenceMode::MemoryOnly = mode {
        return Ok((
            None,
            config.map(|_| "memory-only; cloud-offload is ignored"),
        ));
    }
    let cloud = match config {
        Some(config) => cloud_settings(config)?,
        None => None,
    };
    let warning = match (mode, &cloud, config) {
        (_, Some(_), _) | (NormFsPersistenceMode::Durable, None, None) => None,
        (NormFsPersistenceMode::Durable, None, Some(_)) => {
            Some("cloud-offload has no bucket; queues stay on disk only")
        }
        (NormFsPersistenceMode::CloudOnly, None, Some(_)) => {
            Some("cloud-offload has no bucket; queues stay in memory only")
        }
        (NormFsPersistenceMode::CloudOnly, None, None) => {
            Some("no cloud-offload section; queues stay in memory only")
        }
        (NormFsPersistenceMode::MemoryOnly, ..) => None,
    };
    Ok((cloud, warning))
}

struct UploadSettings<'a> {
    settings: Option<CloudSettings>,
    exclude: &'a [String],
    warning: Option<&'static str>,
}

fn upload_settings(
    mode: NormFsPersistenceMode,
    config: &station_iface::config::Config,
) -> Result<UploadSettings<'_>, Box<dyn std::error::Error>> {
    if matches!(mode, NormFsPersistenceMode::MemoryOnly) {
        return Ok(UploadSettings {
            settings: None,
            exclude: &[],
            warning: config
                .cloud_offload
                .as_ref()
                .map(|_| "memory-only; cloud-offload is ignored"),
        });
    }
    if let Some(cloud) = config.cloud.as_ref().filter(|cloud| cloud.upload) {
        return Ok(UploadSettings {
            settings: Some(
                BearerSettings {
                    endpoint: cloud::parse_origin(&cloud.origin, false)?
                        .join("/s/storage/v1/")?
                        .to_string(),
                    token: cloud.token.clone(),
                    prefix: String::new(),
                }
                .into(),
            ),
            exclude: &cloud.exclude,
            warning: None,
        });
    }
    let (legacy, warning) = offload_settings(mode, config.cloud_offload.as_ref())?;
    Ok(UploadSettings {
        settings: legacy,
        exclude: config
            .cloud_offload
            .as_ref()
            .map_or(&[], |cloud| &cloud.exclude),
        warning,
    })
}

type QueueRule = (&'static str, PoolKind, CompressionType, bool, bool);

fn queue_rules() -> &'static [QueueRule] {
    use CompressionType::{None as Raw, Zstd};
    use PoolKind::{Active, Passive};

    // First match wins on the full queue ID, including the instance prefix.
    &[
        // (pattern, pool, compression, fsync, frames)
        // Before `*video/*`, which would match them.
        ("*/usbvideo/tx", Passive, Zstd, true, false),
        ("*/usbvideo/rx", Passive, Zstd, true, false),
        // Before `*/hikmicro-thermal/*`. Frames refer to these per-session records, so they
        // keep their own pages and are still uploaded when the frames rule is excluded.
        (
            "*/hikmicro-thermal/device-info/*",
            Passive,
            Zstd,
            true,
            false,
        ),
        // Wide records.
        ("*video/*", Active, Raw, false, true),
        ("*/hikmicro-thermal/*", Active, Raw, false, true),
        ("*dmesg/*", Active, Zstd, false, false),
        ("*/inference-states", Active, Zstd, false, false),
        ("*/inference/*", Active, Raw, false, false),
        ("*/*/inference", Active, Raw, false, false),
        ("*/system/rx", Active, Zstd, true, false),
        ("*/st3215/meta", Active, Zstd, true, false),
        // One record holds every built-in URDF.
        ("*/kinematics/models", Active, Zstd, true, false),
        // Streams.
        ("*/st3215/rx", Active, Zstd, true, false),
        ("*/st3215/tx", Active, Zstd, true, false),
        ("*/vesc-trampa/rx", Active, Zstd, true, false),
        ("*/vesc-trampa/tx", Active, Zstd, true, false),
        ("*/yahboom-dogzilla-lite/rx", Active, Zstd, true, false),
        ("*/yahboom-dogzilla-lite/tx", Active, Zstd, true, false),
        ("*/pwm-output/rx", Active, Zstd, true, false),
        ("*/pwm-output/tx", Active, Zstd, true, false),
        ("*/commands", Active, Zstd, true, false),
        ("*/kinematics/results", Active, Zstd, true, false),
        // 1 Hz sensors.
        ("*/arduino-nicla-sense-env/rx", Active, Zstd, true, false),
        ("*/ina226/*/rx", Active, Zstd, true, false),
        (
            "*/airgradient-open-air-o-1pst/*/rx",
            Active,
            Zstd,
            true,
            false,
        ),
        ("*/victron-smartsolar-mppt/*/rx", Active, Zstd, true, false),
        // Rare records.
        ("*/main", Passive, Zstd, true, false),
        ("*/startups", Passive, Zstd, true, false),
        ("*/inference-tags/rx", Passive, Zstd, true, false),
        ("*/motors_mirroring/modes", Passive, Zstd, true, false),
        ("*/wifi-lamp/*/rx", Passive, Zstd, true, false),
        ("*/wifi-lamp/tx", Passive, Zstd, true, false),
    ]
}

fn upload_filter(exclude: &[String]) -> Result<Vec<String>, Box<dyn std::error::Error>> {
    if exclude.is_empty() {
        return Ok(Vec::new());
    }
    let rules = queue_rules();

    if let Some(glob) = exclude
        .iter()
        .find(|glob| !rules.iter().any(|rule| rule.0 == glob.as_str()))
    {
        let patterns: Vec<_> = rules.iter().map(|rule| rule.0).collect();
        return Err(format!(
            "cloud-offload.exclude: '{glob}' is not one of station's queue patterns: {}",
            patterns.join(", ")
        )
        .into());
    }

    Ok(rules
        .iter()
        .map(|&(pattern, _, _, _, _)| {
            if exclude.iter().any(|glob| glob == pattern) {
                pattern.to_owned()
            } else {
                format!("!{pattern}")
            }
        })
        .collect())
}

fn queue_settings(
    persist: Persist,
    frames_persist: Persist,
) -> Result<QueueSettings, Box<dyn std::error::Error>> {
    let rules = queue_rules();
    let patterns = rules
        .iter()
        .map(|&(pattern, pool, compression_type, enable_fsync, frames)| {
            let persist = if frames { frames_persist } else { persist };
            let config = QueueConfig {
                compression_type,
                enable_fsync,
                encryption_type: EncryptionType::Aes,
                pool,
                persist,
            };
            (pattern.to_string(), config)
        })
        .collect();
    let default = QueueConfig {
        persist,
        ..QueueConfig::active() // 4 MiB pages for queues not listed above
    };

    QueueSettings::new(patterns, default).map_err(Into::into)
}

impl station_iface::StationEngine for Engine {
    fn register_queue(
        &self,
        queue_id: &normfs::QueueId,
        queue_data_type: station_iface::iface_proto::drivers::QueueDataType,
        opts: Vec<station_iface::iface_proto::envelope::QueueOpt>,
    ) {
        self.queues.lock().insert(queue_id.clone());
        if let Some(main_queue) = &self.main_queue {
            let _ = main_queue.send_queue_start(queue_id, queue_data_type, opts);
        }

        // Register queue with inference for time synchronization
        if let Some(inference) = self.inference.lock().as_ref() {
            inference.register_queue(queue_id, queue_data_type as i32);
        }
    }

    fn unregister_queue(&self, queue_id: &normfs::QueueId) {
        if let Some(inference) = self.inference.lock().as_ref() {
            inference.unregister_queue(queue_id);
        }
    }

    fn snapshot_gate(&self) -> station_iface::SnapshotGate {
        self.snapshot_gate.clone()
    }
}

impl Station {
    async fn new(args: &Args) -> Result<Self, Box<dyn std::error::Error>> {
        // Create station_data directory if it doesn't exist
        std::fs::create_dir_all(&args.normfs_base_folder)?;

        // Generate app_start_id based on current timestamp
        let app_start_id = normfs_time::app_start_id();

        log::info!("App Start ID: {}", app_start_id);

        // Load configuration
        let config = station_iface::config::Config::load_or_default(&args.config)?;
        log::info!("Loaded configuration from: {:?}", args.config);

        let cloud = config
            .cloud
            .as_ref()
            .map(cloud::Client::new)
            .transpose()?
            .map(Arc::new);
        let (normfs, flush_to_cloud) = Self::initialize_normfs(args, &config).await?;

        log::info!("NormFS instance ID: {}", normfs.get_instance_id());

        Ok(Station {
            cloud,
            normfs,
            config,
            base_path: args.normfs_base_folder.clone(),
            engine: Arc::new(Engine {
                main_queue: None,
                inference: Mutex::new(None),
                queues: parking_lot::Mutex::new(BTreeSet::new()),
                snapshot_gate: station_iface::SnapshotGate::default(),
            }),
            flush_to_cloud,
            cloud_flush: parking_lot::Mutex::new(None),
            video_control_hub: tokio::sync::Mutex::new(None),
            usbvideo_instances: parking_lot::Mutex::new(Vec::new()),
            #[cfg(target_os = "linux")]
            hikmicro_thermal_handle: Mutex::new(None),
            #[cfg(feature = "ov5647")]
            ov5647_handle: Mutex::new(None),
            #[cfg(windows)]
            st3215_driver: Mutex::new(None),
        })
    }

    async fn initialize_normfs(
        args: &Args,
        config: &station_iface::config::Config,
    ) -> Result<(Arc<NormFS>, bool), Box<dyn std::error::Error>> {
        if matches!(args.normfs_persistence_mode, NormFsPersistenceMode::Durable) {
            validate_normfs_file_size(args)?;
        }

        let mut settings = NormFsSettings {
            // Cloud-only keeps the system and connection logs on disk.
            max_disk_usage_per_queue: Some(args.max_queue_disk_size),
            max_memory_usage: args.max_memory_usage,
            mem_page_size: ACTIVE_PAGE_SIZE,
            ..Default::default()
        };
        settings.wal_settings.max_file_size = args.normfs_file_size;
        settings.wal_settings.write_interval = WAL_WRITE_INTERVAL;
        settings.wal_settings.write_buffer_size = settings
            .wal_settings
            .write_buffer_size
            .min(args.normfs_file_size);

        let upload = upload_settings(args.normfs_persistence_mode, config)?;
        settings.live_offload = !matches!(
            args.normfs_persistence_mode,
            NormFsPersistenceMode::MemoryOnly
        );
        settings.cloud_settings = upload.settings;
        settings.cloud_exclude = upload_filter(upload.exclude)?;
        let cloud = settings.cloud_settings.is_some();
        if let Some(warning) = upload.warning {
            log::warn!("{warning}");
        }
        let (persist, frames_persist) = args
            .normfs_persistence_mode
            .persist(cloud || settings.live_offload);
        settings.queue_settings = queue_settings(persist, frames_persist)?;

        let normfs = NormFS::new(args.normfs_base_folder.clone(), settings).await?;

        let flush = matches!(
            args.normfs_persistence_mode,
            NormFsPersistenceMode::CloudOnly
        );
        Ok((Arc::new(normfs), flush))
    }

    async fn start_main_queue(&mut self) -> Result<(), Box<dyn std::error::Error>> {
        let main_queue =
            MainQueue::new(self.normfs.clone(), self.normfs.get_instance_id_bytes()).await?;
        if let Err(e) = main_queue.send_app_start().await {
            log::error!("Failed to record the app start: {}", e);
        }

        if let Some(engine) = Arc::get_mut(&mut self.engine) {
            engine.main_queue = Some(main_queue);
        }
        Ok(())
    }

    async fn start_drivers(&self) -> Result<(), Box<dyn std::error::Error>> {
        if self.config.drivers.system_info {
            sysinfod::start_system_monitor(self.normfs.clone(), self.engine.clone()).await?;
        }

        #[cfg(all(target_os = "linux", feature = "arduino"))]
        if let Some(arduino_nicla_sense_env_config) = &self.config.drivers.arduino_nicla_sense_env {
            if arduino_nicla_sense_env_config.enabled {
                let config = arduino_nicla_sense_env::ArduinoNiclaSenseEnvDriverConfig {
                    poll_interval: arduino_nicla_sense_env_config.poll_interval,
                    boards: arduino_nicla_sense_env_config
                        .boards
                        .iter()
                        .map(
                            |board| arduino_nicla_sense_env::ArduinoNiclaSenseEnvBoardConfig {
                                id: board.id.clone(),
                                i2c_bus: board.i2c_bus,
                            },
                        )
                        .collect(),
                };

                if let Err(error) = arduino_nicla_sense_env::start_arduino_nicla_sense_env_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    log::error!("Failed to start Arduino Nicla Sense Env driver: {}", error);
                }
            } else {
                log::info!("Arduino Nicla Sense Env driver disabled by configuration");
            }
        }

        #[cfg(all(target_os = "linux", not(feature = "arduino")))]
        if self
            .config
            .drivers
            .arduino_nicla_sense_env
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!(
                "Arduino Nicla Sense Env driver requested but not compiled (missing 'arduino' feature)"
            );
        }

        #[cfg(not(target_os = "linux"))]
        if self
            .config
            .drivers
            .arduino_nicla_sense_env
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!("Arduino Nicla Sense Env driver requested but is Linux-only");
        }

        #[cfg(feature = "arduino")]
        if let Some(arduino_nicla_sense_me_config) = &self.config.drivers.arduino_nicla_sense_me {
            if arduino_nicla_sense_me_config.enabled {
                if let Err(error) = arduino_nicla_sense_me::start_arduino_nicla_sense_me_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                )
                .await
                {
                    log::error!("Failed to start Arduino Nicla Sense ME driver: {}", error);
                }
            } else {
                log::info!("Arduino Nicla Sense ME driver disabled by configuration");
            }
        }

        #[cfg(not(feature = "arduino"))]
        if self
            .config
            .drivers
            .arduino_nicla_sense_me
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!(
                "Arduino Nicla Sense ME driver requested but not compiled (missing 'arduino' feature)"
            );
        }

        #[cfg(all(target_os = "linux", feature = "ina226"))]
        if let Some(ina226_config) = &self.config.drivers.ina226 {
            if ina226_config.enabled {
                let config = ina226::Ina226DriverConfig {
                    devices: ina226_config
                        .devices
                        .iter()
                        .map(|device| ina226::Ina226DeviceConfig {
                            id: device.id.clone(),
                            i2c_bus: device.i2c_bus,
                            i2c_address: device.i2c_address,
                            shunt_resistance_ohms: device.shunt_resistance_ohms,
                        })
                        .collect(),
                };

                if let Err(error) =
                    ina226::start_ina226_driver(self.normfs.clone(), self.engine.clone(), config)
                        .await
                {
                    log::error!("Failed to start INA226 driver: {}", error);
                }
            } else {
                log::info!("INA226 driver disabled by configuration");
            }
        }

        #[cfg(all(target_os = "linux", not(feature = "ina226")))]
        if self
            .config
            .drivers
            .ina226
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!("INA226 driver requested but not compiled (missing 'ina226' feature)");
        }

        #[cfg(not(target_os = "linux"))]
        if self
            .config
            .drivers
            .ina226
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!("INA226 driver requested but is Linux-only");
        }

        // Start ST3215 bus if configured
        let st3215_config = if let Some(st3215) = &self.config.drivers.st3215 {
            if st3215.enabled {
                match st3215::start_st3215_driver(self.normfs.clone(), self.engine.clone()).await {
                    Ok(_driver) => {
                        #[cfg(windows)]
                        {
                            *self.st3215_driver.lock() = Some(_driver);
                        }
                        Some(st3215.clone())
                    }
                    Err(e) => {
                        log::error!("Failed to start ST3215 driver: {}", e);
                        None
                    }
                }
            } else {
                None
            }
        } else {
            None
        };

        if let Some(vesc_trampa_config) = &self.config.drivers.vesc_trampa {
            if vesc_trampa_config.enabled {
                let config = vesc_trampa::VescTrampaDriverConfig {
                    port_baud_rate: vesc_trampa_config.port_baud_rate,
                };

                if let Err(e) = vesc_trampa::start_vesc_trampa_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    log::error!("Failed to start VESC Trampa driver: {}", e);
                }
            } else {
                log::info!("VESC Trampa driver disabled by configuration");
            }
        }

        if let Some(pwm_output_config) = &self.config.drivers.pwm_output {
            if pwm_output_config.enabled {
                let config = pwm_output::PwmOutputDriverConfig {
                    device_path: pwm_output_config.device_path.clone(),
                    outputs: pwm_output_config
                        .outputs
                        .iter()
                        .map(|output| pwm_output::PwmOutputDeviceConfig {
                            id: output.id.clone(),
                        })
                        .collect(),
                };

                if let Err(e) = pwm_output::start_pwm_output_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    log::error!("Failed to start PWM output driver: {}", e);
                }
            } else {
                log::info!("PWM output driver disabled by configuration");
            }
        }

        if let Some(wifi_lamp_config) = &self.config.drivers.wifi_lamp {
            if wifi_lamp_config.enabled {
                let config = wifi_lamp::WifiLampDriverConfig {
                    ips: wifi_lamp_config
                        .lamps
                        .iter()
                        .map(|lamp| lamp.ip.clone())
                        .collect(),
                    update_interval: wifi_lamp_config.update_interval,
                };

                if let Err(e) = wifi_lamp::start_wifi_lamp_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    log::error!("Failed to start wifi lamp driver: {}", e);
                }
            } else {
                log::info!("Wifi lamp driver disabled by configuration");
            }
        }

        if let Some(airgradient_config) = &self.config.drivers.airgradient_open_air_o_1pst {
            if airgradient_config.enabled {
                let config = airgradient_open_air_o_1pst::AirGradientOpenAirO1pstDriverConfig {
                    read_timeout: airgradient_config.read_timeout,
                };

                if let Err(e) =
                    airgradient_open_air_o_1pst::start_airgradient_open_air_o_1pst_driver(
                        self.normfs.clone(),
                        self.engine.clone(),
                        config,
                    )
                    .await
                {
                    log::error!("Failed to start AirGradient Open Air O-1PST driver: {}", e);
                }
            } else {
                log::info!("AirGradient Open Air O-1PST driver disabled by configuration");
            }
        }

        if let Some(victron_config) = &self.config.drivers.victron_smartsolar_mppt {
            if victron_config.enabled {
                let config = victron_smartsolar_mppt::VictronSmartSolarMpptDriverConfig {
                    read_timeout: victron_config.read_timeout,
                };

                if let Err(e) = victron_smartsolar_mppt::start_victron_smartsolar_mppt_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    log::error!("Failed to start Victron SmartSolar MPPT driver: {}", e);
                }
            } else {
                log::info!("Victron SmartSolar MPPT driver disabled by configuration");
            }
        }

        if let Some(dmesg_config) = &self.config.drivers.dmesg {
            if dmesg_config.enabled {
                if let Err(e) =
                    dmesg::start_dmesg_driver(self.normfs.clone(), self.engine.clone()).await
                {
                    log::error!("Failed to start dmesg driver: {}", e);
                }
            } else {
                log::info!("dmesg driver disabled by configuration");
            }
        }

        if let Some(st3215) = &st3215_config {
            // Start motors mirroring driver
            let motor_config = motors_mirroring::config::MotorConfig::from(st3215);

            motors_mirroring::start(self.normfs.clone(), self.engine.clone(), motor_config).await?;
        } else {
            log::info!("No motor drivers available for mirroring");
        }

        // Start USB camera monitoring if configured
        if let Some(usb_video) = &self.config.drivers.usb_video {
            if usb_video.enabled {
                match usbvideo::parse_format_preferences(
                    usb_video
                        .formats
                        .iter()
                        .map(|format| format.format.as_str()),
                ) {
                    Ok(formats) => {
                        if usb_video.keyframe_interval.is_zero() {
                            log::warn!("usb-video keyframe-interval 0s; using the default");
                        } else if usb_video.keyframe_interval
                            > usbvideo::codec::KEYFRAME_INTERVAL_MAX
                        {
                            log::warn!(
                                "usb-video keyframe-interval {:?} is above {:?}; using {:?}",
                                usb_video.keyframe_interval,
                                usbvideo::codec::KEYFRAME_INTERVAL_MAX,
                                usbvideo::codec::KEYFRAME_INTERVAL_MAX
                            );
                        }
                        let hub = self.ensure_video_control_hub().await;
                        let usb_instance = usbvideo::start_usbvideo_with_hub(
                            self.normfs.clone(),
                            self.engine.clone(),
                            self.base_path.clone(),
                            usbvideo::USBVideoConfig {
                                resize_target: usb_video.resize_target,
                                formats,
                                frame_skip: usb_video.frame_skip,
                                codec: usb_video.codec.into(),
                                keyframe_interval: usb_video.keyframe_interval,
                            },
                            hub,
                        )
                        .await;
                        self.usbvideo_instances.lock().push(usb_instance);
                    }
                    Err(e) => {
                        // Do not silently fall back to automatic format selection:
                        // a misconfigured format list disables the driver so cameras
                        // are ignored rather than captured with unintended settings.
                        log::error!(
                            "Invalid usb-video.formats {:?}: {}. usb-video driver disabled; cameras ignored (omit formats to use automatic format selection)",
                            usb_video.formats,
                            e
                        );
                    }
                }
            } else {
                log::info!("USB video monitoring disabled by configuration");
            }
        } else {
            log::info!("No USB video configuration found");
        }

        #[cfg(target_os = "linux")]
        if let Some(hikmicro_config) = &self.config.drivers.hikmicro_thermal {
            if hikmicro_config.enabled {
                let config = hikmicro_thermal::HikmicroThermalConfig {
                    frame_timeout: hikmicro_config.frame_timeout,
                    frame_skip: hikmicro_config.frame_skip,
                };

                match hikmicro_thermal::start_hikmicro_thermal(
                    self.normfs.clone(),
                    self.engine.clone(),
                    config,
                )
                .await
                {
                    Ok(handle) => {
                        *self.hikmicro_thermal_handle.lock() = Some(handle);
                        log::info!("HIKMICRO thermal driver started");
                    }
                    Err(e) => log::warn!("Failed to start HIKMICRO thermal driver: {}", e),
                }
            } else {
                log::info!("HIKMICRO thermal driver disabled by configuration");
            }
        } else {
            log::info!("No HIKMICRO thermal configuration found");
        }

        #[cfg(not(target_os = "linux"))]
        if self
            .config
            .drivers
            .hikmicro_thermal
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!("HIKMICRO thermal driver requested but is Linux-only");
        }

        #[cfg(feature = "yahboom-dogzilla-lite")]
        if let Some(yahboom_dogzilla_lite_config) = &self.config.drivers.yahboom_dogzilla_lite {
            if yahboom_dogzilla_lite_config.enabled {
                let simulation = matches!(
                    yahboom_dogzilla_lite_config.mode,
                    station_iface::config::YahboomDogzillaLiteMode::Simulation
                );
                match yahboom_dogzilla_lite::start_yahboom_dogzilla_lite_driver(
                    self.normfs.clone(),
                    self.engine.clone(),
                    simulation,
                )
                .await
                {
                    Ok(_) => {
                        let mode = if simulation { "simulation" } else { "real" };
                        log::info!("Yahboom Dogzilla Lite driver started (mode: {})", mode);
                    }
                    Err(e) => log::warn!("Failed to start Yahboom Dogzilla Lite driver: {}", e),
                }
            } else {
                log::info!("Yahboom Dogzilla Lite driver disabled by configuration");
            }
        } else {
            log::info!("Yahboom Dogzilla Lite driver disabled by configuration");
        }

        #[cfg(not(feature = "yahboom-dogzilla-lite"))]
        if self
            .config
            .drivers
            .yahboom_dogzilla_lite
            .as_ref()
            .is_some_and(|config| config.enabled)
        {
            log::warn!(
                "Yahboom Dogzilla Lite driver requested but not compiled (missing 'yahboom-dogzilla-lite' feature)"
            );
        }

        #[cfg(feature = "ov5647")]
        if let Some(ov5647_config) = &self.config.drivers.ov5647 {
            if ov5647_config.enabled {
                let hub = self.ensure_video_control_hub().await;
                match ov5647::start_ov5647_with_hub(
                    self.normfs.clone(),
                    self.engine.clone(),
                    ov5647_config,
                    "video/ov5647",
                    hub,
                )
                .await
                {
                    Ok(handle) => {
                        *self.ov5647_handle.lock() = Some(handle);
                        log::info!("OV5647 driver started");
                    }
                    Err(e) => log::warn!("Failed to start OV5647 driver: {}", e),
                }
            } else {
                log::info!("OV5647 driver disabled by configuration");
            }
        } else {
            log::info!("No OV5647 configuration found");
        }

        #[cfg(not(feature = "ov5647"))]
        if self
            .config
            .drivers
            .ov5647
            .as_ref()
            .map_or(false, |c| c.enabled)
        {
            log::warn!("OV5647 driver requested but not compiled (missing 'ov5647' feature)");
        }

        match &self.config.inference {
            Some(inference_configs) if !inference_configs.is_empty() => {
                log::info!(
                    "Starting inference driver with {} configurations",
                    inference_configs.len()
                );
                inferences::start(
                    self.normfs.clone(),
                    self.engine.clone(),
                    inference_configs.clone(),
                )
                .await?;
            }
            Some(_) => {
                log::info!("Inference explicitly disabled (empty config)");
            }
            None => {
                // User did not specify inference config, use default normvla
                log::info!("No inference configuration found, using default normvla config");
                let default_config = vec![station_iface::config::Inference::default_normvla()];
                inferences::start(self.normfs.clone(), self.engine.clone(), default_config).await?;
            }
        }

        Ok(())
    }

    async fn start_server(
        &self,
        addr: SocketAddr,
    ) -> Result<tokio::task::JoinHandle<()>, Box<dyn std::error::Error>> {
        let server = bind_retrying("NormFS TCP", addr, || {
            normfs::server::Server::new(addr, self.normfs.clone())
        })
        .await?;
        log::info!("NormFS server listening on {}", addr);

        Ok(tokio::spawn(async move {
            if let Err(e) = server.run().await {
                log::error!("Server error: {}", e);
            }
        }))
    }

    async fn ensure_video_control_hub(&self) -> Arc<usbvideo::VideoControlHub> {
        let mut slot = self.video_control_hub.lock().await;
        if let Some(hub) = slot.as_ref() {
            return hub.clone();
        }
        let hub = usbvideo::VideoControlHub::new(self.normfs.clone(), self.engine.clone()).await;
        *slot = Some(hub.clone());
        hub
    }

    async fn shutdown(&self) -> Result<(), Box<dyn std::error::Error>> {
        log::info!("Stopping USB video instances...");
        let instances_to_stop = {
            let instances = self.usbvideo_instances.lock();
            instances.iter().cloned().collect::<Vec<_>>()
        };
        for instance in instances_to_stop.iter() {
            instance.stop().await;
        }
        log::info!("USB video instances stopped");

        #[cfg(target_os = "linux")]
        if let Some(handle) = self.hikmicro_thermal_handle.lock().take() {
            log::info!("Stopping HIKMICRO thermal driver...");
            handle.stop().await;
            log::info!("HIKMICRO thermal driver stopped");
        }

        #[cfg(feature = "ov5647")]
        let ov5647_handle = self.ov5647_handle.lock().take();
        #[cfg(feature = "ov5647")]
        if let Some(handle) = ov5647_handle {
            log::info!("Stopping OV5647 driver...");
            handle.stop().await;
            log::info!("OV5647 driver stopped");
        }

        let hub = self.video_control_hub.lock().await.take();
        if let Some(hub) = hub {
            hub.stop().await;
        }

        if let Some(flush) = self.cloud_flush.lock().take() {
            flush.abort();
        }

        // Before NormFS: left to close once NormFS refuses their writes, the ports
        // closed in the middle of traffic, and the WCH CH343 driver could hang in it.
        #[cfg(windows)]
        {
            let driver = self.st3215_driver.lock().take();
            if let Some(driver) = driver {
                log::info!("Stopping ST3215 driver...");
                driver.stop(ST3215_STOP_TIMEOUT).await;
            }
        }

        log::info!("Closing NormFS...");

        self.normfs.close().await?;
        log::info!("NormFS closed successfully");

        Ok(())
    }

    /// A page goes to the bucket once it is full, which takes a slow queue hours, all of it
    /// lost on a power cut. Every CLOUD_FLUSH_INTERVAL the open pages go up as they are;
    /// a queue with nothing new since sends nothing. One at a time: in an outage a flush
    /// waits for the bucket, and the next round could not land anyway.
    fn start_cloud_flush(&self) {
        if !self.flush_to_cloud {
            return;
        }
        let normfs = self.normfs.clone();
        let engine = self.engine.clone();
        let own = [
            queues::MAIN_QUEUE_ID,
            inference::QUEUE_ID,
            inference::STARTUPS_QUEUE_ID,
            tags::QUEUE_ID,
        ]
        .map(|queue| normfs.resolve(queue));
        *self.cloud_flush.lock() = Some(tokio::spawn(async move {
            let mut interval = tokio::time::interval(CLOUD_FLUSH_INTERVAL);
            // A round held up by an outage is not followed by a burst of rounds.
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            interval.tick().await;
            loop {
                interval.tick().await;
                let mut queues = engine.queues.lock().clone();
                queues.extend(own.iter().cloned());
                for queue in queues {
                    if let Err(e) = normfs.flush_queue(&queue).await {
                        log::debug!("Flushing {queue} to the bucket: {e}");
                    }
                }
            }
        }));
    }

    async fn start_commands_queue(&self) -> Result<(), Box<dyn std::error::Error>> {
        let queue_id = self.normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        self.normfs.ensure_queue_exists_for_write(&queue_id).await?;
        self.engine.register_queue(
            &queue_id,
            station_iface::iface_proto::drivers::QueueDataType::QdtStationCommands,
            vec![],
        );
        Ok(())
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let args = Args::parse();
    let stop = listen_for_shutdown();
    if args.stop_on_stdin_close {
        stop_when_closed(io::stdin(), stop.clone())?;
    }

    log::info!("Station {}", VERSION);
    log::info!("TCP address: {:?}", args.tcp);
    log::info!("Max queue disk size: {} bytes", args.max_queue_disk_size);
    log::info!("NormFS file size: {} bytes", args.normfs_file_size);
    log::info!("NormFS base folder: {:?}", args.normfs_base_folder);
    log::info!(
        "NormFS persistence mode: {:?}",
        args.normfs_persistence_mode
    );
    log::info!("Configuration file: {:?}", args.config);
    if let Some(path) = &args.static_path {
        log::info!("Static asset override directory: {:?}", path);
    }

    let mut station = Station::new(&args).await?;

    let (mut services, mesh) = match start_station(&mut station, &args).await {
        Ok(services) => services,
        Err(e) => {
            return Err(match shutdown_station(&station, None).await {
                Ok(()) => format!("Startup failed: {e}"),
                Err(close) => format!("Startup failed: {e}; closing station also failed: {close}"),
            }
            .into());
        }
    };

    let result = mesh::run(
        mesh,
        station.normfs.clone(),
        services.mesh_ready.take(),
        services.registrations.clone(),
        wait_for_shutdown(stop),
    )
    .await;
    shutdown_station(&station, Some(services)).await?;
    result?;
    log::info!("Data persisted at: {:?}", args.normfs_base_folder);

    Ok(())
}

async fn wait_for_shutdown(stop: Arc<tokio::sync::Notify>) -> io::Result<()> {
    // On macOS, periodically tick the main run loop for AVFoundation notifications
    // This MUST run on the main thread, so we use select! instead of spawn
    #[cfg(target_os = "macos")]
    {
        let mut interval = tokio::time::interval(tokio::time::Duration::from_millis(100));
        loop {
            tokio::select! {
                _ = interval.tick() => {
                    // Runs on main thread - tick the run loop
                    usbvideo::process_main_run_loop();
                }
                _ = stop.notified() => {
                    log::info!("\nShutting down...");
                    break;
                }
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        stop.notified().await;
        log::info!("\nShutting down...");
    }

    Ok(())
}

/// Registered before startup, so a SIGTERM (the rover's supervisor) or ctrl-c during it
/// stops station cleanly once startup ends; a second one exits at once.
fn listen_for_shutdown() -> Arc<tokio::sync::Notify> {
    let stop = Arc::new(tokio::sync::Notify::new());
    let notify = stop.clone();
    #[cfg(unix)]
    let signals = {
        use tokio::signal::unix::{SignalKind, signal};
        signal(SignalKind::interrupt()).and_then(|i| Ok((i, signal(SignalKind::terminate())?)))
    };
    // Windows ends the process a few seconds after a close or shutdown.
    #[cfg(windows)]
    let signals = {
        use tokio::signal::windows::{ctrl_break, ctrl_c, ctrl_close, ctrl_shutdown};
        ctrl_c().and_then(|c| Ok((c, ctrl_break()?, ctrl_close()?, ctrl_shutdown()?)))
    };
    tokio::spawn(async move {
        #[cfg(windows)]
        let (mut ctrl_c, mut ctrl_break, mut ctrl_close, mut ctrl_shutdown) = match signals {
            Ok(signals) => signals,
            Err(e) => {
                log::error!("Cannot listen for shutdown signals, shutting down: {e}");
                notify.notify_one();
                return;
            }
        };
        #[cfg(unix)]
        let (mut interrupt, mut terminate) = match signals {
            Ok(signals) => signals,
            Err(e) => {
                log::error!("Cannot listen for shutdown signals, shutting down: {e}");
                notify.notify_one();
                return;
            }
        };
        let mut received = 0;
        loop {
            #[cfg(unix)]
            tokio::select! {
                _ = interrupt.recv() => {}
                _ = terminate.recv() => {}
            }
            #[cfg(windows)]
            tokio::select! {
                _ = ctrl_c.recv() => {}
                _ = ctrl_break.recv() => {}
                _ = ctrl_close.recv() => {}
                _ = ctrl_shutdown.recv() => {}
            }
            #[cfg(not(any(unix, windows)))]
            if let Err(e) = tokio::signal::ctrl_c().await {
                log::error!("Cannot listen for ctrl-c, shutting down: {e}");
                notify.notify_one();
                return;
            }
            received += 1;
            if received > 1 {
                log::warn!("Second shutdown signal, exiting without waiting for NormFS to close");
                std::process::exit(1);
            }
            notify.notify_one();
        }
    });
    stop
}

/// On a thread of its own: a read from stdin can't be cancelled, and on a tokio
/// thread it would hold up the exit.
fn stop_when_closed(
    mut input: impl io::Read + Send + 'static,
    stop: Arc<tokio::sync::Notify>,
) -> io::Result<()> {
    std::thread::Builder::new()
        .name("stdin-close".to_string())
        .spawn(move || {
            if let Err(e) = io::copy(&mut input, &mut io::sink()) {
                log::warn!("Reading standard input failed, taken as closed: {e}");
            }
            log::info!("Standard input closed");
            stop.notify_one();
        })?;
    Ok(())
}

struct Services {
    registrations: cloud::Registrations,
    mesh_ready: Option<tokio::sync::oneshot::Sender<ncmesh::MeshAddress>>,
    cloud: Option<tokio::task::JoinHandle<()>>,
    cloud_configuration: tokio::task::JoinHandle<()>,
    server: Option<tokio::task::JoinHandle<()>>,
    web: Option<tokio::task::JoinHandle<()>>,
    web_shutdown: Arc<AtomicBool>,
}

/// Everything after NormFS is open, so a failure still goes through shutdown_station.
async fn start_station(
    station: &mut Station,
    args: &Args,
) -> Result<(Services, Option<normfs::server::mesh::MeshConfig>), Box<dyn std::error::Error>> {
    let mesh = args.mesh.resolve(station.config.mesh.as_ref())?;
    station.start_main_queue().await?;
    log::info!("Main queue started");

    inference::Inference::start_queue(&station.normfs).await?;
    log::info!("Inference queue started");

    station.start_commands_queue().await?;

    tags::start(station.normfs.clone()).await?;

    kinematics::start(&station.normfs, station.engine.as_ref()).await?;
    log::info!("Kinematics queues started");

    let inference =
        inference::Inference::start(station.normfs.clone(), station.engine.snapshot_gate.clone())
            .await;
    *station.engine.inference.lock() = Some(inference);

    // Subscribe before NormFS writes CK_STARTED. Even a Station with no drivers
    // needs a History pointer before the first client connects.
    let connections = station.normfs.resolve(normfs::CONNECTIONS_QUEUE);
    station
        .normfs
        .ensure_queue_exists_for_write(&connections)
        .await?;
    station.engine.register_queue(
        &connections,
        station_proto::drivers::QueueDataType::QdtNormfsConnections,
        vec![],
    );
    station.normfs.start_connection_log().await?;

    station.start_cloud_flush();

    Ok((start_services(station, args, mesh.is_some()).await?, mesh))
}

async fn start_services(
    station: &Station,
    args: &Args,
    mesh_enabled: bool,
) -> Result<Services, Box<dyn std::error::Error>> {
    station.start_drivers().await?;
    log::info!("Drivers started");

    let mut server_handle: Option<tokio::task::JoinHandle<()>> = None;
    if let Some(tcp_addr_str) = args.tcp.as_deref() {
        let tcp_addr: SocketAddr = tcp_addr_str
            .parse()
            .or_else(|_| format!("0.0.0.0:{}", tcp_addr_str).parse())
            .map_err(|e| format!("Invalid address '{}': {}", tcp_addr_str, e))?;

        server_handle = Some(station.start_server(tcp_addr).await?);
    }

    let identity = cloud::StationIdentity::new(&station.normfs, &station.base_path, mesh_enabled);
    let (cloud_updates, cloud_clients) = tokio::sync::watch::channel(station.cloud.clone());
    let configuration = Arc::new(cloud::configuration::Configuration::new(
        args.config.clone(),
        args.normfs_persistence_mode,
        station.normfs.clone(),
        identity.clone(),
        cloud_updates,
        &station.config,
    )?);
    let web_shutdown = Arc::new(AtomicBool::new(false));
    let mut mesh_ready = None;
    let mut web_server_handle: Option<tokio::task::JoinHandle<()>> = None;
    if let Some(web_addr_str) = args.web.as_deref() {
        let web_addr: SocketAddr = web_addr_str
            .parse()
            .or_else(|_| format!("0.0.0.0:{}", web_addr_str).parse())
            .map_err(|e| format!("Invalid address '{}': {}", web_addr_str, e))?;

        let listener = bind_retrying("Web server", web_addr, || {
            tokio::net::TcpListener::bind(web_addr)
        })
        .await?;

        let normfs_clone = station.normfs.clone();
        let web_shutdown_clone = web_shutdown.clone();
        let static_path = args.static_path.clone();
        let enrollment = cloud::enrollment::Enrollment::new(
            args.config.clone(),
            &args.cloud_origin,
            &station.normfs,
        )?
        .with_configuration(configuration.clone());
        let ready = mesh_enabled.then(|| {
            let (tx, rx) = tokio::sync::oneshot::channel();
            mesh_ready = Some(tx);
            rx
        });
        web_server_handle = Some(tokio::spawn(async move {
            let invite = match ready {
                Some(rx) => match rx.await {
                    Ok(address) => Some(address),
                    Err(_) => return,
                },
                None => None,
            };
            if let Err(e) = web::server::start_server(
                listener,
                normfs_clone,
                web_shutdown_clone,
                static_path,
                enrollment,
                invite,
            )
            .await
            {
                log::error!("Web server error: {}", e);
            }
        }));
    }

    let registrations = cloud_clients.clone();
    let cloud = tokio::spawn(async move {
        cloud::run_configured(identity, cloud_clients).await;
    });
    let cloud_configuration = tokio::spawn(async move { configuration.watch().await });
    Ok(Services {
        registrations,
        mesh_ready,
        cloud: Some(cloud),
        cloud_configuration,
        server: server_handle,
        web: web_server_handle,
        web_shutdown,
    })
}

/// Also the exit path of a failed startup.
async fn shutdown_station(
    station: &Station,
    services: Option<Services>,
) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(services) = services {
        services.cloud_configuration.abort();
        let _ = services.cloud_configuration.await;
        if let Some(handle) = services.cloud {
            handle.abort();
            if let Err(error) = handle.await {
                if !error.is_cancelled() {
                    log::error!("Cloud connector task failed: {error}");
                }
            }
        }
        if let Some(handle) = services.web {
            log::info!("Shutting down web server...");
            services.web_shutdown.store(true, Ordering::Relaxed);
            if let Err(e) = handle.await {
                log::error!("Web server shutdown error: {}", e);
            } else {
                log::info!("Web server shut down.");
            }
        }

        if let Some(handle) = services.server {
            log::info!("Shutting down TCP server...");
            handle.abort();
            log::info!("TCP server shut down.");
        }
    }

    if let Some(inference) = station.engine.inference.lock().as_ref() {
        inference.shutdown();
    }

    station.shutdown().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn history_tracks_the_startup_and_following_connection_events() {
        use normfs::{ReadPosition, UintN, connections::Service};
        use prost::Message;

        let dir = tempfile::tempdir().unwrap();
        let config = dir.path().join("station.yaml");
        std::fs::write(&config, "drivers:\n  system-info: false\ninference: []\n").unwrap();
        let mut args = Args::parse_from(["station", "--normfs-persistence-mode", "memory-only"]);
        args.config = config;
        args.normfs_base_folder = dir.path().join("data");
        let mut station = Station::new(&args).await.unwrap();
        let (services, _) = start_station(&mut station, &args).await.unwrap();
        let fs = &station.normfs;
        let connections = fs.resolve(normfs::CONNECTIONS_QUEUE);
        let snapshots = fs.resolve(inference::QUEUE_ID);

        // A quiet Station must have a historical pointer even before the first client.
        let check = async |offset: u64| {
            tokio::time::timeout(std::time::Duration::from_secs(5), async {
                loop {
                    if fs.get_last_id(&snapshots).is_ok() {
                        let (tx, mut rx) = tokio::sync::mpsc::channel(2);
                        fs.read(
                            &snapshots,
                            ReadPosition::ShiftFromTail(UintN::zero()),
                            1,
                            1,
                            tx,
                        )
                        .await
                        .unwrap();
                        let entry = rx.recv().await.unwrap();
                        let frame =
                            station_proto::inference::InferenceRx::decode(entry.data).unwrap();
                        if frame.entries.iter().any(|entry| {
                            entry.queue == connections.as_str()
                                && entry.r#type
                                    == station_proto::drivers::QueueDataType::QdtNormfsConnections
                                        as i32
                                && entry.ptr == UintN::from(offset).value_to_bytes()
                        }) {
                            break;
                        }
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                }
            })
            .await
        };
        let boot = check(0).await;
        let socket = fs.track_socket(Service::Http, None, None).await.unwrap();
        let connected = check(1).await;
        drop(socket);
        let disconnected = check(2).await;
        shutdown_station(&station, Some(services)).await.unwrap();
        boot.expect("startup marker absent from History");
        connected.expect("open absent from History");
        disconnected.expect("close absent from History");
    }

    #[tokio::test]
    async fn closing_the_input_asks_for_a_shutdown() {
        let (reader, writer) = io::pipe().unwrap();
        let stop = Arc::new(tokio::sync::Notify::new());
        stop_when_closed(reader, stop.clone()).unwrap();

        let wait = std::time::Duration::from_millis(100);
        assert!(tokio::time::timeout(wait, stop.notified()).await.is_err());

        drop(writer);
        let wait = std::time::Duration::from_secs(5);
        assert!(tokio::time::timeout(wait, stop.notified()).await.is_ok());
    }

    #[test]
    fn s3_endpoint_preserves_the_path_prefix_and_requires_tls() {
        assert_eq!(
            s3_endpoint("https://s3.example/storage%20gateway").unwrap(),
            "https://s3.example/storage%20gateway/"
        );
        assert!(s3_endpoint("http://s3.example/storage").is_err());
    }

    #[test]
    fn token_upload_selects_one_backend_and_preserves_memory_only() {
        let mut config = station_iface::config::Config::default();
        config.cloud = Some(station_iface::config::CloudConfig {
            origin: "https://cloud.example".into(),
            token: "saved-token".into(),
            name: "Station".into(),
            upload: true,
            exclude: vec!["*/system/rx".into()],
        });
        let selected = upload_settings(NormFsPersistenceMode::CloudOnly, &config).unwrap();
        assert!(selected.warning.is_none());
        assert_eq!(selected.exclude, ["*/system/rx"]);
        let Some(CloudSettings::Bearer(settings)) = selected.settings else {
            panic!("expected Bearer backend")
        };
        assert_eq!(settings.endpoint, "https://cloud.example/s/storage/v1/");
        assert_eq!(settings.token, "saved-token");
        config.cloud_offload = Some(station_iface::config::CloudOffloadConfig {
            bucket: "existing".into(),
            region: "test".into(),
            access_key_id: "test".into(),
            secret_access_key: "test".into(),
            endpoint: Some("https://localhost:9000".into()),
            exclude: vec![],
        });
        assert!(matches!(
            upload_settings(NormFsPersistenceMode::Durable, &config)
                .unwrap()
                .settings,
            Some(CloudSettings::Bearer(_))
        ));
        let memory = upload_settings(NormFsPersistenceMode::MemoryOnly, &config).unwrap();
        assert!(memory.settings.is_none());
        assert!(memory.exclude.is_empty());
        config.cloud.as_mut().unwrap().upload = false;
        assert!(matches!(
            upload_settings(NormFsPersistenceMode::Durable, &config)
                .unwrap()
                .settings,
            Some(CloudSettings::S3(_))
        ));
    }

    fn pool_for(queue_path: &str) -> PoolKind {
        let (persist, frames) = NormFsPersistenceMode::Durable.persist(false);
        queue_settings(persist, frames)
            .unwrap()
            .get_config(queue_path)
            .pool
    }

    fn persist_for(mode: NormFsPersistenceMode, cloud: bool, queue_path: &str) -> Persist {
        let (persist, frames) = mode.persist(cloud);
        queue_settings(persist, frames)
            .unwrap()
            .get_config(queue_path)
            .persist
    }

    #[test]
    fn durable_video_and_thermal_skip_the_wal() {
        for queue in [
            "/inst123/usbvideo/9f86d081884c7d65",
            "/inst123/video/ov5647",
            "/inst123/hikmicro-thermal/E12345",
        ] {
            let persist = persist_for(NormFsPersistenceMode::Durable, true, queue);
            assert_eq!(
                persist,
                Persist {
                    cloud: true,
                    ..Persist::STORE
                },
                "{queue}"
            );
        }
        for queue in [
            "/inst123/usbvideo/tx",
            "/inst123/usbvideo/rx",
            "/inst123/hikmicro-thermal/device-info/E12345",
            "/inst123/st3215/rx",
            "/inst123/new-driver/rx",
        ] {
            let persist = persist_for(NormFsPersistenceMode::Durable, true, queue);
            assert_eq!(
                persist,
                Persist {
                    cloud: true,
                    ..Persist::WAL_STORE
                },
                "{queue}"
            );
        }
    }

    #[test]
    fn cloud_only_applies_to_every_queue() {
        for queue in [
            "/inst123/usbvideo/9f86d081884c7d65",
            "/inst123/hikmicro-thermal/E12345",
            "/inst123/main",
            "/inst123/new-driver/rx",
        ] {
            assert_eq!(
                persist_for(NormFsPersistenceMode::CloudOnly, true, queue),
                Persist::CLOUD,
                "{queue}"
            );
        }
    }

    #[test]
    fn cloud_only_without_a_bucket_keeps_queues_in_memory() {
        let empty = station_iface::config::CloudOffloadConfig {
            bucket: String::new(),
            region: String::new(),
            access_key_id: String::new(),
            secret_access_key: String::new(),
            endpoint: None,
            exclude: Vec::new(),
        };
        for (config, expected) in [
            (
                Some(&empty),
                "cloud-offload has no bucket; queues stay in memory only",
            ),
            (None, "no cloud-offload section; queues stay in memory only"),
        ] {
            let (cloud, warning) =
                offload_settings(NormFsPersistenceMode::CloudOnly, config).unwrap();
            assert!(cloud.is_none());
            assert_eq!(warning, Some(expected));
        }
        let (_, warning) = offload_settings(NormFsPersistenceMode::Durable, None).unwrap();
        assert_eq!(warning, None);
        for queue in [
            "/inst123/usbvideo/9f86d081884c7d65",
            "/inst123/main",
            "/inst123/new-driver/rx",
        ] {
            assert_eq!(
                persist_for(NormFsPersistenceMode::CloudOnly, false, queue),
                Persist::MEMORY,
                "{queue}"
            );
        }
    }

    #[test]
    fn memory_only_keeps_every_queue_in_memory_and_ignores_the_bucket() {
        let config = station_iface::config::CloudOffloadConfig {
            bucket: "rovers".into(),
            region: "eu-west1".into(),
            access_key_id: String::new(),
            secret_access_key: String::new(),
            endpoint: None,
            exclude: Vec::new(),
        };
        let (cloud, warning) =
            offload_settings(NormFsPersistenceMode::MemoryOnly, Some(&config)).unwrap();
        assert!(cloud.is_none());
        assert_eq!(warning, Some("memory-only; cloud-offload is ignored"));
        let (_, warning) = offload_settings(NormFsPersistenceMode::MemoryOnly, None).unwrap();
        assert_eq!(warning, None);
        for queue in [
            "/inst123/usbvideo/9f86d081884c7d65",
            "/inst123/hikmicro-thermal/E12345",
            "/inst123/main",
            "/inst123/new-driver/rx",
        ] {
            assert_eq!(
                persist_for(NormFsPersistenceMode::MemoryOnly, false, queue),
                Persist::MEMORY,
                "{queue}"
            );
        }
    }

    #[test]
    fn wide_records_and_streams_draw_from_the_active_arena() {
        for queue in [
            "/inst123/usbvideo/9f86d081884c7d65",
            "/inst123/video/ov5647",
            "/inst123/hikmicro-thermal/E12345",
            "/inst123/dmesg/rx",
            "/inst123/system/rx",
            "/inst123/st3215/meta",
            "/inst123/kinematics/models",
            "/inst123/inference-states",
            "/inst123/inference/normvla",
            "/inst123/inference/mirroring",
            "/inst123/st3215/inference",
            "/inst123/vesc-trampa/inference",
            "/inst123/yahboom-dogzilla-lite/inference",
            "/inst123/st3215/rx",
            "/inst123/st3215/tx",
            "/inst123/vesc-trampa/rx",
            "/inst123/vesc-trampa/tx",
            "/inst123/yahboom-dogzilla-lite/rx",
            "/inst123/yahboom-dogzilla-lite/tx",
            "/inst123/pwm-output/rx",
            "/inst123/pwm-output/tx",
            "/inst123/commands",
            "/inst123/kinematics/results",
            "/inst123/arduino-nicla-sense-env/rx",
            "/inst123/ina226/i2c-1-0x40/rx",
            "/inst123/airgradient-open-air-o-1pst/usb-1-2/rx",
            "/inst123/victron-smartsolar-mppt/HQ2222ABCDE/rx",
        ] {
            assert_eq!(pool_for(queue), PoolKind::Active, "{queue}");
        }
    }

    #[test]
    fn rare_queues_stay_on_the_passive_arena() {
        for queue in [
            "/inst123/main",
            "/inst123/startups",
            "/inst123/inference-tags/rx",
            "/inst123/motors_mirroring/modes",
            "/inst123/wifi-lamp/192.168.0.56/rx",
            "/inst123/wifi-lamp/tx",
            "/inst123/usbvideo/tx",
            "/inst123/usbvideo/rx",
            "/inst123/hikmicro-thermal/device-info/E12345",
        ] {
            assert_eq!(pool_for(queue), PoolKind::Passive, "{queue}");
        }
    }

    #[test]
    fn upload_filter_preserves_specific_rules_before_broad_exclusions() {
        let filter = upload_filter(&["*video/*".into(), "*/hikmicro-thermal/*".into()]).unwrap();
        let position = |pattern: &str| filter.iter().position(|rule| rule == pattern).unwrap();
        assert!(position("!*/usbvideo/tx") < position("*video/*"));
        assert!(position("!*/usbvideo/rx") < position("*video/*"));
        assert!(position("!*/hikmicro-thermal/device-info/*") < position("*/hikmicro-thermal/*"));
        assert!(upload_filter(&[]).unwrap().is_empty());
    }

    #[test]
    fn exclude_rejects_anything_but_a_rule_pattern() {
        for glob in ["*/rx", "?/main", "*/usbvideo/*", "[video", ""] {
            let Err(err) = upload_filter(&[glob.to_string()]) else {
                panic!("{glob:?} accepted");
            };
            assert!(
                err.to_string()
                    .starts_with(&format!("cloud-offload.exclude: '{glob}' ")),
                "{err}"
            );
        }
    }

    /// A configured inference queue id, or a driver added later, must not be
    /// capped at 32 KiB records for not being listed.
    #[test]
    fn a_queue_the_list_does_not_know_gets_active_pages() {
        for queue in ["/inst123/datasets/normvla", "/inst123/new-driver/rx"] {
            assert_eq!(pool_for(queue), PoolKind::Active, "{queue}");
        }
    }
}
