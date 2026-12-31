//! Runs one simulated calibration ("trial") and checks the result against the
//! simulator's ground truth; plus the Monte-Carlo runner and its report table.

use super::bus::{SimBus, SIM_SERIAL};
use super::check::CheckConfig;
use super::world::{supply_profiles, Rng, World};
use crate::auto_calibrate::bus::CalibrationBus;
use crate::auto_calibrate::elrobot_any_pose;
use crate::auto_calibrate::elrobot_model::*;
use crate::protocol::{EepromRegister, RamRegister};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use tokio::time::Duration;

/// Pass limit for each arc end: about 1 degree.
pub const ARC_TOLERANCE_TICKS: f64 = 11.0;
/// Pass limit for the largest contact force against the table or the arm itself.
pub const CONTACT_FORCE_LIMIT_N: f64 = 30.0;
/// Virtual-time budget of one run.
const RUN_TIMEOUT_S: u64 = 1200;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Start {
    /// The folded rest pose a calibration ends in, torque off.
    RestPose,
    /// Random valid pose, then torque off: the arm falls and comes to rest on the table and
    /// its own stops. Nothing else supports it. (Every start is torque off: a run never
    /// starts with the motors holding the arm up.)
    RandomResting,
    /// Stretched out flat, torque off: the shoulder rests on its forward stop, the hand on
    /// the table, the upper arm bridges the two (start poses S04 and S05 of the real
    /// follower, 2026-12-08: the stand-up reported "Balanced" and the arm stayed down).
    LyingFlat,
    /// The calibrated (displayed) positions of a recorded start pose, motors 1..8, torque off:
    /// the arm falls from there as the real one does (test sets A, B, C; see
    /// `elrobot_sim_abc_sets`). Values outside a joint's range are kept just inside it.
    Positions([u16; JOINTS]),
}

/// Which physics model a trial runs on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum SimModel {
    /// Stage 1: the fast model of `world.rs`.
    Simple,
    /// Stage 2: the detailed check model of `check.rs`.
    Check,
    /// The check model with some of its parts switched off (to find the cause of a flip).
    CheckWith(CheckConfig),
}

#[derive(Clone, Copy, Debug)]
pub struct Trial {
    pub seed: u64,
    pub profile: usize,
    pub start: Start,
    pub model: SimModel,
    /// Use the pessimistic firmware model for Offset writes (see `World`).
    pub pessimistic_offset: bool,
    /// Press Stop after this many (virtual) seconds of the run.
    pub stop_after_s: Option<u64>,
    /// Reads of this motor (id) after its first one time out for the first 3 s of the run and
    /// are published with an empty state, as the real driver does (see `SimBus::fail_read`).
    pub failed_read: Option<u32>,
    /// The first so many Offset writes of the run are lost on the bus (see
    /// `SimBus::lose_offset_writes`).
    pub lost_offset_writes: u32,
    /// Added to the run's estimate of the shoulder angle (deg), see `test_probe::BIAS`. On a
    /// real follower the estimate was off by up to 23 deg (2026-12-07); the simulator's own
    /// estimate is never that wrong.
    pub estimate_bias_deg: f64,
    /// The range of this motor (index) is this many steps longer than the model says, half
    /// at each stop. (Real follower, 2026-12-07: motor 2 +50, motor 4 +42, and motor 4 up to
    /// +89 when its stops were pressed harder.)
    pub longer_range: Option<(usize, f64)>,
    /// Gearbox friction of every joint times this. The real follower holds 6-10 % duty at
    /// rest after a move (2026-12-08), about 2.5 times what the model's 0.12 N*m gives; with
    /// that much friction the wiggle of a joint that rests on the table reads like friction.
    pub friction_factor: f64,
    /// Servos as soft as the ones of the real follower (recorded 2026-12-08): full duty at
    /// `FULL_DUTY_ERROR_REAL` steps of error, so a joint that presses on the table pushes
    /// its neighbours aside instead of stalling, and its load reads like friction.
    pub real_servos: bool,
    /// Stall torque of motor 2 as a fraction of the profile's. The real follower held the
    /// stretched arm level with 31 % duty where the model says 14 %: its shoulder cannot
    /// lift the stretched arm with the probe limit (38 %), only the folded one. 0.55 gives
    /// that in the simulator (and is too weak for other poses: use it for that case only).
    pub shoulder_strength: f64,
    /// This servo (index) gives no torque and draws no current for a duty of this sign
    /// (real leader, 2026-12-25: motor 4 never pushed towards larger positions).
    pub no_drive: Option<(usize, f64)>,
    /// From this many seconds into the run the motors report this supply voltage (V), see
    /// `World::supply_falls`.
    pub supply_falls: Option<(f64, f64)>,
    /// A loose joint: this motor (index) has this many steps of play between the servo and
    /// the link (loose screws of the servo or of its horn, see `World::play_half`). The servo
    /// then turns about that much further than the true range of the link.
    pub loose: Option<(usize, f64)>,
    /// The run can pause: a step that fails waits for a resume (as on the real driver).
    /// False = the first failure ends the run.
    pub pausable: bool,
    /// The user presses Resume this many seconds after every pause. `None` = never.
    pub resume_after_s: Option<f64>,
    /// This step (1..=14) fails once, this many seconds after it started (see
    /// `test_probe::FAIL_STEP`): a failure at a moment the run did not choose.
    pub fail_step: Option<(u32, f64)>,
    /// Something in the way of this motor (index): it stops this many steps before its upper
    /// stop, until the first resume (the user took it away).
    pub blocked: Option<(usize, f64)>,
    /// The servo of this motor (index) counts its position so many whole turns off the
    /// 0..4095 window when the run starts (see `World::count_turns_off`).
    pub off_turn: Option<(usize, i32)>,
}

