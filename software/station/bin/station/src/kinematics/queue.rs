use super::{
    Avoid, Catalogue, ForwardRequest, JointKind, Model, SolveRequest, SolveResponse, SolveStatus,
};
use crate::station_proto::kinematics as proto;
use anyhow::{Context, Result, ensure};
use bytes::Bytes;
use normfs::NormFS;
use parking_lot::Mutex;
use prost::Message;
use station_iface::iface_proto::{
    commands::StationCommandsPack,
    drivers::{QueueDataType, StationCommandType},
};
use station_iface::{Backpressure, STARTUP_WRITE_TIMEOUT, StationEngine, enqueue_with};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};

pub(crate) const RESULTS_QUEUE_ID: &str = "kinematics/results";
pub(crate) const MODELS_QUEUE_ID: &str = "kinematics/models";
const MAX_WORKERS: usize = 4;
/// Commands waiting for a worker. Later ones are answered with `S_BUSY`.
const MAX_WAITING: usize = 32;

struct Job {
    command_id: Bytes,
    command: proto::Command,
}

struct Results {
    normfs: Arc<NormFS>,
    queue_id: normfs::QueueId,
    runtime: tokio::runtime::Handle,
}

/// Records changes to the catalogue and answers `STC_KINEMATICS_COMMAND` commands.
pub async fn start(normfs: &Arc<NormFS>, engine: &impl StationEngine) -> Result<()> {
    let catalogue = Arc::new(Catalogue::load()?);
    let models_queue_id = normfs.resolve(MODELS_QUEUE_ID);
    normfs
        .ensure_queue_exists_for_write(&models_queue_id)
        .await?;
    engine.register_queue(&models_queue_id, QueueDataType::QdtKinematicsModels, vec![]);
    let models = catalogue.models().map(model_record).collect();
    record_catalogue(normfs, models, &models_queue_id).await?;

    let results = Arc::new(Results {
        normfs: normfs.clone(),
        queue_id: normfs.resolve(RESULTS_QUEUE_ID),
        runtime: tokio::runtime::Handle::current(),
    });
    normfs
        .ensure_queue_exists_for_write(&results.queue_id)
        .await?;
    engine.register_queue(
        &results.queue_id,
        QueueDataType::QdtKinematicsResults,
        vec![],
    );

    let (jobs, waiting) = sync_channel(MAX_WAITING);
    let waiting = Arc::new(Mutex::new(waiting));
    let workers = std::thread::available_parallelism().map_or(1, |count| count.get());
    for index in 0..workers.min(MAX_WORKERS) {
        let (catalogue, results, waiting) = (catalogue.clone(), results.clone(), waiting.clone());
        std::thread::Builder::new()
            .name(format!("kinematics-{index}"))
            .spawn(move || work(&catalogue, &results, &waiting))?;
    }

    let commands_queue_id = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
    normfs.subscribe(
        &commands_queue_id,
        Box::new(move |entries: &[(normfs::UintN, Bytes)]| {
            for (_, data) in entries {
                let pack = match StationCommandsPack::decode(data.as_ref()) {
                    Ok(pack) => pack,
                    Err(e) => {
                        log::error!("Failed to decode StationCommandsPack: {e}");
                        continue;
                    }
                };
                for command in pack.commands {
                    if command.r#type() == StationCommandType::StcKinematicsCommand {
                        accept(&jobs, &results, command.command_id, &command.body);
                    }
                }
            }
            true
        }),
    )?;
    Ok(())
}

