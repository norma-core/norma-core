use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;

use super::state::ST3215BusCommunicator;
use crate::protocol;
use crate::st3215_proto::{
    st3215_error, st3215_port_stuck, RxEnvelope, St3215Bus, St3215Error, St3215PortStuck,
    St3215SignalType,
};

pub fn convert_error(error: &protocol::Error) -> St3215Error {
    match error {
        protocol::Error::Io {
            error: io_err,
            source_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekIo as i32,
            command_packet: source_packet.clone(),
            response_packet: Bytes::new(),
            description: io_err.to_string(),
            servo: vec![],
        },
        protocol::Error::InvalidHeader {
            header,
            source_packet,
            reply_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekInvalidHeader as i32,
            command_packet: source_packet.clone(),
            response_packet: reply_packet.clone(),
            description: format!("Invalid header: {:?}", header),
            servo: vec![],
        },
        protocol::Error::ChecksumError {
            source_packet,
            reply_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekInvalidChecksum as i32,
            command_packet: source_packet.clone(),
            response_packet: reply_packet.clone(),
            description: "Checksum error".to_string(),
            servo: vec![],
        },
        protocol::Error::Servo {
            errors,
            source_packet,
            response_data,
            ..
        } => {
            let servo_errors: Vec<i32> = errors
                .iter()
                .map(|e| match e {
                    protocol::ServoError::Instruction => {
                        st3215_error::ServoErrorType::SetInstruction as i32
                    }
                    protocol::ServoError::Overload => {
                        st3215_error::ServoErrorType::SetOverload as i32
                    }
                    protocol::ServoError::Checksum => {
                        st3215_error::ServoErrorType::SetChecksum as i32
                    }
                    protocol::ServoError::Range => st3215_error::ServoErrorType::SetRange as i32,
                    protocol::ServoError::Overheat => {
                        st3215_error::ServoErrorType::SetOverheat as i32
                    }
                    protocol::ServoError::AngleLimit => {
                        st3215_error::ServoErrorType::SetAngleLimit as i32
                    }
                    protocol::ServoError::Voltage => {
                        st3215_error::ServoErrorType::SetVoltage as i32
                    }
                })
                .collect();

            St3215Error {
                kind: st3215_error::St3215ErrorKind::SekServoError as i32,
                command_packet: source_packet.clone(),
                response_packet: response_data.clone(),
                description: format!("Servo errors: {:?}", errors),
                servo: servo_errors,
            }
        }
        protocol::Error::MotorIdMismatch {
            expected,
            got,
            source_packet,
            reply_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekMotorIdError as i32,
            command_packet: source_packet.clone(),
            response_packet: reply_packet.clone(),
            description: format!("Motor ID mismatch: expected {}, got {}", expected, got),
            servo: vec![],
        },
        protocol::Error::InvalidData {
            msg,
            source_packet,
            reply_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekInvalidData as i32,
            command_packet: source_packet.clone(),
            response_packet: reply_packet.clone(),
            description: format!("Invalid data: {}", msg),
            servo: vec![],
        },
        protocol::Error::Timeout {
            source_packet,
            reply_packet,
        } => St3215Error {
            kind: st3215_error::St3215ErrorKind::SekTimeout as i32,
            command_packet: source_packet.clone(),
            response_packet: reply_packet.clone(),
            description: "Response timeout".to_string(),
            servo: vec![],
        },
    }
}

pub async fn enqueue_error(
    com: &Arc<ST3215BusCommunicator>,
    bus: &St3215Bus,
    servo_id: u16,
    error: &protocol::Error,
) {
    // Convert the error using the convert_error function
    let converted_error = convert_error(error);

    // Extract data from Servo error variant if present
    let data = match error {
        protocol::Error::Servo { data, .. } => data.clone(),
        _ => Bytes::new(),
    };

    let err = RxEnvelope {
        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
        local_stamp_ns: normfs_time::local_stamp_ns(),
        app_start_id: normfs_time::app_start_id(),
        signal_type: St3215SignalType::St3215Error as i32,
        bus: Some(bus.clone()),
        motor_id: servo_id as u32,

        data,
        command: None,

        error: Some(converted_error),
        port_stuck: None,
    };

    if let Err(e) = com.send_rx(&err).await {
        log::error!("Failed to enqueue ST3215 error: {}", e);
    }
}

/// Tells the log and the rx queue that a port is stuck in the USB-serial driver.
pub async fn report_stuck_port(
    com: &Arc<ST3215BusCommunicator>,
    bus: &St3215Bus,
    stuck: St3215PortStuck,
) {
    log::error!("ST3215 port stuck: {}", stuck.description);

    let envelope = RxEnvelope {
        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
        local_stamp_ns: normfs_time::local_stamp_ns(),
        app_start_id: normfs_time::app_start_id(),
        signal_type: St3215SignalType::St3215PortStuck as i32,
        bus: Some(bus.clone()),
        port_stuck: Some(stuck),
        ..Default::default()
    };
    if let Err(e) = com.send_rx(&envelope).await {
        log::error!("Failed to enqueue ST3215 stuck port signal: {}", e);
    }
}

/// `other_ports` are the ST3215 ports station uses besides `port_name`.
pub fn stuck_open(port_name: &str, waited: Duration, other_ports: Vec<String>) -> St3215PortStuck {
    let advice = if other_ports.is_empty() {
        "Unplug the adapter and plug it in again.".to_string()
    } else {
        format!(
            "Other ST3215 ports in use: {}. Some computers cannot open two adapters on the same USB hub chip: \
             unplug them and put each on its own hub chip or USB port.",
            other_ports.join(", ")
        )
    };
    St3215PortStuck {
        operation: st3215_port_stuck::Operation::PsoOpen as i32,
        waited_ms: waited.as_millis() as u32,
        other_ports,
        description: format!(
            "opening {port_name} has not finished after {:.1} s, the request is stuck in the USB driver or controller. {advice}",
            waited.as_secs_f32()
        ),
    }
}

#[cfg(windows)]
pub fn stuck_close(port_name: &str, waited: Duration, other_ports: Vec<String>) -> St3215PortStuck {
    St3215PortStuck {
        operation: st3215_port_stuck::Operation::PsoClose as i32,
        waited_ms: waited.as_millis() as u32,
        other_ports,
        description: format!(
            "closing {port_name} has not finished after {:.1} s, the request is stuck in the USB driver or controller. \
             The port stays busy until the adapter is unplugged and plugged in again.",
            waited.as_secs_f32()
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stuck_open_names_the_port_and_the_others() {
        let others = vec!["COM6".to_string(), "COM8".to_string()];
        let stuck = stuck_open("COM7", Duration::from_secs(3), others.clone());
        assert_eq!(stuck.operation(), st3215_port_stuck::Operation::PsoOpen);
        assert_eq!(stuck.waited_ms, 3000);
        assert_eq!(stuck.other_ports, others);
        assert!(stuck
            .description
            .starts_with("opening COM7 has not finished after 3.0 s"));
        assert!(stuck.description.contains("ports in use: COM6, COM8."));
    }

    #[test]
    fn stuck_open_of_the_only_port_does_not_blame_a_hub() {
        let stuck = stuck_open("COM7", Duration::from_secs(3), vec![]);
        assert!(stuck.description.contains("plug it in again"));
        assert!(!stuck.description.contains("hub"));
    }
}