#[derive(Clone, Debug, Default)]
pub struct Outcome {
    /// Warnings the run gave the user (it went on).
    pub warnings: Vec<String>,
    /// How many times the run paused.
    pub pauses: u32,
    /// The error each pause showed.
    pub pause_errors: Vec<String>,
    pub pass: bool,
    pub reasons: Vec<String>,
    /// The run ended with the clean "too weak" error and nothing fell.
    pub early_stop: bool,
    pub time_s: f64,
    pub max_error_ticks: f64,
    pub max_table_force: f64,
    pub max_self_force: f64,
    /// Largest contact force of the arm lying at rest before the run (its own weight only).
    pub rest_contact_force: f64,
    pub max_stop_torque: f64,
    pub offset_writes: u32,
    /// Of `Trial::lost_offset_writes`, how many the run never got to.
    pub offset_writes_not_lost: u32,
    pub fell: bool,
    /// After a failed or stopped run: motors whose Overload Torque differs from the start.
    pub raised_after_fail: Vec<u8>,
    /// Of those, the motors that were not holding a load (> 18 %) when the run ended.
    pub raised_without_load: Vec<u8>,
    /// After a failed run that was not stopped by the user: motors left with their torque off.
    pub torque_off_after_fail: Vec<u8>,
    /// Largest P gain any motor ran with while its torque was on (the run and the freeze).
    pub max_p_with_torque: u8,
    /// The run's estimate of the shoulder angle minus the true angle (deg), and the same for
    /// the old estimate (forearm taken as upright after forearm-up).
    pub estimate_error_deg: Option<f64>,
    pub upright_error_deg: Option<f64>,
    /// True when the estimate came from the plumb-line fit (not from the fallback).
    pub estimate_fitted: bool,
    /// The whole error message of a failed run.
    pub error: Option<String>,
    /// The true state of the arm when the first stand-up step ended (`None`: it never ended).
    pub stood: Option<super::world::Stood>,
    /// The most any joint turned while the run only held the arm (step 1), encoder steps.
    pub hold_travel: Option<f64>,
}

impl Outcome {
    /// The first stand-up step ended with the arm still down: the wrist lower than
    /// `STANDING_WRIST_HEIGHT` above the table.
    pub fn stayed_down(&self) -> bool {
        self.stood
            .is_some_and(|s| s.wrist_height < STANDING_WRIST_HEIGHT)
    }
}

/// After a stand-up the wrist is at least this high above the table (m). The shoulder axis is
/// at 0.09 m; an arm that lies stretched out has its wrist at 0.03-0.06 m.
pub const STANDING_WRIST_HEIGHT: f64 = 0.12;