/// Appends what turns the stored catalogue into `models`: nothing if they are the same.
async fn record_catalogue(
    normfs: &NormFS,
    models: Vec<proto::Model>,
    models_queue_id: &normfs::QueueId,
) -> Result<()> {
    let stored = stored_models(normfs, models_queue_id).await?;
    let removed = stored
        .keys()
        .filter(|id| models.iter().all(|model| &model.id != *id))
        .map(|id| {
            let model = proto::Model {
                id: id.clone(),
                ..Default::default()
            };
            (proto::ModelEventType::MetRemove, model)
        });
    let added = models
        .iter()
        .filter(|model| stored.get(&model.id) != Some(*model))
        .map(|model| (proto::ModelEventType::MetAdd, model.clone()));
    for (r#type, model) in removed.chain(added) {
        let event = proto::ModelEvent {
            monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
            local_stamp_ns: normfs_time::local_stamp_ns(),
            app_start_id: normfs_time::app_start_id(),
            r#type: r#type as i32,
            model: Some(model),
        };
        normfs
            .enqueue_timeout(
                models_queue_id,
                Bytes::from(event.encode_to_vec()),
                STARTUP_WRITE_TIMEOUT,
            )
            .await?;
    }
    Ok(())
}

/// The catalogue that the entries of the queue describe when replayed in order.
async fn stored_models(
    normfs: &NormFS,
    queue_id: &normfs::QueueId,
) -> Result<BTreeMap<String, proto::Model>> {
    let count = match normfs.get_last_id(queue_id) {
        Ok(last) => last.to_u64().context("too many catalogue entries")? + 1,
        Err(normfs::Error::QueueEmpty) => return Ok(BTreeMap::new()),
        Err(e) => return Err(e.into()),
    };
    let (entries, mut events) = tokio::sync::mpsc::channel(16);
    let position = normfs::ReadPosition::Absolute(normfs::UintN::zero());
    let read = normfs.read(queue_id, position, count, 1, entries);
    let replay = async {
        let mut models = BTreeMap::new();
        while let Some(entry) = events.recv().await {
            let event = proto::ModelEvent::decode(entry.data.as_ref())?;
            let model = event.model.clone().unwrap_or_default();
            match event.r#type() {
                proto::ModelEventType::MetAdd => models.insert(model.id.clone(), model),
                proto::ModelEventType::MetRemove => models.remove(&model.id),
            };
        }
        anyhow::Ok(models)
    };
    let (read, models) = tokio::join!(read, replay);
    let models = models?;
    // A volatile run preserves the next queue ID across restarts, even
    // when no catalogue entries reached a bucket. Republish the built-in
    // catalogue if there is no history to replay.
    let persist = normfs.default_persistence();
    match read {
        Err(normfs::Error::QueueNotFound | normfs::Error::NotFound)
            if !persist.wal && !persist.store && models.is_empty() =>
        {
            Ok(BTreeMap::new())
        }
        result => {
            result?;
            Ok(models)
        }
    }
}

/// Called from a subscriber callback; must not block.
fn accept(jobs: &SyncSender<Job>, results: &Arc<Results>, command_id: Bytes, body: &[u8]) {
    let command = match proto::Command::decode(body) {
        Ok(command) => command,
        Err(e) => {
            let error = format!("invalid kinematics command: {e}");
            return results.publish(unsolved(command_id, "", proto::Status::SRejected, error));
        }
    };
    match jobs.try_send(Job {
        command_id,
        command,
    }) {
        Ok(()) => {}
        Err(TrySendError::Full(job)) => results.publish(unsolved(
            job.command_id,
            &job.command.model_id,
            proto::Status::SBusy,
            String::new(),
        )),
        Err(TrySendError::Disconnected(_)) => log::error!("Kinematics workers have stopped"),
    }
}

fn work(catalogue: &Catalogue, results: &Arc<Results>, waiting: &Mutex<Receiver<Job>>) {
    loop {
        // The lock is released before solving, so the other workers can take the next job.
        let job = waiting.lock().recv();
        let Ok(job) = job else { return };
        results.publish(answer(catalogue, job.command_id, job.command));
    }
}

fn answer(catalogue: &Catalogue, command_id: Bytes, command: proto::Command) -> proto::Result {
    let solved = catalogue
        .get(&command.model_id)
        .ok_or_else(|| anyhow::anyhow!("unknown model ID"))
        .and_then(|model| match command.joints.is_empty() {
            true => model.solve(request(&command)?),
            false => model.forward(forward_request(&command)?),
        });
    match solved {
        Ok(response) => result_record(command_id, response),
        Err(e) => unsolved(
            command_id,
            &command.model_id,
            proto::Status::SRejected,
            e.to_string(),
        ),
    }
}

