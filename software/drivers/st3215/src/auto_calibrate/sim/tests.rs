//! Tests that run the ElRobot calibration in the simulator.
//!
//! Normal `cargo test` runs a few fixed trials (seconds). The Monte-Carlo run is ignored by
//! default; start it with
//! `cargo test -p st3215 --release elrobot_sim_monte_carlo -- --ignored --nocapture`.

use super::harness::*;
use super::world::{supply_profiles, World};
use crate::auto_calibrate::elrobot_model::JOINTS;

const FOLLOWER: usize = 0;
const LEADER_7V_191: usize = 1;
const LEADER_7V_147: usize = 2;
const LEADER_5V_191: usize = 3;
const LEADER_5V_147: usize = 4;

/// A trial with the normal settings. Five environment variables change them for every test
/// that is run, to try a whole test (or the Monte-Carlo run) on a different arm:
/// `SIM_FRICTION_PCT` (gearbox friction, % of the model's), `SIM_REAL_SERVOS=1` (servos as
/// soft as the real ones), `SIM_SHOULDER_PCT` (stall torque of motor 2, %),
/// `SIM_LOOSE_STEPS` with `SIM_LOOSE_MOTOR` (play of one joint; motor 1..8, default 4).
/// None of them is set in a normal test run.
fn trial(seed: u64, profile: usize, start: Start) -> Trial {
    Trial {
        seed,
        profile,
        start,
        model: SimModel::Simple,
        pessimistic_offset: false,
        stop_after_s: None,
        failed_read: None,
        lost_offset_writes: 0,
        estimate_bias_deg: 0.0,
        longer_range: None,
        friction_factor: env_num("SIM_FRICTION_PCT", 100) as f64 / 100.0,
        real_servos: env_num("SIM_REAL_SERVOS", 0) == 1,
        shoulder_strength: env_num("SIM_SHOULDER_PCT", 100) as f64 / 100.0,
        no_drive: None,
        supply_falls: None,
        pausable: false,
        resume_after_s: None,
        fail_step: None,
        off_turn: None,
        blocked: None,
        loose: env_num("SIM_LOOSE_STEPS", 0).ne(&0).then(|| {
            (
                env_num("SIM_LOOSE_MOTOR", 4) as usize - 1,
                env_num("SIM_LOOSE_STEPS", 0) as f64,
            )
        }),
    }
}

struct StdoutLog;
impl log::Log for StdoutLog {
    fn enabled(&self, _: &log::Metadata) -> bool {
        true
    }
    fn log(&self, record: &log::Record) {
        let from_algo = record.module_path().is_some_and(|m| m.contains("any_pose"));
        if from_algo || record.level() <= log::Level::Warn {
            println!("[{}] {}", record.level(), record.args());
        }
    }
    fn flush(&self) {}
}

/// `SIM_LOG=1` prints the log of the any-pose algorithm, `SIM_DEBUG=1` also its debug lines.
fn init_log() {
    if std::env::var("SIM_LOG").is_ok_and(|v| !v.is_empty()) {
        static LOGGER: StdoutLog = StdoutLog;
        if log::set_logger(&LOGGER).is_ok() {
            let debug = std::env::var("SIM_DEBUG").is_ok();
            log::set_max_level(if debug {
                log::LevelFilter::Debug
            } else {
                log::LevelFilter::Info
            });
        }
    }
}