fn circular_diff(a: f64, b: f64) -> f64 {
    let d = (a - b).rem_euclid(TICKS_PER_REV);
    d.min(TICKS_PER_REV - d)
}

/// The folded rest pose a calibration leaves the arm in: motor 2 at 1 %, motor 3 at 50 %,
/// motor 4 at 95 % of their ranges, gripper half open, the rest centred.
pub fn rest_pose(model: &ArmModel) -> [f64; JOINTS] {
    let at = |j: usize, f: f64| model.joints[j].lower + f * model.joints[j].span();
    [
        at(0, 0.5),
        at(1, 0.01),
        at(2, 0.5),
        at(3, 0.95),
        0.0,
        0.0,
        0.0,
        at(7, 0.5),
    ]
}

fn random_valid_pose(model: &ArmModel, rng: &mut Rng) -> [f64; JOINTS] {
    loop {
        let mut q = [0.0; JOINTS];
        for (i, v) in q.iter_mut().enumerate() {
            let jd = &model.joints[i];
            *v = rng.range(jd.lower + 0.03, jd.upper - 0.03);
        }
        if model.clearance(&q) > 0.003 {
            return q;
        }
    }
}

/// See `Start::LyingFlat`. The angles are the calibrated positions of pose S04.
pub fn lying_flat_pose(model: &ArmModel) -> [f64; JOINTS] {
    let mid = |j: usize| 0.5 * (model.joints[j].lower + model.joints[j].upper);
    let at = |j: usize, position: f64| mid(j) + (position - 2048.0) / TICKS_PER_RAD;
    [
        at(0, 2083.0),
        model.joints[1].upper - 0.03,
        at(2, 1763.0),
        at(3, 1357.0),
        at(4, 1316.0),
        at(5, 1919.0),
        at(6, 2208.0),
        mid(7),
    ]
}

/// See `Start::Positions`: a displayed position is 2048 at the middle of the joint's range,
/// one tick per `1 / TICKS_PER_RAD` (as in `lying_flat_pose`).
pub fn positions_pose(model: &ArmModel, p: &[u16; JOINTS]) -> [f64; JOINTS] {
    let mut q = [0.0; JOINTS];
    for (j, v) in q.iter_mut().enumerate() {
        let jd = &model.joints[j];
        let mid = 0.5 * (jd.lower + jd.upper);
        *v = (mid + (p[j] as f64 - 2048.0) / TICKS_PER_RAD).clamp(jd.lower + 0.03, jd.upper - 0.03);
    }
    q
}