fn tool_offset(command: &proto::Command) -> Result<Option<[f64; 3]>> {
    match command.tool_offset_m.as_slice() {
        [] => Ok(None),
        values => Ok(Some(<[f64; 3]>::try_from(values).map_err(|_| {
            anyhow::anyhow!("tool_offset_m must have 3 values or none")
        })?)),
    }
}

/// A command with `joints` asks for their pose, and says nothing a solve would take.
fn forward_request(command: &proto::Command) -> Result<ForwardRequest> {
    ensure!(
        command.position_m.is_empty()
            && command.quaternion_xyzw.is_empty()
            && command.seed.is_empty()
            && command.start.is_empty()
            && command.avoid == proto::Avoid::ADefault as i32,
        "joints ask for their pose: position_m, quaternion_xyzw, seed, start and avoid must be left out"
    );
    ensure!(
        command.joints.len() <= super::MAX_JOINTS,
        "too many joint values"
    );
    Ok(ForwardRequest {
        joints: command.joints.clone(),
        tool_offset_m: tool_offset(command)?,
    })
}

fn request(command: &proto::Command) -> Result<SolveRequest> {
    let position_m = <[f64; 3]>::try_from(command.position_m.as_slice())
        .map_err(|_| anyhow::anyhow!("position_m must have 3 values"))?;
    let quaternion_xyzw = match command.quaternion_xyzw.as_slice() {
        [] => None,
        values => Some(
            <[f64; 4]>::try_from(values)
                .map_err(|_| anyhow::anyhow!("quaternion_xyzw must have 4 values or none"))?,
        ),
    };
    let tool_offset_m = tool_offset(command)?;
    let avoid = match proto::Avoid::try_from(command.avoid) {
        Ok(proto::Avoid::ADefault) => None,
        Ok(proto::Avoid::ANone) => Some(Avoid::None),
        Ok(proto::Avoid::ASelf) => Some(Avoid::SelfOnly),
        Ok(proto::Avoid::ASelfAndTable) => Some(Avoid::SelfAndTable),
        Err(_) => anyhow::bail!("unknown avoid value {}", command.avoid),
    };
    let joints = |values: &[f64]| (!values.is_empty()).then(|| values.to_vec());
    ensure!(
        command.seed.len() <= super::MAX_JOINTS && command.start.len() <= super::MAX_JOINTS,
        "too many joint values"
    );
    Ok(SolveRequest {
        position_m,
        quaternion_xyzw,
        seed: joints(&command.seed),
        start: joints(&command.start),
        avoid,
        tool_offset_m,
    })
}

fn stamped(command_id: Bytes, model_id: &str, status: proto::Status) -> proto::Result {
    proto::Result {
        monotonic_stamp_ns: normfs_time::monotonic_stamp_ns(),
        local_stamp_ns: normfs_time::local_stamp_ns(),
        app_start_id: normfs_time::app_start_id(),
        command_id,
        model_id: model_id.to_owned(),
        status: status as i32,
        ..Default::default()
    }
}

fn unsolved(
    command_id: Bytes,
    model_id: &str,
    status: proto::Status,
    error: String,
) -> proto::Result {
    proto::Result {
        error,
        ..stamped(command_id, model_id, status)
    }
}

