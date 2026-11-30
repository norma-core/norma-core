use crate::yahboom_dogzilla_lite_proto::{
    self, InferenceState, RxEnvelope, TxEnvelope, YahboomDogzillaLiteDevice,
    YahboomDogzillaLiteSignalType,
};
use bytes::{Bytes, BytesMut};
use log::warn;
use normfs::NormFS;
use prost::Message;
use station_iface::{Backpressure, SnapshotGate, try_enqueue_with};
use std::sync::Arc;

type SendResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub(crate) struct YahboomDogzillaLiteCommunicator {
    pub(crate) normfs: Arc<NormFS>,
    pub(crate) rx_queue_id: normfs::QueueId,
    pub(crate) tx_queue_id: normfs::QueueId,
    pub(crate) inference_queue_id: normfs::QueueId,
    inference_states_queue_id: normfs::QueueId,
    state: Arc<parking_lot::RwLock<InferenceState>>,
    snapshot_gate: SnapshotGate,
}

impl YahboomDogzillaLiteCommunicator {
    pub(crate) async fn new(
        normfs: Arc<NormFS>,
        rx_queue_id: normfs::QueueId,
        tx_queue_id: normfs::QueueId,
        inference_queue_id: normfs::QueueId,
        snapshot_gate: SnapshotGate,
    ) -> Result<Self, normfs::Error> {
        let inference_states_queue_id = normfs.resolve("inference-states");
        normfs.ensure_queue_exists_for_write(&rx_queue_id).await?;
        normfs.ensure_queue_exists_for_write(&tx_queue_id).await?;
        normfs
            .ensure_queue_exists_for_write(&inference_queue_id)
            .await?;
        Ok(Self {
            normfs,
            rx_queue_id,
            tx_queue_id,
            inference_queue_id,
            inference_states_queue_id,
            state: Arc::new(parking_lot::RwLock::new(InferenceState::default())),
            snapshot_gate,
        })
    }

    fn rx_policy(signal_type: i32) -> Backpressure {
        match YahboomDogzillaLiteSignalType::try_from(signal_type) {
            Ok(YahboomDogzillaLiteSignalType::YahboomDogzillaLiteStatusUpdate) => {
                Backpressure::Skip
            }
            _ => Backpressure::Keep,
        }
    }

    /// The command path runs inside the tx subscriber callback; nothing here blocks.
    /// A skipped record does not update the inference state.
    pub(crate) fn send_rx(&self, envelope: &RxEnvelope) -> SendResult<()> {
        let policy = Self::rx_policy(envelope.signal_type);
        // Neither write waits, so the record and its inference state always go out as one
        // snapshot.
        let _hold = self.snapshot_gate.hold();
        match self
            .normfs
            .try_enqueue(&self.rx_queue_id, Self::encode(envelope)?)
        {
            Ok(_) => {}
            Err(normfs::Error::WouldBlock) if policy == Backpressure::Skip => return Ok(()),
            Err(e) => return Err(e.into()),
        }
        if let Err(e) = self.update_state(envelope, policy) {
            warn!(
                "Failed to update YAHBOOM_DOGZILLA_LITE inference state: {}",
                e
            );
        }
        Ok(())
    }

    pub(crate) fn send_tx(&self, envelope: &TxEnvelope) -> SendResult<()> {
        try_enqueue_with(
            &self.normfs,
            &self.tx_queue_id,
            Self::encode(envelope)?,
            Backpressure::Keep,
        )?;
        Ok(())
    }

    fn encode<M: Message>(envelope: &M) -> SendResult<Bytes> {
        let mut buf = Vec::new();
        envelope.encode(&mut buf)?;
        Ok(Bytes::from(buf))
    }

    fn add_device(&self, device: &YahboomDogzillaLiteDevice, envelope: &RxEnvelope) {
        let mut state = self.state.write();
        if let Some(device_state) = state
            .devices
            .iter_mut()
            .find(|d| d.device.as_ref().map(|d| &d.port_name) == Some(&device.port_name))
        {
            device_state.device = Some(device.clone());
            device_state.monotonic_stamp_ns = envelope.monotonic_stamp_ns;
            device_state.system_stamp_ns = envelope.local_stamp_ns;
            device_state.is_connected = true;
            return;
        }

        state
            .devices
            .push(yahboom_dogzilla_lite_proto::inference_state::DeviceState {
                device: Some(device.clone()),
                status: None,
                monotonic_stamp_ns: envelope.monotonic_stamp_ns,
                system_stamp_ns: envelope.local_stamp_ns,
                is_connected: true,
            });
    }

    fn disconnect_device(&self, device: &YahboomDogzillaLiteDevice, envelope: &RxEnvelope) {
        let mut state = self.state.write();
        if let Some(device_state) = state
            .devices
            .iter_mut()
            .find(|d| d.device.as_ref().map(|d| &d.port_name) == Some(&device.port_name))
        {
            device_state.device = Some(device.clone());
            device_state.monotonic_stamp_ns = envelope.monotonic_stamp_ns;
            device_state.system_stamp_ns = envelope.local_stamp_ns;
            device_state.is_connected = false;
        }
    }

    fn update_device_status(&self, envelope: &RxEnvelope) {
        let device = match &envelope.device {
            Some(d) => d,
            None => return,
        };

        let mut state = self.state.write();
        if let Some(device_state) = state
            .devices
            .iter_mut()
            .find(|d| d.device.as_ref().map(|d| &d.port_name) == Some(&device.port_name))
        {
            device_state.monotonic_stamp_ns = envelope.monotonic_stamp_ns;
            device_state.system_stamp_ns = envelope.local_stamp_ns;
            device_state.status = envelope.status.clone();
            device_state.is_connected = true;
        }
    }

    fn update_state(&self, envelope: &RxEnvelope, policy: Backpressure) -> SendResult<()> {
        let device = match &envelope.device {
            Some(d) => d,
            None => return Ok(()),
        };

        match YahboomDogzillaLiteSignalType::try_from(envelope.signal_type) {
            Ok(YahboomDogzillaLiteSignalType::YahboomDogzillaLiteConnected) => {
                self.add_device(device, envelope)
            }
            Ok(YahboomDogzillaLiteSignalType::YahboomDogzillaLiteDisconnected) => {
                self.disconnect_device(device, envelope)
            }
            Ok(
                YahboomDogzillaLiteSignalType::YahboomDogzillaLiteStatusUpdate
                | YahboomDogzillaLiteSignalType::YahboomDogzillaLiteError,
            ) => {
                self.update_device_status(envelope);
            }
            _ => {}
        }

        {
            let mut state = self.state.write();
            state.last_inference_queue_ptr = self.get_last_inference_id_bytes().to_vec();
        }

        self.publish_state(policy)
    }

    fn publish_state(&self, policy: Backpressure) -> SendResult<()> {
        let mut buf = Vec::new();
        {
            let state = self.state.read();
            state.encode(&mut buf)?;
        }
        try_enqueue_with(
            &self.normfs,
            &self.inference_queue_id,
            Bytes::from(buf),
            policy,
        )?;
        Ok(())
    }

    fn get_last_inference_id_bytes(&self) -> Bytes {
        match self.normfs.get_last_id(&self.inference_states_queue_id) {
            Ok(id) => {
                let mut ptr_data = BytesMut::new();
                id.write_value_to_buffer(&mut ptr_data);
                ptr_data.freeze()
            }
            Err(e) => {
                warn!(
                    "Failed to get last inference ID from queue inference-states: {}",
                    e,
                );
                Bytes::new()
            }
        }
    }
}