pub fn build_world(trial: &Trial) -> World {
    let mut rng = Rng(trial.seed ^ 0xA5A5_5A5A_1234_5678);
    let mut profile = supply_profiles()[trial.profile].clone();
    profile.stall_torque *= rng.range(0.9, 1.1);
    let mut world = World::new(profile, trial.seed);
    world.offset_write_restarts_profile = !trial.pessimistic_offset;

    world.q = match trial.start {
        Start::RestPose => rest_pose(&world.model),
        Start::LyingFlat => lying_flat_pose(&world.model),
        Start::Positions(p) => positions_pose(&world.model, &p),
        _ => random_valid_pose(&world.model, &mut rng),
    };
    // (Both numbers were measured on a follower and say nothing about a leader.)
    if world.profile.variant == ArmVariant::Follower {
        if trial.real_servos {
            world.full_duty_error = super::world::FULL_DUTY_ERROR_REAL;
        }
        world.strength[1] = trial.shoulder_strength;
    }
    world.no_drive = trial.no_drive;
    world.supply_falls = trial.supply_falls;
    if let Some((j, steps)) = trial.loose {
        world.play_half[j] = steps / 2.0 / TICKS_PER_RAD;
    }
    for f in world.friction.iter_mut() {
        *f *= trial.friction_factor;
    }
    if let Some((j, steps)) = trial.longer_range {
        // Only the simulated arm: the run keeps the model it was built with. (The horn
        // position belongs to the lower stop, so it moves with it.)
        let half = steps / 2.0 / TICKS_PER_RAD;
        world.model.joints[j].lower -= half;
        world.model.joints[j].upper += half;
        world.servos[j].horn -= world.model.joints[j].enc_dir * half * TICKS_PER_RAD;
    }

    // Register contents left by an earlier life of the arm.
    let frozen = rng.uniform() < 0.6;
    for i in 0..JOINTS {
        if frozen {
            world.servos[i].apply_frozen_config();
        }
        let offset: i16 = match (rng.uniform() * 3.0) as u32 {
            0 => 0,
            1 => {
                // Previously calibrated: the offset centres the true range at 2048.
                let (min, _) = world.true_arc(i);
                let mid = (min + world.model.span_ticks(i) / 2.0).rem_euclid(TICKS_PER_REV);
                let mut o = mid as i32 - 2048;
                if o > 2047 {
                    o -= 4096;
                }
                o.clamp(-2047, 2047) as i16
            }
            _ => rng.range(-2047.0, 2047.0) as i16,
        };
        world.poke16(i, EepromRegister::Offset.address(), offset as u16);
        world.poke16(i, RamRegister::GoalSpeed.address(), 0);
    }

    // Stage 2: same seed, same start pose and registers, on the check model.
    let check = match trial.model {
        SimModel::Simple => None,
        SimModel::Check => Some(CheckConfig::full()),
        SimModel::CheckWith(cfg) => Some(cfg),
    };
    if let Some(cfg) = check {
        world.enable_check(cfg, trial.seed);
        world.settle_check();
    }

    // Let the arm without torque fall and come to rest on the table before the run starts.
    world.advance(4.0);
    for _ in 0..60 {
        if world.at_rest() {
            break;
        }
        world.advance(0.5);
    }
    world.rest_contact = world.last_contact;
    // The arm was switched on where it lies: every servo counts inside its window.
    world.count_from_window();
    if let Some((j, turns)) = trial.off_turn {
        world.count_turns_off(j, turns);
    }
    world.reset_metrics();
    world.t = 0.0;
    world
}

