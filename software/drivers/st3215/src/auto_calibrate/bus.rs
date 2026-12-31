//! Seam between the calibration logic and the motor bus.
//!
//! The calibrators only need four things from the outside world: send a
//! command, publish progress, reset the stored bounds and read a clock. The
//! real driver provides them through [`ST3215BusCommunicator`]; the simulator
//! (tests only) provides its own implementation running on virtual time.
//! Motor state still arrives through a `watch::Receiver<InferenceState>` and
//! the stop request through an `Arc<AtomicBool>`, as before.

use crate::st3215_proto::TxEnvelope;
use crate::state::{CalibrationStatus, ST3215BusCommunicator};

pub trait CalibrationBus: Send + Sync {
    /// Queue a command for the bus. Must not block for long (the real bus waits up to a
    /// second for a busy command queue).
    fn send_tx(&self, envelope: &TxEnvelope);

    /// Publish calibration progress for the UI.
    fn update_calibration_progress(
        &self,
        bus_serial: &str,
        current_step: u32,
        total_steps: u32,
        phase: &str,
        status: CalibrationStatus,
        error_message: Option<&str>,
    );

    /// Replace the warnings of the running calibration (shown next to its progress).
    fn set_calibration_warnings(&self, bus_serial: &str, warnings: &[String]);

    /// Forget previously stored motor bounds of this bus.
    fn reset_bounds(&self, bus_serial: &str);

    /// Clock that motor state stamps (`MotorState::monotonic_stamp_ns`) use.
    fn monotonic_stamp_ns(&self) -> u64 {
        normfs_time::monotonic_stamp_ns()
    }
}

impl CalibrationBus for ST3215BusCommunicator {
    fn send_tx(&self, envelope: &TxEnvelope) {
        // (The calibration runs in its own task, not in a callback of the command queue.)
        ST3215BusCommunicator::send_tx_retrying(self, envelope)
    }

    fn update_calibration_progress(
        &self,
        bus_serial: &str,
        current_step: u32,
        total_steps: u32,
        phase: &str,
        status: CalibrationStatus,
        error_message: Option<&str>,
    ) {
        ST3215BusCommunicator::update_calibration_progress(
            self,
            bus_serial,
            current_step,
            total_steps,
            phase,
            status,
            error_message,
        )
    }

    fn set_calibration_warnings(&self, bus_serial: &str, warnings: &[String]) {
        ST3215BusCommunicator::set_calibration_warnings(self, bus_serial, warnings)
    }

    fn reset_bounds(&self, bus_serial: &str) {
        ST3215BusCommunicator::reset_bounds(self, bus_serial)
    }
}