fn result_record(command_id: Bytes, response: SolveResponse) -> proto::Result {
    let status = match response.status {
        SolveStatus::Converged => proto::Status::SConverged,
        SolveStatus::Collision => proto::Status::SCollision,
        SolveStatus::NoConvergence => proto::Status::SNoConvergence,
        SolveStatus::NumericFailure => proto::Status::SNumericFailure,
        SolveStatus::Pose => proto::Status::SPose,
    };
    proto::Result {
        position_m: response
            .pose
            .map(|pose| pose.position_m.to_vec())
            .unwrap_or_default(),
        quaternion_xyzw: response
            .pose
            .map(|pose| pose.quaternion_xyzw.to_vec())
            .unwrap_or_default(),
        joints: response.joints.unwrap_or_default(),
        position_error_m: response.position_error_m,
        angle_error_rad: response.angle_error_rad,
        iterations: response.iterations,
        collision_checked: response.collision_checked,
        path_checked: response.path_checked,
        collision: response.collision.map(Vec::from).unwrap_or_default(),
        collision_at: response.collision_at,
        ..stamped(command_id, response.model_id, status)
    }
}

fn model_record(model: &Model) -> proto::Model {
    let info = &model.info;
    proto::Model {
        id: info.id.to_owned(),
        name: info.name.clone(),
        base_link: info.base_link.to_owned(),
        tip_link: info.tip_link.to_owned(),
        tip_point_m: info.tip_point.to_vec(),
        comment: info.comment.to_owned(),
        web_path: info.web_path.to_owned(),
        collision_web_path: info.collision_web_path.clone(),
        collision_checked: info.collision_checked,
        joints: info
            .joints
            .iter()
            .map(|joint| proto::Joint {
                name: joint.name.clone(),
                kind: match joint.kind {
                    JointKind::Fixed => proto::JointKind::JkFixed,
                    JointKind::Revolute => proto::JointKind::JkRevolute,
                    JointKind::Prismatic => proto::JointKind::JkPrismatic,
                    JointKind::Unsupported => proto::JointKind::JkUnsupported,
                } as i32,
                lower: joint.lower,
                upper: joint.upper,
            })
            .collect(),
        urdf: model.urdf.to_owned(),
    }
}