pub fn run_trial(trial: &Trial) -> Outcome {
    let world = build_world(trial);
    // (The run and this function share one thread, see `rt` below.)
    elrobot_any_pose::test_probe::BIAS.set(trial.estimate_bias_deg.to_radians());
    elrobot_any_pose::test_probe::ESTIMATE.set(None);
    elrobot_any_pose::test_probe::FAIL_STEP.set(trial.fail_step);
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .start_paused(true)
        .build()
        .unwrap();
    rt.block_on(async {
        let (bus, rx) = SimBus::new(world);
        bus.lose_offset_writes(trial.lost_offset_writes);
        if let Some(id) = trial.failed_read {
            bus.fail_read(id, 3.0);
        }
        let driver = tokio::spawn(bus.clone().run());
        let stop = Arc::new(AtomicBool::new(false));
        let dyn_bus: Arc<dyn CalibrationBus> = bus.clone();
        let overload_reg = EepromRegister::OverloadTorque.address() as usize;
        let overload_start: Vec<u8> = bus
            .world
            .lock()
            .servos
            .iter()
            .map(|s| s.reg[overload_reg])
            .collect();
        if let Some(after) = trial.stop_after_s {
            let stop = stop.clone();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_secs(after)).await;
                stop.store(true, Ordering::Relaxed);
            });
        }
        let resume = trial.pausable.then(|| Arc::new(AtomicBool::new(false)));
        if let Some(d) = trial.blocked.map(|(j, steps)| (j, steps / TICKS_PER_RAD)) {
            bus.world.lock().model.joints[d.0].upper -= d.1;
        }
        // The user: sees the pause, takes the thing out of the way, presses Resume.
        if let (Some(resume), Some(after)) = (resume.clone(), trial.resume_after_s) {
            let bus = bus.clone();
            let blocked = trial.blocked;
            tokio::spawn(async move {
                let mut seen = 0;
                let mut blocked = blocked;
                loop {
                    tokio::time::sleep(Duration::from_millis(250)).await;
                    let pauses = *bus.pauses.lock();
                    if pauses == seen {
                        continue;
                    }
                    seen = pauses;
                    tokio::time::sleep(Duration::from_secs_f64(after)).await;
                    if let Some((j, steps)) = blocked.take() {
                        bus.world.lock().model.joints[j].upper += steps / TICKS_PER_RAD;
                    }
                    resume.store(true, Ordering::Relaxed);
                }
            });
        }
        let run = async {
            elrobot_any_pose::run_any_pose_calibration(
                SIM_SERIAL.to_string(),
                dyn_bus,
                rx,
                stop,
                resume,
            )
            .await
        };
        let result = tokio::time::timeout(Duration::from_secs(RUN_TIMEOUT_S), run).await;
        let time_s = bus.world.lock().t;
        let failed = !matches!(result, Ok(Ok(())));
        let torque_off_after_fail: Vec<u8> = if failed && trial.stop_after_s.is_none() {
            let w = bus.world.lock();
            let switch = RamRegister::TorqueEnable.address() as usize;
            (0..JOINTS)
                .filter(|&i| w.servos[i].reg[switch] == 0)
                .map(|i| i as u8 + 1)
                .collect()
        } else {
            Vec::new()
        };
        let (raised_after_fail, raised_without_load) = if failed {
            let w = bus.world.lock();
            let raised: Vec<u8> = (0..JOINTS)
                .filter(|&i| w.servos[i].reg[overload_reg] != overload_start[i])
                .map(|i| i as u8 + 1)
                .collect();
            let idle = raised
                .iter()
                .copied()
                .filter(|&id| {
                    let s = &w.servos[id as usize - 1];
                    s.reg[RamRegister::TorqueEnable.address() as usize] == 0 || s.duty.abs() < 0.18
                })
                .collect();
            (raised, idle)
        } else {
            (Vec::new(), Vec::new())
        };
        let verbose = std::env::var("SIM_VERBOSE").is_ok();
        if verbose {
            let w = bus.world.lock();
            println!(
                "  pose at end (deg): {:?}  clearance {:.3}",
                w.q.map(|v| v.to_degrees().round()),
                w.clearance()
            );
        }
        // Let the freeze command run and the arm settle without torque.
        tokio::time::sleep(Duration::from_secs(3)).await;
        bus.shutdown();
        let _ = driver.await;

        let world = bus.world.lock();
        if verbose {
            println!(
                "  largest stop torque {:.1} N*m on motor {} at t={:.1}s",
                world.metrics.max_stop_torque,
                world.metrics.max_stop_at.0,
                world.metrics.max_stop_at.1
            );
            println!(
                "  largest table force {:.1} N at t={:.1}s",
                world.metrics.max_table_force, world.metrics.max_table_at
            );
            println!(
                "  pose after freeze (deg): {:?}",
                world.q.map(|v| v.to_degrees().round())
            );
            if let Some(c) = &world.check {
                let (a, b, force, t) = c.worst_self;
                println!(
                    "  largest self-contact force {:.1} N between bodies {} and {} at t={:.1}s",
                    force, a, b, t
                );
                println!(
                    "    in phase {:?}, pose (deg) {:?}",
                    c.worst_self_when.0, c.worst_self_when.1
                );
            }
        }
        let mut out = Outcome {
            warnings: bus.warnings.lock().clone(),
            pauses: *bus.pauses.lock(),
            pause_errors: bus.pause_errors.lock().clone(),
            time_s,
            max_table_force: world.metrics.max_table_force,
            max_self_force: world.metrics.max_self_force,
            rest_contact_force: world.rest_contact,
            max_stop_torque: world.metrics.max_stop_torque,
            offset_writes: world.servos.iter().map(|s| s.offset_writes).sum(),
            offset_writes_not_lost: bus.offset_writes_to_lose(),
            max_p_with_torque: world.metrics.max_p_with_torque,
            stood: world.metrics.stood,
            hold_travel: world.metrics.hold_travel,
            raised_after_fail,
            raised_without_load,
            torque_off_after_fail,
            ..Default::default()
        };
        match result {
            Err(_) => out.reasons.push("timeout".to_string()),
            Ok(Err(e)) => {
                out.reasons
                    .push(format!("error: {}", short(&e.to_string())));
                out.error = Some(e.to_string());
            }
            Ok(Ok(())) => {}
        }
        if let Some(e) = elrobot_any_pose::test_probe::ESTIMATE.take() {
            // True angle of motor 2 where the estimate was made, from its true lower stop.
            let jd = &world.model.joints[1];
            let from_lower = (e.raw as f64 - world.servos[1].horn).rem_euclid(TICKS_PER_REV);
            let from_lower = if from_lower > jd.span_ticks() + 600.0 {
                from_lower - TICKS_PER_REV
            } else {
                from_lower
            };
            let truth = jd.lower + jd.enc_dir * from_lower / TICKS_PER_RAD;
            out.estimate_error_deg = Some((e.q2 - truth).to_degrees());
            out.upright_error_deg = Some((e.upright - truth).to_degrees());
            out.estimate_fitted = e.fitted;
        }
        if out.reasons.is_empty() {
            match &world.frozen_arcs {
                Some(arcs) if arcs.len() == JOINTS => {
                    for &(id, min, max) in arcs {
                        let (true_min, true_max) = world.true_arc(id as usize - 1);
                        let err = circular_diff(min as f64, true_min)
                            .max(circular_diff(max as f64, true_max));
                        // A loose joint: the servo may stop anywhere inside the play.
                        let play = world.play_half[id as usize - 1] * TICKS_PER_RAD;
                        let err = (err - play).max(0.0);
                        out.max_error_ticks = out.max_error_ticks.max(err);
                        if std::env::var("SIM_VERBOSE").is_ok() {
                            println!(
                                "  m{} found {}..{}  true {:.0}..{:.0}  err {:.0}",
                                id, min, max, true_min, true_max, err
                            );
                        }
                        if err > ARC_TOLERANCE_TICKS {
                            out.reasons.push(format!("wrong arc m{}", id));
                        }
                    }
                }
                _ => out.reasons.push("no freeze command".to_string()),
            }
        }
        if let Some((id, t)) = world.metrics.fell {
            out.fell = true;
            if std::env::var("SIM_VERBOSE").is_ok() {
                println!(
                    "  fell m{} at t={:.1}s (run ended at {:.1}s)",
                    id, t, time_s
                );
            }
            out.reasons.push(format!("fell m{}", id));
        }
        if out.max_table_force > CONTACT_FORCE_LIMIT_N {
            out.reasons.push("table force".to_string());
        }
        if out.max_self_force > CONTACT_FORCE_LIMIT_N {
            out.reasons.push("self force".to_string());
        }
        out.early_stop = !out.fell && out.reasons.iter().any(|r| r.contains("too weak"));
        out.pass = out.reasons.is_empty();
        out
    })
}

