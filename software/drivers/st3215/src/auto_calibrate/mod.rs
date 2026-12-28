/// Auto-calibration for ST3215 motors
///
/// Calibrates motor physical range by sweeping to limits and detecting stalls.
/// Handles register boundary conditions by adjusting the offset (midpoint) value.
use crate::port::{MAX_MOTORS_CNT, ST3215_COMMAND_TIMEOUT_MS};
use crate::protocol::{self};
use bytes::Bytes;
use std::sync::atomic::Ordering;

pub mod bus;
pub mod calibrator;
mod elrobot;
mod elrobot_any_pose;
pub mod elrobot_model;
#[cfg(test)]
mod sim;
mod so101;

/// Which ElRobot (8 motor) calibration runs.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ElrobotAlgorithm {
    /// Works from any start pose (`elrobot_any_pose.rs`).
    AnyPose,
    /// The old fixed 33-step script; needs the folded start pose (`elrobot.rs`).
    FixedScript,
}

/// Environment variable that picks the ElRobot calibration: `any-pose` or `fixed`.
/// It is read each time a calibration starts.
pub const ELROBOT_ALGORITHM_ENV: &str = "ST3215_ELROBOT_CALIBRATION";

/// The default. It stays on the old script while the any-pose calibration is still being
/// tested: it has run on a real follower and a real leader (see the comments in
/// `elrobot_any_pose.rs`), and in the simulator it passes on the 12 V follower and most 7 V
/// leader starts, but a 1:147 leader can still fall while it stands up (`sim/tests.rs`).
/// Leaders below 6 V stop before moving.
pub const ELROBOT_ALGORITHM_DEFAULT: ElrobotAlgorithm = ElrobotAlgorithm::FixedScript;

impl ElrobotAlgorithm {
    /// Parses the value of `ELROBOT_ALGORITHM_ENV`. Unknown values give `None`.
    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().replace('_', "-").as_str() {
            "any-pose" | "anypose" | "any" | "new" => Some(Self::AnyPose),
            "fixed" | "fixed-script" | "old" => Some(Self::FixedScript),
            _ => None,
        }
    }

    /// The algorithm for this calibration: the environment variable, else the default.
    pub fn from_env() -> Self {
        match std::env::var(ELROBOT_ALGORITHM_ENV) {
            Ok(v) if !v.trim().is_empty() => Self::parse(&v).unwrap_or_else(|| {
                log::warn!(
                    "{}={:?} is not known (use any-pose or fixed); using {:?}",
                    ELROBOT_ALGORITHM_ENV,
                    v,
                    ELROBOT_ALGORITHM_DEFAULT
                );
                ELROBOT_ALGORITHM_DEFAULT
            }),
            _ => ELROBOT_ALGORITHM_DEFAULT,
        }
    }
}

/// Main auto-calibration entry point
///
/// Detects robot type and applies appropriate calibration strategy
/// Returns Some(stop_flag) for auto-calibration (SO101), None for default calibration
pub async fn calibrate(
    port: &mut tokio_serial::SerialStream,
    bus_info: &crate::st3215_proto::St3215Bus,
    meta: &crate::port_meta::St3215PortMeta,
) -> Result<Option<std::sync::Arc<std::sync::atomic::AtomicBool>>, protocol::Error> {
    log::info!(
        "Starting auto-calibration sequence for bus {}",
        bus_info.serial_number
    );

    // Search for motors on the bus
    let mut found_motors = Vec::new();
    for motor_id in 1..=MAX_MOTORS_CNT {
        let ping_req = protocol::ST3215Request::Ping { motor: motor_id };
        if ping_req
            .async_readwrite(port, ST3215_COMMAND_TIMEOUT_MS)
            .await
            .is_ok()
        {
            found_motors.push(motor_id);
        }
    }

    if found_motors.is_empty() {
        log::warn!("No motors found on bus");
        return Ok(None);
    }

    log::info!("Found {} motor(s): {:?}", found_motors.len(), found_motors);

    // Detect robot type and apply appropriate calibration
    let is_so101_6 =
        found_motors.len() == 6 && found_motors.iter().all(|&id| (1..=6).contains(&id));

    let is_elrobot_8 =
        found_motors.len() == 8 && found_motors.iter().all(|&id| (1..=8).contains(&id));

    if is_so101_6 {
        let comm = meta.get_communicator().clone();

        // Check if calibration is already in progress and signal it to stop
        if let Some(existing_stop_flag) = comm.get_calibration_stop(&bus_info.serial_number) {
            log::info!(
                "Stopping existing calibration for bus {}",
                bus_info.serial_number
            );
            existing_stop_flag.store(true, Ordering::Relaxed);
        }

        let stop_flag = so101::auto_calibrate(bus_info.serial_number.clone(), comm.clone())
            .await
            .map_err(|e| protocol::Error::InvalidData {
                msg: format!("Auto-calibration failed: {}", e),
                source_packet: Bytes::new(),
                reply_packet: Bytes::new(),
            })?;

        // Store the stop flag in the communicator
        comm.set_calibration_stop(&bus_info.serial_number, stop_flag.clone());
        Ok(Some(stop_flag))
    } else if is_elrobot_8 {
        let comm = meta.get_communicator().clone();

        if let Some(existing_stop_flag) = comm.get_calibration_stop(&bus_info.serial_number) {
            log::info!(
                "Stopping existing calibration for bus {}",
                bus_info.serial_number
            );
            existing_stop_flag.store(true, Ordering::Relaxed);
        }

        let algorithm = ElrobotAlgorithm::from_env();
        log::info!(
            "ElRobot calibration: {:?} (set {} to change)",
            algorithm,
            ELROBOT_ALGORITHM_ENV
        );
        let started = match algorithm {
            ElrobotAlgorithm::AnyPose => {
                elrobot_any_pose::auto_calibrate(bus_info.serial_number.clone(), comm.clone()).await
            }
            ElrobotAlgorithm::FixedScript => {
                elrobot::auto_calibrate(bus_info.serial_number.clone(), found_motors, comm.clone())
                    .await
            }
        };
        let stop_flag = started.map_err(|e| protocol::Error::InvalidData {
            msg: format!("Auto-calibration failed: {}", e),
            source_packet: Bytes::new(),
            reply_packet: Bytes::new(),
        })?;

        comm.set_calibration_stop(&bus_info.serial_number, stop_flag.clone());
        Ok(Some(stop_flag))
    } else {
        Ok(None)
    }
}
#[cfg(test)]
mod algorithm_tests {
    use super::ElrobotAlgorithm;

    #[test]
    fn parses_the_algorithm_names() {
        assert_eq!(
            ElrobotAlgorithm::parse("any-pose"),
            Some(ElrobotAlgorithm::AnyPose)
        );
        assert_eq!(
            ElrobotAlgorithm::parse(" ANY_POSE "),
            Some(ElrobotAlgorithm::AnyPose)
        );
        assert_eq!(
            ElrobotAlgorithm::parse("fixed"),
            Some(ElrobotAlgorithm::FixedScript)
        );
        assert_eq!(
            ElrobotAlgorithm::parse("old"),
            Some(ElrobotAlgorithm::FixedScript)
        );
        assert_eq!(ElrobotAlgorithm::parse("fast"), None);
    }
}