fn env_num(name: &str, default: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

fn assert_pass(t: Trial) -> Outcome {
    let o = run_trial(&t);
    assert!(o.pass, "{:?} failed: {:?}", t, o.reasons);
    assert!(o.max_error_ticks <= ARC_TOLERANCE_TICKS);
    o
}

// ───────────── simulator sanity ─────────────

#[test]
fn sim_arm_without_torque_falls_and_is_reported() {
    // Zero pose (forearm horizontal), all torque off: the forearm must drop.
    let mut world = World::new(supply_profiles()[FOLLOWER].clone(), 1);
    world.advance(2.0);
    assert!(world.metrics.fell.is_some(), "a free arm must fall");
    let moved = world.q[1].abs() + world.q[2].abs() + world.q[3].abs();
    assert!(
        moved > 0.5,
        "the pitch joints should have dropped, q = {:?}",
        world.q
    );
    assert!(world.clearance() > -0.004, "the table must stop the arm");
}

#[test]
fn sim_held_arm_stays_and_shows_gravity_in_the_load() {
    let mut world = World::new(supply_profiles()[FOLLOWER].clone(), 2);
    for i in 0..JOINTS {
        world.hold_here(i);
    }
    world.advance(2.0);
    assert!(world.metrics.fell.is_none());
    assert!(world.q[3].abs() < 0.05, "forearm sagged to {}", world.q[3]);
    // Holding the horizontal forearm needs torque on motor 4, none on the base.
    assert!(world.servos[3].duty.abs() > 0.05);
    assert!(world.servos[0].duty.abs() < 0.02);
}

#[test]
fn sim_offset_register_shifts_the_displayed_position() {
    let mut world = World::new(supply_profiles()[FOLLOWER].clone(), 3);
    let raw = world.raw(0);
    world.poke16(
        0,
        crate::protocol::EepromRegister::Offset.address(),
        (-100i16) as u16,
    );
    let shift = (world.displayed(0) - raw - 100.0).rem_euclid(4096.0);
    assert!(shift < 1e-6 || shift > 4096.0 - 1e-6);
}

// ───────────── fixed trials (CI) ─────────────

// Every start is torque off, with the arm lying on the table (see `Start`).

#[test]
fn elrobot_sim_any_pose_follower_from_resting_pose() {
    assert_pass(trial(80_005, FOLLOWER, Start::RandomResting));
}

#[test]
fn elrobot_sim_any_pose_survives_a_failed_read_at_the_start() {
    // On a real follower (2026-12-07) the last read of motor 4 before the run had timed out,
    // so the driver showed it with an empty state; the run read Overload Torque from that
    // state and panicked, leaving motors 1-3 with raised protection and the status stuck.
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.failed_read = Some(4);
    assert_pass(t);
}

#[test]
fn elrobot_sim_any_pose_follower_from_another_resting_pose() {
    assert_pass(trial(80_010, FOLLOWER, Start::RandomResting));
}

#[test]
fn elrobot_sim_any_pose_follower_from_folded_rest_pose() {
    assert_pass(trial(70_000, FOLLOWER, Start::RestPose));
}

#[test]
fn elrobot_sim_any_pose_leader_7v_191() {
    assert_pass(trial(80_001, LEADER_7V_191, Start::RandomResting));
}

#[test]
fn elrobot_sim_any_pose_leader_7v_147() {
    assert_pass(trial(80_002, LEADER_7V_147, Start::RandomResting));
}

#[test]
fn elrobot_sim_any_pose_follower_on_the_check_model() {
    // The same start as the first fixed trial, on the detailed check model (stage 2).
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.model = SimModel::Check;
    assert_pass(t);
}

#[test]
fn elrobot_sim_any_pose_swinging_leader_does_not_fake_a_stop() {
    // Two 7 V 1:147 leader starts on the check model where the old "no progress" stall test
    // took the turning point of a swing for the forward stop of motor 2 and saved a range
    // that was 59 and 79 steps short, without any error.
    for seed in [80_027, 80_207] {
        let mut t = trial(seed, LEADER_7V_147, Start::RandomResting);
        t.model = SimModel::Check;
        let o = run_trial(&t);
        assert!(
            !o.reasons.iter().any(|r| r.starts_with("wrong arc")),
            "seed {}: {:?}",
            seed,
            o.reasons
        );
        assert!(o.pass, "seed {}: {:?}", seed, o.reasons);
        assert!(o.max_error_ticks <= ARC_TOLERANCE_TICKS);
    }
}

#[test]
fn elrobot_sim_any_pose_leader_shoulder_does_not_fall_while_standing_up() {
    // A 7 V 1:147 leader start on the check model where the shoulder (motor 2) fell while the
    // arm stood up: the forearm moved back up after its first stop without the shoulder being
    // re-balanced. (A second such start, 80447, is a known open case: see
    // `elrobot_sim_any_pose_leader_shoulder_known_fall_late_in_the_run`.)
    let seed = 80_422;
    let mut t = trial(seed, LEADER_7V_147, Start::RandomResting);
    t.model = SimModel::Check;
    let o = run_trial(&t);
    assert!(!o.fell, "seed {}: {:?}", seed, o.reasons);
    assert!(
        !o.reasons.iter().any(|r| r.starts_with("wrong arc")),
        "seed {}: {:?}",
        seed,
        o.reasons
    );
    assert!(
        o.raised_without_load.is_empty(),
        "seed {}: left raised on {:?}",
        seed,
        o.raised_without_load
    );
    // The start is wedged on the table and may end with the clean "cannot lift the arm off
    // its support" error; it must not fall either way.
}

/// Known open case, not part of the normal run: 7 V 1:147 leader, seed 80447, check model.
/// The stand-up ends balanced after 6 rounds (this start once fell there: motor 3 stepped
/// 30 deg away from its stop, the weight moved forward and the shoulder "gave way" at its
/// torque limit). The shoulder then falls late in the run, at 347 s of 436 s, while the stops
/// of the pitch joints are searched; it is at its torque limit several times before that.
/// The run finishes, and every range it finds is within 4 steps of the truth.
/// Which starts of this arm fall depends on small changes of timing: of 120 random starts on
/// the check model 4 to 6 fall (none of 120 on a 1:191 leader or a follower).
/// Run with `cargo test -p st3215 --release leader_shoulder_known_fall -- --ignored`.
#[test]
#[ignore]
fn elrobot_sim_any_pose_leader_shoulder_known_fall_late_in_the_run() {
    let mut t = trial(80_447, LEADER_7V_147, Start::RandomResting);
    t.model = SimModel::Check;
    let o = run_trial(&t);
    assert!(
        !o.reasons.iter().any(|r| r.starts_with("wrong arc")),
        "{:?}",
        o.reasons
    );
    assert!(!o.fell, "{:?}", o.reasons);
}

#[test]
fn elrobot_sim_any_pose_leader_shoulder_is_not_dropped_when_lifted_off_the_table() {
    // A 7 V 1:147 leader start on the simple model. The shoulder (motor 2) leaned on the table
    // through the forearm; motor 4 then lifted the forearm, the shoulder took the weight, and
    // at its torque limit it "gave way" as if it fought the table: the arm fell. The load had
    // the sign of the weight seen in an earlier wiggle, so it is now told from a fight.
    let o = run_trial(&trial(80_437, LEADER_7V_147, Start::RandomResting));
    assert!(!o.fell, "{:?}", o.reasons);
    assert!(o.pass, "{:?}", o.reasons);
    assert!(o.max_error_ticks <= ARC_TOLERANCE_TICKS);
}

/// Known open case, not part of the normal run: 7 V 1:147 leader, seed 80327, check model.
/// In stand-up round 1 motor 3 lifts the arm off the table before the shoulder has ever shown
/// which way its weight pulls; at its limit the shoulder gives way and falls (37.5 s). The
/// ranges it then finds are right. A weight test before every giving way removes this fall
/// and all others, but 8 of 200 starts on the simple model that pass today then end with a
/// clean error: they only get up because the shoulder is allowed to sink onto the table.
/// Run with `cargo test -p st3215 --release leader_shoulder_known_fall -- --ignored`.
#[test]
#[ignore]
fn elrobot_sim_any_pose_leader_shoulder_known_fall_in_the_first_round() {
    let mut t = trial(80_327, LEADER_7V_147, Start::RandomResting);
    t.model = SimModel::Check;
    let o = run_trial(&t);
    assert!(
        !o.reasons.iter().any(|r| r.starts_with("wrong arc")),
        "{:?}",
        o.reasons
    );
    assert!(!o.fell, "{:?}", o.reasons);
}

#[test]
fn elrobot_sim_check_model_is_deterministic() {
    // Same seed, same run: bus faults, spread and noise all come from the seed.
    let mut t = trial(80_010, LEADER_7V_191, Start::RandomResting);
    t.model = SimModel::Check;
    t.stop_after_s = Some(25);
    let (a, b) = (run_trial(&t), run_trial(&t));
    assert_eq!(a.reasons, b.reasons);
    assert_eq!(a.time_s, b.time_s);
    assert_eq!(a.max_table_force, b.max_table_force);
    assert_eq!(a.max_stop_torque, b.max_stop_torque);
}

#[test]
fn elrobot_sim_any_pose_5v_leaders_stop_before_moving() {
    // Leaders are calibrated at 7 V. At 5 V (either gear) the run must end at once, before
    // anything moves, with the message that names the 7.0 V limit, and nothing may fall.
    for profile in [LEADER_5V_191, LEADER_5V_147] {
        for (seed, start) in [
            (80_004, Start::RandomResting),
            (80_009, Start::RandomResting),
            (70_003, Start::RestPose),
        ] {
            let o = run_trial(&trial(seed, profile, start));
            assert!(o.early_stop, "profile {}: {:?}", profile, o.reasons);
            assert!(!o.fell);
            assert!(
                o.error
                    .as_deref()
                    .is_some_and(|e| e.contains("calibrated at 7.0 V or more")),
                "profile {}: {:?}",
                profile,
                o.error
            );
            assert_eq!(o.offset_writes, 0, "profile {}", profile);
            assert!(
                o.time_s < 10.0,
                "profile {}: stopped after {} s",
                profile,
                o.time_s
            );
        }
    }
}

#[test]
fn elrobot_sim_any_pose_names_a_servo_that_does_not_push_one_way() {
    // Real leader, 2026-12-25: motor 4 showed full duty towards larger positions with no
    // motor current and no motion, from the first push on. The run pressed the other way for
    // three minutes and ended with "cannot lift the arm off its support". It must end soon
    // and name the servo and the direction.
    for (profile, seed, start) in [
        (LEADER_7V_191, 80_001, Start::RandomResting),
        (LEADER_7V_147, 80_002, Start::RandomResting),
        (LEADER_7V_191, 70_003, Start::RestPose),
    ] {
        for (motor, sign, word) in [(3, 1.0, "larger"), (3, -1.0, "smaller"), (2, 1.0, "larger")] {
            let mut t = trial(seed, profile, start);
            t.no_drive = Some((motor, sign));
            let o = run_trial(&t);
            let error = o.error.clone().unwrap_or_default();
            let wanted = format!(
                "Motor {}: the servo does not push towards {} positions",
                motor + 1,
                word
            );
            assert!(
                error.contains(&wanted),
                "profile {} seed {}: {:?} / {:?}",
                profile,
                seed,
                o.error,
                o.reasons
            );
            // The clean-up still runs: the push is ended and no protection setting stays raised
            // on a motor that holds nothing (real run W03: motor 4 was left at full duty).
            assert!(
                o.raised_without_load.is_empty(),
                "left raised: {:?}",
                o.raised_without_load
            );
            assert!(
                !o.raised_after_fail.contains(&(motor as u8 + 1)),
                "left pushing: {:?}",
                o.raised_after_fail
            );
            assert!(o.time_s < 90.0, "took {} s", o.time_s);
        }
    }
}

#[test]
fn elrobot_sim_any_pose_stop_restores_protection_settings() {
    // A 7 V leader whose servos carry the frozen 25 % overload setting: the run raises it to
    // 100 %. Pressing Stop mid-run must put it back on every motor.
    let overload = crate::protocol::EepromRegister::OverloadTorque.address() as usize;
    let seed = (80_100..80_200)
        .find(|&s| {
            let w = build_world(&trial(s, LEADER_7V_191, Start::RandomResting));
            w.servos
                .iter()
                .all(|s| s.reg[overload] == crate::presets::DEFAULT_OVERLOAD_TORQUE)
        })
        .expect("a start with frozen servos");
    let mut t = trial(seed, LEADER_7V_191, Start::RandomResting);
    t.stop_after_s = Some(40);
    let o = run_trial(&t);
    assert!(
        o.reasons.iter().any(|r| r.contains("stopped")),
        "{:?}",
        o.reasons
    );
    assert!(
        o.raised_after_fail.is_empty(),
        "left raised on {:?}",
        o.raised_after_fail
    );
}

/// The motors run with the configured gains during the whole run, not with the factory
/// gains (P=32 D=32) a reset leaves: with those the joints holding the arm hunt at 2-3 Hz.
#[test]
fn elrobot_sim_any_pose_runs_with_the_configured_gains() {
    use crate::presets::ELROBOT_PID;
    let p_reg = crate::protocol::EepromRegister::PCoef.address() as usize;
    // A start whose motors still have the factory gains.
    let t = (1..50)
        .map(|seed| trial(seed, 0, Start::RestPose))
        .find(|t| build_world(t).servos.iter().all(|s| s.reg[p_reg] == 32))
        .expect("a start with factory gains");
    let out = assert_pass(t);
    assert_eq!(
        out.max_p_with_torque, ELROBOT_PID.p,
        "a motor held or moved with another P gain"
    );
}

#[test]
fn elrobot_sim_any_pose_estimates_the_shoulder_angle_from_the_plumb_line() {
    // The shoulder angle at the end of step 8 comes from the load of motor 4 while it moved
    // (`plumb_fit`), not from "the forearm stands upright after forearm-up".
    for (seed, profile) in [
        (80_005, FOLLOWER),
        (80_010, FOLLOWER),
        (80_001, LEADER_7V_191),
    ] {
        let o = assert_pass(trial(seed, profile, Start::RandomResting));
        assert!(o.estimate_fitted, "seed {}: no plumb-line fit", seed);
        let error = o.estimate_error_deg.expect("an estimate");
        assert!(
            error.abs() < 5.0,
            "seed {}: shoulder estimate off by {:.1} deg",
            seed,
            error
        );
    }
}

#[test]
fn elrobot_sim_any_pose_finds_the_back_stop_with_a_wrong_shoulder_estimate() {
    // Real follower, 2026-12-07 (runs T02 and S09): the estimate of the shoulder angle was
    // 21 and 23 deg too low and the back stop is 2.2 deg behind the URDF limit (range 2152
    // steps, model 2102), so no stop was found within 25 deg of the expected place and the
    // run failed with "Motor 2: no stop found". The search
    // must go on and find it. An estimate that is too high puts the stop well before the
    // expected place; that must not end as "too weak" either.
    for bias in [-24.0, -40.0, 24.0, 40.0] {
        let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
        t.estimate_bias_deg = bias;
        t.longer_range = Some((1, 50.0));
        let o = run_trial(&t);
        assert!(o.pass, "estimate off by {} deg: {:?}", bias, o.error);
        assert!(o.max_error_ticks <= ARC_TOLERANCE_TICKS);
    }
    // A leader too.
    let mut t = trial(80_001, LEADER_7V_191, Start::RandomResting);
    t.estimate_bias_deg = -30.0;
    assert_pass(t);
}

#[test]
fn elrobot_sim_any_pose_gives_up_when_the_back_stop_is_nowhere_near() {
    // Off by more than the whole search (50 deg): a clean error, nothing falls.
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.estimate_bias_deg = -62.0;
    let o = run_trial(&t);
    assert!(!o.pass && !o.fell, "{:?}", o.reasons);
    assert!(
        o.error
            .as_deref()
            .is_some_and(|e| e.contains("Motor 2: no stop found")),
        "{:?}",
        o.error
    );
}

#[test]
fn elrobot_sim_any_pose_sends_a_lost_offset_write_again() {
    // Real follower, 2026-12-08: the servo did not answer one Offset write. The goal had
    // been re-labelled for the new Offset all the same, and motor 5 ran 1000 steps the wrong
    // way into its stop.
    for lost in [1, 2] {
        let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
        t.lost_offset_writes = lost;
        let o = run_trial(&t);
        assert_eq!(o.offset_writes_not_lost, 0, "the run made no offset write");
        assert!(o.pass, "{} lost: {:?} {:?}", lost, o.reasons, o.error);
    }
    // Lost every time: a clean error, nothing falls, no motor is left running to a goal in
    // the wrong frame.
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.lost_offset_writes = 3;
    let o = run_trial(&t);
    assert!(!o.pass && !o.fell, "{:?}", o.reasons);
    assert!(
        o.error
            .as_deref()
            .is_some_and(|e| e.contains("offset write was not accepted")),
        "{:?}",
        o.error
    );
}

/// An Offset write that fails on the bus after the torque was switched off, followed by a
/// read that fails too: the run ends with that error, and the motor holds again. (It used to
/// return with the torque of a motor that carries the arm still off.)
#[test]
fn elrobot_sim_any_pose_puts_the_torque_back_after_a_broken_offset_write() {
    use crate::auto_calibrate::elrobot_any_pose::test_probe::BREAK_OFFSET_WRITES;
    BREAK_OFFSET_WRITES.set(1);
    let o = run_trial(&trial(80_005, FOLLOWER, Start::RandomResting));
    let left = BREAK_OFFSET_WRITES.replace(0);
    assert_eq!(
        left, 0,
        "the run made no offset write on a pitch motor that holds"
    );
    assert!(!o.pass && !o.fell, "{:?}", o.reasons);
    assert!(
        o.error
            .as_deref()
            .is_some_and(|e| e.contains("not updating (test)")),
        "{:?}",
        o.error
    );
    assert!(
        o.torque_off_after_fail.is_empty(),
        "torque off on motors {:?}",
        o.torque_off_after_fail
    );
}

#[test]
fn elrobot_sim_any_pose_accepts_ranges_like_the_real_follower() {
    // Ranges of a real follower (median of 10 runs, 2026-12-07) are a little longer than the
    // URDF spans: motor 2 +50 steps, motor 4 +42. Both are inside the tolerance.
    for longer in [(1, 50.0), (3, 42.0)] {
        let mut t = trial(80_010, FOLLOWER, Start::RandomResting);
        t.longer_range = Some(longer);
        assert_pass(t);
    }
}

#[test]
fn elrobot_sim_any_pose_reports_a_stop_past_the_expected_place_as_a_longer_range() {
    // Real follower, 2026-12-07 (pose P14): motor 4 reached its second stop 81 steps past the
    // predicted place (tolerance 80). That was handled as "stopped short": the torque limit
    // was raised, the stop gave 8 steps more, and the run ended with "Motor 4 too weak ...
    // it stalls 89 steps before its stop". A stop past the expected place is a longer
    // range, and must be reported as that, without pushing harder.
    // (Up to 160 steps past it is taken, with a warning: see the loose joint tests.)
    for (motor, steps) in [(3, 200.0), (1, 190.0)] {
        let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
        t.longer_range = Some((motor, steps));
        let o = run_trial(&t);
        let error = o.error.clone().unwrap_or_default();
        assert!(!o.pass && !o.fell, "{:?}", o.reasons);
        assert!(
            !error.contains("too weak"),
            "motor {}: {}",
            motor + 1,
            error
        );
        assert!(
            error.contains(&format!("Motor {}: stop found", motor + 1))
                && error.contains("longer than expected"),
            "motor {}: {}",
            motor + 1,
            error
        );
        // The stop was not pressed with a raised torque limit (follower sweep limits: 38 %
        // of 2.9 N*m for motor 2, less for motor 4, plus what stops the moving arm).
        assert!(
            o.max_stop_torque < 4.0,
            "motor {}: {:.1} N*m into a stop",
            motor + 1,
            o.max_stop_torque
        );
    }
}

/// The arm stretched out flat on the table, the shoulder on its forward stop (start poses S04
/// and S05 of the real follower). With servos as soft as the real ones the wiggle of a joint
/// that lies on the table reads like friction; the stand-up used to call the arm balanced
/// where it lay, and the wrist was then swept into the table. With a shoulder that cannot
/// lift the stretched arm with its probe limit (as on the real arm) nothing got it up.
#[test]
fn elrobot_sim_any_pose_stands_up_from_lying_flat() {
    for (seed, friction) in [(1, 1.0), (2, 1.0), (3, 1.7), (5, 1.7)] {
        let mut t = trial(seed, FOLLOWER, Start::LyingFlat);
        t.real_servos = true;
        t.shoulder_strength = 0.55;
        t.friction_factor = friction;
        // The start really is the arm lying down.
        let w = build_world(&t);
        let frames = w.model.fk(&w.q);
        assert!(
            frames.origin[6][2] < 0.08,
            "wrist {:.3} m above the table at the start",
            frames.origin[6][2]
        );
        let o = assert_pass(t);
        let stood = o.stood.expect("the stand-up step ended");
        assert!(
            !o.stayed_down(),
            "seed {}: wrist {:.3} m above the table after the stand-up",
            seed,
            stood.wrist_height
        );
    }
    // The same on the model as it was (stiff servos, strong shoulder).
    let o = assert_pass(trial(1, FOLLOWER, Start::LyingFlat));
    assert!(!o.stayed_down());
}

/// A stand-up never ends with the arm still down and the run going on: it gets the arm up or
/// ends with its own error. (Soft servos, more gearbox friction than the model has.)
#[test]
fn elrobot_sim_any_pose_stand_up_is_never_called_done_lying_down() {
    let trials: Vec<Trial> = (1..=8)
        .flat_map(|seed| {
            [1.0, 1.7, 2.5].map(|friction| {
                let mut t = trial(seed, FOLLOWER, Start::LyingFlat);
                t.real_servos = true;
                t.shoulder_strength = 0.55;
                t.friction_factor = friction;
                t
            })
        })
        .collect();
    for (t, o) in trials.iter().zip(run_trials(&trials)) {
        assert!(
            !o.stayed_down(),
            "seed {} friction {}: {:?} {:?}",
            t.seed,
            t.friction_factor,
            o.stood,
            o.reasons
        );
        assert!(
            !o.fell,
            "seed {} friction {}: {:?}",
            t.seed, t.friction_factor, o.reasons
        );
    }
}

// ───────────── debugging and Monte Carlo ─────────────

/// One trial chosen by environment variables, for debugging:
/// `SIM_SEED`, `SIM_PROFILE` (0..4), `SIM_START` (0 folded rest pose, 1 random resting, 2 lying flat), `SIM_PESSIMISTIC=1`, `SIM_STOP=<seconds>` (press Stop then), `SIM_MODEL=1` (check model), plus `SIM_LOG`,
/// `SIM_VERBOSE`, `SIM_TRACE=<seconds>`.
#[test]
#[ignore]
fn elrobot_sim_single() {
    init_log();
    let start = [Start::RestPose, Start::RandomResting, Start::LyingFlat]
        [env_num("SIM_START", 1).min(2) as usize];
    let mut t = trial(
        env_num("SIM_SEED", 1),
        env_num("SIM_PROFILE", 0) as usize,
        start,
    );
    t.pessimistic_offset = env_num("SIM_PESSIMISTIC", 0) == 1;
    t.stop_after_s = std::env::var("SIM_STOP").ok().and_then(|v| v.parse().ok());
    if env_num("SIM_MODEL", 0) == 1 {
        // `SIM_CHECK_OFF=coupling,spread,...` switches parts of the check model off.
        let off = std::env::var("SIM_CHECK_OFF").unwrap_or_default();
        let mut cfg = super::check::CheckConfig::full();
        for part in off.split(',').filter(|p| !p.is_empty()) {
            match part {
                "coupling" => cfg.coupling = false,
                "spread" => cfg.spread = false,
                "backlash" => cfg.backlash = false,
                "elasticity" => cfg.elasticity = false,
                "bus" => cfg.bus_faults = false,
                "quirks" => cfg.servo_quirks = false,
                "table_friction" => cfg.table_friction = false,
                other => panic!("unknown part {}", other),
            }
        }
        t.model = if off.is_empty() {
            SimModel::Check
        } else {
            SimModel::CheckWith(cfg)
        };
    }
    let started = std::time::Instant::now();
    let o = run_trial(&t);
    println!("{:#?}", o);
    println!("wall time {:.1} s", started.elapsed().as_secs_f64());
}

/// The arm stretched out flat on the table (`Start::LyingFlat`) over servo stiffness, gearbox
/// friction and seeds: did the first stand-up get it up, and did the run pass?
/// `cargo test -p st3215 --release elrobot_sim_lying_flat_grid -- --ignored --nocapture`
#[test]
#[ignore]
fn elrobot_sim_lying_flat_grid() {
    init_log();
    let seeds = env_num("SIM_TRIALS", 10);
    println!(
        "servos friction profile | runs pass down | stand-up s (med max) | run s (med) | failures"
    );
    for profile in [FOLLOWER, LEADER_7V_191, LEADER_7V_147] {
        // (The servo numbers of the real follower say nothing about a leader.)
        for real in if profile == FOLLOWER {
            vec![false, true]
        } else {
            vec![false]
        } {
            for friction in [1.0, 1.7, 2.5] {
                let trials: Vec<Trial> = (1..=seeds)
                    .map(|seed| {
                        let mut t = trial(seed, profile, Start::LyingFlat);
                        t.real_servos = real;
                        t.shoulder_strength = if real { 0.55 } else { 1.0 };
                        t.friction_factor = friction;
                        t
                    })
                    .collect();
                let outs = run_trials(&trials);
                let mut su: Vec<f64> = outs
                    .iter()
                    .filter_map(|o| o.stood.map(|s| s.seconds))
                    .collect();
                su.sort_by(f64::total_cmp);
                let mut times: Vec<f64> = outs.iter().map(|o| o.time_s).collect();
                times.sort_by(f64::total_cmp);
                let mut reasons: Vec<String> =
                    outs.iter().flat_map(|o| o.reasons.clone()).collect();
                reasons.sort();
                reasons.dedup();
                println!(
                    "{:<6} {:>4.1} {:<18} | {:>3} {:>3} {:>3} | {:>4.0} {:>4.0} | {:>4.0} | {:?}",
                    if real { "real" } else { "stiff" },
                    friction,
                    supply_profiles()[profile].name,
                    outs.len(),
                    outs.iter().filter(|o| o.pass).count(),
                    outs.iter().filter(|o| o.stayed_down()).count(),
                    su.get(su.len() / 2).copied().unwrap_or(0.0),
                    su.last().copied().unwrap_or(0.0),
                    times[times.len() / 2],
                    reasons
                );
            }
        }
    }
}

#[test]
fn elrobot_sim_any_pose_goes_on_with_a_warning_when_a_joint_is_loose() {
    // Real arms, 2026-12: loose screws of a servo or of its horn. The range of that motor
    // grew from run to run (leader motor 4: 2318 -> 2362 steps, follower motor 2: 2139 ->
    // 2182) until a run failed with "range is longer than expected". The play is not a
    // reason to stop: the run goes on and the user is told which motor to look at.
    for (motor, play) in [(1, 110.0), (3, 120.0), (0, 140.0), (4, 100.0)] {
        for profile in [FOLLOWER, LEADER_7V_191] {
            let mut t = trial(80_005, profile, Start::RandomResting);
            t.loose = Some((motor, play));
            let o = run_trial(&t);
            assert!(
                o.pass,
                "motor {} profile {}: {:?}",
                motor + 1,
                profile,
                o.reasons
            );
            let start = format!("Motor {}: range of", motor + 1);
            assert!(
                o.warnings.len() == 1 && o.warnings[0].starts_with(&start),
                "motor {} profile {}: {:?}",
                motor + 1,
                profile,
                o.warnings
            );
        }
    }
    // A stop that is simply further out than the model says (no play) is told the same way.
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.longer_range = Some((3, 120.0));
    let o = assert_pass(t);
    assert_eq!(o.warnings.len(), 1, "{:?}", o.warnings);
}

#[test]
fn elrobot_sim_any_pose_goes_on_with_a_warning_when_a_range_is_a_little_short() {
    // Something stops a joint a little before its end (80 to 160 steps of range missing):
    // more torque does not help, the run goes on and the user is told which motor to look at.
    for motor in [0, 1, 3, 4] {
        for profile in [FOLLOWER, LEADER_7V_191] {
            let mut t = trial(80_005, profile, Start::RandomResting);
            t.longer_range = Some((motor, -120.0));
            let o = run_trial(&t);
            assert!(
                o.pass,
                "motor {} profile {}: {:?}",
                motor + 1,
                profile,
                o.reasons
            );
            let start = format!("Motor {}: range of", motor + 1);
            assert!(
                o.warnings.len() == 1
                    && o.warnings[0].starts_with(&start)
                    && o.warnings[0].contains("shorter than expected"),
                "motor {} profile {}: {:?}",
                motor + 1,
                profile,
                o.warnings
            );
        }
    }
}

#[test]
fn elrobot_sim_any_pose_stops_when_a_range_is_far_too_short() {
    // More than 160 steps short is no calibration to save (a real leader, 2026-12-31: the
    // base turned 1656 steps of 2022): a clean error that names the motor and says what to
    // check, and nothing falls.
    for (motor, profile) in [(0, LEADER_7V_191), (0, FOLLOWER), (4, FOLLOWER)] {
        let mut t = trial(80_005, profile, Start::RandomResting);
        t.longer_range = Some((motor, -360.0));
        let o = run_trial(&t);
        let error = o.error.clone().unwrap_or_default();
        assert!(!o.pass && !o.fell, "{:?}", o.reasons);
        assert!(
            error.starts_with(&format!("Motor {}: range of", motor + 1))
                && error.contains("shorter than expected")
                && error.contains("cable"),
            "motor {}: {}",
            motor + 1,
            error
        );
    }
}

// ───────────── pause and resume ─────────────

#[test]
fn elrobot_sim_any_pose_does_any_step_again_after_a_resume() {
    // Every step fails once at a moment the run did not choose (in the middle of a move). The
    // run pauses with the arm standing; after the resume the step is done again (steps 7 and
    // 8 both, from a new stand-up) and the run ends with the right ranges.
    // (step, seconds into it, the step surely lasts that long)
    let moments = [
        (1, 0.5, true),
        (2, 2.0, true),
        (2, 20.0, false),
        (3, 2.0, true),
        (4, 2.0, true),
        (4, 6.0, false),
        (5, 2.0, true),
        (5, 6.0, false),
        (6, 2.0, true),
        (7, 2.0, true),
        (7, 6.0, false),
        (8, 2.0, true),
        (8, 10.0, false),
        (9, 2.0, true),
        (10, 2.0, true),
        (10, 6.0, false),
        (11, 2.0, true),
        (11, 8.0, false),
        (12, 2.0, true),
        (12, 12.0, false),
        (13, 2.0, true),
    ];
    let mut trials = Vec::new();
    let mut sure = Vec::new();
    for profile in [FOLLOWER, LEADER_7V_191] {
        for (step, after, lasts) in moments {
            let mut t = trial(80_005, profile, Start::RandomResting);
            t.pausable = true;
            t.resume_after_s = Some(5.0);
            t.fail_step = Some((step, after));
            trials.push(t);
            sure.push(lasts);
        }
    }
    let outcomes = run_trials(&trials);
    for ((t, o), sure) in trials.iter().zip(outcomes).zip(sure) {
        assert!(
            o.pass
                && o.pauses <= 1
                && (o.pauses == 1 || !sure)
                && o.max_error_ticks <= ARC_TOLERANCE_TICKS,
            "profile {} step {:?}: pauses {}, {:?} {:?}",
            t.profile,
            t.fail_step,
            o.pauses,
            o.reasons,
            o.error
        );
        assert!(o.warnings.is_empty(), "{:?}: {:?}", t.fail_step, o.warnings);
    }
}

/// A failure in every step at several moments, for several starts: runs that pass without the
/// failure must pass with a pause and a resume too.
/// `cargo test -p st3215 --release elrobot_sim_resume_grid -- --ignored --nocapture`
#[test]
#[ignore]
fn elrobot_sim_resume_grid() {
    let mut bad = 0;
    let mut all = 0;
    for profile in [FOLLOWER, LEADER_7V_191] {
        let seeds: Vec<u64> = (80_001..80_013).collect();
        let plain: Vec<Trial> = seeds
            .iter()
            .map(|&seed| trial(seed, profile, Start::RandomResting))
            .collect();
        let good: Vec<u64> = plain
            .iter()
            .zip(run_trials(&plain))
            .filter(|(_, o)| o.pass)
            .map(|(t, _)| t.seed)
            .collect();
        let mut trials = Vec::new();
        for &seed in &good {
            for step in 1..=13 {
                for after in [1.0, 4.0, 9.0, 16.0] {
                    let mut t = trial(seed, profile, Start::RandomResting);
                    t.pausable = true;
                    t.resume_after_s = Some(5.0);
                    t.fail_step = Some((step, after));
                    trials.push(t);
                }
            }
        }
        for (t, o) in trials.iter().zip(run_trials(&trials)) {
            all += 1;
            if !o.pass || o.pauses > 1 {
                bad += 1;
                println!(
                    "profile {} seed {} step {:?}: pauses {} fell {} {:?} {:?} {:?}",
                    t.profile,
                    t.seed,
                    t.fail_step,
                    o.pauses,
                    o.fell,
                    o.reasons,
                    o.error,
                    &o.pause_errors[..o.pause_errors.len().min(3)]
                );
            }
        }
    }
    println!("{} of {} runs with a pause did not pass", bad, all);
    assert_eq!(bad, 0);
}

#[test]
fn elrobot_sim_any_pose_goes_on_when_the_thing_in_the_way_is_taken_out() {
    // A real leader, 2026-12-31: something stopped the base 366 steps before its end, and
    // the run ended at step 12 of 14. Now it pauses there; the user takes the thing away and
    // presses Resume, and only that step is done again. The same for the second stop of the
    // shoulder and of motor 3, which end as "too weak ... stalls before its stop".
    for (motor, profile) in [
        (0, LEADER_7V_191),
        (0, FOLLOWER),
        (1, FOLLOWER),
        (2, FOLLOWER),
    ] {
        let mut t = trial(80_005, profile, Start::RandomResting);
        t.pausable = true;
        t.resume_after_s = Some(20.0);
        t.blocked = Some((motor, 360.0));
        let o = run_trial(&t);
        assert!(
            o.pass && o.pauses == 1 && o.max_error_ticks <= ARC_TOLERANCE_TICKS,
            "motor {} profile {}: pauses {}, {:?} {:?}",
            motor + 1,
            profile,
            o.pauses,
            o.reasons,
            o.error
        );
        // The warning of the failed try is gone with it.
        assert!(o.warnings.is_empty(), "{:?}", o.warnings);
    }
}

#[test]
fn elrobot_sim_any_pose_ends_a_pause_after_ten_minutes() {
    // Nobody presses Resume: the run ends with the error of the step, the arm keeps standing
    // with its motors on, as after a failure without the pause.
    let mut t = trial(80_005, LEADER_7V_191, Start::RandomResting);
    t.pausable = true;
    t.blocked = Some((0, 360.0));
    let o = run_trial(&t);
    let error = o.error.clone().unwrap_or_default();
    assert!(!o.pass && !o.fell && o.pauses == 1, "{:?}", o.reasons);
    assert!(
        error.starts_with("Motor 1: range of")
            && error.contains("Not resumed within 10 minutes")
            && error.contains("still hold the arm"),
        "{}",
        error
    );
    assert!(o.time_s > 600.0, "{}", o.time_s);
    assert!(
        o.torque_off_after_fail.is_empty(),
        "torque off on motors {:?}",
        o.torque_off_after_fail
    );
}

#[test]
fn elrobot_sim_any_pose_can_be_stopped_in_a_pause() {
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.pausable = true;
    t.fail_step = Some((4, 6.0));
    t.stop_after_s = Some(200);
    let o = run_trial(&t);
    assert!(!o.pass && o.pauses == 1, "{:?}", o.reasons);
    assert!(o.time_s < 215.0, "{}", o.time_s);
    assert!(
        o.error.as_deref().is_some_and(|e| e.contains("stopped")),
        "{:?}",
        o.error
    );
}

#[test]
fn elrobot_sim_any_pose_gives_no_warning_for_a_tight_arm() {
    // No play, and the play of a healthy arm (the real follower's ranges are up to 50 steps
    // longer than the model's): nothing to tell the user.
    let o = assert_pass(trial(80_005, FOLLOWER, Start::RandomResting));
    assert!(o.warnings.is_empty(), "{:?}", o.warnings);
    let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
    t.loose = Some((1, 50.0));
    let o = assert_pass(t);
    assert!(o.warnings.is_empty(), "{:?}", o.warnings);
}

#[test]
fn elrobot_sim_any_pose_stops_when_a_joint_is_far_too_loose() {
    // More than 160 steps (14 deg) too long is no calibration to save: a clean error that
    // names the motor, and nothing falls.
    for motor in [1, 3] {
        let mut t = trial(80_005, FOLLOWER, Start::RandomResting);
        t.loose = Some((motor, 220.0));
        let o = run_trial(&t);
        let error = o.error.clone().unwrap_or_default();
        assert!(!o.pass && !o.fell, "{:?}", o.reasons);
        assert!(
            error.starts_with(&format!("Motor {}:", motor + 1)) && error.contains("longer than"),
            "motor {}: {}",
            motor + 1,
            error
        );
    }
}

/// A loose joint (play between the servo and the link) on motors 1-7 in turn, for several
/// amounts of play, both simulator models, follower and leader, random resting start poses:
/// does the run pass, does the user get the warning, and what goes wrong when it fails?
/// `cargo test -p st3215 --release elrobot_sim_loose_joint_grid -- --ignored --nocapture`
/// (`SIM_TRIALS` start poses per row, default 8; `SIM_MODELS=0`, `1` or `0,1`).
#[test]
#[ignore]
fn elrobot_sim_loose_joint_grid() {
    init_log();
    let seeds = env_num("SIM_TRIALS", 8);
    let models = std::env::var("SIM_MODELS").unwrap_or_else(|_| "0,1".to_string());
    println!("model  profile            motor play | runs pass warned | run s (med) | failures");
    for model in [SimModel::Simple, SimModel::Check] {
        if !models.contains(if model == SimModel::Simple { '0' } else { '1' }) {
            continue;
        }
        for profile in [FOLLOWER, LEADER_7V_191] {
            for motor in 0..7 {
                for play in [0.0, 30.0, 60.0, 100.0, 140.0, 200.0] {
                    if play == 0.0 && motor > 0 {
                        continue;
                    }
                    let trials: Vec<Trial> = (0..seeds)
                        .map(|i| {
                            let mut t = trial(81_000 + i, profile, Start::RandomResting);
                            t.model = model;
                            t.loose = (play > 0.0).then_some((motor, play));
                            t
                        })
                        .collect();
                    let outs = run_trials(&trials);
                    let mut times: Vec<f64> = outs.iter().map(|o| o.time_s).collect();
                    times.sort_by(f64::total_cmp);
                    let mut reasons: Vec<String> =
                        outs.iter().flat_map(|o| o.reasons.clone()).collect();
                    reasons.sort();
                    let mut counted: Vec<(usize, String)> = Vec::new();
                    for r in reasons {
                        match counted.last_mut() {
                            Some((n, last)) if *last == r => *n += 1,
                            _ => counted.push((1, r)),
                        }
                    }
                    let tag = format!("Motor {}: range", motor + 1);
                    println!(
                        "{:<6} {:<18} {:>5} {:>4.0} | {:>4} {:>4} {:>6} | {:>5.0} | {:?}",
                        if model == SimModel::Simple {
                            "simple"
                        } else {
                            "check"
                        },
                        supply_profiles()[profile].name,
                        motor + 1,
                        play,
                        outs.len(),
                        outs.iter().filter(|o| o.pass).count(),
                        outs.iter()
                            .filter(|o| o.warnings.iter().any(|w| w.starts_with(&tag)))
                            .count(),
                        times[times.len() / 2],
                        counted
                    );
                }
            }
        }
    }
}

fn random_trials(count: usize, seed0: u64) -> Vec<Trial> {
    (0..count)
        .map(|i| {
            let start = Start::RandomResting;
            trial(seed0 + i as u64, i % 5, start)
        })
        .collect()
}

/// The any-pose trials of the Monte-Carlo run: a tenth from the folded rest pose, the rest from
/// random resting poses, the five supply profiles in turn.
fn any_pose_trials(count: usize) -> Vec<Trial> {
    let mut trials: Vec<Trial> = (0..count / 10)
        .map(|i| trial(70_000 + i as u64, i % 5, Start::RestPose))
        .collect();
    trials.extend(random_trials(count - trials.len(), 80_000));
    trials
}

/// The Monte-Carlo run. Not part of the normal test run:
/// `cargo test -p st3215 --release elrobot_sim_monte_carlo -- --ignored --nocapture`
/// `SIM_TRIALS` (default 1000) changes the size,
/// `SIM_LIST_FAILS=1` lists every failed trial with its seed.
#[test]
#[ignore]
fn elrobot_sim_monte_carlo() {
    init_log();
    let n = env_num("SIM_TRIALS", 1000) as usize;

    let trials = any_pose_trials(n);
    let outs = run_trials(&trials);
    println!(
        "{}",
        report("any-pose algorithm (elrobot_any_pose.rs)", &trials, &outs)
    );

    // Same algorithm against the pessimistic servo model for Offset writes.
    let mut hard = random_trials(n / 10, 90_000);
    for t in &mut hard {
        t.pessimistic_offset = true;
    }
    let hard_out = run_trials(&hard);
    println!(
        "{}",
        report(
            "Servo model that keeps its set-point number across an Offset write",
            &hard,
            &hard_out
        )
    );

    if std::env::var("SIM_LIST_FAILS").is_ok() {
        for (t, o) in trials.iter().zip(&outs).filter(|(_, o)| !o.pass) {
            println!(
                "FAIL seed={} profile={} start={:?}: {:?}",
                t.seed, t.profile, t.start, o.reasons
            );
        }
        for (t, o) in trials.iter().zip(&outs) {
            if o.max_stop_torque > 6.0 || o.max_table_force.max(o.max_self_force) > 22.0 {
                println!(
                    "HARD seed={} profile={} start={:?}: stop {:.1} N*m, contact {:.1} N",
                    t.seed,
                    t.profile,
                    t.start,
                    o.max_stop_torque,
                    o.max_table_force.max(o.max_self_force)
                );
            }
        }
    }
    let passed = outs.iter().filter(|o| o.pass).count();
    let wrong = outs
        .iter()
        .filter(|o| o.reasons.iter().any(|r| r.starts_with("wrong arc")))
        .count();
    println!(
        "Total: {}/{} passed, {} clean early stops, {} runs with a fall, {} runs that sent a wrong arc",
        passed,
        trials.len(),
        outs.iter().filter(|o| o.early_stop).count(),
        outs.iter().filter(|o| o.fell).count(),
        wrong
    );
    // Shoulder angle estimate (end of step 8) against the true angle, per supply.
    for (profile, p) in supply_profiles().iter().enumerate() {
        let of = |pick: fn(&Outcome) -> Option<f64>| -> Vec<f64> {
            trials
                .iter()
                .zip(&outs)
                .filter(|(t, _)| t.profile == profile)
                .filter_map(|(_, o)| pick(o))
                .collect()
        };
        let stats = |v: &[f64]| {
            let n = v.len().max(1) as f64;
            let mean = v.iter().sum::<f64>() / n;
            let sd = (v.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / n).sqrt();
            let worst = v.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            format!("mean {:+.1} sd {:.1} worst {:.1}", mean, sd, worst)
        };
        let (fit, upright) = (of(|o| o.estimate_error_deg), of(|o| o.upright_error_deg));
        let fitted = trials
            .iter()
            .zip(&outs)
            .filter(|(t, o)| t.profile == profile && o.estimate_fitted)
            .count();
        if !fit.is_empty() {
            println!(
                "Shoulder estimate error, {} ({} runs, {} with a plumb-line fit), deg: {}; with the forearm \
                 taken as upright: {}",
                p.name,
                fit.len(),
                fitted,
                stats(&fit),
                stats(&upright)
            );
        }
    }
    println!(
        "Failed runs: {} left protection raised on a holding motor, {} on a motor without load",
        outs.iter()
            .filter(|o| o.raised_after_fail.len() > o.raised_without_load.len())
            .count(),
        outs.iter()
            .filter(|o| !o.raised_without_load.is_empty())
            .count(),
    );
    if std::env::var("SIM_LIST_FAILS").is_ok() {
        for (t, o) in trials
            .iter()
            .zip(&outs)
            .filter(|(_, o)| !o.raised_without_load.is_empty())
        {
            println!(
                "RAISED seed={} profile={} motors {:?}",
                t.seed, t.profile, o.raised_without_load
            );
        }
    }
}

/// The two-stage run. Stage 1 is the Monte-Carlo set of the any-pose algorithm on the simple
/// model. Stage 2 repeats every trial that passed stage 1 (supply profiles that are meant to
/// calibrate: follower 12 V and the two 7 V leaders) with the same seed on the check model, and
/// lists every trial that flips from pass to fail.
/// `SIM_PROGRESS=1 cargo test -p st3215 --release elrobot_sim_two_stage -- --ignored --nocapture`
/// (`SIM_TRIALS`, default 1000, sets the size of stage 1; about 1.5 min + 3 min on 24 cores).
#[test]
#[ignore]
fn elrobot_sim_two_stage() {
    init_log();
    let profiles = supply_profiles();
    let mut stage1 = any_pose_trials(env_num("SIM_TRIALS", 1000) as usize);
    // `SIM_PROFILES=2` (or `0,2`) keeps only those supply profiles: a quick look at one supply.
    if let Ok(keep) = std::env::var("SIM_PROFILES") {
        let keep: Vec<usize> = keep
            .split(',')
            .filter_map(|p| p.trim().parse().ok())
            .collect();
        stage1.retain(|t| keep.contains(&t.profile));
    }
    let out1 = run_trials_labelled(&stage1, Some("stage1"));
    println!(
        "{}",
        report(
            "STAGE 1: any-pose algorithm on the simple model",
            &stage1,
            &out1
        )
    );
    for (t, o) in stage1
        .iter()
        .zip(&out1)
        .filter(|(t, o)| !o.pass && (t.profile <= LEADER_7V_147 || !o.early_stop))
    {
        println!(
            "STAGE1 FAIL seed={} profile={} start={:?}: {:?}",
            t.seed, t.profile, t.start, o.reasons
        );
    }
    println!(
        "stage 1: {} sent a wrong arc, {} failed runs left protection raised on a motor without load",
        out1.iter().filter(|o| o.reasons.iter().any(|r| r.starts_with("wrong arc"))).count(),
        out1.iter().filter(|o| !o.raised_without_load.is_empty()).count()
    );

    let stage2: Vec<Trial> = stage1
        .iter()
        .zip(&out1)
        .filter(|(t, o)| o.pass && t.profile <= LEADER_7V_147)
        .map(|(t, _)| Trial {
            model: SimModel::Check,
            ..*t
        })
        .collect();
    let started = std::time::Instant::now();
    let out2 = run_trials_labelled(&stage2, Some("stage2"));
    let wall = started.elapsed().as_secs_f64();
    println!(
        "{}",
        report(
            "STAGE 2: the trials that passed stage 1, on the check model",
            &stage2,
            &out2
        )
    );

    // A lying arm can wedge one part against another near a joint; its own weight then gives
    // a contact force above the pass limit before the run has started. Those flips are not
    // caused by the calibration and are marked.
    let at_rest = |o: &Outcome| {
        o.reasons
            .iter()
            .all(|r| r == "self force" || r == "table force")
            && o.rest_contact_force >= 0.8 * o.max_table_force.max(o.max_self_force)
    };
    println!("Flips (passed stage 1, failed stage 2):");
    for (t, o) in stage2.iter().zip(&out2).filter(|(_, o)| !o.pass) {
        println!(
            "FLIP{} seed={} profile={} ({}) start={:?}: {:?}  [t={:.0}s err={:.1} table={:.1}N self={:.1}N at-rest={:.1}N]",
            if at_rest(o) { " (force was there at rest)" } else { "" },
            t.seed, t.profile, profiles[t.profile].name, t.start, o.reasons, o.time_s, o.max_error_ticks,
            o.max_table_force, o.max_self_force, o.rest_contact_force
        );
    }
    println!(
        "
{:<19} {:>14} {:>14} {:>6} {:>20}",
        "supply", "stage 1 passed", "stage 2 passed", "flips", "of those: at rest"
    );
    #[allow(clippy::needless_range_loop)] // p is the profile number, not only an index
    for p in FOLLOWER..=LEADER_7V_147 {
        let total1 = stage1.iter().filter(|t| t.profile == p).count();
        let pass1 = stage2.iter().filter(|t| t.profile == p).count();
        let pass2 = stage2
            .iter()
            .zip(&out2)
            .filter(|(t, o)| t.profile == p && o.pass)
            .count();
        let rest = stage2
            .iter()
            .zip(&out2)
            .filter(|(t, o)| t.profile == p && !o.pass && at_rest(o))
            .count();
        println!(
            "{:<19} {:>14} {:>14} {:>6} {:>20}",
            profiles[p].name,
            format!("{}/{}", pass1, total1),
            format!("{}/{}", pass2, pass1),
            pass1 - pass2,
            rest
        );
    }
    let wrong = out2
        .iter()
        .filter(|o| o.reasons.iter().any(|r| r.starts_with("wrong arc")))
        .count();
    println!(
        "stage 2: {} trials, {} passed, {} with a fall, {} sent a wrong arc, wall time {:.0} s",
        stage2.len(),
        out2.iter().filter(|o| o.pass).count(),
        out2.iter().filter(|o| o.fell).count(),
        wrong,
        wall
    );
    println!(
        "stage 2: {} clean early stops, {} failed runs left protection raised on a motor without load",
        out2.iter().filter(|o| o.early_stop).count(),
        out2.iter().filter(|o| !o.raised_without_load.is_empty()).count()
    );
    for (p, profile) in profiles.iter().enumerate().take(LEADER_7V_147 + 1) {
        let worst = |trials: &[Trial], outs: &[Outcome]| {
            let passed = trials
                .iter()
                .zip(outs)
                .filter(|(t, o)| t.profile == p && o.pass);
            passed.map(|(_, o)| o.max_error_ticks).fold(0.0, f64::max)
        };
        println!(
            "worst arc error on passing runs, {}: stage 1 {:.1} steps, stage 2 {:.1} steps",
            profile.name,
            worst(&stage1, &out1),
            worst(&stage2, &out2)
        );
    }
}

/// Finds what makes trials flip: runs the two stages, then repeats every flipped trial on the
/// check model with one part switched off at a time and counts how many pass again.
/// `SIM_PROGRESS=1 cargo test -p st3215 --release elrobot_sim_flip_causes -- --ignored --nocapture`
#[test]
#[ignore]
fn elrobot_sim_flip_causes() {
    use super::check::CheckConfig;
    let stage1 = any_pose_trials(env_num("SIM_TRIALS", 1000) as usize);
    let out1 = run_trials_labelled(&stage1, Some("stage1"));
    let stage2: Vec<Trial> = stage1
        .iter()
        .zip(&out1)
        .filter(|(t, o)| o.pass && t.profile <= LEADER_7V_147)
        .map(|(t, _)| Trial {
            model: SimModel::Check,
            ..*t
        })
        .collect();
    let out2 = run_trials_labelled(&stage2, Some("stage2"));
    let flips: Vec<Trial> = stage2
        .iter()
        .zip(&out2)
        .filter(|(_, o)| !o.pass)
        .map(|(t, _)| *t)
        .collect();
    let full = CheckConfig::full();
    let variants: Vec<(&str, CheckConfig)> = vec![
        (
            "no spread",
            CheckConfig {
                spread: false,
                ..full
            },
        ),
        (
            "no backlash",
            CheckConfig {
                backlash: false,
                ..full
            },
        ),
        (
            "rigid gears",
            CheckConfig {
                backlash: false,
                elasticity: false,
                ..full
            },
        ),
        (
            "no bus faults",
            CheckConfig {
                bus_faults: false,
                ..full
            },
        ),
        (
            "no servo quirks",
            CheckConfig {
                servo_quirks: false,
                ..full
            },
        ),
        (
            "no table friction",
            CheckConfig {
                table_friction: false,
                ..full
            },
        ),
        (
            "no joint coupling",
            CheckConfig {
                coupling: false,
                ..full
            },
        ),
        (
            "ideal (only dynamics + shapes + friction)",
            CheckConfig::ideal(),
        ),
    ];
    let mut columns: Vec<Vec<Outcome>> = Vec::new();
    for (name, cfg) in &variants {
        let trials: Vec<Trial> = flips
            .iter()
            .map(|t| Trial {
                model: SimModel::CheckWith(*cfg),
                ..*t
            })
            .collect();
        columns.push(run_trials_labelled(&trials, Some(name)));
    }
    println!(
        "{} flips. Passing again with one part of the check model off:",
        flips.len()
    );
    for p in FOLLOWER..=LEADER_7V_147 {
        let of_profile = flips.iter().filter(|t| t.profile == p).count();
        println!("profile {} ({} flips)", p, of_profile);
        for ((name, _), col) in variants.iter().zip(&columns) {
            let pass = flips
                .iter()
                .zip(col)
                .filter(|(t, o)| t.profile == p && o.pass)
                .count();
            println!("  {:<42} {:>3}", name, pass);
        }
    }
    for (i, t) in flips.iter().enumerate() {
        let marks: String = columns
            .iter()
            .map(|c| if c[i].pass { 'P' } else { '.' })
            .collect();
        let original = stage2
            .iter()
            .position(|s| s.seed == t.seed && s.profile == t.profile)
            .unwrap();
        println!(
            "seed={} profile={} {} {:?} self={:.0}N at-rest={:.0}N",
            t.seed,
            t.profile,
            marks,
            out2[original].reasons,
            out2[original].max_self_force,
            out2[original].rest_contact_force
        );
    }
}

/// Start poses of test sets A (10), B (12) and C (15) as run on the arc follower on
/// 2026-12-09 (plan.txt of each set: calibrated positions, motors 1..8).
const ABC_POSES: [(&str, [u16; JOINTS]); 37] = [
    ("S01", [2292, 3092, 2085, 908, 2432, 2128, 2608, 2050]),
    ("S02", [1719, 3092, 1808, 1351, 1841, 1829, 2203, 2053]),
    ("S03", [1972, 2657, 1802, 1735, 1848, 2616, 2208, 2053]),
    ("S04", [2087, 3090, 1763, 1364, 1312, 1922, 2207, 2053]),
    ("S05", [1838, 3069, 1715, 1363, 3832, 1941, 2377, 2053]),
    ("S06", [2036, 1848, 1748, 3137, 3825, 1938, 2371, 2053]),
    ("S07", [1997, 1004, 1873, 3192, 3928, 1930, 2375, 2053]),
    ("S08", [1491, 1004, 1506, 3039, 1836, 2861, 2282, 2049]),
    ("S09", [2645, 1004, 1919, 3179, 1786, 1112, 2283, 2052]),
    ("S10", [1931, 1004, 1173, 2957, 1820, 2958, 2274, 2053]),
    ("B01", [2019, 1000, 2378, 2868, 1867, 1914, 2261, 2013]),
    ("B02", [2019, 1000, 1894, 3186, 1867, 2248, 2263, 2013]),
    ("B03", [1976, 1000, 3175, 1954, 1866, 2370, 2260, 2013]),
    ("B04", [2362, 1000, 2327, 2887, 1871, 2244, 2261, 2013]),
    ("B05", [2267, 1001, 2766, 2434, 2374, 1925, 3288, 2012]),
    ("B06", [2246, 3096, 1746, 1409, 1904, 1618, 2133, 1281]),
    ("B07", [2042, 2691, 1747, 2315, 1903, 1206, 2133, 1281]),
    ("B08", [1720, 3096, 1660, 1676, 1897, 1210, 2131, 1281]),
    ("B09", [2046, 3096, 1615, 1546, 1904, 1835, 2133, 2744]),
    ("B10", [2042, 1000, 1763, 2511, 1603, 2560, 1685, 2339]),
    ("B11", [1048, 1000, 1764, 2611, 2467, 2560, 2132, 2339]),
    ("B12", [2064, 2075, 1382, 1642, 1880, 1977, 2184, 2339]),
    ("C01", [2950, 1044, 1975, 1180, 3527, 2997, 3770, 2363]),
    ("C02", [1555, 2111, 3168, 1000, 3214, 1432, 289, 1760]),
    ("C03", [2922, 2290, 2931, 1194, 607, 1058, 3298, 1554]),
    ("C04", [1566, 2856, 1204, 3161, 3507, 3008, 312, 2394]),
    ("C05", [1633, 2126, 3111, 1688, 3864, 3011, 675, 1908]),
    ("C06", [1091, 1804, 2652, 2593, 2167, 1166, 230, 2361]),
    ("C07", [2791, 2850, 1348, 2792, 249, 2910, 3785, 1712]),
    ("C08", [1133, 2526, 2885, 1168, 392, 2647, 1755, 2056]),
    ("C09", [2970, 2128, 2857, 1471, 2827, 1921, 811, 2644]),
    ("C10", [2560, 1998, 2675, 2498, 3685, 2927, 3565, 2195]),
    ("C11", [1395, 2495, 2067, 2881, 438, 3038, 3827, 1421]),
    ("C12", [1212, 2791, 1100, 2605, 3515, 1890, 3405, 2223]),
    ("C13", [1269, 1952, 1846, 1413, 2704, 1058, 3784, 2491]),
    ("C14", [2794, 2767, 1162, 2709, 3159, 2267, 2199, 2674]),
    ("C15", [2977, 2472, 1992, 1816, 3806, 1391, 3815, 1486]),
];

/// Test sets A, B and C in the simulator: every start pose on the follower and on both 7 V
/// leaders, simple and check model. Prints one line per pose and the failures.
/// `cargo test -p st3215 --release elrobot_sim_abc_sets -- --ignored --nocapture`
#[test]
#[ignore]
fn elrobot_sim_abc_sets() {
    init_log();
    let setups = [
        (FOLLOWER, SimModel::Simple),
        (FOLLOWER, SimModel::Check),
        (LEADER_7V_191, SimModel::Simple),
        (LEADER_7V_191, SimModel::Check),
        (LEADER_7V_147, SimModel::Simple),
        (LEADER_7V_147, SimModel::Check),
    ];
    let mut trials = Vec::new();
    for (k, (_, pose)) in ABC_POSES.iter().enumerate() {
        for &(profile, model) in &setups {
            let mut t = trial(90_000 + k as u64, profile, Start::Positions(*pose));
            t.model = model;
            trials.push(t);
        }
    }
    let outs = run_trials(&trials);
    println!(
        "pose | follower simple check | leader 1:191 simple check | leader 1:147 simple check"
    );
    let mark = |o: &Outcome| {
        if o.pass {
            format!("ok {:>4.0}s", o.time_s)
        } else {
            "FAIL   ".to_string()
        }
    };
    let mut failures = Vec::new();
    for (k, (name, _)) in ABC_POSES.iter().enumerate() {
        let row = &outs[k * setups.len()..(k + 1) * setups.len()];
        println!(
            "{:<4} | {} | {} | {}",
            name,
            row[0..2].iter().map(mark).collect::<Vec<_>>().join(" "),
            row[2..4].iter().map(mark).collect::<Vec<_>>().join(" "),
            row[4..6].iter().map(mark).collect::<Vec<_>>().join(" ")
        );
        for (o, &(profile, model)) in row.iter().zip(&setups) {
            if !o.pass {
                failures.push(format!(
                    "{} {} {:?}: {:?}",
                    name,
                    supply_profiles()[profile].name,
                    model,
                    o.reasons
                ));
            }
        }
    }
    println!(
        "{} of {} runs passed",
        outs.iter().filter(|o| o.pass).count(),
        outs.len()
    );
    for f in &failures {
        println!("  {}", f);
    }
    assert!(failures.is_empty(), "{} runs failed", failures.len());
}

/// A supply that gives way under load makes a step fail with an error that blames a servo
/// (real leader, 2026-12-25 and 2026-12-28). The error then also names the supply.
#[test]
fn elrobot_sim_any_pose_a_failed_step_names_a_supply_that_fell() {
    let note = "(the supply fell to 3.";
    for (falls, noted) in [(None, false), (Some((20.0, 3.1)), true)] {
        let mut t = trial(80_005, LEADER_7V_191, Start::RandomResting);
        t.fail_step = Some((4, 6.0));
        t.supply_falls = falls;
        let o = run_trial(&t);
        let error = o.error.unwrap_or_default();
        assert!(error.contains("Step 4 failed"), "{:?}: {}", falls, error);
        assert_eq!(error.contains(note), noted, "{:?}: {}", falls, error);
    }
}

/// A real leader, 2026-12-31: a run was stopped half-way, which left the wrist roll (motor 7)
/// with the Offset of the middle of a run. Its servo counted the position as -595, one turn
/// below the 3501 the 0..4095 window gives. The next run wrote "goal = present" as 3501: the
/// wrist turned 264 degrees into its stop and pushed there for three minutes. Holding must
/// not turn anything, whichever way the count is off.
#[test]
fn elrobot_sim_any_pose_holds_a_motor_whose_position_counts_a_turn_off() {
    for (seed, j, turns) in [
        (80_101, 6, -1),
        (80_102, 6, 1),
        (80_103, 4, -1),
        (80_104, 0, 1),
    ] {
        let mut t = trial(seed, LEADER_7V_191, Start::RandomResting);
        t.off_turn = Some((j, turns));
        let o = run_trial(&t);
        let travel = o.hold_travel.expect("the hold step ended");
        assert!(
            travel < 30.0,
            "motor {} counted {} turn(s) off turned {:.0} steps while only holding",
            j + 1,
            turns,
            travel
        );
        assert!(
            o.pass,
            "motor {} {}: {:?} {:?}",
            j + 1,
            turns,
            o.reasons,
            o.error
        );
    }
}