/// Keeps failure reasons groupable: cuts numbers and long tails.
fn short(msg: &str) -> String {
    let cleaned: String = msg
        .chars()
        .map(|c| {
            if c.is_ascii_digit() || c == '-' || c == '.' {
                '#'
            } else {
                c
            }
        })
        .collect();
    let mut s = String::new();
    let mut last_hash = false;
    for c in cleaned.chars() {
        if c == '#' {
            if !last_hash {
                s.push('#');
            }
            last_hash = true;
        } else {
            s.push(c);
            last_hash = false;
        }
    }
    s.chars().take(60).collect()
}

/// Runs the trials on all cores. Each trial has its own single-thread runtime on virtual time.
pub fn run_trials(trials: &[Trial]) -> Vec<Outcome> {
    run_trials_labelled(trials, None)
}

/// Like `run_trials`; with a label and `SIM_PROGRESS=1` it prints `PROGRESS <label> done/total`
/// lines to stderr while it runs.
pub fn run_trials_labelled(trials: &[Trial], label: Option<&str>) -> Vec<Outcome> {
    let label = label.filter(|_| std::env::var("SIM_PROGRESS").is_ok());
    let done = AtomicUsize::new(0);
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .min(trials.len().max(1));
    let next = AtomicUsize::new(0);
    let results: Vec<parking_lot::Mutex<Option<Outcome>>> = trials
        .iter()
        .map(|_| parking_lot::Mutex::new(None))
        .collect();
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= trials.len() {
                    break;
                }
                *results[i].lock() = Some(run_trial(&trials[i]));
                let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                if let Some(label) = label {
                    if n.is_multiple_of(10) || n == trials.len() {
                        eprintln!("PROGRESS {} {}/{}", label, n, trials.len());
                    }
                }
            });
        }
    });
    results
        .into_iter()
        .map(|m| m.into_inner().unwrap())
        .collect()
}