impl Results {
    /// Workers and the subscriber callback publish at the same time, and a write that does
    /// not wait is refused while another one is in progress. A task waits without blocking
    /// the callback.
    fn publish(self: &Arc<Self>, result: proto::Result) {
        let results = self.clone();
        self.runtime.spawn(async move {
            let data = Bytes::from(result.encode_to_vec());
            if let Err(e) =
                enqueue_with(&results.normfs, &results.queue_id, data, Backpressure::Keep).await
            {
                log::error!("Failed to publish a kinematics result: {e:?}");
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use normfs::{NormFsSettings, Persist, QueueConfig, QueueSettings};
    use station_iface::iface_proto::commands::DriverCommand;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[derive(Default)]
    struct Registered(Mutex<Vec<(String, QueueDataType)>>);

    impl StationEngine for Registered {
        fn register_queue(
            &self,
            queue_id: &normfs::QueueId,
            queue_data_type: QueueDataType,
            _opts: Vec<station_iface::iface_proto::envelope::QueueOpt>,
        ) {
            self.0
                .lock()
                .push((queue_id.as_str().to_owned(), queue_data_type));
        }
    }

    async fn memory_normfs() -> (tempfile::TempDir, Arc<NormFS>) {
        let dir = tempfile::tempdir().unwrap();
        let pages = QueueConfig {
            persist: Persist::MEMORY,
            ..QueueConfig::active()
        };
        let settings = NormFsSettings {
            queue_settings: QueueSettings::new(vec![], pages).unwrap(),
            ..Default::default()
        };
        let normfs = NormFS::new(dir.path().to_path_buf(), settings)
            .await
            .unwrap();
        (dir, Arc::new(normfs))
    }

    fn follow<T: Message + Default + Send + 'static>(normfs: &NormFS, queue: &str) -> Receiver<T> {
        let (sender, receiver) = channel();
        normfs
            .subscribe(
                &normfs.resolve(queue),
                Box::new(move |entries: &[(normfs::UintN, Bytes)]| {
                    for (_, data) in entries {
                        let _ = sender.send(T::decode(data.as_ref()).unwrap());
                    }
                    true
                }),
            )
            .unwrap();
        receiver
    }

    #[tokio::test]
    async fn republish_after_a_restart_with_only_the_queue_position() {
        for persist in [Persist::MEMORY, Persist::CLOUD] {
            let dir = tempfile::tempdir().unwrap();
            let model = proto::Model {
                id: "local".into(),
                ..Default::default()
            };
            for run in 0..2 {
                let settings = NormFsSettings {
                    live_offload: persist.cloud,
                    queue_settings: QueueSettings::default().with_default_persist(persist),
                    ..Default::default()
                };
                let fs = NormFS::new(dir.path().to_owned(), settings).await.unwrap();
                let queue = fs.resolve(MODELS_QUEUE_ID);
                fs.ensure_queue_exists_for_write(&queue).await.unwrap();
                record_catalogue(&fs, vec![model.clone()], &queue)
                    .await
                    .unwrap();
                assert_eq!(fs.get_last_id(&queue).unwrap().to_u64(), Ok(run));
                fs.close().await.unwrap();
            }
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn publishes_the_catalogue_and_answers_commands_by_id() {
        let (_dir, normfs) = memory_normfs().await;
        let commands = normfs.resolve(station_iface::COMMANDS_QUEUE_ID);
        normfs
            .ensure_queue_exists_for_write(&commands)
            .await
            .unwrap();
        let models_queue = normfs.resolve(MODELS_QUEUE_ID);
        normfs
            .ensure_queue_exists_for_write(&models_queue)
            .await
            .unwrap();
        let published = follow::<proto::ModelEvent>(&normfs, MODELS_QUEUE_ID);
        let engine = Registered::default();
        start(&normfs, &engine).await.unwrap();
        let registered = engine.0.lock().clone();
        assert!(
            registered
                .iter()
                .any(|(id, kind)| id.ends_with(MODELS_QUEUE_ID)
                    && *kind == QueueDataType::QdtKinematicsModels)
        );
        assert!(
            registered
                .iter()
                .any(|(id, kind)| id.ends_with(RESULTS_QUEUE_ID)
                    && *kind == QueueDataType::QdtKinematicsResults)
        );

        let events: Vec<proto::ModelEvent> = published.try_iter().collect();
        assert_eq!(events.len(), 6);
        assert!(events.iter().all(|event| {
            event.r#type() == proto::ModelEventType::MetAdd
                && event.app_start_id == normfs_time::app_start_id()
        }));
        let built_in: Vec<_> = events.into_iter().filter_map(|event| event.model).collect();
        let lamp = built_in.iter().find(|model| model.id == "nc-lamp").unwrap();
        assert_eq!(
            (lamp.base_link.as_str(), lamp.tip_link.as_str()),
            ("base_link", "head")
        );
        assert_eq!(lamp.joints[0].name, "base_yaw");
        assert!(lamp.urdf.starts_with("<?xml"));

        record_catalogue(&normfs, built_in.clone(), &models_queue)
            .await
            .unwrap();
        assert!(published.try_recv().is_err(), "an unchanged catalogue");

        let mut changed: Vec<_> = built_in
            .iter()
            .filter(|model| model.id != "nc-lamp")
            .cloned()
            .collect();
        changed[0].tip_link = "elsewhere".into();
        record_catalogue(&normfs, changed.clone(), &models_queue)
            .await
            .unwrap();
        let events: Vec<_> = published
            .try_iter()
            .map(|event| (event.r#type(), event.model.unwrap()))
            .collect();
        let gone = proto::Model {
            id: "nc-lamp".into(),
            ..Default::default()
        };
        assert_eq!(
            events,
            [
                (proto::ModelEventType::MetRemove, gone),
                (proto::ModelEventType::MetAdd, changed[0].clone()),
            ]
        );
        let replayed = stored_models(&normfs, &models_queue).await.unwrap();
        assert_eq!(replayed.into_values().collect::<Vec<_>>(), changed);

        let results = follow::<proto::Result>(&normfs, RESULTS_QUEUE_ID);
        // The known lamp pose uses only the shoulder rotation. The downstream offsets along X
        // and the light's centre, 5 mm along X and 89.5 mm along -Z of the head, rotate by it.
        let shoulder: f64 = 0.610865;
        let seed = vec![0., shoulder, 0., 0., 0.];
        let lamp_command = |position_m: Vec<f64>| proto::Command {
            model_id: "nc-lamp".into(),
            position_m,
            seed: seed.clone(),
            ..Default::default()
        };
        let sent = [
            lamp_command(vec![
                -0.031 + 0.3403 * shoulder.cos() + 0.0895 * shoulder.sin(),
                0.,
                0.10826 + 0.3403 * shoulder.sin() - 0.0895 * shoulder.cos(),
            ]),
            lamp_command(vec![20., 0., 0.]),
            lamp_command(vec![0., 0.]),
            proto::Command {
                quaternion_xyzw: vec![0.; 4],
                ..lamp_command(vec![0.; 3])
            },
            proto::Command {
                seed: vec![0.],
                ..lamp_command(vec![0.; 3])
            },
            proto::Command {
                model_id: "missing".into(),
                ..lamp_command(vec![0.; 3])
            },
            proto::Command {
                tool_offset_m: vec![0.1],
                ..lamp_command(vec![0.; 3])
            },
        ];
        let mut pack = StationCommandsPack {
            commands: sent
                .iter()
                .enumerate()
                .map(|(index, command)| DriverCommand {
                    command_id: Bytes::from(vec![index as u8]),
                    r#type: StationCommandType::StcKinematicsCommand as i32,
                    body: Bytes::from(command.encode_to_vec()),
                })
                .collect(),
            ..Default::default()
        };
        pack.commands.push(DriverCommand {
            command_id: Bytes::from_static(b"undecodable"),
            r#type: StationCommandType::StcKinematicsCommand as i32,
            body: Bytes::from_static(&[0xff]),
        });
        pack.commands.push(DriverCommand {
            command_id: Bytes::from_static(b"other driver"),
            r#type: StationCommandType::StcSt3215Command as i32,
            body: Bytes::new(),
        });
        normfs
            .try_enqueue(&commands, Bytes::from(pack.encode_to_vec()))
            .unwrap();

        let mut answers = std::collections::BTreeMap::new();
        while answers.len() < sent.len() + 1 {
            let result = results
                .recv_timeout(Duration::from_secs(30))
                .unwrap_or_else(|_| panic!("answered so far: {:?}", answers.keys()));
            assert!(
                answers.insert(result.command_id.to_vec(), result).is_none(),
                "one result per command"
            );
        }
        assert!(results.recv_timeout(Duration::from_millis(200)).is_err());

        let converged = &answers[&vec![0]];
        assert_eq!(converged.status(), proto::Status::SConverged);
        assert_eq!(converged.model_id, "nc-lamp");
        assert_eq!(converged.joints, seed);
        assert!(converged.position_error_m.is_some() && converged.angle_error_rad.is_none());
        assert!(converged.error.is_empty() && converged.collision.is_empty());
        assert!(converged.collision_checked && !converged.path_checked);

        let unreachable = &answers[&vec![1]];
        assert_eq!(unreachable.status(), proto::Status::SNoConvergence);
        assert!(unreachable.joints.is_empty());

        for (id, error) in [
            (vec![2], "position_m must have 3 values"),
            (vec![3], "quaternion must have unit length"),
            (vec![4], "seed must have 5 values"),
            (vec![5], "unknown model ID"),
            (vec![6], "tool_offset_m must have 3 values or none"),
        ] {
            assert_eq!(answers[&id].status(), proto::Status::SRejected, "{id:?}");
            assert_eq!(answers[&id].error, error);
            assert!(answers[&id].joints.is_empty());
        }
        let undecodable = &answers[b"undecodable".as_slice()];
        assert_eq!(undecodable.status(), proto::Status::SRejected);
        assert!(undecodable.error.starts_with("invalid kinematics command"));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_command_that_cannot_wait_is_answered_busy() {
        let (_dir, normfs) = memory_normfs().await;
        let results = Arc::new(Results {
            normfs: normfs.clone(),
            queue_id: normfs.resolve(RESULTS_QUEUE_ID),
            runtime: tokio::runtime::Handle::current(),
        });
        normfs
            .ensure_queue_exists_for_write(&results.queue_id)
            .await
            .unwrap();
        let published = follow::<proto::Result>(&normfs, RESULTS_QUEUE_ID);
        // No worker is receiving, so a channel without capacity refuses every job.
        let (jobs, _waiting) = sync_channel(0);
        let command = proto::Command {
            model_id: "nc-lamp".into(),
            ..Default::default()
        };
        accept(
            &jobs,
            &results,
            Bytes::from_static(b"late"),
            &command.encode_to_vec(),
        );
        let result = published.recv_timeout(Duration::from_secs(30)).unwrap();
        assert_eq!(result.status(), proto::Status::SBusy);
        assert_eq!(result.command_id.as_ref(), b"late");
        assert_eq!(result.model_id, "nc-lamp");
    }

    #[test]
    fn answers_joints_with_their_pose_and_refuses_them_beside_a_target() {
        let catalogue = Catalogue::load().unwrap();
        let joints = vec![0.1, -0.2, 0.3, 0.2, -0.1];
        let command = proto::Command {
            model_id: "so101-follower".into(),
            joints: joints.clone(),
            ..Default::default()
        };
        let result = answer(&catalogue, Bytes::from_static(b"pose"), command.clone());
        assert_eq!(result.status(), proto::Status::SPose, "{}", result.error);
        assert_eq!(result.joints, joints);
        assert_eq!(result.position_m.len(), 3);
        let norm = result.quaternion_xyzw.iter().map(|v| v * v).sum::<f64>();
        assert_eq!(result.quaternion_xyzw.len(), 4);
        assert!((norm - 1.).abs() < 1e-12);
        assert!(!result.collision_checked && !result.path_checked);

        // The pose it answers is a target the same joints solve.
        let solved = answer(
            &catalogue,
            Bytes::from_static(b"back"),
            proto::Command {
                model_id: "so101-follower".into(),
                position_m: result.position_m.clone(),
                quaternion_xyzw: result.quaternion_xyzw.clone(),
                seed: joints.clone(),
                avoid: proto::Avoid::ANone as i32,
                ..Default::default()
            },
        );
        assert_eq!(solved.status(), proto::Status::SConverged);
        assert_eq!(solved.joints, joints);
        assert_eq!(solved.position_m, result.position_m);
        assert_eq!(solved.quaternion_xyzw, result.quaternion_xyzw);

        for mixed in [
            proto::Command {
                position_m: vec![0.; 3],
                ..command.clone()
            },
            proto::Command {
                seed: joints.clone(),
                ..command.clone()
            },
            proto::Command {
                avoid: proto::Avoid::ANone as i32,
                ..command.clone()
            },
        ] {
            let refused = answer(&catalogue, Bytes::from_static(b"mixed"), mixed);
            assert_eq!(refused.status(), proto::Status::SRejected);
            assert!(refused.error.starts_with("joints ask for their pose"));
            assert!(refused.position_m.is_empty() && refused.joints.is_empty());
        }
    }

    #[test]
    fn maps_every_avoid_value_and_rejects_unknown_ones() {
        let command = |avoid| proto::Command {
            position_m: vec![0.; 3],
            avoid,
            ..Default::default()
        };
        for (value, expected) in [
            (proto::Avoid::ADefault, None),
            (proto::Avoid::ANone, Some(Avoid::None)),
            (proto::Avoid::ASelf, Some(Avoid::SelfOnly)),
            (proto::Avoid::ASelfAndTable, Some(Avoid::SelfAndTable)),
        ] {
            assert_eq!(request(&command(value as i32)).unwrap().avoid, expected);
        }
        assert!(request(&command(99)).is_err());
    }
}