fn median(values: &mut [f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort_by(|a, b| a.partial_cmp(b).unwrap());
    values[values.len() / 2]
}

/// One line per (supply profile, start kind), then the failure reasons.
pub fn report(title: &str, trials: &[Trial], outcomes: &[Outcome]) -> String {
    let profiles = supply_profiles();
    // (Stage 1 and stage 2 are never mixed in one table, so the model is not part of the key.)
    let mut groups: BTreeMap<(usize, Start), Vec<&Outcome>> = BTreeMap::new();
    for (t, o) in trials.iter().zip(outcomes) {
        groups.entry((t.profile, t.start)).or_default().push(o);
    }
    let mut s = format!("\n=== {} ===\n", title);
    s.push_str(&format!(
        "{:<19} {:<13} {:>6} {:>6} {:>5} {:>5} {:>7} {:>7} {:>7} {:>7} {:>6} {:>6} {:>6} {:>6} {:>5}\n",
        "supply", "start", "trials", "pass%", "early", "falls", "t_med", "t_max", "err_max", "F_max", "stopNm", "ofs_wr",
        "su_med", "su_max", "down"
    ));
    for ((profile, start), outs) in &groups {
        let n = outs.len();
        let passed = outs.iter().filter(|o| o.pass).count();
        let early = outs.iter().filter(|o| o.early_stop).count();
        let falls = outs.iter().filter(|o| o.fell).count();
        let mut times: Vec<f64> = outs.iter().map(|o| o.time_s).collect();
        let t_max = times.iter().cloned().fold(0.0, f64::max);
        let err_max = outs.iter().map(|o| o.max_error_ticks).fold(0.0, f64::max);
        let f_max = outs
            .iter()
            .map(|o| o.max_table_force.max(o.max_self_force))
            .fold(0.0, f64::max);
        let stop_max = outs.iter().map(|o| o.max_stop_torque).fold(0.0, f64::max);
        let mut writes: Vec<f64> = outs.iter().map(|o| o.offset_writes as f64).collect();
        let mut stand_ups: Vec<f64> = outs
            .iter()
            .filter_map(|o| o.stood.map(|s| s.seconds))
            .collect();
        let stand_up_max = stand_ups.iter().cloned().fold(0.0, f64::max);
        let down = outs.iter().filter(|o| o.stayed_down()).count();
        s.push_str(&format!(
            "{:<19} {:<13} {:>6} {:>6.1} {:>5} {:>5} {:>7.0} {:>7.0} {:>7.1} {:>7.1} {:>6.2} {:>6.0} {:>6.0} {:>6.0} {:>5}\n",
            profiles[*profile].name,
            format!("{:?}", start),
            n,
            100.0 * passed as f64 / n as f64,
            early,
            falls,
            median(&mut times),
            t_max,
            err_max,
            f_max,
            stop_max,
            median(&mut writes),
            median(&mut stand_ups),
            stand_up_max,
            down,
        ));
        let mut reasons: BTreeMap<String, usize> = BTreeMap::new();
        for o in outs {
            for r in &o.reasons {
                *reasons.entry(r.clone()).or_default() += 1;
            }
        }
        if !reasons.is_empty() {
            let mut list: Vec<_> = reasons.into_iter().collect();
            list.sort_by_key(|r| std::cmp::Reverse(r.1));
            let text: Vec<String> = list
                .iter()
                .take(6)
                .map(|(r, c)| format!("{}x {}", c, r))
                .collect();
            s.push_str(&format!("         failures: {}\n", text.join("; ")));
        }
    }
    s.push_str(
        "columns: early = runs ended by the clean motor-too-weak stop (nothing fell); falls = runs\n\
         with a fall; t_* = run time in virtual seconds;\n\
         err_max = worst arc end error in encoder steps (over runs that sent a result); F_max = worst\n\
         table/self contact force in N; stopNm = worst torque pressed into a hard stop; ofs_wr = median\n\
         number of EEPROM Offset writes per run (all 8 motors, without the final freeze); su_* = time\n\
         of the first stand-up step (s); down = runs whose first stand-up ended with the arm still\n\
         lying (wrist lower than 0.12 m above the table).\n",
    );
    s
}
