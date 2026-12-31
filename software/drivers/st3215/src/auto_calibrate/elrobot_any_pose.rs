//! ElRobot auto-calibration that can start from any pose.
//!
//! It finds out where the arm is and never assumes a start pose (the fixed
//! script it replaced only worked from one folded pose). Nobody has to touch
//! the arm: every stop is found by the motors, or the run ends with a clear
//! error.
//!
//! 1. Hold: motors without torque (or straining, or tripped) are restarted at
//!    their present position, motors that hold comfortably keep their goal.
//!    Nothing drops. The supply voltage picks the torque table (12 V follower,
//!    or leader below 9.5 V). A leader with a motor that reads less than 7.0 V
//!    is not calibrated: the run ends here, before anything moves.
//! 2. Stand up: motors 4, 3, 2 are moved "uphill" (against gravity) until the
//!    holding load is about zero. Gravity is measured with a small wiggle so
//!    gearbox friction cancels. The light end goes first, so the shoulder
//!    lifts a folded arm. The result is a compact, upright arm with the
//!    forearm pointing up - far from the table - and a plumb-line reference
//!    for the pitch angles.
//!    A joint that lies on the table also holds with a load of about zero. It
//!    is told from a balanced one by its wiggle: on a support both legs end
//!    pushing outwards (`FOLLOWER_OUTWARD`). Such a joint is first lifted off
//!    (`lift_off`): of the two sides, the one that can be pushed 25 degrees
//!    with a load that levels off is the way up; the other one stalls or
//!    keeps growing (it presses on the table). "Balanced" is only said after
//!    a wiggle that moved freely both ways and did not look like a support.
//!    A follower shoulder that cannot lift the arm as it lies gets more
//!    torque for the next round, after the other two have folded the arm.
//! 3. Gripper (motor 8): both stops, once the arm stands (it is free in any pose). On a leader it is
//!    also the strength test: its speed at two torque limits gives the no-load
//!    speed, and with the supply voltage the gear ratio and stall torque of
//!    this motor type. If the shoulder (motor 2) would be too weak, the run
//!    stops here, with the arm held upright, with a message like
//!    "Motor 2 too weak at this supply (7.2 V) ...". (The stop positions do not
//!    depend on the voltage: a leader calibrated at 7 V can be used at 5 V.)
//! 4. Wrist (7, 5, 6): full sweeps to both stops; they are free up there.
//! 5. Motor 4: nearest stop from "forearm up". Motor 3: back stop while motor
//!    4 keeps the forearm up. From then on all pitch angles are known (the
//!    shoulder angle from the plumb line of the forearm, see `plumb_fit`). The
//!    remaining stops (4, 3, 2) are approached along "balance tables"
//!    (`elrobot_model.rs`): for every angle of the moving motor the other two
//!    pitch motors take the pose with the smallest gravity load that is clear
//!    of the table and of the arm itself. So the heavy stops of the shoulder
//!    are reached with the arm folded as far as it goes, and the way back up
//!    needs the least torque. Planned moves between poses are checked with
//!    forward kinematics before they are made.
//! 6. Motor 1, then a second look at the wrist pitch stops in the known-clear
//!    upright pose (only when their first range came out short, see
//!    `RECHECK_SHORT`), then the folded rest pose, then the usual
//!    FreezeCalibration command (same format as before).
//!
//! (The progress the user sees has 14 steps, `TOTAL_STEPS`: the six parts above
//! are cut finer there. "Step 7" in a comment below means progress step 7.)
//!
//! How a stop is found: the goal of the sweeping motor runs ahead of it at the sweep speed
//! (never more than 100 steps ahead). The stop counts when the position has stayed within
//! 6 steps for 0.3 s AND the motor has pushed towards the stop with half its torque limit or
//! more during that time. "No progress" alone is not enough: a swinging arm comes back to
//! where it was, and looks like a stop if only two samples are compared. The goals of the
//! sweeping motor and of the motors that follow it depend on time, not on the measured
//! position, so the bus loop cannot feed a swing. The pitch motors of a leader sweep slower,
//! by the stall torque measured in step 3; until then (the stand-up) they use the slowest speed.
//!
//! The shoulder of a leader has little torque to spare. While it holds the arm in free air
//! and another motor moves, it never "gives way" (that is only for a holder that fights the
//! table): the move is stopped and taken back when it loads the shoulder above 80 % of its
//! torque limit, or when the shoulder starts to sink. See `shoulder_giving_way`. Weight is
//! told from a fight with the table by the sign of the load (`shoulder_uphill`) and, for a
//! shoulder close to its limit, by a short weight test (`shoulder_carries_weight`). Such a
//! shoulder is never wiggled downhill and never released; if it cannot lift, the run ends
//! with the "too weak" error.
//!
//! Every measured range is compared with the span expected from the URDF
//! limits. For a short range the torque limit is raised once first. A range
//! that is then still a little too short, or one that is a little too long
//! (up to `LOOSE_SPAN_TOLERANCE` steps off the span), is saved, and the user
//! gets a warning: something may stop the joint before its end, or the joint
//! may be loose. Further off than that ends the run with an error. So does a
//! motor that gives way during a measurement and an arm that cannot be
//! balanced.
//!
//! The EEPROM Offset is written only when a position would come too close to
//! the edge of the 0..4095 window of the servo (typically 5-8 writes per run
//! for all motors together; fewer on an arm that was calibrated before). The
//! write is bracketed by torque off/on for about three bus commands, so the
//! servo restarts from its present position whatever it does with its old goal.
//!
//! Protection settings during the run: Overload Torque is raised (80 % on the
//! follower, 100 % on a leader) because lifting needs more than the 25 % the
//! freeze leaves for longer than the 2 s protection time. The cost: a stalled
//! motor is not cut back by the servo during the run; the run limits torque
//! itself (38 % and less while probing on the follower) and FreezeCalibration
//! writes the standard values back at the end. A failed or stopped run writes the
//! old values back too, except on a motor that still holds the arm (the normal
//! 25 % would let it sink); the error message names those motors.
//!
//! A step that fails does not end the run at once. The motors stop pushing and
//! keep holding the arm, the state shows `Paused` with the error, and the run
//! waits up to 10 minutes (`RESUME_WAIT`) for a resume: the user takes away
//! what was in the way and presses Resume. Then the motors are held as at the
//! start, the run forgets what the failed try found out, and the step is done
//! again (`step_to_redo`). Without a resume the run ends with the error, as
//! described above; a stop ends the pause like the run.

use super::bus::CalibrationBus;
use super::calibrator::ST3215Calibrator;
use super::elrobot_model::{
    ArmModel, ArmVariant, BalanceTable, HUB_POSE, JOINTS, PITCH, TICKS_PER_RAD,
};
use crate::presets::ELROBOT_PID;
use crate::protocol::{EepromRegister, RamRegister, ST3215Request};
use crate::st3215_proto::InferenceState;
use crate::state::ST3215BusCommunicator;
use log::info;
use prost::Message;
use std::collections::VecDeque;
use std::f64::consts::FRAC_PI_2;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tokio::sync::watch;
use tokio::time::{Duration, Instant};

type CalResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// The run stops after the stand-up, with the arm held upright, when the shoulder motor (2)
/// of a leader arm is estimated below this torque (N*m, at the torque limit used; see
/// `check_strength`). Folded as well as it can be, the arm
/// needs about 0.36 N*m at the forward stop of motor 2, more while it stands up from a bad
/// pose, plus friction and a reserve to stop a moving arm.
const MIN_COLUMN_TORQUE: f64 = 0.60;
/// Stall torque = this * volts^2 / no-load speed (rad/s). From the owner's figure for the
/// 7.4 V ST3215 (about 1.9 N*m at 1:345, 45 rpm); other gear ratios scale both numbers.
const STALL_TORQUE_FACTOR: f64 = 0.1634;

/// Supply voltage below this means a leader arm (5-7.4 V), above a follower (12 V).
const LEADER_MAX_VOLTAGE: f64 = 9.5;
/// A leader with a motor that reads less than this is not calibrated at all (clean stop before
/// any motion). The same number and the same rule (the lowest motor reading) as the calibration
/// page of the viewer, which disables Auto Calibrate below 7.0 V. In the simulator 5 V leaders
/// either stop early (1:147) or sometimes fall (1:191); at 7 V they pass.
const MIN_LEADER_VOLTAGE: f64 = 7.0;
/// A step that fails after a motor read less than this (V) says so in its error: a supply that
/// gives way under load looks like a weak or broken servo. Real leader (7.4 V at rest, 20 V
/// USB-C supply and a buck converter): 74 good runs read 4.2 V or more; with the converter's
/// current limit set too low or its output at 5 V the motors read 2.8-3.9 V and the runs ended
/// with "the servo does not push" and "no motor current" (2026-12-25, 2026-12-28).
const SUPPLY_FELL_VOLTAGE: f64 = 4.0;
/// After a failed run, a motor with torque on and a load above this (0.1 % units, so 18 %)
/// counts as holding the arm and keeps its raised overload setting (see `restore_eeprom`).
const RESTORE_HOLD_LOAD: i64 = 180;
/// A measured range may differ from the URDF span by this many steps (~7 deg): printed parts
/// and horn play differ a little from the model.
const SPAN_TOLERANCE: f64 = 80.0;
/// The same for the gripper (~18 deg): its stops are the printed jaws closing on each other
/// and the open end of the jaw gear. A real follower gripper measured 132 steps more than
/// the URDF span and works normally.
const GRIPPER_SPAN_TOLERANCE: f64 = 200.0;
/// A range up to this many steps (~14 deg) longer than the URDF span is still calibrated, with
/// a warning for the user: this is what loose screws of a servo or of its horn look like (the
/// joint has play, and the servo turns on while the link already stands on its stop). Real
/// arms, 2026-12: a leader's motor 4 crept 2318 -> 2362 steps over 30 runs, a follower's motor
/// 2 2139 -> 2182 (its URDF span is 2100). Longer than this is still an
/// error: a wrong joint or a broken stop must not be saved as a calibration.
///
/// The same margin goes for a range that is shorter than the span, after the torque limit was
/// raised for it: up to this many steps short is calibrated with a warning (something stops
/// the joint a little before its end), shorter is an error (a real leader, 2026-12-31: the
/// base turned 1656 steps of 2022 with something in its way).
const LOOSE_SPAN_TOLERANCE: f64 = 160.0;
/// The wrist pitch stops are looked at a second time (see `recheck_wrist_pitch`) only when
/// the first range came out more than this many steps (2.6 deg) short of the model's.
const RECHECK_SHORT: i64 = 30;
/// Positions stay this far inside the 0..4095 window of the servo. A servo that holds a
/// position right at the edge and sags across it sees an error of a full turn and runs off
/// with all its torque, so the motors that carry weight get a wide margin.
const FRAME_MARGIN: i64 = 40;
/// The same for the motors that carry weight (2, 3, 4 and the wrist pitch, see `margin`).
const FRAME_MARGIN_LOADED: i64 = 150;
/// An Offset write that the servo did not take is sent again, this many times in all. It
/// counts as not taken when the Offset is not there after this many fresh reads of the motor
/// (about 25 ms each).
const OFFSET_WRITE_TRIES: u32 = 3;
const OFFSET_READS: u32 = 4;
/// The goal runs this many steps ahead of the present position during a sweep, so a motor that
/// hits something pushes with the torque limit only and stops pushing at once when told.
const LOOKAHEAD: i64 = 100;
const SWEEP_SPEED: u16 = 500;
/// Load (0.1 % of duty) a real ST3215 gives per step of position error with P 16: 0.44 % on
/// a follower (2026-12-08). With the goal `LOOKAHEAD` ahead, a blocked motor therefore pushes
/// with about 40 %, whatever its torque limit: every motor of a real leader stopped
/// at 396 (2026-12-25). A stop is judged against this push when the torque limit
/// is higher and the motor stood still the whole `IDLE_TIMEOUT` (motor 4 with 980 was taken
/// for "not pushing" at a real stop).
const LOAD_PER_STEP_P16: f64 = 4.0;
/// The pitch motors (2, 3, 4) of a leader sweep slower: speed = `SWEEP_SPEED` *
/// sqrt(measured stall torque / this), at least `MIN_PITCH_SPEED_FACTOR`. A weaker motor has
/// less torque to stop the moving arm, and the energy to stop grows with the square of the
/// speed. The follower (about this torque, N*m) sweeps at the full speed.
const FULL_SPEED_STALL_TORQUE: f64 = 2.9;
const MIN_PITCH_SPEED_FACTOR: f64 = 0.4;
const MOVE_SPEED: f64 = 400.0;
const ACCELERATION: u8 = 30;
/// A sweep has reached a stop when, for the whole of `STALL_WINDOW`, the position stayed
/// within `STALL_STEPS` (largest minus smallest sample) AND the motor pushed towards the stop
/// with at least `STALL_PUSH` of its torque limit on average. Comparing only the first and the
/// last sample of the window is not enough: an arm that swings comes back to where it was
/// (a light leader arm bounced back 7 deg and returned within 0.3 s in the simulator), and a
/// motor at the turning point of a swing is braking, not pushing.
const STALL_STEPS: i64 = 6;
const STALL_WINDOW: Duration = Duration::from_millis(300);
const STALL_PUSH: f64 = 0.5;
/// A motor that stands still this long without pushing is not at a stop; something else is
/// wrong (its goal does not get through). The sweep ends with an error.
const IDLE_TIMEOUT: Duration = Duration::from_secs(4);
const SWEEP_GRACE: Duration = Duration::from_millis(500);
/// How long to wait for a good read of a motor's registers after reads that timed out.
const GOOD_READ_WAIT: Duration = Duration::from_secs(5);
/// Watch on the holding shoulder of a leader (see `shoulder_giving_way`): fraction of its
/// torque limit, load added by the running move (0.1 % duty), steps it may sink.
const SHOULDER_SOFT: f64 = 0.80;
const SHOULDER_GROWTH: f64 = 40.0;
const SHOULDER_SINK: i64 = 10;
/// A shoulder whose load after a wiggle one way and after a wiggle the other way has the same
/// sign and is above this fraction of its torque limit carries the arm against gravity.
const SHOULDER_CARRIES: f64 = 0.35;
/// A free shoulder whose gravity load is above this fraction of its torque limit shows which
/// way is uphill (see `shoulder_uphill`).
const SHOULDER_UPHILL: f64 = 0.15;
/// Weight of a new sample in the smoothed load (one sample per 25-30 ms).
const LOAD_SMOOTHING: f64 = 0.15;

/// A servo that does not push one way: it reports a large duty (present load) towards its goal,
/// stands still, and its motor draws no more than the idle current. A motor that stands still
/// against anything real (a stop, the table, the weight of the arm) draws current in
/// proportion to its duty: the leader's motor 4 pressed into its stop at 98 % duty drew
/// 400-460 units at 6.6 V, and 33-40 units with no drive at all. Seen on a real leader
/// (2026-12-25): motor 4 never pushed towards larger positions; the run took
/// that for a blocked joint ("cannot lift the arm off its support") after three minutes of
/// pressing the other way, which heated the servo to 72 C.
/// Duty (0.1 %) from which the test applies. Above every follower torque limit, so a
/// follower run is not touched by it.
const NO_DRIVE_DUTY: i64 = 500;
/// Present current (register units, 6.5 mA) below which the motor is not driven at that duty.
const NO_DRIVE_CURRENT: i64 = 60;
/// The joint counts as standing still while it stays within this many steps.
const NO_DRIVE_STILL: i64 = 3;
/// For this long (ns) without a break.
const NO_DRIVE_TIME_NS: u64 = 600_000_000;
/// A leader shoulder that pushes with its whole torque limit and is moved back this many
/// steps is losing against the weight of the arm (see `nudge_inner`).
const SHOULDER_PUSHED_BACK: i64 = 10;
/// Stand-up rounds (motors 4, 3, 2 each) before the arm must be up. Most arms settle in two;
/// an arm that starts wedged on the table was seen to need a fifth.
const STAND_UP_ROUNDS: usize = 6;
/// The arm counts as standing when, in one round, none of the three joints needed more than
/// this many moves to be called balanced (a climb step, a lift-off, a step away from a
/// block; the wiggles themselves do not count).
///
/// One wiggle cannot place the balance point better than about 15 deg: on a real follower
/// the forearm leaned up to 18 deg after `raise` had called it balanced (35 runs,
/// 2026-12-08, measured by the plumb-line fit). A reading just above the threshold makes the
/// joint take its first step of 20 deg, the next reading is below the threshold, and the
/// step has unbalanced the other two. With "every joint moved less than 80 steps" as the
/// rule, 26 of 35 runs never settled and used all `STAND_UP_ROUNDS` (median 87 s); the later
/// rounds only moved the joints to and fro inside that uncertainty.
const SETTLED_MOVES: u32 = 1;
/// A leader shoulder at its torque limit can still lift the arm, very slowly. While it moves
/// this many steps or more per round, the stand-up goes on, up to this many rounds.
const SHOULDER_CREEP: i64 = 60;
const STAND_UP_ROUNDS_MAX: usize = 14;
/// Planned poses must keep this distance (m) from the table and from the arm itself.
const PLAN_CLEARANCE: f64 = 0.012;
/// Plumb line of the forearm (see `plumb_fit`): a sample counts while motor 4 moves at this
/// speed (steps/s) or faster. The fit is used only with this many samples in all, this many
/// in each direction, over this range of forearm directions (rad), when gravity shows this
/// many times above the scatter of the samples, and when the fit puts its own error below
/// `PLUMB_MAX_ERROR` (rad). A fit that leans more than `PLUMB_MAX_LEAN` (rad) away from where
/// the forearm was balanced before is not used either. Without a fit the forearm is taken as
/// upright after `forearm_up` (see `first_stop_of_motor3`).
///
/// The numbers come from 20 recorded runs of a real follower (2026-12-07). With all samples
/// of a run (155-1024, at least 44 each way, over 43-178 deg) gravity was 2.5-8.9 times the
/// scatter, the fit put its error at 0.4-1.7 deg, and was within 7 deg of the truth. Fits on
/// the last 8-12 s only that were more than 25 deg wrong had fewer samples, a range below
/// 25 deg, gravity below 1.5 times the scatter, or an error of their own above 9 deg.
const PLUMB_MIN_SPEED: f64 = 100.0;
const PLUMB_MIN_SAMPLES: usize = 100;
const PLUMB_MIN_EACH_WAY: usize = 30;
const PLUMB_MIN_RANGE: f64 = 0.52;
const PLUMB_MIN_SIGNAL: f64 = 2.0;
const PLUMB_MAX_ERROR: f64 = 0.052;
const PLUMB_MAX_LEAN: f64 = 0.79;
/// The fit needs motor 4 to move both ways over a good range. The moves of the run do that
/// only by chance (a first stop close to "forearm up" leaves a short way out and back), so
/// the forearm is swung on purpose once: this far (deg) to each side of where `forearm_up`
/// left it, at this speed (steps/s). About 5 s, 70 or more samples each way over 60 deg.
const PLUMB_SWING: f64 = 30.0;
const PLUMB_SWING_SPEED: f64 = 300.0;
/// The first search for the back stop of motor 2 has only an estimate of its angle. A stop
/// within `SHOULDER_SEARCH` (deg) of where the estimate puts it is taken at once. When there
/// is none, the search goes on for another `SHOULDER_SEARCH_MORE`; a stop before that
/// window counts when it is still there with more torque.
///
/// On a real follower the old estimate was off by -23..+8 deg in 13 runs and the back stop
/// is 2.2 deg behind the URDF limit, so two runs found nothing within 25 deg and failed. The
/// model says the wider search is safe: with the estimate off by up to 50 deg either way the
/// arm stays more than `PLAN_CLEARANCE` from the table and from itself over the whole range
/// of motor 2 (test `shoulder_sweeps_stay_clear_with_a_wrong_angle_estimate`).
const SHOULDER_SEARCH: f64 = 25.0;
const SHOULDER_SEARCH_MORE: f64 = 25.0;

/// Motor indexes (0-based) with readable names.
const J1: usize = 0;
const J2: usize = 1;
const J3: usize = 2;
const J4: usize = 3;
const J5: usize = 4;
const J6: usize = 5;
const J7: usize = 6;
const J8: usize = 7;

/// Torque limits (fraction of stall torque) per motor while it sweeps or probes: this is
/// what a stop or the table gets pressed with.
const FOLLOWER_LIMITS: [f64; JOINTS] = [0.20, 0.38, 0.32, 0.30, 0.20, 0.20, 0.20, 0.15];
/// Torque limits while a motor holds or follows a planned move (it must not give way).
const FOLLOWER_HOLD_LIMITS: [f64; JOINTS] = [0.30, 0.70, 0.60, 0.50, 0.30, 0.30, 0.30, 0.20];
const FOLLOWER_LIMIT_CAP: f64 = 0.70;
const LEADER_LIMITS: [f64; JOINTS] = [0.50, 0.98, 0.98, 0.98, 0.50, 0.70, 0.50, 0.40];
const LEADER_LIMIT_CAP: f64 = 0.98;
/// Largest load difference (0.1 % duty) between "came from below" and "came from above" that
/// gearbox friction alone can explain. More than that means the joint presses on something.
const FOLLOWER_FRICTION_BAND: f64 = 240.0;
const LEADER_FRICTION_BAND: f64 = 440.0;
/// A joint that rests on a support (the table, a stop reached through the rest of the arm)
/// sits in a hollow: whichever way the wiggle goes, it has to keep pushing that way. Both
/// legs ending with this much push outwards (0.1 % duty) mean a support, also when the
/// difference stays inside the friction band.
///
/// From 1384 wiggles of 30 recorded runs of a real follower (2026-12-07/08, P 16): the
/// first wiggle of motor 4 of a run that starts with the hand on the table reads +56..+132
/// one way and -56..-141 the other; 41 wiggles had both legs outwards by 40 or more, 34 of
/// them the first ones of a run and all of them during a stand-up. In free air the leg that
/// goes downhill coasts to its goal and rests with a load near zero, or both legs show the
/// sign of gravity. The servos are soft (0.44 % duty per step of error), so the neighbours
/// give way when a joint presses on the table: the difference of the two legs was 136-233,
/// below the friction band, the mean was near zero, and the joint was called balanced.
const FOLLOWER_OUTWARD: f64 = 40.0;
const LEADER_OUTWARD: f64 = 75.0;
/// A joint found resting on a support is lifted off it by this much (deg) before its gravity
/// is measured again: far enough to carry its own weight (the first 5-9 deg only take up
/// the play and the give of the neighbours), and further than it can press into the table
/// with its probe torque limit.
const LIFT_OFF: f64 = 25.0;

/// The RegWrite packet that sets motor `id`'s EEPROM Offset to `offset`.
fn offset_packet(id: u8, offset: i64) -> ST3215Request {
    ST3215Request::RegWrite {
        motor: id,
        address: EepromRegister::Offset.address(),
        data: bytes::Bytes::from((offset as i16).to_le_bytes().to_vec()),
    }
}

/// The Offset that makes raw position `raw` of motor `id` read `displayed` (or one or two
/// steps off it). Never -2048 (out of the register's range), and never a value whose write
/// packet contains 0xFF 0xFF after the header, such as -1: the servo may not answer it (see
/// `ST3215Request::repeats_header`). One step off the wanted position is harmless.
fn pick_offset(id: u8, raw: i64, displayed: i64) -> i64 {
    let wrap = |o: i64| {
        if o > 2047 {
            o - 4096
        } else if o < -2048 {
            o + 4096
        } else {
            o
        }
    };
    let mut d = displayed.clamp(0, 4095);
    let mut offset = wrap(raw - d);
    for _ in 0..4 {
        if offset != -2048 && !offset_packet(id, offset).repeats_header() {
            break;
        }
        d = if d < 4095 { d + 1 } else { d - 1 };
        offset = wrap(raw - d);
    }
    offset
}

fn deg(d: f64) -> f64 {
    d.to_radians()
}

#[derive(Clone, Copy, Default)]
struct Joint {
    seen: bool,
    stamp: u64,
    /// Present position as the servo reports it (0..4095).
    displayed: i64,
    /// The servo counts its position outside 0..4095 (`displayed` is that count brought into
    /// the window). It goes on counting when the joint turns across the edge of the window,
    /// until the next Offset write or power-on, and a goal inside the window is then a whole
    /// turn away for it.
    beyond: bool,
    offset: i64,
    raw: i64,
    /// Raw encoder position without wrap-around (continuous steps).
    u: i64,
    speed: i64,
    /// Present load, 0.1 % of duty, positive = pushing towards larger positions.
    load: i64,
    /// Present load, smoothed over about 0.15 s (the arm rings for a moment after a push).
    load_avg: f64,
    torque_on: bool,
    /// Goal position register (displayed frame).
    goal: i64,
    voltage: f64,
    error: bool,
    /// Present current (register units of 6.5 mA).
    current: i64,
    /// Start of a stretch of "large duty, standing still, no motor current" (see
    /// NO_DRIVE_DUTY): stamp, position, direction of the duty.
    no_drive_since: Option<(u64, i64, i64)>,
    /// Direction in which the servo was seen not to push at all.
    no_drive: Option<i64>,
    /// Measured hard stops.
    u_min: Option<i64>,
    u_max: Option<i64>,
    /// One known (position, angle) pair: gives the joint angle for any position.
    anchor: Option<(i64, f64)>,
    limit_written: Option<u16>,
    speed_written: Option<u16>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Raise {
    /// Gravity load is about zero: the part above this joint is balanced over it.
    Balanced,
    /// Uphill is blocked by a stop (direction given).
    BlockedUp(i64),
    /// The motor cannot lift.
    Weak,
    /// The joint does not move either way.
    Stuck,
    /// Another motor (index given) ran out of torque holding the arm while this one moved.
    HolderWeak(usize),
}

#[derive(Clone, Copy)]
enum Coupling {
    None,
    /// The slave turns the opposite way by the same amount: everything after it keeps its
    /// direction in space.
    Counter {
        slave: usize,
        master0: i64,
        slave0: i64,
    },
    /// The master is motor 2, 3 or 4; the other two follow the balance table of the master,
    /// which keeps the weight over the joints (small load) and the arm clear of the table.
    Balanced,
}

/// What the last `STALL_WINDOW` of samples of a sweeping motor shows.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Contact {
    /// The position changed by more than `STALL_STEPS`: moving (or swinging).
    Moving,
    /// Standing still, but not pushing: not a stop.
    Idle,
    /// Standing still and pushing towards the stop: contact.
    Stop,
}

/// Present Load (0.1 % of full duty) signed like the drive: positive while the motor drives
/// towards higher positions. The servo sets the sign bit (bit 10) the other way round: it is
/// set while the motor drives towards higher positions (measured on an ST3215, firmware 3.10).
pub(crate) fn present_load(raw: u16) -> i64 {
    let magnitude = (raw & 0x3FF) as i64;
    if raw & 0x400 != 0 {
        magnitude
    } else {
        -magnitude
    }
}

/// How far a measured range of joint `j` may differ from its URDF span (steps).
fn span_tolerance(j: usize) -> f64 {
    if j == J8 {
        GRIPPER_SPAN_TOLERANCE
    } else {
        SPAN_TOLERANCE
    }
}

/// How much longer or shorter than its URDF span a measured range of joint `j` may be and
/// still be calibrated (steps). Between `span_tolerance` and this the user gets a warning.
fn long_span_tolerance(j: usize) -> f64 {
    span_tolerance(j).max(LOOSE_SPAN_TOLERANCE)
}

/// Measured range of joint `j` against `expected`, the URDF span of that joint on this arm
/// (follower or leader; steps): `Ok(true)` = fits, `Ok(false)` = too short, `Err` = too long.
/// The span of the other arm does not count: a follower gripper that stops 180 steps short
/// has the range of a leader trigger, and is blocked all the same. A range that is longer
/// than the tolerance but within `long_span_tolerance` fits too (see `range_warning`).
/// "Too short" is not the end either: see `short_span_passes`.
fn span_fits(j: usize, span: i64, expected: f64) -> CalResult<bool> {
    let excess = span as f64 - expected;
    if excess > long_span_tolerance(j) {
        return Err(format!(
            "Motor {}: range of {} steps is longer than expected ({:.0}, at most {:.0} more); wrong joint or \
             broken stop?",
            j + 1,
            span,
            expected,
            long_span_tolerance(j)
        )
        .into());
    }
    Ok(excess >= -span_tolerance(j))
}

/// True for a range of joint `j` that is shorter than the tolerance allows but may be saved
/// all the same, with a warning, once more torque did not make it longer.
fn short_span_passes(j: usize, span: i64, expected: f64) -> bool {
    expected - span as f64 <= long_span_tolerance(j)
}

/// The error for a range of joint `j` that is too short to be saved.
fn short_range_error(j: usize, span: i64, expected: f64) -> String {
    format!(
        "Motor {}: range of {} steps is {:.0} shorter than expected ({:.0}, at most {:.0} less), even with \
         more torque. Something stops this joint before its end: check for a cable or an object in its \
         way and that the joint turns freely by hand over its whole range, then calibrate again",
        j + 1,
        span,
        expected - span as f64,
        expected,
        long_span_tolerance(j)
    )
}

/// The warning for a range of joint `j` that is accepted although it is longer or shorter
/// than the tolerance, `None` for a range inside the tolerance.
fn range_warning(j: usize, span: i64, expected: f64) -> Option<String> {
    let excess = span as f64 - expected;
    if excess > span_tolerance(j) {
        Some(format!(
            "Motor {}: range of {} steps is {:.0} longer than expected ({:.0}). The calibration goes on, but \
             this joint may be loose: check the screws of the servo and of its horn, then calibrate again",
            j + 1,
            span,
            excess,
            expected
        ))
    } else if excess < -span_tolerance(j) {
        Some(format!(
            "Motor {}: range of {} steps is {:.0} shorter than expected ({:.0}). The calibration goes on, but \
             something may stop this joint before its end: check for a cable or an object in its way and \
             that the joint turns freely by hand over its whole range, then calibrate again",
            j + 1,
            span,
            -excess,
            expected
        ))
    } else {
        None
    }
}

/// Judges one window of `(time, position, load in sweep direction)` samples. `limit` is the
/// torque limit of the motor in the units of the load (0.1 %). Returns the verdict and the
/// mean push.
fn judge_window(samples: &VecDeque<(Instant, i64, i64)>, limit: f64) -> (Contact, f64) {
    let lowest = samples.iter().map(|s| s.1).min().unwrap_or(0);
    let highest = samples.iter().map(|s| s.1).max().unwrap_or(0);
    let push = samples.iter().map(|s| s.2 as f64).sum::<f64>() / samples.len().max(1) as f64;
    let contact = if highest - lowest > STALL_STEPS {
        Contact::Moving
    } else if push >= STALL_PUSH * limit {
        Contact::Stop
    } else {
        Contact::Idle
    };
    (contact, push)
}

/// Does a wiggle with these loads after the leg towards + and the leg towards - (both legs
/// moved freely) show a joint that rests on a support? See `FOLLOWER_OUTWARD`.
fn rests_on_support(l_plus: f64, l_minus: f64, band: f64, outward: f64) -> bool {
    l_plus - l_minus > band || (l_plus >= outward && l_minus <= -outward)
}

/// Did the load of a push grow all the way (pressing on something that gives) or level
/// off (lifting a weight)? `trace` holds (steps moved, load in the direction of the push)
/// for a push of `travel` steps. A weight is fully carried after the first third of
/// `LIFT_OFF`; a spring keeps growing.
fn push_was_a_press(trace: &[(i64, f64)], travel: i64) -> bool {
    let mean = |from: f64, to: f64| {
        let (mut sum, mut n) = (0.0, 0);
        for &(moved, load) in trace {
            let part = moved as f64 / travel as f64;
            if part >= from && part <= to {
                sum += load;
                n += 1;
            }
        }
        (n >= 3).then(|| sum / n as f64)
    };
    match (mean(0.35, 0.55), mean(0.8, 1.0)) {
        (Some(middle), Some(end)) => end > 1.5 * middle.max(0.0) + 40.0,
        _ => false,
    }
}

/// Result of `lift_off`.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Lift {
    /// The joint moved all the way and carries its weight there.
    Free,
    /// It stalled on the way, or pressed on something that gives.
    Blocked,
    /// A holding motor (index) ran out of torque.
    Holder(usize),
}

#[derive(Clone, Copy, Debug)]
struct Gravity {
    /// Load after approaching from below / from above (0.1 % duty).
    l_plus: f64,
    l_minus: f64,
    plus_ok: bool,
    minus_ok: bool,
}

/// One sample of motor 4 for the plumb line of the forearm.
#[derive(Clone, Copy, Debug)]
struct PlumbSample {
    /// Time of the sample (s).
    t: f64,
    /// Direction of the forearm up to an unknown constant (rad): the positions of motors 2, 3
    /// and 4 added up.
    turn: f64,
    /// Position of motor 4 (continuous steps), for its speed.
    u4: i64,
    /// Present load (0.1 % duty).
    load: f64,
    /// False when the motor was at its torque limit or off: the load says nothing then.
    usable: bool,
}

#[derive(Clone, Copy, Debug)]
struct PlumbFit {
    /// The value of `PlumbSample::turn` at which the forearm stands balanced over motor 4.
    up: f64,
    /// Gravity load of the level forearm, friction load, scatter of the samples (0.1 % duty).
    gravity: f64,
    friction: f64,
    scatter: f64,
    samples: usize,
    /// Range of forearm directions the samples cover (rad).
    range: f64,
    /// Standard error of `up` as the fit itself sees it (rad). The samples are not
    /// independent, so the true error is larger (about 3 times on the real arm).
    error: f64,
}

/// Solves `a * x = b` for a small system (Gauss with pivoting); `None` when it has no single
/// solution.
fn solve4(mut a: [[f64; 4]; 4], mut b: [f64; 4]) -> Option<[f64; 4]> {
    for i in 0..4 {
        let pivot = (i..4).max_by(|&x, &y| a[x][i].abs().total_cmp(&a[y][i].abs()))?;
        if a[pivot][i].abs() < 1e-9 {
            return None;
        }
        a.swap(i, pivot);
        b.swap(i, pivot);
        for r in 0..4 {
            if r != i {
                let f = a[r][i] / a[i][i];
                for c in 0..4 {
                    a[r][c] -= f * a[i][c];
                }
                b[r] -= f * b[i];
            }
        }
    }
    Some([
        b[0] / a[0][0],
        b[1] / a[1][1],
        b[2] / a[2][2],
        b[3] / a[3][3],
    ])
}

/// Where is "up" for the forearm? From the load of motor 4 while it moves.
///
/// A moving motor works against gravity, gearbox friction and its own speed:
/// `load = -G * sin(turn - up) + F * sign(speed) + B * speed`. Friction and speed change sign
/// with the direction of the move, gravity does not, so a least-squares fit over moves in
/// both directions separates them; `up` is where gravity changes sign (and pushes away from
/// it on both sides, which tells it from "hanging down").
///
/// Why not the load at rest (the wiggle of `measure_gravity`)? On a real follower the
/// forearm is light: its gravity load 10 deg off vertical (about 1.5 % duty) is far below
/// the gearbox friction (4 %). After a leg downhill the joint coasts to its goal and rests
/// there with load 0, whatever gravity does, so the mean of the two legs is wrong by up to
/// the friction. 23 runs on a real arm (2026-12-07): the forearm that `forearm_up` called
/// balanced leaned -29..+20 deg (SD 12), and the shoulder angle estimated from it was off by
/// the same amount. This fit over the recorded loads of 20 of those runs: SD 3 deg, worst 7.
///
/// `Err` says in plain words why the samples are not good enough.
fn plumb_fit(samples: &[PlumbSample]) -> Result<PlumbFit, String> {
    // Speed from the samples three before and three after (about 0.15 s).
    const SIDE: usize = 3;
    let Some(first) = samples.first() else {
        return Err("no samples".into());
    };
    let mut rows: Vec<([f64; 4], f64)> = Vec::new();
    let (mut lowest, mut highest) = (f64::INFINITY, f64::NEG_INFINITY);
    let mut each_way = [0usize; 2];
    for i in SIDE..samples.len().saturating_sub(SIDE) {
        let (a, m, b) = (&samples[i - SIDE], &samples[i], &samples[i + SIDE]);
        let dt = b.t - a.t;
        // (A gap in the samples, or two with the same stamp: no speed.)
        if !m.usable || !(0.05..=0.6).contains(&dt) || m.t - a.t < 0.01 || b.t - m.t < 0.01 {
            continue;
        }
        let speed = (b.u4 - a.u4) as f64 / dt;
        let before = (m.u4 - a.u4) as f64 / (m.t - a.t);
        let after = (b.u4 - m.u4) as f64 / (b.t - m.t);
        // Steady motion only: while it speeds up or brakes the load also moves the rotor.
        if speed.abs() < PLUMB_MIN_SPEED || (before - after).abs() > 0.5 * speed.abs() {
            continue;
        }
        let phi = m.turn - first.turn;
        rows.push((
            [-phi.sin(), phi.cos(), speed.signum(), speed / 1000.0],
            m.load,
        ));
        lowest = lowest.min(phi);
        highest = highest.max(phi);
        each_way[if speed > 0.0 { 1 } else { 0 }] += 1;
    }
    if rows.len() < PLUMB_MIN_SAMPLES || each_way[0].min(each_way[1]) < PLUMB_MIN_EACH_WAY {
        return Err(format!(
            "too few samples ({} one way, {} the other)",
            each_way[0], each_way[1]
        ));
    }
    if highest - lowest < PLUMB_MIN_RANGE {
        return Err(format!(
            "the forearm moved over {:.0} deg only",
            (highest - lowest).to_degrees()
        ));
    }
    let mut ata = [[0.0; 4]; 4];
    let mut atb = [0.0; 4];
    for (x, y) in &rows {
        for i in 0..4 {
            for k in 0..4 {
                ata[i][k] += x[i] * x[k];
            }
            atb[i] += x[i] * y;
        }
    }
    // When every move ran at the same speed, friction and the speed term cannot be told
    // apart (they are not needed apart either). A small weight on "no speed term" keeps the
    // fit defined then and changes nothing otherwise.
    ata[3][3] += 1e-3 * rows.len() as f64;
    let c = solve4(ata, atb).ok_or("the samples do not separate gravity from friction")?;
    let scatter = (rows
        .iter()
        .map(|(x, y)| (x[0] * c[0] + x[1] * c[1] + x[2] * c[2] + x[3] * c[3] - y).powi(2))
        .sum::<f64>()
        / rows.len() as f64)
        .sqrt();
    // -G sin(phi - up) = -G cos(up) sin(phi) + G sin(up) cos(phi)
    let gravity = c[0].hypot(c[1]);
    if gravity < PLUMB_MIN_SIGNAL * scatter || gravity < 10.0 {
        return Err(format!(
            "gravity ({:.0}) does not stand out from the scatter ({:.0})",
            gravity, scatter
        ));
    }
    // How well the samples pin down `up` = atan2(c1, c0): from the covariance of c0 and c1
    // (two columns of the inverse of the normal matrix, times the scatter squared).
    let (inv0, inv1) = (
        solve4(ata, [1.0, 0.0, 0.0, 0.0]),
        solve4(ata, [0.0, 1.0, 0.0, 0.0]),
    );
    let (Some(inv0), Some(inv1)) = (inv0, inv1) else {
        return Err("the samples do not separate gravity from friction".into());
    };
    let variance = (c[0] * c[0] * inv1[1] + c[1] * c[1] * inv0[0] - 2.0 * c[0] * c[1] * inv0[1])
        / gravity.powi(4);
    let error = scatter * variance.max(0.0).sqrt();
    if error > PLUMB_MAX_ERROR {
        return Err(format!(
            "the samples leave upright open by {:.0} deg",
            error.to_degrees()
        ));
    }
    Ok(PlumbFit {
        up: first.turn + c[1].atan2(c[0]),
        gravity,
        friction: c[2],
        scatter,
        samples: rows.len(),
        range: highest - lowest,
        error,
    })
}

struct AnyPose<'a> {
    cal: &'a mut ST3215Calibrator,
    model: ArmModel,
    j: [Joint; JOINTS],
    limit: [f64; JOINTS],
    hold: [f64; JOINTS],
    limit_cap: f64,
    offset_writes: u32,
    /// Joints whose long or short range the user has been warned about (see `range_warning`).
    range_warned: [bool; JOINTS],
    /// Supply voltage (V) and the estimated stall torque of a leader motor (N*m).
    supply: f64,
    /// Lowest motor voltage since the start or the last resume (V). Of every two readings of
    /// a motor in a row the higher one counts, so one bad reading is not a fall.
    lowest_supply: f64,
    stall_estimate: Option<f64>,
    leader: bool,
    /// True while old servo errors are being cleared at the start.
    ignore_errors: bool,
    /// Balance tables for masters 2, 3, 4 (built once the arm variant is known).
    tables: Vec<BalanceTable>,
    /// Set by `sweep` when it stopped because a holding motor was close to its torque limit.
    overloaded: Option<usize>,
    overload_count: u32,
    yields: u32,
    /// Load and position of the shoulder (motor 2) when the running move started, and for how
    /// many samples in a row the move has loaded it too much (see `shoulder_giving_way`).
    shoulder_start: (f64, i64),
    shoulder_count: u32,
    /// True when the last gravity wiggle of motor 2 showed that the shoulder holds the arm in
    /// free air: it moved freely both ways, or it carried a large load of the same sign both
    /// ways. False when it leans on the table or a stop, and before the first wiggle.
    shoulder_free: bool,
    /// Sign of the load with which the shoulder holds the arm against gravity ("uphill"), from
    /// the last gravity wiggle that showed the weight clearly; 0 = not known yet. The arm stays
    /// on one side of the vertical between such wiggles, so the sign stays valid when the
    /// shoulder later leans on the table. A load of this sign is weight; a load of the other
    /// sign is a fight with the table.
    shoulder_uphill: i64,
    /// Where the running sweep expects its stop; it slows down shortly before.
    slow_at: Option<i64>,
    /// EEPROM values changed for the run: (motor index, address, original bytes).
    restore: Vec<(usize, u8, Vec<u8>)>,
    /// Samples of motor 4 for the plumb line of the forearm, kept while `plumb_on` is set.
    plumb: Vec<PlumbSample>,
    plumb_on: bool,
    /// (steps moved, load in the direction of the push) of the running `nudge`, kept while
    /// `trace_on` is set (see `lift_off`).
    trace: Vec<(i64, f64)>,
    trace_on: bool,
    /// The last gravity wiggle of every motor: position, load after the leg towards + and
    /// towards -, and whether each leg moved freely. For the log.
    last_wiggle: [Option<(i64, Gravity)>; JOINTS],
    /// Set for a motor whose wiggle showed the loads of a support (`FOLLOWER_OUTWARD`) where
    /// it then moved freely both ways: its gearbox friction alone leaves such loads, and the
    /// rule is not used for it until the next stand-up.
    outward_is_friction: [bool; JOINTS],
    /// Moves the last `raise` made besides its wiggles (see `SETTLED_MOVES`).
    raise_moves: u32,
    /// Gravity amplitude (load units) of the part above each joint, from the last sine fit of
    /// this stand-up: sizes the first step of the next `raise`.
    known_amplitude: [f64; JOINTS],
    /// The running step (1..=`TOTAL_STEPS`) and when it started (this try).
    step: u32,
    step_since: Instant,
}

/// Both stops of a joint and its anchor, as in `Joint`.
type KnownStops = (Option<i64>, Option<i64>, Option<(i64, f64)>);

/// What the run knows at the start of a step: put back when the step is done again after a
/// pause. Positions are continuous encoder steps (`Joint::u`), which no Offset write changes.
#[derive(Clone)]
struct Knowledge {
    stops: [KnownStops; JOINTS],
    limit: [f64; JOINTS],
    hold: [f64; JOINTS],
    range_warned: [bool; JOINTS],
    warnings: usize,
    stall_estimate: Option<f64>,
    shoulder_free: bool,
    shoulder_uphill: i64,
    plumb: Vec<PlumbSample>,
    plumb_on: bool,
    last_wiggle: [Option<(i64, Gravity)>; JOINTS],
    outward_is_friction: [bool; JOINTS],
    raise_moves: u32,
    known_amplitude: [f64; JOINTS],
}

/// Starts the calibration in the background (same contract as `so101::auto_calibrate`).
pub async fn auto_calibrate(
    target_bus_serial: String,
    comm: Arc<ST3215BusCommunicator>,
) -> Result<Arc<AtomicBool>, Box<dyn std::error::Error>> {
    info!(
        "Starting ElRobot any-pose auto-calibration for bus {}",
        target_bus_serial
    );

    let (inference_tx, inference_rx) = watch::channel(InferenceState::default());
    let inference_queue_id = comm.normfs.resolve("st3215/inference");
    let stop_requested = Arc::new(AtomicBool::new(false));
    // The switch that ends a pause after a failed step (see `RESUME_WAIT`).
    let resume_requested = Arc::new(AtomicBool::new(false));
    comm.set_calibration_resume(&target_bus_serial, resume_requested.clone());

    let normfs = comm.normfs.clone();
    tokio::spawn(async move {
        let _ = normfs.subscribe(
            &inference_queue_id,
            Box::new(move |entries: &[(normfs::UintN, bytes::Bytes)]| {
                for (_, data) in entries {
                    if let Ok(state) = InferenceState::decode(data.as_ref()) {
                        // Exit subscription if receiver was dropped
                        if inference_tx.send(state).is_err() {
                            info!("Stop auto-calibration state subscription");
                            return false;
                        }
                    }
                }
                true
            }),
        );
    });

    let target_serial = target_bus_serial.clone();
    let stop_flag = stop_requested.clone();
    let comm_cleanup = comm.clone();
    tokio::spawn(async move {
        let resume = Some(resume_requested.clone());
        let run =
            run_any_pose_calibration(target_serial.clone(), comm, inference_rx, stop_flag, resume);
        match run.await {
            Ok(_) => log::info!("ElRobot any-pose calibration completed successfully"),
            Err(e) => log::error!("ElRobot any-pose calibration failed: {}", e),
        }
        comm_cleanup.clear_calibration_stop(&target_serial);
        comm_cleanup.clear_calibration_resume(&target_serial, &resume_requested);
    });

    Ok(stop_requested)
}

/// With `resume_requested` a step that fails pauses the run (see `RESUME_WAIT`); without it
/// the first failure ends the run.
pub(super) async fn run_any_pose_calibration(
    target_bus_serial: String,
    comm: Arc<dyn CalibrationBus>,
    inference_rx: watch::Receiver<InferenceState>,
    stop_requested: Arc<AtomicBool>,
    resume_requested: Option<Arc<AtomicBool>>,
) -> CalResult<()> {
    info!("Resetting calibration bounds for bus {}", target_bus_serial);
    comm.reset_bounds(&target_bus_serial);

    let mut calibrator = ST3215Calibrator::new(
        target_bus_serial.clone(),
        comm.clone(),
        inference_rx,
        stop_requested,
    );
    calibrator.set_active_motors(vec![1, 2, 3, 4, 5, 6, 7, 8]);
    calibrator.set_total_steps(TOTAL_STEPS);
    if let Some(flag) = resume_requested {
        calibrator.set_resume_flag(flag);
    }
    comm.update_calibration_progress(
        &target_bus_serial,
        0,
        TOTAL_STEPS,
        "Starting calibration",
        crate::state::CalibrationStatus::InProgress,
        None,
    );

    let mut run = AnyPose {
        cal: &mut calibrator,
        model: ArmModel::new(ArmVariant::Follower),
        j: [Joint::default(); JOINTS],
        limit: FOLLOWER_LIMITS,
        hold: FOLLOWER_HOLD_LIMITS,
        limit_cap: FOLLOWER_LIMIT_CAP,
        offset_writes: 0,
        range_warned: [false; JOINTS],
        supply: 0.0,
        lowest_supply: f64::INFINITY,
        stall_estimate: None,
        leader: false,
        ignore_errors: true,
        tables: Vec::new(),
        overloaded: None,
        overload_count: 0,
        yields: 0,
        shoulder_start: (0.0, 0),
        shoulder_count: 0,
        shoulder_free: false,
        shoulder_uphill: 0,
        slow_at: None,
        restore: Vec::new(),
        plumb: Vec::new(),
        plumb_on: false,
        trace: Vec::new(),
        trace_on: false,
        last_wiggle: [None; JOINTS],
        outward_is_friction: [false; JOINTS],
        raise_moves: 0,
        known_amplitude: [0.0; JOINTS],
        step: 0,
        step_since: Instant::now(),
    };
    let mut result = run.sequence().await;
    let offset_writes = run.offset_writes;
    let arcs = result.as_ref().ok().cloned();
    if result.is_err() {
        // Leave the motors holding (never drop the arm) but put the protection settings back.
        let stopped = run.cal.is_stopped();
        let kept = run.restore_eeprom(stopped).await;
        if !kept.is_empty() && !stopped {
            if let Err(e) = result {
                result = Err(format!(
                    "{}. Motors {:?} still hold the arm, so their overload protection stays raised \
                     until the next calibration",
                    e, kept
                )
                .into());
            }
        } else if !stopped && run.j.iter().any(|m| m.torque_on) {
            // The user must know that the arm is not at rest: it stands and its motors are on.
            if let Err(e) = result {
                let e = e.to_string();
                let stop = if e.ends_with('?') { "" } else { "." };
                result = Err(
                    format!("{}{} The motors still hold the arm (torque is on)", e, stop).into(),
                );
            }
        }
    }

    match (result, arcs) {
        (Ok(_), Some(arcs)) => {
            info!(
                "Any-pose calibration finished, {} offset writes",
                offset_writes
            );
            if let Err(e) = calibrator.save_arcs(&arcs).await {
                calibrator.mark_failed(&e.to_string());
                return Err(e);
            }
            calibrator.mark_done();
            Ok(())
        }
        (Err(e), _) => {
            calibrator.mark_failed(&e.to_string());
            Err(e)
        }
        _ => unreachable!(),
    }
}

const TOTAL_STEPS: u32 = 14;
/// A step that fails does not end the run at once: the arm stays standing with its motors on,
/// the state shows `Paused` with the error, and the run waits this long for a resume (the
/// user takes the cable out of the way and presses Resume). Then the step is done again. With
/// no resume in this time the run ends with the error, as it did before.
const RESUME_WAIT: Duration = Duration::from_secs(600);

/// The step to go back to when step `failed` is done again. The first stop of motor 3 (step
/// 8) starts from the pose the first stop of motor 4 (step 7) leaves, and the pitch angles
/// are not known yet: both are done again, after a new stand-up. Every other step starts
/// from any pose the arm stands in (from step 9 on the pitch angles are known and the moves
/// are planned from where the arm is).
fn step_to_redo(failed: u32) -> u32 {
    if failed == 8 {
        7
    } else {
        failed
    }
}

fn step_name(step: u32) -> &'static str {
    match step {
        1 => "Holding all motors",
        2 => "Standing up",
        3 => "Motor 8: finding both ends (gripper)",
        4 => "Motor 7: finding both ends (wrist roll)",
        5 => "Motor 5: finding both ends (forearm roll)",
        6 => "Motor 6: finding both ends (wrist pitch)",
        7 => "Motor 4: finding the first end",
        8 => "Motor 3: finding the first end",
        9 => "Motor 4: finding the second end",
        10 => "Motor 3: finding the second end",
        11 => "Motor 2: finding both ends",
        12 => "Motor 1: finding both ends",
        13 => "Moving to the rest pose",
        _ => "Finalizing all motors",
    }
}

impl AnyPose<'_> {
    // ───────────────────────── state ─────────────────────────

    /// Takes the next state update and brings the unwrapped positions up to date.
    async fn refresh(&mut self) -> CalResult<()> {
        self.cal.check_stop().await?;
        #[cfg(test)]
        if test_probe::step_fails(self.step, self.step_since.elapsed().as_secs_f64()) {
            return Err(format!("Step {} failed (test)", self.step).into());
        }
        let motors = self.cal.next_motors().await?;
        let mut new_sample_of_4 = false;
        for m in motors {
            if m.id == 0 || m.id as usize > JOINTS {
                continue;
            }
            let i = m.id as usize - 1;
            let s = &m.state;
            if s.len() < RamRegister::PresentCurrent.address() as usize + 2 {
                continue;
            }
            let j = &mut self.j[i];
            if j.seen && j.stamp == m.monotonic_stamp_ns {
                continue;
            }
            let rd16 = |addr: u8| u16::from_le_bytes([s[addr as usize], s[addr as usize + 1]]);
            j.displayed = crate::protocol::get_motor_position(s) as i64;
            let counted = rd16(RamRegister::PresentPosition.address());
            j.beyond = counted & 0x8000 != 0 || counted > 4095;
            j.offset = rd16(EepromRegister::Offset.address()) as i16 as i64;
            let raw = (j.displayed + j.offset).rem_euclid(4096);
            if j.seen {
                let mut d = raw - j.raw;
                if d > 2048 {
                    d -= 4096;
                } else if d < -2048 {
                    d += 4096;
                }
                j.u += d;
            } else {
                j.u = raw;
            }
            j.raw = raw;
            let speed = rd16(RamRegister::PresentSpeed.address());
            j.speed = (speed & 0x7FFF) as i64 * if speed & 0x8000 != 0 { -1 } else { 1 };
            let load = rd16(RamRegister::PresentLoad.address());
            j.load = present_load(load);
            j.load_avg = if j.seen {
                j.load_avg + LOAD_SMOOTHING * (j.load as f64 - j.load_avg)
            } else {
                j.load as f64
            };
            j.torque_on = s[RamRegister::TorqueEnable.address() as usize] != 0;
            j.goal = crate::protocol::get_motor_goal_position(s) as i64;
            let voltage = s[RamRegister::PresentVoltage.address() as usize] as f64 / 10.0;
            if j.seen {
                self.lowest_supply = self.lowest_supply.min(voltage.max(j.voltage));
            }
            j.voltage = voltage;
            j.error = m.error.is_some();
            j.current = (rd16(RamRegister::PresentCurrent.address()) & 0x7FFF) as i64;
            let dir = j.load.signum();
            if j.torque_on && j.load.abs() >= NO_DRIVE_DUTY && j.current < NO_DRIVE_CURRENT {
                match j.no_drive_since {
                    Some((since, u0, d)) if d == dir && (j.u - u0).abs() <= NO_DRIVE_STILL => {
                        if m.monotonic_stamp_ns.saturating_sub(since) >= NO_DRIVE_TIME_NS {
                            j.no_drive = Some(dir);
                        }
                    }
                    _ => j.no_drive_since = Some((m.monotonic_stamp_ns, j.u, dir)),
                }
            } else {
                j.no_drive_since = None;
            }
            j.stamp = m.monotonic_stamp_ns;
            j.seen = true;
            new_sample_of_4 |= i == J4;
        }
        if self.plumb_on && new_sample_of_4 && self.plumb.len() < 50_000 {
            let m = &self.j[J4];
            self.plumb.push(PlumbSample {
                t: m.stamp as f64 * 1e-9,
                turn: self.forearm_turn(),
                u4: m.u,
                load: m.load as f64,
                usable: m.torque_on
                    && (m.load.abs() as f64) < m.limit_written.unwrap_or(1000) as f64 - 10.0,
            });
        }
        Ok(())
    }

    /// Waits until every listed motor has a newer sample.
    async fn wait_fresh(&mut self, joints: &[usize]) -> CalResult<()> {
        let stamps: Vec<u64> = joints.iter().map(|&i| self.j[i].stamp).collect();
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            self.refresh().await?;
            if joints
                .iter()
                .zip(&stamps)
                .all(|(&i, &st)| self.j[i].seen && self.j[i].stamp != st)
            {
                break;
            }
            if Instant::now() > deadline {
                return Err("Motor state is not updating".into());
            }
        }
        for (i, joint) in self.j.iter_mut().enumerate() {
            // (Reported once: the clean-up after the failure reads the motors again, to stop
            // the push and put the protection settings back.)
            if let Some(dir) = joint.no_drive.take() {
                joint.no_drive_since = None;
                return Err(format!(
                    "Motor {}: the servo does not push towards {} positions (large duty, no motor current, no motion); \
                     this is a fault of the servo, not of the pose: check or replace it",
                    i + 1,
                    if dir > 0 { "larger" } else { "smaller" }
                )
                .into());
            }
        }
        for &i in joints {
            if self.j[i].error && !self.ignore_errors {
                return Err(
                    format!("Motor {}: the servo reports an error (overload?)", i + 1).into(),
                );
            }
        }
        Ok(())
    }

    async fn pause(&mut self, ms: u64) -> CalResult<()> {
        let end = Instant::now() + Duration::from_millis(ms);
        while Instant::now() < end {
            self.refresh().await?;
        }
        Ok(())
    }

    // ───────────────────────── angles ─────────────────────────

    fn dir(&self, j: usize) -> f64 {
        self.model.joints[j].enc_dir
    }

    /// Direction of the forearm up to an unknown constant (rad): motors 2, 3 and 4 turn it
    /// about the same axis.
    fn forearm_turn(&self) -> f64 {
        [J2, J3, J4]
            .iter()
            .map(|&j| self.dir(j) * self.j[j].u as f64)
            .sum::<f64>()
            / TICKS_PER_RAD
    }

    fn q_at(&self, j: usize, u: i64) -> Option<f64> {
        self.j[j]
            .anchor
            .map(|(u0, q0)| q0 + self.dir(j) * (u - u0) as f64 / TICKS_PER_RAD)
    }

    fn q(&self, j: usize) -> Option<f64> {
        self.q_at(j, self.j[j].u)
    }

    fn u_for(&self, j: usize, q: f64) -> i64 {
        // Without a known angle the joint is simply left where it is.
        let Some((u0, q0)) = self.j[j].anchor else {
            return self.j[j].u;
        };
        u0 + (self.dir(j) * (q - q0) * TICKS_PER_RAD).round() as i64
    }

    /// Angle of the stop at the small-encoder end / the large-encoder end.
    fn stop_angles(&self, j: usize) -> (f64, f64) {
        let jd = &self.model.joints[j];
        if jd.enc_dir > 0.0 {
            (jd.lower, jd.upper)
        } else {
            (jd.upper, jd.lower)
        }
    }

    fn set_stop(&mut self, j: usize, dir: i64, u: i64) {
        let (q_min, q_max) = self.stop_angles(j);
        if dir < 0 {
            self.j[j].u_min = Some(u);
        } else {
            self.j[j].u_max = Some(u);
        }
        if self.j[j].u_min.is_some() != self.j[j].u_max.is_some() || self.j[j].anchor.is_none() {
            self.j[j].anchor = Some((u, if dir < 0 { q_min } else { q_max }));
        }
        info!(
            "Motor {}: stop {} at raw {}",
            j + 1,
            if dir < 0 { "min" } else { "max" },
            u.rem_euclid(4096)
        );
        if let (Some(min), Some(max), false) =
            (self.j[j].u_min, self.j[j].u_max, self.range_warned[j])
        {
            if let Some(warning) = range_warning(j, max - min, self.model.span_ticks(j)) {
                self.range_warned[j] = true;
                self.cal.add_warning(warning);
            }
        }
    }

    /// Known or predicted positions of both stops.
    fn range(&self, j: usize) -> Option<(i64, i64)> {
        let span = self.model.span_ticks(j).round() as i64;
        match (self.j[j].u_min, self.j[j].u_max) {
            (Some(a), Some(b)) => Some((a, b)),
            (Some(a), None) => Some((a, a + span)),
            (None, Some(b)) => Some((b - span, b)),
            (None, None) => self.j[j].anchor.map(|_| {
                let (q_min, q_max) = self.stop_angles(j);
                (self.u_for(j, q_min), self.u_for(j, q_max))
            }),
        }
    }

    /// All joint angles for the model; unknown ones are taken as zero (wrist) which is what
    /// the sequence has arranged by the time planning starts.
    fn q_all(&self) -> [f64; JOINTS] {
        let mut q = [0.0; JOINTS];
        for (i, v) in q.iter_mut().enumerate() {
            *v = self.q(i).unwrap_or(0.0);
        }
        q
    }

    // ───────────────────────── writes ─────────────────────────

    async fn set_limit(&mut self, j: usize, fraction: f64) -> CalResult<()> {
        let v = (fraction * 1000.0).round().clamp(0.0, 1000.0) as u16;
        if self.j[j].limit_written != Some(v) {
            self.cal
                .send_write_verified(
                    j as u8 + 1,
                    RamRegister::TorqueLimit.address(),
                    v.to_le_bytes().to_vec(),
                )
                .await?;
            self.j[j].limit_written = Some(v);
        }
        Ok(())
    }

    async fn set_speed(&mut self, j: usize, speed: u16) -> CalResult<()> {
        if self.j[j].speed_written != Some(speed) {
            self.cal
                .send_write_verified(
                    j as u8 + 1,
                    RamRegister::GoalSpeed.address(),
                    speed.to_le_bytes().to_vec(),
                )
                .await?;
            self.j[j].speed_written = Some(speed);
        }
        Ok(())
    }

    fn displayed_for(&self, j: usize, u: i64) -> i64 {
        self.j[j].displayed + (u - self.j[j].u)
    }

    fn margin(&self, j: usize) -> i64 {
        if matches!(j, J2 | J3 | J4 | J6) {
            FRAME_MARGIN_LOADED
        } else {
            FRAME_MARGIN
        }
    }

    fn in_frame(&self, j: usize, u: i64) -> bool {
        let m = self.margin(j);
        (m..=4095 - m).contains(&self.displayed_for(j, u))
    }

    /// Sends goal positions (in continuous steps) for several motors in one bus transaction.
    async fn set_goals(&mut self, goals: &[(usize, i64)]) -> CalResult<()> {
        let values: Vec<(u8, Vec<u8>)> = goals
            .iter()
            .map(|&(j, u)| {
                let m = self.margin(j) / 2;
                let d = self.displayed_for(j, u).clamp(m, 4095 - m) as u16;
                (j as u8 + 1, d.to_le_bytes().to_vec())
            })
            .collect();
        self.cal
            .sync_write(RamRegister::GoalPosition.address(), &values)
            .await
    }

    async fn stop_here(&mut self, joints: &[usize]) -> CalResult<()> {
        self.wait_fresh(joints).await?;
        let goals: Vec<(usize, i64)> = joints.iter().map(|&j| (j, self.j[j].u)).collect();
        self.set_goals(&goals).await
    }

    /// Writes an EEPROM byte/word only when the present value is not acceptable.
    async fn ensure_eeprom(
        &mut self,
        j: usize,
        reg: EepromRegister,
        wanted: u16,
        ok: impl Fn(u16) -> bool,
    ) -> CalResult<()> {
        let addr = reg.address();
        let size = reg.size() as usize;
        let id = j as u8 + 1;
        // A read that failed (time-out) shows the motor with an empty state until its next
        // good read: wait for a state that holds the register.
        let mut bytes = None;
        let deadline = Instant::now() + GOOD_READ_WAIT;
        while Instant::now() < deadline {
            self.cal.check_stop().await?;
            let motors = self.cal.next_motors().await?;
            let Some(m) = motors.iter().find(|m| m.id == id as u32) else {
                return Err(format!("Motor {} not found", id).into());
            };
            if let Some(b) = m.state.get(addr as usize..addr as usize + size) {
                bytes = Some(b.to_vec());
                break;
            }
        }
        let Some(bytes) = bytes else {
            return Err(format!("Motor {}: no good read of its registers", id).into());
        };
        let present = if size == 1 {
            bytes[0] as u16
        } else {
            u16::from_le_bytes([bytes[0], bytes[1]])
        };
        if ok(present) {
            return Ok(());
        }
        info!("Motor {}: {} {} -> {}", id, reg.name(), present, wanted);
        let value = if size == 1 {
            vec![wanted as u8]
        } else {
            wanted.to_le_bytes().to_vec()
        };
        self.cal.send_eeprom_write_verified(id, addr, value).await?;
        self.restore.push((j, addr, bytes));
        Ok(())
    }

    /// Puts the protection settings changed by `prepare` back after a failed or stopped run.
    /// Returns the ids of the motors whose settings stay raised.
    ///
    /// A motor that is holding a real load right now keeps its raised settings: the normal
    /// overload setting (25 %) would cut its torque after the 2 s protection time and let
    /// the arm sink. Its settings stay until the next successful calibration (or a freeze)
    /// writes the standard values; the servo's temperature protection still works. All other
    /// motors are restored one by one. After a stop every motor is restored: the stop has
    /// already switched the torque off.
    async fn restore_eeprom(&mut self, stopped: bool) -> Vec<u8> {
        if self.restore.is_empty() {
            return Vec::new();
        }
        if !stopped {
            // End any push against a contact first (goal = where each motor is), so only the
            // load of really holding the arm is left when it is read. Only motors that have
            // torque on: a goal write would switch a free motor on.
            let on: Vec<usize> = (0..JOINTS).filter(|&j| self.j[j].torque_on).collect();
            if !on.is_empty() {
                let _ = self.stop_here(&on).await;
            }
            let _ = self.pause(500).await;
        }
        let holding = |m: &Joint| !stopped && m.torque_on && m.load.abs() > RESTORE_HOLD_LOAD;
        let mut kept: Vec<u8> = Vec::new();
        for (j, addr, bytes) in std::mem::take(&mut self.restore) {
            let id = j as u8 + 1;
            if holding(&self.j[j]) {
                if !kept.contains(&id) {
                    kept.push(id);
                }
                continue;
            }
            if let Err(e) = self.cal.send_eeprom_write_verified(id, addr, bytes).await {
                log::warn!(
                    "Motor {}: could not restore register 0x{:02X}: {}",
                    id,
                    addr,
                    e
                );
                if !kept.contains(&id) {
                    kept.push(id);
                }
            }
        }
        if !kept.is_empty() {
            let loads: Vec<i64> = kept
                .iter()
                .map(|&id| self.j[id as usize - 1].load)
                .collect();
            log::warn!(
                "Protection settings left raised on motors {:?} (holding the arm, load {:?})",
                kept,
                loads
            );
        }
        kept
    }

    /// Makes the servo's 0..4095 window contain `lo..=hi` (continuous steps), rewriting the
    /// EEPROM Offset if it does not. When the range of the joint is known the whole range is
    /// put in the window, so no later write is needed.
    async fn ensure_frame(&mut self, j: usize, lo: i64, hi: i64) -> CalResult<()> {
        self.wait_fresh(&[j]).await?;
        if self.in_frame(j, lo) && self.in_frame(j, hi) {
            return Ok(());
        }
        let u = self.j[j].u;
        let (mut a, mut b) = (lo.min(hi), lo.max(hi));
        if let Some((r0, r1)) = self.range(j) {
            let (w0, w1) = (a.min(r0 - 60), b.max(r1 + 60));
            if w1 - w0 <= 4095 - 2 * self.margin(j) {
                a = w0;
                b = w1;
            }
        }
        if b - a > 4095 - 2 * self.margin(j) {
            return Err(format!(
                "Motor {}: move of {} steps does not fit the servo range",
                j + 1,
                b - a
            )
            .into());
        }
        // Centre a..b in the window.
        let new_displayed = 2048 - ((a + b) / 2 - u);
        self.rewrite_offset(j, new_displayed).await
    }

    /// Changes the EEPROM Offset so that the present position reads `new_displayed`.
    async fn rewrite_offset(&mut self, j: usize, new_displayed: i64) -> CalResult<()> {
        let id = j as u8 + 1;
        let offset = pick_offset(id, self.j[j].raw, new_displayed);
        if offset == self.j[j].offset {
            return Ok(());
        }
        info!("Motor {}: offset {} -> {}", id, self.j[j].offset, offset);
        let was_on = self.j[j].torque_on;
        // The goal in encoder steps: the same in every frame.
        let goal_raw = self.j[j].goal + self.j[j].offset;
        // One lost packet must not end the run, and must not send the motor off: a servo that
        // did not take the new Offset but got the goal re-labelled for it runs to a wrong
        // place (a real follower, 2026-12-08: motor 5 ran 1000 steps into its stop). So the
        // Offset is read back right after the write; when it is not there, the goal is put
        // back for the frame the servo is really in, and the write (the same every time) is
        // sent again.
        //
        // The write switches the torque off for a moment (`send_offset`). No way out of this
        // function may leave it off on a motor that was holding (a pitch motor would drop the
        // arm): the torque is put back first and the error is returned after that. `holding`
        // is true while the motor is known to be back as it was (or never held).
        let mut holding = true;
        for attempt in 1..=OFFSET_WRITE_TRIES {
            let stamp = self.j[j].stamp;
            let sent = self.send_offset(j, offset, goal_raw, was_on).await;
            let mut taken = false;
            let mut read: CalResult<()> = Ok(());
            for _ in 0..OFFSET_READS {
                read = self.wait_fresh(&[j]).await;
                if read.is_err() {
                    break;
                }
                if self.j[j].offset == offset {
                    taken = true;
                    break;
                }
            }
            #[cfg(test)]
            if sent.is_err() && test_probe::read_fails_after_broken_offset_write() {
                (taken, read) = (false, Err("Motor state is not updating (test)".into()));
            }
            holding = !was_on || (taken && sent.is_ok());
            // The frame the servo is in is known only from a sample taken after the write.
            // (After a stop the torque is off on purpose.)
            let fresh = self.j[j].stamp != stamp;
            if !holding && fresh && !self.cal.is_stopped() {
                let goal = (goal_raw - self.j[j].offset).rem_euclid(4096);
                let mut back = self
                    .cal
                    .send_write(
                        id,
                        RamRegister::GoalPosition.address(),
                        (goal as u16).to_le_bytes().to_vec(),
                    )
                    .await;
                if back.is_ok() {
                    back = self
                        .cal
                        .send_write(id, RamRegister::TorqueEnable.address(), vec![1])
                        .await;
                }
                match back {
                    Ok(()) => holding = true,
                    Err(e) => {
                        log::warn!("Motor {}: could not switch the torque back on ({})", id, e)
                    }
                }
            }
            if let Err(e) = read {
                return Err(if holding || self.cal.is_stopped() {
                    e
                } else {
                    format!("{}. Motor {} is left with its torque off", e, id).into()
                });
            }
            if taken && holding {
                if sent.is_err() {
                    let _ = self.cal.lock_eeprom(id).await;
                }
                self.offset_writes += 1;
                return Ok(());
            }
            match &sent {
                Err(e) => log::warn!(
                    "Motor {}: offset write failed on the bus ({}), try {}/{}",
                    id,
                    e,
                    attempt,
                    OFFSET_WRITE_TRIES
                ),
                Ok(()) => log::warn!(
                    "Motor {}: offset write was not accepted, try {}/{}",
                    id,
                    attempt,
                    OFFSET_WRITE_TRIES
                ),
            }
        }
        Err(format!(
            "Motor {}: offset write was not accepted ({} tries){}",
            id,
            OFFSET_WRITE_TRIES,
            if holding {
                ""
            } else {
                "; the motor is left with its torque off"
            }
        )
        .into())
    }

    /// One try of the Offset write of `rewrite_offset`.
    async fn send_offset(
        &mut self,
        j: usize,
        offset: i64,
        goal_raw: i64,
        was_on: bool,
    ) -> CalResult<()> {
        let id = j as u8 + 1;
        self.cal.unlock_eeprom(id).await?;
        self.cal
            .send_reg_write(
                id,
                EepromRegister::Offset.address(),
                (offset as i16).to_le_bytes().to_vec(),
            )
            .await?;
        // Short torque-off bracket: the trajectory restarts from the present position, whatever
        // the servo does with its old goal number in the new frame.
        if was_on {
            self.cal
                .send_write(id, RamRegister::TorqueEnable.address(), vec![0])
                .await?;
            #[cfg(test)]
            if test_probe::break_offset_write(j) {
                return Err("Command timeout (test)".into());
            }
        }
        self.cal.send_action(id).await?;
        if was_on {
            // Same goal as before, re-labelled for the new offset: a motor that holds a load
            // keeps its position error and does not sag.
            let goal = (goal_raw - offset).rem_euclid(4096);
            self.cal
                .send_write(
                    id,
                    RamRegister::GoalPosition.address(),
                    (goal as u16).to_le_bytes().to_vec(),
                )
                .await?;
            self.cal
                .send_write(id, RamRegister::TorqueEnable.address(), vec![1])
                .await?;
        }
        self.cal.lock_eeprom(id).await
    }

    // ───────────────────────── motion ─────────────────────────

    /// Goals of the motors that follow a sweeping master. `master_u` is the position the
    /// followers are planned for: the smooth sweep reference, not the measured position (see
    /// `sweep_inner`).
    fn slave_goals(&self, master: usize, master_u: i64, coupling: &Coupling) -> Vec<(usize, i64)> {
        match *coupling {
            Coupling::None => Vec::new(),
            Coupling::Counter {
                slave,
                master0,
                slave0,
            } => {
                let wanted = slave0 - (master_u - master0);
                let mut target = wanted;
                if let Some((lo, hi)) = self.range(slave) {
                    if hi - lo > 70 {
                        target = target.clamp(lo + 35, hi - 35);
                    }
                }
                vec![(slave, target)]
            }
            Coupling::Balanced => {
                let table = &self.tables[master - 1];
                let row = table.at(self.q_at(master, master_u).unwrap_or(HUB_POSE[master - 1]));
                vec![
                    (table.others[0], self.u_for(table.others[0], row[0])),
                    (table.others[1], self.u_for(table.others[1], row[1])),
                ]
            }
        }
    }

    /// A pitch motor that only holds the arm (it is not in `moving`) and has been at its
    /// torque limit for several samples in a row: the arm is about to sink.
    fn holder_at_limit(&mut self, moving: &[usize]) -> Option<usize> {
        let holder = [J2, J3, J4].into_iter().find(|&h| {
            !moving.contains(&h)
                // A leader shoulder in free air never gives way (see `shoulder_giving_way`).
                && !(h == J2 && self.shoulder_watched())
                && self.j[h].torque_on
                && self.j[h].load.abs() as f64 >= 0.93 * self.j[h].limit_written.unwrap_or(1000) as f64
        });
        self.overload_count = if holder.is_some() {
            self.overload_count + 1
        } else {
            0
        };
        if self.overload_count >= 4 {
            holder
        } else {
            None
        }
    }

    /// Keeps the weight-carrying motors away from the edge of their 0..4095 window, also when
    /// they only hold: a holder that sinks across the edge would see a full-turn error and
    /// drive itself into a stop with all its torque.
    async fn keep_holders_in_frame(&mut self) -> CalResult<()> {
        for j in [J2, J3, J4, J6] {
            let u = self.j[j].u;
            if self.j[j].seen && !(self.in_frame(j, u - 200) && self.in_frame(j, u + 200)) {
                info!(
                    "Motor {}: close to the edge of its position window, moving the window",
                    j + 1
                );
                self.ensure_frame(j, u - 700, u + 700).await?;
            }
        }
        Ok(())
    }

    /// The shoulder (motor 2) of a leader arm, while it holds the arm in free air (its last
    /// gravity wiggle moved freely both ways) and another motor moves: true when that move is
    /// about to make it fall. A shoulder that leans on the table or a stop is not watched here;
    /// it may give way as before.
    ///
    /// The leader shoulder has little torque to spare. Leaning forward, it falls within a
    /// second once it is at its limit, because the lean grows and gravity with it. Giving way
    /// (as `guard_holders` lets other holders do, to end a fight against the table) starts
    /// exactly that fall. So it never gives way. Instead the move is stopped, and the caller
    /// takes it back, when either
    /// - the shoulder load is above `SHOULDER_SOFT` of its torque limit and the move has added
    ///   `SHOULDER_GROWTH` or more to it (a move that takes load off the shoulder may go on),
    /// - or the shoulder is at its limit and has sunk `SHOULDER_SINK` steps.
    fn shoulder_giving_way(&mut self, moving: &[usize]) -> bool {
        let m = &self.j[J2];
        if !self.shoulder_watched() || moving.contains(&J2) || !m.torque_on {
            self.shoulder_count = 0;
            return false;
        }
        let limit = m.limit_written.unwrap_or(1000) as f64;
        let (load0, u0) = self.shoulder_start;
        let load = m.load.abs() as f64;
        // Smoothed loads here: one sample at the peak of a ring would hide the growth.
        let smooth = m.load_avg.abs();
        let loaded = smooth >= SHOULDER_SOFT * limit && smooth >= load0.abs() + SHOULDER_GROWTH;
        // Sinking = moving against its own push.
        let sunk = load >= 0.93 * limit && (u0 - m.u) * m.load.signum() >= SHOULDER_SINK;
        self.shoulder_count = if loaded || sunk {
            self.shoulder_count + 1
        } else {
            0
        };
        self.shoulder_count >= 4
    }

    /// True when the shoulder of a leader must not give way: its last wiggle found it in free
    /// air, or its load right now is large and has the sign of the weight of the arm (the
    /// other motors may have lifted the arm off the table since that wiggle).
    fn shoulder_watched(&self) -> bool {
        let m = &self.j[J2];
        let heavy = SHOULDER_CARRIES * m.limit_written.unwrap_or(1000) as f64;
        let weight = self.shoulder_uphill != 0 && m.load_avg * self.shoulder_uphill as f64 >= heavy;
        self.leader && (self.shoulder_free || weight)
    }

    /// Called when a move starts: clears the holder watch.
    fn start_guard(&mut self) {
        self.overloaded = None;
        self.overload_count = 0;
        self.yields = 0;
        self.shoulder_start = (self.j[J2].load_avg, self.j[J2].u);
        self.shoulder_count = 0;
    }

    /// Weight test for the shoulder of a leader that holds a large load: is that the weight of
    /// the arm (true) or a fight with the table or a stop (false)?
    ///
    /// The goal of the shoulder is let back a few steps at a time. Against a contact the load
    /// drops and the shoulder stays where it is. Under weight the load stays and the shoulder
    /// starts to sink; the test ends after `WEIGHT_TEST_SINK` steps (half a degree) and the
    /// goal goes back to where it was. A shoulder found to carry the arm is watched from then
    /// on (`shoulder_giving_way`) and does not give way.
    async fn shoulder_carries_weight(&mut self) -> CalResult<bool> {
        const WEIGHT_TEST_SINK: i64 = 6;
        self.wait_fresh(&[J2]).await?;
        let m = self.j[J2];
        let push: i64 = if m.load_avg >= 0.0 { 1 } else { -1 };
        let (u0, load0) = (m.u, m.load_avg.abs());
        let goal = m.u + (m.goal - m.displayed);
        let mut back = 0;
        let mut weight = false;
        loop {
            let now = self.j[J2];
            let sunk = (u0 - now.u) * push;
            if sunk >= WEIGHT_TEST_SINK {
                weight = now.load as f64 * push as f64 >= 0.7 * load0;
                break;
            }
            // Load gone without sinking, or the goal is back at the position: a contact.
            if (now.load as f64 * push as f64) < 0.7 * load0
                || (goal - push * back - now.u) * push <= 0
            {
                break;
            }
            back += 2;
            self.set_goals(&[(J2, goal - push * back)]).await?;
            self.wait_fresh(&[J2]).await?;
        }
        self.set_goals(&[(J2, goal)]).await?;
        self.pause(200).await?;
        log::debug!(
            "Motor 2 weight test: load {:.0}, goal let back {} steps, sank {} -> {}",
            load0 * push as f64,
            back,
            (u0 - self.j[J2].u) * push,
            if weight { "carries the arm" } else { "contact" }
        );
        if weight {
            self.shoulder_free = true;
            self.shoulder_uphill = push;
        }
        Ok(weight)
    }

    /// Watches the holding motors while others move. A holder at its limit first gives way
    /// (its goal is set to where it is): that ends a fight between position-held joints when
    /// the arm touches the table. If it keeps happening the holder is too weak; then the
    /// index of that motor is returned and the caller must stop.
    async fn guard_holders(&mut self, moving: &[usize]) -> CalResult<Option<usize>> {
        self.keep_holders_in_frame().await?;
        if self.shoulder_giving_way(moving) {
            return Ok(Some(J2));
        }
        let Some(holder) = self.holder_at_limit(moving) else {
            return Ok(None);
        };
        self.overload_count = 0;
        self.yields += 1;
        let u = self.j[holder].u;
        self.set_goals(&[(holder, u)]).await?;
        if self.yields > 8 {
            return Ok(Some(holder));
        }
        Ok(None)
    }

    /// Sweep speed of motor `j` in steps/s (see `FULL_SPEED_STALL_TORQUE`).
    fn sweep_speed(&self, j: usize) -> f64 {
        let mut factor = 1.0;
        if self.leader && matches!(j, J2 | J3 | J4) {
            // Without a strength measurement the slowest speed is used.
            let stall = self.stall_estimate.unwrap_or(0.0);
            factor = (stall / FULL_SPEED_STALL_TORQUE)
                .sqrt()
                .clamp(MIN_PITCH_SPEED_FACTOR, 1.0);
        }
        SWEEP_SPEED as f64 * factor
    }

    /// Moves `j` in direction `dir` until it stalls (returns `(true, position)`) or has gone
    /// `max_travel` steps (returns `(false, position)`).
    async fn sweep(
        &mut self,
        j: usize,
        dir: i64,
        max_travel: i64,
        coupling: Coupling,
    ) -> CalResult<(bool, i64)> {
        self.set_limit(j, self.limit[j]).await?;
        let result = self.sweep_inner(j, dir, max_travel, coupling).await;
        self.set_limit(j, self.hold[j]).await?;
        result
    }

    async fn sweep_inner(
        &mut self,
        j: usize,
        dir: i64,
        max_travel: i64,
        coupling: Coupling,
    ) -> CalResult<(bool, i64)> {
        // The servo may run a little faster than the reference below, so its own set-point
        // keeps up with the reference.
        let servo_speed = |v: f64| (v * 1.25).round() as u16;
        let mut speed = self.sweep_speed(j);
        self.set_speed(j, servo_speed(speed)).await?;
        let slaves: Vec<usize> = self
            .slave_goals(j, self.j[j].u, &coupling)
            .iter()
            .map(|g| g.0)
            .collect();
        for &s in &slaves {
            self.set_speed(s, SWEEP_SPEED * 2).await?;
            if let Some((lo, hi)) = self.range(s) {
                self.ensure_frame(s, lo, hi).await?;
            }
        }
        let mut watch = vec![j];
        watch.extend(&slaves);
        self.wait_fresh(&watch).await?;
        let end = self.j[j].u + dir * max_travel;
        // Motors that only hold during this sweep, and where they are now.
        let holders: Vec<(usize, i64)> = [J2, J3, J4]
            .into_iter()
            .filter(|h| !watch.contains(h))
            .map(|h| (h, self.j[h].u))
            .collect();
        // The goal of the sweeping motor is a reference that moves on with time at the sweep
        // speed. It never gets more than `LOOKAHEAD` ahead of the motor, so a blocked motor
        // pushes with its torque limit only. The followers are planned for the reference too
        // (kept within `SLAVE_LEAD` of the measured position). Goals computed from the measured
        // position of the master would close a loop through the bus: when the master swings,
        // the followers swing with it and push the master further (a light leader arm built
        // up a swing of 20 deg at 2 Hz that way). Goals that depend on time only cannot feed
        // a swing.
        const SLAVE_LEAD: i64 = 60;
        let p0 = self.j[j].u;
        // Start from the present goal: the holding torque stays as it is.
        let mut reference =
            (p0 + (self.j[j].goal - self.j[j].displayed).clamp(-LOOKAHEAD, LOOKAHEAD)) as f64;
        let mut last = Instant::now();
        let mut started = Instant::now();
        let mut history: VecDeque<(Instant, i64, i64)> = VecDeque::new();
        let mut idle_since: Option<Instant> = None;
        let timeout = Instant::now() + Duration::from_secs(90);
        self.start_guard();
        loop {
            self.wait_fresh(&watch).await?;
            let p = self.j[j].u;
            // A motor that holds the arm must not run out of torque while another one moves.
            if let Some(holder) = self.guard_holders(&watch).await? {
                self.stop_here(&watch).await?;
                self.pause(250).await?;
                self.overloaded = Some(holder);
                info!(
                    "Motor {}: sweep paused, motor {} is at its torque limit",
                    j + 1,
                    holder + 1
                );
                return Ok((false, self.j[j].u));
            }
            if self.slow_at.is_some_and(|x| (x - p) * dir < 250) {
                // Close to where the stop should be: arrive gently.
                speed = speed.min(SWEEP_SPEED as f64 / 3.0);
                self.set_speed(j, servo_speed(speed)).await?;
            }
            let now = Instant::now();
            // (A bus hiccup must not make the reference jump.)
            let dt = (now - last).as_secs_f64().min(0.1);
            last = now;
            reference += dir as f64 * speed * dt;
            let lead = (reference - p as f64) * dir as f64;
            if lead.abs() > LOOKAHEAD as f64 {
                reference = (p + dir * LOOKAHEAD * lead.signum() as i64) as f64;
            }
            if (end as f64 - reference) * dir as f64 <= 0.0 {
                reference = end as f64;
            }
            let carrot = reference.round() as i64;
            if !self.in_frame(j, carrot) {
                // Out of the servo window: stop, move the window, go on.
                self.stop_here(&[j]).await?;
                self.pause(250).await?;
                let p = self.j[j].u;
                self.ensure_frame(j, p - dir * 40, end.clamp(p - 3900, p + 3900))
                    .await?;
                started = Instant::now();
                last = started;
                reference = self.j[j].u as f64;
                history.clear();
                idle_since = None;
                continue;
            }
            let mut goals = vec![(j, carrot)];
            goals.extend(self.slave_goals(
                j,
                carrot.clamp(p - SLAVE_LEAD, p + SLAVE_LEAD),
                &coupling,
            ));
            self.set_goals(&goals).await?;

            if (end - p) * dir <= 6 {
                self.pause(200).await?;
                return Ok((false, self.j[j].u));
            }
            history.push_back((now, p, self.j[j].load * dir));
            while history.len() > 1 && now - history[1].0 >= STALL_WINDOW {
                history.pop_front();
            }
            let covered = now - started > SWEEP_GRACE && now - history[0].0 >= STALL_WINDOW;
            let (contact, push) =
                judge_window(&history, self.j[j].limit_written.unwrap_or(1000) as f64);
            let contact = if covered { contact } else { Contact::Moving };
            // Pushing with at least half of what the servo gives for the lead it can have here,
            // and either still for the whole `IDLE_TIMEOUT` or held far short of the end goal:
            // blocked, a stop (see `LOAD_PER_STEP_P16`). Not a droop: that rests a few steps short.
            // (Near the end of the travel the goal is less than `LOOKAHEAD` ahead, and so is all
            // the servo can push: a stop 50 steps before the end got 196 of the 200 a full
            // lookahead asks for and must not be taken as "arrived" (a real leader, 2026-12-26).)
            // (Not under half a lookahead: a droop a few steps short of the end is no stop.)
            let lead_room = ((end - p) * dir).clamp(LOOKAHEAD / 2, LOOKAHEAD);
            let reach = LOAD_PER_STEP_P16 * ELROBOT_PID.p as f64 / 16.0 * lead_room as f64;
            let idle_long = idle_since.is_some_and(|t| now - t > IDLE_TIMEOUT);
            let held_short = carrot == end && (end - p) * dir >= LOOKAHEAD / 2;
            let contact = if contact == Contact::Idle
                && (idle_long || held_short)
                && push >= STALL_PUSH * reach
            {
                Contact::Stop
            } else {
                contact
            };
            if contact == Contact::Idle && carrot == end {
                // The goal is the end of the travel and the motor rests a few steps short of
                // it without much effort (P-controller droop under load): arrived, no stop.
                self.pause(200).await?;
                return Ok((false, self.j[j].u));
            }
            if contact == Contact::Idle {
                if now - *idle_since.get_or_insert(now) > IDLE_TIMEOUT {
                    self.stop_here(&watch).await?;
                    return Err(format!(
                        "Motor {}: stands still without pushing; its goal does not get through",
                        j + 1
                    )
                    .into());
                }
            } else {
                idle_since = None;
            }
            if contact == Contact::Stop {
                log::debug!("Motor {}: contact at {} (mean push {:.0})", j + 1, p, push);
                // Contact: stop pushing right away.
                self.stop_here(&watch).await?;
                self.pause(250).await?;
                // A stop found while the arm sagged or slid is not trustworthy.
                let all: Vec<usize> = holders.iter().map(|h| h.0).collect();
                if !all.is_empty() {
                    self.wait_fresh(&all).await?;
                }
                if let Some(&(h, _)) = holders
                    .iter()
                    .find(|&&(h, u0)| (self.j[h].u - u0).abs() > 120)
                {
                    return Err(format!(
                        "Motor {} gave way while motor {} was measured; the arm needs support",
                        h + 1,
                        j + 1
                    )
                    .into());
                }
                return Ok((true, self.j[j].u));
            }
            if now > timeout {
                self.stop_here(&watch).await?;
                return Err(format!("Motor {}: sweep timed out", j + 1).into());
            }
        }
    }

    /// A sweep for the phase where the pitch angles are not known yet. On the weak leader the
    /// sweep is cut into ~20 deg pieces and motor 2 re-balances the column after each piece,
    /// so no motor has to hold a badly balanced arm. On any arm a sweep that stopped because a
    /// holding motor was at its limit is continued after re-balancing.
    async fn sweep_balanced(
        &mut self,
        j: usize,
        dir: i64,
        max_travel: i64,
        coupling: Coupling,
    ) -> CalResult<(bool, i64)> {
        self.wait_fresh(&[j]).await?;
        let end = self.j[j].u + dir * max_travel;
        let piece = if self.leader {
            (deg(20.0) * TICKS_PER_RAD) as i64
        } else {
            max_travel
        };
        let mut overloads = 0;
        loop {
            let left = (end - self.j[j].u) * dir;
            if left <= 6 {
                return Ok((false, self.j[j].u));
            }
            let before = self.j[j].u;
            let (hit, u) = self.sweep(j, dir, left.min(piece), coupling).await?;
            if hit {
                return Ok((true, u));
            }
            if let Some(holder) = self.overloaded {
                overloads = if (u - before).abs() < 30 {
                    overloads + 1
                } else {
                    0
                };
                if overloads >= 2 {
                    return Err(format!(
                        "Motor {} cannot hold the arm while motor {} moves",
                        holder + 1,
                        j + 1
                    )
                    .into());
                }
            } else if (end - u) * dir <= 6 || (u - before).abs() < 30 {
                // At the end, or `sweep` judged "arrived" short of it (rests there without a
                // stop): another piece would only end there again.
                return Ok((false, u));
            }
            let balance = self.raise(J2).await?;
            if balance == Raise::Weak && self.overloaded.is_some() {
                return Err(
                    format!("Motor 2 cannot hold the arm while motor {} moves", j + 1).into(),
                );
            }
        }
    }

    /// One line for the log about a move that failed: per motor start, target, goal, position,
    /// load, current, voltage and torque limit.
    fn move_report(
        &self,
        joints: &[usize],
        goal: &dyn Fn(usize) -> i64,
        starts: &[i64],
        targets: &[(usize, i64)],
    ) -> String {
        joints
            .iter()
            .enumerate()
            .map(|(k, &j)| {
                format!(
                    "motor {}: {} -> {}, goal {}, at {}, load {}, current {}, {:.1} V, limit {:?}",
                    j + 1,
                    starts[k],
                    targets[k].1,
                    goal(k),
                    self.j[j].u,
                    self.j[j].load,
                    self.j[j].current,
                    self.j[j].voltage,
                    self.j[j].limit_written
                )
            })
            .collect::<Vec<_>>()
            .join("; ")
    }

    /// Moves several motors to absolute positions together (same duration for all).
    /// Returns false when a motor could not follow (blocked or too weak).
    async fn move_joints(&mut self, targets: &[(usize, i64)], speed: f64) -> CalResult<bool> {
        let joints: Vec<usize> = targets.iter().map(|t| t.0).collect();
        self.wait_fresh(&joints).await?;
        for &(j, target) in targets {
            let u = self.j[j].u;
            self.ensure_frame(j, u.min(target) - 20, u.max(target) + 20)
                .await?;
            self.set_limit(j, self.hold[j]).await?;
            self.set_speed(j, (speed * 1.6) as u16).await?;
        }
        self.wait_fresh(&joints).await?;
        let starts: Vec<i64> = joints.iter().map(|&j| self.j[j].u).collect();
        let max_dist = targets
            .iter()
            .zip(&starts)
            .map(|(t, s)| (t.1 - s).abs())
            .max()
            .unwrap_or(0) as f64;
        if max_dist < 3.0 {
            return Ok(true);
        }
        let duration = max_dist / speed + 0.15;
        let mut progress = 0.0f64; // seconds of trajectory time
        let mut last = Instant::now();
        let mut stalled = Duration::ZERO;
        let mut done_since: Option<Instant> = None;
        self.start_guard();
        loop {
            self.wait_fresh(&joints).await?;
            if let Some(holder) = self.guard_holders(&joints).await? {
                self.stop_here(&joints).await?;
                self.pause(200).await?;
                self.overloaded = Some(holder);
                info!("Move stopped: motor {} is at its torque limit", holder + 1);
                return Ok(false);
            }
            let now = Instant::now();
            let dt = now - last;
            last = now;
            let s = (progress / duration).min(1.0);
            let goal =
                |k: usize| starts[k] + ((targets[k].1 - starts[k]) as f64 * s).round() as i64;
            let lag = (0..joints.len())
                .map(|k| (goal(k) - self.j[joints[k]].u).abs())
                .max()
                .unwrap();
            if lag > 150 {
                stalled += dt;
            } else {
                progress += dt.as_secs_f64();
                stalled = Duration::ZERO;
            }
            if stalled > Duration::from_millis(1200) {
                info!(
                    "Move stopped: lag {} steps for 1.2 s at {:.0} % of the way; {}",
                    lag,
                    s * 100.0,
                    self.move_report(&joints, &|k| goal(k), &starts, targets)
                );
                self.stop_here(&joints).await?;
                self.pause(200).await?;
                return Ok(false);
            }
            let goals: Vec<(usize, i64)> =
                (0..joints.len()).map(|k| (joints[k], goal(k))).collect();
            self.set_goals(&goals).await?;
            if s >= 1.0 {
                let since = *done_since.get_or_insert(now);
                let settled = joints.iter().all(|&j| self.j[j].speed.abs() < 8);
                if (settled && now - since > Duration::from_millis(150))
                    || now - since > Duration::from_millis(1500)
                {
                    let worst = targets
                        .iter()
                        .map(|&(j, t)| (t - self.j[j].u).abs())
                        .max()
                        .unwrap();
                    if worst > 110 {
                        info!(
                            "Move ended {} steps short; {}",
                            worst,
                            self.move_report(&joints, &|k| goal(k), &starts, targets)
                        );
                    }
                    return Ok(worst <= 110);
                }
            }
        }
    }

    // ───────────────────────── gravity ─────────────────────────

    async fn mean_load(&mut self, j: usize) -> CalResult<f64> {
        self.pause(180).await?;
        let mut sum = 0.0;
        for _ in 0..3 {
            self.wait_fresh(&[j]).await?;
            sum += self.j[j].load as f64;
        }
        Ok(sum / 3.0)
    }

    /// Pushes the joint `w` steps in direction `dir` by moving the goal ahead little by little,
    /// then leaves the goal where it is. Works with any P gain and any load: the goal lead grows
    /// until the motor moves. Returns false when it does not move (blocked or too weak).
    async fn nudge(&mut self, j: usize, dir: i64, w: i64) -> CalResult<bool> {
        let result = self.nudge_inner(j, dir, w).await;
        self.set_limit(j, self.hold[j]).await?;
        result
    }

    async fn nudge_inner(&mut self, j: usize, dir: i64, w: i64) -> CalResult<bool> {
        // The goal may run this far ahead of the joint (enough for 100 % duty with any P gain).
        const MAX_LEAD: i64 = 400;
        self.wait_fresh(&[j]).await?;
        let p0 = self.j[j].u;
        let reach = w + MAX_LEAD + 60;
        self.ensure_frame(
            j,
            p0 - if dir < 0 { reach } else { MAX_LEAD },
            p0 + if dir > 0 { reach } else { MAX_LEAD },
        )
        .await?;
        self.set_limit(j, self.limit[j]).await?;
        self.set_speed(j, SWEEP_SPEED).await?;
        self.wait_fresh(&[j]).await?;
        let p0 = self.j[j].u;
        let mut lead = 0;
        // The shoulder of a leader starts from its present goal, not from its present
        // position: a goal at the position would take its holding torque away at once, and a
        // shoulder close to its limit drops before the goal has come back.
        let shoulder = self.leader && j == J2;
        if shoulder {
            lead = ((self.j[j].goal - self.j[j].displayed) * dir).clamp(-MAX_LEAD, MAX_LEAD);
        }
        // Did it already hold a large load in the direction of this push before the push?
        let heavy = SHOULDER_CARRIES * self.j[j].limit_written.unwrap_or(1000) as f64;
        let carried =
            shoulder && self.shoulder_uphill == dir && self.j[j].load_avg * dir as f64 >= heavy;
        let mut waited = 0;
        self.start_guard();
        loop {
            if let Some(holder) = self.guard_holders(&[j]).await? {
                if self.leader && holder == J2 {
                    // The shoulder cannot take what this push moved onto it: straight back to
                    // where the push began, before the shoulder sinks further.
                    self.set_goals(&[(j, p0)]).await?;
                    self.pause(350).await?;
                } else {
                    self.stop_here(&[j]).await?;
                    self.pause(200).await?;
                }
                self.overloaded = Some(holder);
                return Ok(false);
            }
            let moved = (self.j[j].u - p0) * dir;
            if self.trace_on {
                self.trace.push((moved, (self.j[j].load * dir) as f64));
            }
            if moved >= w {
                return Ok(true);
            }
            if lead - moved.max(0) < MAX_LEAD {
                // Slow, so the joint creeps and does not overshoot its resting point; a bit
                // faster once it is under way on a long step.
                lead += if moved > 30 && w - moved > 60 { 8 } else { 4 };
                waited = 0;
                self.set_goals(&[(j, p0 + dir * lead)]).await?;
            } else {
                waited += 1;
                if waited > 20 {
                    // Not moving with the full torque limit: release and back off a little so
                    // nothing stays pressed against the obstacle.
                    self.wait_fresh(&[j]).await?;
                    // (A leader shoulder that was pushed back while it pushed with all it has
                    // is not at an obstacle: the weight of the arm is more than it can lift.
                    // It keeps its goal and holds what it can.)
                    // (The same when it held a large load this way before the push: letting go
                    // of a load it carried would drop it.)
                    let pushed_back = shoulder && (self.j[j].u - p0) * dir <= -SHOULDER_PUSHED_BACK;
                    if !(pushed_back || carried) {
                        self.set_goals(&[(j, self.j[j].u - dir * 12)]).await?;
                    }
                    self.pause(250).await?;
                    return Ok(false);
                }
            }
            self.wait_fresh(&[j]).await?;
        }
    }

    /// Small wiggle around the present position. The holding load after coming from below
    /// and after coming from above differ by twice the friction; their mean is gravity.
    /// The second leg goes in `last_dir`, so the wiggle ends one leg further that way (uphill
    /// when the caller knows it) and never walks the joint downhill.
    async fn measure_gravity(&mut self, j: usize, last_dir: i64) -> CalResult<Gravity> {
        const W: i64 = 25;
        self.wait_fresh(&[j]).await?;
        let p0 = self.j[j].u;
        // A leg counts only if the joint really moved and the motor was not at its limit
        // (pushing into something soft, like the table through the other joints).
        let saturated = 850.0 * self.limit[j];
        let mut load = [0.0; 2]; // [after a move towards -, after a move towards +]
        let mut ok = [false; 2];
        let near_limit = SHOULDER_SOFT * self.j[J2].limit_written.unwrap_or(1000) as f64;
        let near = self.leader
            && j == J2
            && self.j[J2].torque_on
            && self.j[J2].load_avg.abs() >= near_limit;
        if near && self.shoulder_carries_weight().await? {
            // A shoulder that holds with nearly all it has is never moved downhill by a
            // wiggle: friction is part of what holds it, and it would not catch the arm
            // again. (The weight test above has told weight from a contact.) Only the leg
            // uphill. If it cannot move that way, the reading is "the same large load both
            // ways", which `raise` reports as too weak.
            let dir: i64 = if self.j[J2].load_avg >= 0.0 { 1 } else { -1 };
            let moved = self.nudge_inner(j, dir, W).await;
            let reading = match moved {
                Ok(_) if self.overloaded.is_none() => self.mean_load(j).await,
                _ => Ok(self.j[J2].load_avg),
            };
            self.set_limit(j, self.hold[j]).await?;
            let moved = moved? && self.overloaded.is_none() && (self.j[j].u - p0) * dir >= W / 2;
            let reading = reading?;
            if moved {
                // It moved up against that load: this is weight, not a wedge.
                self.shoulder_free = true;
                self.shoulder_uphill = dir;
            }
            let up_ok = moved && reading.abs() < saturated;
            return Ok(Gravity {
                l_plus: reading,
                l_minus: reading,
                plus_ok: up_ok && dir > 0,
                minus_ok: up_ok && dir < 0,
            });
        }
        for (leg, dir) in [(0, -last_dir), (1, last_dir)] {
            let k = if dir > 0 { 1 } else { 0 };
            let travel = if leg == 0 {
                W
            } else {
                ((p0 + dir * W) - self.j[j].u) * dir
            };
            // The reading is taken with the same (probe) torque limit as the move.
            let moved = self.nudge_inner(j, dir, travel.max(W)).await;
            let reading = match moved {
                Ok(_) if self.overloaded.is_none() => self.mean_load(j).await,
                _ => Ok(0.0),
            };
            self.set_limit(j, self.hold[j]).await?;
            let moved = moved?;
            if self.overloaded.is_some() {
                return Ok(Gravity {
                    l_plus: load[1],
                    l_minus: load[0],
                    plus_ok: false,
                    minus_ok: false,
                });
            }
            load[k] = reading?;
            ok[k] = moved && (self.j[j].u - p0) * dir >= W / 2 && load[k].abs() < saturated;
        }
        if j == J2 {
            // Free both ways and no more effort than friction explains: nothing props it.
            let band = if self.leader {
                LEADER_FRICTION_BAND
            } else {
                FOLLOWER_FRICTION_BAND
            };
            let free = ok[0] && ok[1] && load[1] - load[0] <= band;
            // Or a large load of the same sign after both legs: that is the weight of the
            // arm. (A shoulder wedged between two contacts pushes one way, then the other.)
            let heavy = SHOULDER_CARRIES * 1000.0 * self.limit[J2];
            let carrying = load[0] * load[1] > 0.0 && load[0].abs().min(load[1].abs()) >= heavy;
            self.shoulder_free = free || carrying;
            // Which way is uphill: only from a reading that shows the weight clearly.
            let g = 0.5 * (load[0] + load[1]);
            if carrying || (free && g.abs() >= SHOULDER_UPHILL * 1000.0 * self.limit[J2]) {
                self.shoulder_uphill = if g > 0.0 { 1 } else { -1 };
            }
        }
        Ok(Gravity {
            l_plus: load[1],
            l_minus: load[0],
            plus_ok: ok[1],
            minus_ok: ok[0],
        })
    }

    /// Moves the joint against gravity until the part above it is balanced (or a stop is in
    /// the way). Step sizes come from a sine fit through the last two gravity readings.
    async fn raise(&mut self, j: usize) -> CalResult<Raise> {
        let limit = self.limit[j] * 1000.0;
        self.raise_moves = 0;
        let mut prev: Option<(i64, f64)> = None;
        let mut amplitude = 0.0f64;
        let mut last_g = 0.0;
        let mut backed_off = 0;
        let mut contact_tries = 0;
        let mut stepped_back = false;
        let mut uphill: i64 = 1;
        // The side the joint was last lifted off a support to.
        let mut lifted: Option<i64> = None;
        // Set by a free lift-off, for the wiggle right after it: the side it went to and the
        // position it started from.
        let mut just_lifted: Option<(i64, i64)> = None;
        // The direction of a climb that stalled at the torque limit.
        let mut stalled: Option<i64> = None;
        let mut both_free = false;
        // A weak arm must creep: a big step of the column past its balance point cannot be
        // caught again by a motor that has little torque to spare.
        let (first_step, max_step, tries) = match (self.leader, j == J2) {
            (true, true) => (deg(6.0), deg(10.0), 24),
            (true, false) => (deg(12.0), deg(30.0), 18),
            (false, _) => (deg(20.0), deg(60.0), 14),
        };
        for _ in 0..tries {
            let m = self.measure_gravity(j, uphill).await?;
            if let Some(holder) = self.overloaded {
                return Ok(Raise::HolderWeak(holder));
            }
            let u = self.j[j].u;
            self.last_wiggle[j] = Some((u, m));
            both_free = m.plus_ok && m.minus_ok;
            // Info, not debug: a wrong "Balanced" can only be understood from these readings.
            info!(
                "Motor {}: gravity probe at {}: +{:.0} ({}) -{:.0} ({})",
                j + 1,
                u,
                m.l_plus,
                m.plus_ok,
                m.l_minus,
                m.minus_ok
            );
            let band = if self.leader {
                LEADER_FRICTION_BAND
            } else {
                FOLLOWER_FRICTION_BAND
            };
            if let Some((side, from)) = just_lifted.take() {
                // Off a support the way is uphill: the joint has to hold against gravity
                // towards the side it was lifted to. When it moved there freely and gravity
                // pulls it further that way, the lift-off went downhill: nothing held the
                // joint where it was, and the loads of that wiggle were its own friction.
                //
                // Without this, a joint with much gearbox friction that stands balanced close
                // to a stop is never cleared ("free both ways" needs a free lift-off to both
                // sides, and one side ends at the stop): every later wiggle sends it 25 deg
                // off balance again. In the simulator (friction 1.7 times the model's) that
                // walked a shoulder that stood upright back down onto the table, and the run
                // ended with "cannot lift the arm off its support".
                // (Follower only: one leader start of the A/B/C sets on the check model went
                // from a clean error to a fall with it.)
                let g = 0.5 * (m.l_plus + m.l_minus);
                let friction = 0.5 * (m.l_plus - m.l_minus).abs();
                let downhill = both_free && g * side as f64 <= -(0.35 * friction).max(14.0);
                if downhill && !self.leader && !self.outward_is_friction[j] {
                    info!("Motor {}: the lift-off {:+} went downhill; the loads of its wiggle were friction", j + 1, side);
                    self.outward_is_friction[j] = true;
                }
                // The joint came here freely a moment ago, and now the way back is shut:
                // that is no obstacle, there was none on the way here. It is the weight of
                // the arm, more than the probe torque limit lifts. Read as "uphill is
                // blocked" below, it would get a step of 30 deg "away from the block", which
                // is further down: a shoulder that stood upright went onto the table that
                // way. So the joint goes back to where it stood, with the torque it holds
                // with, and is looked at there again (its loads there were friction).
                let (onward_ok, back_ok) = if side > 0 {
                    (m.plus_ok, m.minus_ok)
                } else {
                    (m.minus_ok, m.plus_ok)
                };
                if !self.leader && onward_ok && !back_ok {
                    info!(
                        "Motor {}: cannot go back from the lift-off {:+} with its probe torque; back to {} with the holding torque",
                        j + 1, side, from
                    );
                    self.raise_moves += 1;
                    let back = self.move_joints(&[(j, from)], MOVE_SPEED).await?;
                    if let Some(holder) = self.overloaded {
                        return Ok(Raise::HolderWeak(holder));
                    }
                    if !back {
                        return Ok(Raise::Weak);
                    }
                    self.outward_is_friction[j] = true;
                    lifted = None;
                    prev = None;
                    uphill = -side;
                    continue;
                }
            }
            let outward = match (self.outward_is_friction[j], self.leader) {
                (true, _) => f64::INFINITY,
                (false, true) => LEADER_OUTWARD,
                (false, false) => FOLLOWER_OUTWARD,
            };
            if both_free && rests_on_support(m.l_plus, m.l_minus, band, outward) {
                // Both legs needed real effort in their own direction: the joint lies on
                // something (table, another part) and the load says nothing about gravity.
                contact_tries += 1;
                info!(
                    "Motor {}: rests on a support at {} (wiggle {:+.0} / {:+.0}), try {}",
                    j + 1,
                    u,
                    m.l_plus,
                    m.l_minus,
                    contact_tries
                );
                if contact_tries > 4 {
                    return Ok(Raise::Stuck);
                }
                prev = None;
                stalled = None;
                self.raise_moves += 2;
                if self.leader && j == J2 {
                    // (The shoulder of a leader is never pushed 25 deg into the unknown.)
                    // Get away from the contact: the side that moves freely is the way out.
                    let step = (deg(9.0) * TICKS_PER_RAD) as i64;
                    for away in [1, -1] {
                        let reached = self
                            .move_joints(&[(j, u + away * step)], MOVE_SPEED)
                            .await?;
                        if reached && (self.j[j].u - u) * away > step * 2 / 3 {
                            break;
                        }
                        self.move_joints(&[(j, u)], MOVE_SPEED).await?;
                    }
                    continue;
                }
                // One side lifts the joint off its support, the other presses it on. The
                // wiggle cannot tell them apart (both push back), a longer push can: a weight
                // is carried and the joint goes on, a press stalls or grows all the way.
                // (A side that was tried before and led back here was the press. Without that,
                // the side that pushed back less goes first: the table is stiffer than a
                // weight that is only partly carried yet.)
                let softer = if m.l_plus.abs() <= m.l_minus.abs() {
                    1
                } else {
                    -1
                };
                let first = lifted.map(|side| -side).unwrap_or(softer);
                let before = lifted.take();
                for side in [first, -first] {
                    match self.lift_off(j, side).await? {
                        Lift::Free => {
                            if before == Some(-side) && m.l_plus - m.l_minus <= band {
                                // It went freely the other way before, came back, and now
                                // goes freely this way: nothing holds it here. Those
                                // loads were its own friction.
                                info!("Motor {}: free both ways; the loads of its wiggle are friction", j + 1);
                                self.outward_is_friction[j] = true;
                            }
                            lifted = Some(side);
                            just_lifted = Some((side, u));
                            uphill = side;
                            break;
                        }
                        Lift::Holder(holder) => return Ok(Raise::HolderWeak(holder)),
                        Lift::Blocked => {
                            self.move_joints(&[(j, u)], MOVE_SPEED).await?;
                        }
                    }
                }
                continue;
            }
            if let Some(side) = stalled.take() {
                let blocked = if side > 0 { !m.plus_ok } else { !m.minus_ok };
                if j == J2 && !self.leader && blocked {
                    // The shoulder showed a clear load, started uphill, stalled at its torque
                    // limit, and that side is still shut: the arm is too heavy for it as it
                    // lies (stretched out). The other side is only the way back down onto
                    // the support, and its small load is not "balanced". The next round
                    // folds the arm further before the shoulder tries again.
                    info!(
                        "Motor 2: cannot lift the arm as it lies (stalled at {} going {:+})",
                        u, side
                    );
                    return Ok(Raise::Weak);
                }
            }
            let weak_at = if self.leader { 0.6 } else { 0.85 };
            let heavy_both =
                m.l_plus * m.l_minus > 0.0 && m.l_plus.abs().min(m.l_minus.abs()) > weak_at * limit;
            if self.leader && j == J2 && !m.plus_ok && !m.minus_ok && heavy_both {
                // Neither way, with the same large load: the weight of the arm is all the
                // shoulder can hold. (Wedged between two contacts the loads differ in sign.)
                return Ok(Raise::Weak);
            }
            // With one side blocked the arm rests on something; the free side tells the direction.
            let g = match (m.plus_ok, m.minus_ok) {
                (true, true) => 0.5 * (m.l_plus + m.l_minus),
                (true, false) => m.l_plus,
                (false, true) => m.l_minus,
                (false, false) => return Ok(Raise::Stuck),
            };
            last_g = g;
            let friction = if m.plus_ok && m.minus_ok {
                0.5 * (m.l_plus - m.l_minus).abs()
            } else {
                0.0
            };
            let threshold = (0.12 * amplitude).max(0.35 * friction).max(14.0);
            if g.abs() < threshold {
                if m.plus_ok != m.minus_ok && backed_off < 3 {
                    // Balanced but touching something on one side: move away from it and look
                    // again, so the reading is not disturbed by the contact.
                    backed_off += 1;
                    self.raise_moves += 2;
                    let away: i64 = if m.plus_ok { 1 } else { -1 };
                    let step = (deg(12.0) * TICKS_PER_RAD) as i64;
                    self.move_joints(&[(j, u + away * step)], MOVE_SPEED)
                        .await?;
                    if (self.j[j].u - u) * away < step / 2 {
                        // Shut on one side and no way out on the other: the joint is not
                        // balanced, it sits between two things (a shoulder between its stop
                        // and an arm too heavy for it reads like this).
                        info!(
                            "Motor {}: shut one way at {} and cannot move away the other way",
                            j + 1,
                            u
                        );
                        return Ok(Raise::Stuck);
                    }
                    prev = None;
                    continue;
                }
                if !both_free {
                    // No load, one side shut, and every look from further away led back
                    // here: the balance point is at this stop (or just behind it).
                    return Ok(Raise::BlockedUp(if m.plus_ok { -1 } else { 1 }));
                }
                return Ok(Raise::Balanced);
            }
            let dir: i64 = if g > 0.0 { 1 } else { -1 };
            if let Some((u0, g0)) = prev {
                if g0 * g < 0.0 && m.plus_ok && m.minus_ok {
                    // The last step went over the top: the balance point lies between the two
                    // readings. Go to where the straight line between them crosses zero.
                    let target =
                        u + ((u0 - u) as f64 * g.abs() / (g.abs() + g0.abs())).round() as i64;
                    let way = target - u;
                    if way.abs() > 6 {
                        self.nudge(j, way.signum(), way.abs()).await?;
                    }
                    return Ok(Raise::Balanced);
                }
            }
            if (dir > 0 && !m.plus_ok) || (dir < 0 && !m.minus_ok) {
                if j == J2 && heavy_both {
                    // The shoulder carries a load close to its limit after both legs of the
                    // wiggle: that is the weight of the arm, not a stop or the table. A step
                    // "away from the block" would be a step downhill that it cannot catch.
                    return Ok(Raise::Weak);
                }
                if !stepped_back {
                    // "Uphill is blocked" has two causes that look the same from here: a hard
                    // stop with the balance point behind it, or the arm propped on the table
                    // (then the load is the table pushing back, not gravity). Step away from
                    // the block once and look again: off the table the reading is true; at a
                    // real stop the next reading leads straight back to it.
                    stepped_back = true;
                    self.raise_moves += 2;
                    let shoulder_before = self.j[J2].load_avg.abs();
                    self.nudge(j, -dir, (deg(30.0) * TICKS_PER_RAD) as i64)
                        .await?;
                    let stopped = self.overloaded.is_some();
                    // Also when the step went through but left the shoulder close to its
                    // limit: the next wiggle of this motor would be one push too many.
                    if self.leader {
                        self.pause(200).await?;
                    }
                    let shoulder_now = self.j[J2].load_avg.abs();
                    let soft = SHOULDER_SOFT * self.j[J2].limit_written.unwrap_or(1000) as f64;
                    let loaded = j != J2
                        && self.shoulder_watched()
                        && shoulder_now >= soft
                        && shoulder_now >= shoulder_before + SHOULDER_GROWTH;
                    if !stopped && !loaded {
                        prev = None;
                        continue;
                    }
                    // The step away moved weight onto a holding motor (the shoulder) that
                    // cannot take it: go back to the block and report it as it was read.
                    let back = (u - self.j[j].u) * dir;
                    info!(
                        "Motor {}: step away from the block taken back ({} steps)",
                        j + 1,
                        back
                    );
                    if back > 10 {
                        self.nudge(j, dir, back - 6).await?;
                    }
                }
                return Ok(if g.abs() > weak_at * limit {
                    Raise::Weak
                } else {
                    Raise::BlockedUp(dir)
                });
            }
            // Sine fit: g(u) = A * sin((u_top - u) / TICKS_PER_RAD).
            let mut step = first_step;
            if !self.leader && prev.is_none() && self.known_amplitude[j] > g.abs() {
                // A later `raise` of the same stand-up (follower). A reading just above the
                // threshold means the balance point is close: go as far as the sine of the
                // joint's last fit puts it (at least 5 deg), not the full 20 deg.
                // The full first step (233 steps) overshot and unbalanced the other two
                // joints: in later rounds on the real follower (23 runs, 2026-12-09) many
                // moves were 230-255 steps. In the simulator (1000 runs) the sized step took
                // the follower's stand-up from a median of 69 s to 57 s (rest pose: 55 to
                // 42 s) with no other change in the results. Turning motor 3/4 back with each
                // shoulder step, so the part above keeps its direction, did not help there
                // (median 68-72 s).
                step = (g.abs() / self.known_amplitude[j]).asin();
            }
            if let Some((u0, g0)) = prev {
                let delta = (u - u0) as f64 / TICKS_PER_RAD;
                if delta.abs() > deg(3.0) {
                    let a_cos = (g0 * delta.cos() - g) / delta.sin();
                    let x0 = g0.atan2(a_cos);
                    let x1 = x0 - delta;
                    amplitude = (g0 * g0 + a_cos * a_cos).sqrt();
                    self.known_amplitude[j] = amplitude;
                    step = if x1 * dir as f64 > 0.0 && x1.abs() < deg(100.0) {
                        x1.abs()
                    } else {
                        deg(40.0)
                    };
                }
            }
            let step = (step.clamp(deg(5.0), max_step) * TICKS_PER_RAD) as i64;
            prev = Some((u, g));
            uphill = dir;
            self.raise_moves += 1;
            // Closed-loop step: the goal lead grows until the joint has really moved that far
            // (a plain goal would fall short by the P-controller droop under load).
            if !self.nudge(j, dir, step).await? && self.overloaded.is_none() {
                stalled = Some(dir);
            }
            if let Some(holder) = self.overloaded {
                // This step loaded another motor too much: take it back.
                let back = (self.j[j].u - u) * dir;
                if back > 10 {
                    self.nudge(j, -dir, back).await?;
                }
                return Ok(Raise::HolderWeak(holder));
            }
        }
        // (A small load read with one side shut is the load of a joint lying on something.)
        Ok(if last_g.abs() < 40.0 && both_free {
            Raise::Balanced
        } else {
            Raise::Stuck
        })
    }

    /// Pushes joint `j` `LIFT_OFF` degrees towards `side` with its probe torque limit, to get
    /// it off a support. `Free`: it got there and carries a steady load (its weight, or
    /// nothing). `Blocked`: it stalled or the load grew all the way (it presses on the
    /// support, and the neighbours give way); the joint is then somewhere on the way.
    async fn lift_off(&mut self, j: usize, side: i64) -> CalResult<Lift> {
        let travel = (deg(LIFT_OFF) * TICKS_PER_RAD) as i64;
        self.wait_fresh(&[j]).await?;
        let u0 = self.j[j].u;
        self.trace.clear();
        self.trace_on = true;
        let moved = self.nudge(j, side, travel).await;
        self.trace_on = false;
        let moved = moved?;
        let went = (self.j[j].u - u0) * side;
        if let Some(holder) = self.overloaded {
            info!(
                "Motor {}: lift-off {:+} stopped after {} steps: motor {} is at its limit",
                j + 1,
                side,
                went,
                holder + 1
            );
            return Ok(Lift::Holder(holder));
        }
        let press = moved && push_was_a_press(&self.trace, travel);
        info!(
            "Motor {}: lift-off {:+}: {} steps, {}",
            j + 1,
            side,
            went,
            if !moved {
                "stalled"
            } else if press {
                "the load kept growing (pressing)"
            } else {
                "free"
            }
        );
        Ok(if moved && !press {
            Lift::Free
        } else {
            Lift::Blocked
        })
    }

    // ───────────────────────── ranges ─────────────────────────

    /// `Ok(true)` = fits, `Ok(false)` = too short, `Err` = too long.
    fn check_span(&self, j: usize, span: i64) -> CalResult<bool> {
        span_fits(j, span, self.model.span_ticks(j))
    }

    /// More torque for the sweeps of this joint, up to the cap. False when it is at the cap.
    fn raise_limit(&mut self, j: usize) -> bool {
        let new = (self.limit[j] * 1.6).min(self.limit_cap);
        if new <= self.limit[j] + 1e-6 {
            return false;
        }
        info!(
            "Motor {}: torque limit {:.2} -> {:.2}",
            j + 1,
            self.limit[j],
            new
        );
        self.limit[j] = new;
        self.hold[j] = self.hold[j].max(new);
        true
    }

    /// Full sweep to both stops for a joint that is free where the arm is now.
    async fn calibrate_free(&mut self, j: usize) -> CalResult<()> {
        let cap = self.model.span_ticks(j) as i64 + 300;
        let expected = self.model.span_ticks(j);
        let mut last = (0, 0);
        for attempt in 0..2 {
            let (hit_a, a) = self.sweep(j, -1, cap, Coupling::None).await?;
            let (hit_b, b) = self.sweep(j, 1, cap, Coupling::None).await?;
            if !hit_a || !hit_b {
                return Err(format!("Motor {}: no stop found", j + 1).into());
            }
            if self.check_span(j, b - a)? {
                self.set_stop(j, -1, a);
                self.set_stop(j, 1, b);
                return Ok(());
            }
            info!(
                "Motor {}: range {} is too short (attempt {})",
                j + 1,
                b - a,
                attempt + 1
            );
            last = (a, b);
            if !self.raise_limit(j) {
                break;
            }
        }
        // Still short with more torque. A little short is saved, with a warning for the user
        // (`set_stop` adds it); more than that is an error.
        let (a, b) = last;
        if short_span_passes(j, b - a, expected) {
            self.set_stop(j, -1, a);
            self.set_stop(j, 1, b);
            return Ok(());
        }
        Err(short_range_error(j, b - a, expected).into())
    }

    /// Goes for a stop whose position is already predicted (other stop + expected span).
    ///
    /// A stop short of the predicted place may be a stall: the torque limit is raised once.
    /// A stop PAST the predicted place is no stall, and more torque only presses the stop
    /// further in: up to `long_span_tolerance` past it the stop is taken (the user gets the
    /// "may be loose" warning), further than that the run ends with the "range is longer"
    /// error. (A real follower, 2026-12-07: a stop of motor 4 81 steps past the prediction
    /// gave only 8 steps more with more torque.)
    async fn find_predicted_stop(
        &mut self,
        j: usize,
        dir: i64,
        coupling: Coupling,
    ) -> CalResult<()> {
        let (lo, hi) = self.range(j).ok_or("range not known")?;
        let expected = if dir < 0 { lo } else { hi };
        let tolerance = span_tolerance(j) as i64;
        // A stop this far past the predicted place is still taken (with a warning).
        let long = long_span_tolerance(j) as i64;
        // A stop found short of the predicted place: (position, steps short).
        let mut short_stop = None;
        for _ in 0..2 {
            let travel = ((expected - self.j[j].u) * dir).max(0) + long + 60;
            self.slow_at = Some(expected);
            let swept = self.sweep(j, dir, travel, coupling).await;
            self.slow_at = None;
            let (hit, u) = swept?;
            // Steps past the predicted place (negative: short of it).
            let past = (u - expected) * dir;
            if hit && past >= -tolerance && past <= long {
                self.set_stop(j, dir, u);
                return Ok(());
            }
            if hit && past > 0 {
                let longest = self.model.span_ticks(j);
                return Err(format!(
                    "Motor {}: stop found {} steps past the expected place: range of {} steps is longer than \
                     expected ({:.0}, at most {} more); wrong joint, broken stop, or a stop that gives way under the push?",
                    j + 1,
                    past,
                    (u - if dir < 0 { hi } else { lo }).abs(),
                    longest,
                    long
                )
                .into());
            }
            if !hit && self.overloaded.is_none() {
                // The search ended without a stop: the joint went all the way it was given.
                let longest = self.model.span_ticks(j);
                return Err(format!(
                    "Motor {}: no stop found up to {} steps past the expected place: range of more than {} \
                     steps is longer than expected ({:.0}, at most {} more); wrong joint, broken stop, or a \
                     stop that gives way under the push?",
                    j + 1,
                    past,
                    (u - if dir < 0 { hi } else { lo }).abs(),
                    longest,
                    long
                )
                .into());
            }
            info!(
                "Motor {}: stopped {} steps before the expected stop",
                j + 1,
                -past
            );
            short_stop = hit.then_some((u, -past));
            if self.overloaded.is_some() || !self.raise_limit(j) {
                break;
            }
        }
        // Still short with more torque, and every holder is fine. A little short is saved,
        // with a warning for the user (`set_stop` adds it); more than that is an error.
        if let (Some((u, short)), None) = (short_stop, self.overloaded) {
            if short <= long {
                self.set_stop(j, dir, u);
                return Ok(());
            }
        }
        let u = self.j[j].u;
        Err(match self.overloaded {
            Some(holder) => self.too_weak(
                holder,
                &format!(
                    "it cannot hold the arm while motor {} goes to its stop",
                    j + 1
                ),
            ),
            None => self.too_weak(
                j,
                &format!("it stalls {} steps before its stop", (expected - u).abs()),
            ),
        })
    }

    /// Error text for a motor that does not have the torque for its job.
    fn too_weak(&self, j: usize, what: &str) -> Box<dyn std::error::Error + Send + Sync> {
        format!(
            "Motor {} too weak at this supply ({:.1} V): {}; check the supply, the gear ratio and \
             that nothing blocks the arm",
            j + 1,
            self.supply,
            what
        )
        .into()
    }

    // ───────────────────────── planning ─────────────────────────

    /// Straight joint-space path between two pitch poses, checked with the model. A pose the
    /// arm is already in (or a stop it must reach) may be tighter than `PLAN_CLEARANCE`; then
    /// the path only has to open up from there.
    fn path_is_clear(&self, from: [f64; 3], to: [f64; 3]) -> bool {
        const SAMPLES: usize = 16;
        let mut q = self.q_all();
        let mut clearance = [0.0; SAMPLES + 1];
        for (k, c) in clearance.iter_mut().enumerate() {
            let s = k as f64 / SAMPLES as f64;
            for i in 0..3 {
                q[J2 + i] = from[i] + (to[i] - from[i]) * s;
            }
            *c = self.model.clearance(&q);
        }
        let (first, last) = (clearance[0], clearance[SAMPLES]);
        clearance.iter().enumerate().all(|(k, &c)| {
            c > PLAN_CLEARANCE
                || (c > 0.002 && k <= SAMPLES / 4 && c >= first - 0.002)
                || (c > 0.002 && k >= SAMPLES * 3 / 4 && c >= last - 0.002)
        })
    }

    /// Largest modelled gravity torque along a straight joint-space path.
    fn path_load(&self, from: [f64; 3], to: [f64; 3]) -> f64 {
        (0..=8)
            .map(|k| {
                let s = k as f64 / 8.0;
                self.model
                    .pitch_load([0, 1, 2].map(|i| from[i] + (to[i] - from[i]) * s))
            })
            .fold(0.0, f64::max)
    }

    /// Moves motors 2, 3, 4 to the given angles. Candidate routes (straight, through the
    /// upright hub pose, forearm-up first then the hub) are checked against the table and the
    /// arm with the model; the clear route with the smallest gravity load is taken.
    async fn goto_pitch(&mut self, target: [f64; 3]) -> CalResult<()> {
        let now = [
            self.q(J2).unwrap_or(0.0),
            self.q(J3).unwrap_or(0.0),
            self.q(J4).unwrap_or(0.0),
        ];
        let up = [
            now[0],
            now[1],
            self.model
                .clamp_angle(J4, -FRAC_PI_2 - now[0] - now[1], deg(3.0)),
        ];
        let routes: [Vec<[f64; 3]>; 3] = [
            vec![target],
            vec![HUB_POSE, target],
            vec![up, HUB_POSE, target],
        ];
        let mut best: Option<(f64, &Vec<[f64; 3]>)> = None;
        for route in &routes {
            let mut from = now;
            let mut load = 0.0f64;
            let mut clear = true;
            for leg in route {
                clear &= self.path_is_clear(from, *leg);
                load = load.max(self.path_load(from, *leg));
                from = *leg;
            }
            if clear && best.as_ref().is_none_or(|b| load < b.0 - 0.02) {
                best = Some((load, route));
            }
        }
        let Some((_, route)) = best else {
            info!(
                "No clear path from {:?} to {:?} (deg)",
                now.map(|v| v.to_degrees().round()),
                target.map(|v| v.to_degrees().round())
            );
            return Err("No clear path for the planned pose (table or arm in the way)".into());
        };
        info!(
            "Planned pose {:?} deg from {:?} deg: route of {} leg(s), model load {:.2} N*m",
            target.map(|v| v.to_degrees().round()),
            now.map(|v| v.to_degrees().round()),
            route.len(),
            best.as_ref().map(|b| b.0).unwrap_or(0.0)
        );
        for leg in route.clone() {
            let targets = [
                (J2, self.u_for(J2, leg[0])),
                (J3, self.u_for(J3, leg[1])),
                (J4, self.u_for(J4, leg[2])),
            ];
            if !self.move_joints(&targets, MOVE_SPEED).await? {
                return Err("Could not reach a planned pose (a motor stalled on the way)".into());
            }
        }
        Ok(())
    }

    /// Goes to the balanced pose for the present angle of `master`, then sweeps the master to
    /// its predicted stop while the other two pitch motors keep the arm balanced.
    async fn planned_stop(&mut self, master: usize, dir: i64) -> CalResult<()> {
        let pose = self.tables[master - 1].pose(self.q(master).ok_or("angle not known")?);
        self.goto_pitch(pose).await?;
        self.find_predicted_stop(master, dir, Coupling::Balanced)
            .await
    }

    // ───────────────────────── sequence ─────────────────────────

    async fn sequence(&mut self) -> CalResult<Vec<(u8, u16, u16)>> {
        let mut starts: Vec<Option<Knowledge>> = vec![None; TOTAL_STEPS as usize + 1];
        let mut step = 1;
        // True for a step that is done again after a pause.
        let mut again = false;
        loop {
            self.cal.begin_step(step, step_name(step)).await?;
            self.step = step;
            self.step_since = Instant::now();
            let start = match (again, starts[step as usize].take()) {
                (true, Some(start)) => start,
                _ => self.knowledge(),
            };
            starts[step as usize] = Some(start.clone());
            let done = if again {
                match self.make_ready_again(step, &start).await {
                    Ok(()) => self.do_step(step).await,
                    Err(e) => Err(e),
                }
            } else {
                self.do_step(step).await
            };
            let error = match done {
                Ok(Some(arcs)) => return Ok(arcs),
                Ok(None) => {
                    step += 1;
                    again = false;
                    continue;
                }
                Err(e) => e,
            };
            if self.cal.is_stopped() {
                return Err(error);
            }
            let error = self.with_supply_note(error);
            if !self.cal.can_pause() {
                return Err(error);
            }
            let text = error.to_string();
            if !self.wait_for_resume(step, &text).await? {
                return Err(format!(
                    "{}{} Not resumed within {} minutes",
                    text,
                    if text.ends_with('?') { "" } else { "." },
                    RESUME_WAIT.as_secs() / 60
                )
                .into());
            }
            step = step_to_redo(step);
            again = true;
            info!("Resumed: step {} is done again", step);
        }
    }

    /// Adds to the error of a failed step that the supply gave way, when it did (see
    /// `SUPPLY_FELL_VOLTAGE`).
    fn with_supply_note(
        &self,
        error: Box<dyn std::error::Error + Send + Sync>,
    ) -> Box<dyn std::error::Error + Send + Sync> {
        if self.lowest_supply >= SUPPLY_FELL_VOLTAGE {
            return error;
        }
        format!(
            "{} (the supply fell to {:.1} V during this run; check the power supply)",
            error, self.lowest_supply
        )
        .into()
    }

    /// One step of the run. The last one gives the arcs to save.
    async fn do_step(&mut self, step: u32) -> CalResult<Option<Vec<(u8, u16, u16)>>> {
        match step {
            1 => self.prepare().await?,
            2 => self.stand_up().await?,
            3 => {
                // The gripper is free in any pose; it is measured once the arm stands, off
                // the table. On a leader it also serves as the strength test.
                self.calibrate_free(J8).await?;
                self.check_strength().await?;
                self.centre_free(J8).await?;
            }
            // Wrist: free while the forearm points up.
            4..=6 => {
                let j = [J7, J5, J6][step as usize - 4];
                self.calibrate_free(j).await?;
                self.centre_free(j).await?;
            }
            7 => {
                // From here to the estimate of the shoulder angle the wrist is straight and
                // the arm is off the table: every move of motor 4 tells where "up" is (see
                // `plumb_fit`).
                self.plumb.clear();
                self.plumb_on = true;
                // (No second stand-up here: `forearm_up` puts the forearm up again, and the
                // shoulder is re-balanced by the moves that need it. The wrist sweeps do not
                // move the column.)
                self.forearm_up().await?;
                self.first_stop_of_forearm().await?;
                self.plumb_swing().await?;
            }
            8 => self.first_stop_of_motor3().await?,
            9 => {
                if self.j[J4].u_max.is_none() {
                    self.planned_stop(J4, 1).await?;
                } else if self.j[J4].u_min.is_none() {
                    self.planned_stop(J4, -1).await?;
                }
            }
            10 => {
                if self.j[J3].u_max.is_none() {
                    self.planned_stop(J3, 1).await?;
                }
            }
            11 => self.stops_of_motor2().await?,
            12 => {
                self.goto_pitch(HUB_POSE).await?;
                self.calibrate_free(J1).await?;
                self.centre_free(J1).await?;
                self.recheck_wrist_pitch().await?;
            }
            13 => self.rest_pose().await?,
            _ => {
                let mut arcs = Vec::new();
                for j in 0..JOINTS {
                    let (Some(min), Some(max)) = (self.j[j].u_min, self.j[j].u_max) else {
                        return Err(format!("Motor {}: range not complete", j + 1).into());
                    };
                    let expected = self.model.span_ticks(j);
                    if !self.check_span(j, max - min)? && !short_span_passes(j, max - min, expected)
                    {
                        return Err(short_range_error(j, max - min, expected).into());
                    }
                    arcs.push((
                        j as u8 + 1,
                        min.rem_euclid(4096) as u16,
                        max.rem_euclid(4096) as u16,
                    ));
                }
                return Ok(Some(arcs));
            }
        }
        Ok(None)
    }

    fn knowledge(&self) -> Knowledge {
        Knowledge {
            stops: self.j.map(|m| (m.u_min, m.u_max, m.anchor)),
            limit: self.limit,
            hold: self.hold,
            range_warned: self.range_warned,
            warnings: self.cal.warnings_count(),
            stall_estimate: self.stall_estimate,
            shoulder_free: self.shoulder_free,
            shoulder_uphill: self.shoulder_uphill,
            plumb: self.plumb.clone(),
            plumb_on: self.plumb_on,
            last_wiggle: self.last_wiggle,
            outward_is_friction: self.outward_is_friction,
            raise_moves: self.raise_moves,
            known_amplitude: self.known_amplitude,
        }
    }

    /// Forgets what the failed try of a step found out, and what was left half done.
    fn back_to(&mut self, start: &Knowledge) {
        for (m, &(u_min, u_max, anchor)) in self.j.iter_mut().zip(&start.stops) {
            m.u_min = u_min;
            m.u_max = u_max;
            m.anchor = anchor;
            m.no_drive = None;
            m.no_drive_since = None;
        }
        self.limit = start.limit;
        self.hold = start.hold;
        self.range_warned = start.range_warned;
        self.cal.keep_warnings(start.warnings);
        self.stall_estimate = start.stall_estimate;
        self.shoulder_free = start.shoulder_free;
        self.shoulder_uphill = start.shoulder_uphill;
        self.plumb = start.plumb.clone();
        self.plumb_on = start.plumb_on;
        self.last_wiggle = start.last_wiggle;
        self.outward_is_friction = start.outward_is_friction;
        self.raise_moves = start.raise_moves;
        self.known_amplitude = start.known_amplitude;
        self.overloaded = None;
        self.overload_count = 0;
        self.yields = 0;
        self.shoulder_count = 0;
        self.slow_at = None;
        self.trace.clear();
        self.trace_on = false;
    }

    /// The step failed with `error`: ends every push, shows the pause and waits for a resume.
    /// The arm keeps standing with its motors on. True = resumed, false = `RESUME_WAIT` is
    /// over. A stop ends the wait as it ends the run (error).
    async fn wait_for_resume(&mut self, step: u32, error: &str) -> CalResult<bool> {
        // Goal = where each motor is: a motor that pressed on a stop or on the thing in its
        // way lets go, the ones that carry the arm go on carrying it. Only motors that have
        // torque on: a goal write would switch a free motor on.
        let on: Vec<usize> = (0..JOINTS).filter(|&j| self.j[j].torque_on).collect();
        // (A servo error of the failed try, an overload trip, must not keep the others
        // pushing; it is cleared when the motors are held again after the resume.)
        self.ignore_errors = true;
        for m in self.j.iter_mut() {
            m.no_drive = None;
            m.no_drive_since = None;
        }
        if !on.is_empty() {
            if let Err(e) = self.stop_here(&on).await {
                self.cal.check_stop().await?;
                log::warn!("Pause: could not end the push of the motors: {}", e);
            }
        }
        self.cal.mark_paused(step_name(step), error);
        let end = Instant::now() + RESUME_WAIT;
        loop {
            if self.cal.take_resume() {
                return Ok(true);
            }
            if Instant::now() >= end {
                info!("Pause: no resume within {} s", RESUME_WAIT.as_secs());
                return Ok(false);
            }
            // The positions are followed all the time (the user may move a joint by hand). A
            // bus that is silent for a while is not the end of the pause.
            let wait = (end - Instant::now()).min(Duration::from_millis(500));
            match tokio::time::timeout(wait, self.refresh()).await {
                Ok(Ok(())) | Err(_) => {}
                Ok(Err(e)) => {
                    if self.cal.is_stopped() {
                        return Err(e);
                    }
                    tokio::time::sleep(wait).await;
                }
            }
        }
    }

    /// After a resume: the motors hold again (a protection trip of the failed try is cleared,
    /// the settings are checked as at the start), the run knows what it knew when the step
    /// started, and the arm is where the step can start from.
    async fn make_ready_again(&mut self, step: u32, start: &Knowledge) -> CalResult<()> {
        // (The user may have changed the supply in the pause.)
        self.lowest_supply = f64::INFINITY;
        self.back_to(start);
        if step == 1 {
            // The step itself is the hold.
            self.ignore_errors = true;
            return Ok(());
        }
        self.ignore_errors = true;
        self.prepare().await?;
        // (`prepare` starts from the torque table of the arm.)
        self.back_to(start);
        for j in 0..JOINTS {
            self.set_limit(j, self.hold[j]).await?;
        }
        // Every step finds the wrist, the gripper and the base straight, as the steps before
        // it left them; the failed try may have left one turned (a sweep that broke off, the
        // gripper lowered for the rest pose, which is in the way of every planned move).
        for j in [J6, J5, J7, J8, J1] {
            if self.j[j].u_min.is_some() && self.j[j].u_max.is_some() {
                self.centre_free(j).await?;
            }
        }
        if step == 7 {
            // The first stops of motors 4 and 3 start from the balanced arm.
            self.stand_up().await?;
        }
        Ok(())
    }

    /// Reads the supply, fixes protection settings that would stop the run, then holds.
    async fn prepare(&mut self) -> CalResult<()> {
        let all: Vec<usize> = (0..JOINTS).collect();
        let deadline = Instant::now() + Duration::from_secs(5);
        while !self.j.iter().all(|j| j.seen && j.voltage > 3.0) {
            self.refresh().await?;
            if Instant::now() > deadline {
                return Err("Not all 8 motors report their state".into());
            }
        }
        let voltage = self.j.iter().map(|j| j.voltage).sum::<f64>() / JOINTS as f64;
        self.supply = voltage;
        let leader = voltage < LEADER_MAX_VOLTAGE;
        info!(
            "Supply {:.1} V -> {} torque table",
            voltage,
            if leader { "leader" } else { "follower" }
        );
        self.leader = leader;
        // A leader below 7 V cannot be trusted to lift its own arm, and the strength test
        // (after the stand-up) rests on an estimated torque formula. Stop before anything is
        // written or moved. The stop positions do not depend on the supply: a leader
        // calibrated at 7 V can be used at 5 V.
        let (weakest, lowest) = (0..JOINTS)
            .map(|i| (i, self.j[i].voltage))
            .fold((0, f64::INFINITY), |a, b| if b.1 < a.1 { b } else { a });
        if leader && lowest < MIN_LEADER_VOLTAGE {
            return Err(format!(
                "Supply too weak for a leader arm: motor {} reads {:.1} V; leader arms are calibrated \
                 at {:.1} V or more (the result is also valid at 5 V)",
                weakest + 1,
                lowest,
                MIN_LEADER_VOLTAGE
            )
            .into());
        }
        if leader {
            self.model = ArmModel::new(ArmVariant::Leader);
            self.limit = LEADER_LIMITS;
            self.hold = LEADER_LIMITS;
            self.limit_cap = LEADER_LIMIT_CAP;
        }
        self.tables = PITCH.iter().map(|&m| self.model.balance_table(m)).collect();

        // Settings that would break the run. Written only when needed; FreezeCalibration
        // writes the standard values again at the end.
        //
        // Gains: the calibration runs with the gains the arm is used with (the ones
        // FreezeCalibration writes). A Reset instruction leaves the factory gains P=32 D=32,
        // with which the joints holding the arm hunt at 2-3 Hz; on the real arm the run with
        // P=16 D=0 took half the time (218 s vs 451 s from the same pose) and shook a third
        // as often.
        let overload = if leader { 100 } else { 80 };
        let pid = ELROBOT_PID;
        for j in 0..JOINTS {
            self.ensure_eeprom(j, EepromRegister::PCoef, pid.p as u16, move |v| {
                v == pid.p as u16
            })
            .await?;
            self.ensure_eeprom(j, EepromRegister::ICoef, pid.i as u16, move |v| {
                v == pid.i as u16
            })
            .await?;
            self.ensure_eeprom(j, EepromRegister::DCoef, pid.d as u16, move |v| {
                v == pid.d as u16
            })
            .await?;
            self.ensure_eeprom(j, EepromRegister::Mode, 0, |v| v == 0)
                .await?;
            self.ensure_eeprom(j, EepromRegister::MinAngleLimit, 0, |v| v == 0)
                .await?;
            self.ensure_eeprom(j, EepromRegister::MaxAngleLimit, 4095, |v| v == 4095)
                .await?;
            self.ensure_eeprom(j, EepromRegister::ProtectionCurrent, 500, |v| v >= 400)
                .await?;
            self.ensure_eeprom(j, EepromRegister::OverloadTorque, overload, move |v| {
                v >= overload
            })
            .await?;
        }
        // A motor whose present position reads close to 0 or 4095 gets a new offset first
        // (see FRAME_MARGIN). So does a motor whose servo counts its position outside the
        // window: "goal = present" below is written as a number inside the window, a whole
        // turn away for that servo. (A real leader, 2026-12-31: a run stopped half-way left
        // the wrist roll counting -595 where the window says 3501; the next run wrote goal
        // 3501, and the wrist turned 264 degrees into its stop and pushed there for three
        // minutes.) A new Offset makes the servo count inside the window again.
        self.wait_fresh(&all).await?;
        for j in 0..JOINTS {
            let edge = self.margin(j) + 60;
            let beyond = self.j[j].beyond;
            if beyond {
                info!(
                    "Motor {}: its servo counts the position outside 0..4095 (reads {} in the window)",
                    j + 1,
                    self.j[j].displayed
                );
            }
            if beyond || !(edge..=4095 - edge).contains(&self.j[j].displayed) {
                // (Not the place it reads now: that would be no new Offset at all.)
                let to = if (self.j[j].displayed - 2048).abs() < 300 {
                    1548
                } else {
                    2048
                };
                self.rewrite_offset(j, to).await?;
            }
            if beyond {
                self.wait_fresh(&[j]).await?;
                if self.j[j].beyond {
                    return Err(format!(
                        "Motor {}: its position reads outside 0..4095 and a new offset did not \
                         change that. Switch the power of the arm off and on, then calibrate again",
                        j + 1
                    )
                    .into());
                }
            }
        }

        // Hold: goal = present, then torque on. Nothing may drop. (Motors that were already
        // holding keep holding during the settings above.) Writing the torque switch also
        // clears an overload trip left from before.
        self.ignore_errors = true;
        self.wait_fresh(&all).await?;
        // Motors that hold comfortably keep their goal (a new goal at the sagged position
        // would let them sag once more). Motors without torque, motors that are straining or
        // in a protection trip, and motors whose goal is far away are re-started at their
        // present position: torque off, goal = present, torque on. The short torque-off makes
        // the servo forget where its old move was heading, so it cannot run off when the
        // torque limit is raised below.
        let restart: Vec<usize> = all
            .iter()
            .copied()
            .filter(|&j| {
                let m = &self.j[j];
                !m.torque_on || m.error || m.load.abs() > 300 || (m.goal - m.displayed).abs() > 40
            })
            .collect();
        let off: Vec<(u8, Vec<u8>)> = restart
            .iter()
            .filter(|&&j| self.j[j].torque_on)
            .map(|&j| (j as u8 + 1, vec![0]))
            .collect();
        self.cal
            .sync_write(RamRegister::TorqueEnable.address(), &off)
            .await?;
        let values: Vec<(u8, Vec<u8>)> = restart
            .iter()
            .map(|&j| {
                (
                    j as u8 + 1,
                    (self.j[j].displayed as u16).to_le_bytes().to_vec(),
                )
            })
            .collect();
        self.cal
            .sync_write(RamRegister::GoalPosition.address(), &values)
            .await?;
        let on: Vec<(u8, Vec<u8>)> = all.iter().map(|&j| (j as u8 + 1, vec![1])).collect();
        self.cal
            .sync_write(RamRegister::TorqueEnable.address(), &on)
            .await?;
        for j in 0..JOINTS {
            self.set_speed(j, SWEEP_SPEED).await?;
            self.cal
                .send_write_verified(j as u8 + 1, RamRegister::Acc.address(), vec![ACCELERATION])
                .await?;
            self.set_limit(j, self.hold[j]).await?;
        }
        self.wait_fresh(&all).await?;
        self.pause(300).await?;
        self.ignore_errors = false;
        self.wait_fresh(&all).await?;

        Ok(())
    }

    /// Motors 4, 3, 2 uphill until balanced: compact arm, forearm up.
    ///
    /// The light end goes first (forearm, then motor 3), so by the time the shoulder has to
    /// lift, the weight sits close to its axis. A shoulder that is at its limit keeps its
    /// place (or sinks slowly onto its support) while the others fold; it gets another try in
    /// the next round.
    async fn stand_up(&mut self) -> CalResult<()> {
        self.outward_is_friction = [false; JOINTS];
        self.known_amplitude = [0.0; JOINTS];
        // (The rounds may raise the probe limit of the shoulder; the stops are searched with
        // the normal one.)
        let limit = self.limit[J2];
        let result = self.stand_up_rounds().await;
        self.limit[J2] = limit;
        result
    }

    async fn stand_up_rounds(&mut self) -> CalResult<()> {
        let mut last = [Raise::Balanced; JOINTS];
        for round in 0..STAND_UP_ROUNDS_MAX {
            let mut settled = true;
            let shoulder_before = self.j[J2].u;
            for j in [J4, J3, J2] {
                self.wait_fresh(&[j]).await?;
                let before = self.j[j].u;
                let mut result = self.raise(j).await?;
                let wiggle = match self.last_wiggle[j] {
                    Some((u, m)) => format!(
                        "last wiggle at {}: {:+.0}{} / {:+.0}{}",
                        u,
                        m.l_plus,
                        if m.plus_ok { "" } else { " (shut)" },
                        m.l_minus,
                        if m.minus_ok { "" } else { " (shut)" }
                    ),
                    None => "no wiggle".to_string(),
                };
                info!(
                    "Stand up round {}: motor {} -> {:?} (moved {:+} steps to {}; {})",
                    round + 1,
                    j + 1,
                    result,
                    self.j[j].u - before,
                    self.j[j].u,
                    wiggle
                );
                if matches!(result, Raise::HolderWeak(_)) {
                    // A torque peak of a holding motor while this one moved: look again later.
                    result = Raise::Balanced;
                    settled = false;
                }
                if matches!(result, Raise::Weak | Raise::Stuck) {
                    settled = false;
                }
                settled &= self.raise_moves <= SETTLED_MOVES;
                last[j] = result;
            }
            if settled {
                break;
            }
            // The shoulder of a follower that did not get off its support: the others have
            // folded what they could, so it tries the next round with more torque, up to what
            // it holds the arm with anyway. (On a real follower the stretched arm needed more
            // than the probe limit, and the folded arm 25-32 % of 38 %.)
            let shoulder_down = matches!(last[J2], Raise::Weak | Raise::Stuck)
                && (self.j[J2].u - shoulder_before).abs() < 80;
            if !self.leader && shoulder_down {
                let more = (self.limit[J2] * 1.35).min(self.hold[J2]);
                if more > self.limit[J2] + 1e-6 {
                    info!("Motor 2 did not lift the arm: torque limit {:.2} -> {:.2} for the next round", self.limit[J2], more);
                    self.limit[J2] = more;
                }
            }
            // After the normal number of rounds only a shoulder that is still creeping uphill
            // with all its torque (it wins, slowly) gets more rounds.
            let creeping =
                last[J2] == Raise::Weak && (self.j[J2].u - shoulder_before).abs() >= SHOULDER_CREEP;
            if round + 1 >= STAND_UP_ROUNDS && !creeping {
                break;
            }
        }
        if matches!(last[J2], Raise::Weak) {
            return Err(self.too_weak(J2, "it cannot lift the arm even when the arm is folded"));
        }
        for j in [J2, J4] {
            if !matches!(last[j], Raise::Balanced | Raise::BlockedUp(_)) {
                return Err(format!(
                    "Motor {}: cannot lift the arm off its support ({:?}); free the arm and start again",
                    j + 1,
                    last[j]
                )
                .into());
            }
        }
        // Cross-check with the plain holding load: a balanced arm needs little torque to stay.
        self.pause(500).await?;
        for j in [J2, J4] {
            if last[j] != Raise::Balanced {
                continue;
            }
            let mut load = 0.0;
            for _ in 0..3 {
                self.wait_fresh(&[j]).await?;
                load += self.j[j].load.abs() as f64 / 3.0;
            }
            if load > 400.0 * self.hold[j] {
                return Err(format!(
                    "Motor {}: the arm does not balance (holding load {:.0} %); free the arm and start again",
                    j + 1,
                    load / 10.0
                )
                .into());
            }
        }
        Ok(())
    }

    /// Time one run of the (already calibrated, weightless) gripper motor through the middle
    /// half of the way to `target` with a given torque limit. Returns steps per second.
    async fn timed_run(&mut self, j: usize, target: i64, limit: f64) -> CalResult<f64> {
        self.set_limit(j, limit).await?;
        self.wait_fresh(&[j]).await?;
        let start = self.j[j].u;
        let dir = (target - start).signum();
        let (a, b) = (
            start + (target - start) / 4,
            start + (target - start) * 3 / 4,
        );
        self.set_goals(&[(j, target)]).await?;
        let deadline = Instant::now() + Duration::from_secs(4);
        // Timed with the stamps of the position samples themselves.
        let mut first: Option<(u64, i64)> = None;
        loop {
            self.wait_fresh(&[j]).await?;
            let (stamp, u) = (self.j[j].stamp, self.j[j].u);
            match first {
                None if (u - a) * dir >= 0 => first = Some((stamp, u)),
                Some((t0, u0)) if (u - b) * dir >= 0 => {
                    let seconds = stamp.saturating_sub(t0) as f64 * 1e-9;
                    return Ok((u - u0).abs() as f64 / seconds.max(1e-3));
                }
                _ => {}
            }
            if Instant::now() > deadline {
                return Err(format!("Motor {}: did not move in the strength test", j + 1).into());
            }
        }
    }

    /// Strength check of a leader arm, once it stands.
    ///
    /// The gripper motor carries no weight, so its speed at a given duty shows the no-load
    /// speed of this motor type at this supply (two runs with different torque limits; the
    /// friction cancels in the difference). No-load speed and supply voltage give the gear
    /// ratio and with it the stall torque. If that is below what the shoulder needs, the run
    /// ends here with a clear message and the arm held where it stands.
    async fn check_strength(&mut self) -> CalResult<()> {
        if !self.leader {
            return Ok(());
        }
        let (lo, hi) = self.range(J8).ok_or("gripper range not known")?;
        let (near, far) = (lo + (hi - lo) * 12 / 100, hi - (hi - lo) * 12 / 100);
        self.ensure_frame(J8, lo, hi).await?;
        self.move_joints(&[(J8, near)], 700.0).await?;
        let id = J8 as u8 + 1;
        self.cal
            .send_write_verified(id, RamRegister::Acc.address(), vec![0])
            .await?;
        self.set_speed(J8, 3400).await?;
        let slow = self.timed_run(J8, far, 0.22).await;
        self.pause(300).await?;
        let fast = self.timed_run(J8, near, 0.34).await;
        self.cal
            .send_write_verified(id, RamRegister::Acc.address(), vec![ACCELERATION])
            .await?;
        self.set_speed(J8, SWEEP_SPEED).await?;
        self.set_limit(J8, self.hold[J8]).await?;
        let (slow, fast) = (slow?, fast?);
        let no_load = (fast - slow) / 0.12 / TICKS_PER_RAD; // rad/s at 100 % duty
        if no_load < 1.0 {
            log::warn!(
                "Strength test not conclusive (speeds {:.0} and {:.0} steps/s)",
                slow,
                fast
            );
            return Ok(());
        }
        log::debug!("Strength test speeds: {:.0} and {:.0} steps/s", slow, fast);
        let stall = STALL_TORQUE_FACTOR * self.supply * self.supply / no_load;
        self.stall_estimate = Some(stall);
        info!(
            "Strength test: no-load speed {:.1} rad/s at {:.1} V -> about {:.2} N*m stall torque",
            no_load, self.supply, stall
        );
        if stall * self.hold[J2] < MIN_COLUMN_TORQUE {
            // The arm stands by now: it stays held (torque off would drop it).
            self.move_joints(&[(J8, (lo + hi) / 2)], 700.0).await?;
            return Err(self.too_weak(
                J2,
                &format!(
                    "about {:.2} N*m, the shoulder needs {:.2} N*m",
                    stall * self.hold[J2],
                    MIN_COLUMN_TORQUE
                ),
            ));
        }
        Ok(())
    }

    /// Second look at the wrist pitch stops (motor 6), now in the upright hub pose where the
    /// model says the gripper is clear of everything. The first measurement was taken before
    /// the arm pose was known; if the gripper touched something close to a stop then, the
    /// range came out a little short without failing the span check. An obstacle can only
    /// shorten a range, so the wider reading wins.
    async fn recheck_wrist_pitch(&mut self) -> CalResult<()> {
        let (Some(lo), Some(hi)) = (self.j[J6].u_min, self.j[J6].u_max) else {
            return Ok(());
        };
        // An obstacle can only shorten the range. A range that is (nearly) as long as the
        // model's has lost nothing worth 11 s of a second look. (A real follower measured
        // 2038-2042 steps for 2048 in 66 runs, and the second look never moved a stop.)
        let longest = self.model.span_ticks(J6) as i64;
        if hi - lo >= longest - RECHECK_SHORT {
            return Ok(());
        }
        info!(
            "Motor 6: range {} is short of {}; looking at its stops again in the upright pose",
            hi - lo,
            longest
        );
        let reach = 2 * SPAN_TOLERANCE as i64;
        for (dir, expected) in [(-1, lo), (1, hi)] {
            self.wait_fresh(&[J6]).await?;
            let travel = ((expected - self.j[J6].u) * dir).max(0) + reach;
            self.slow_at = Some(expected);
            let swept = self.sweep(J6, dir, travel, Coupling::None).await;
            self.slow_at = None;
            let (hit, u) = swept?;
            if !hit {
                return Err(
                    "Motor 6: the stop was not found again; the first measurement was wrong".into(),
                );
            }
            if (u - expected) * dir > 8 {
                info!("Motor 6: stop corrected by {} steps", (u - expected).abs());
                if dir < 0 {
                    self.j[J6].u_min = Some(u);
                } else {
                    self.j[J6].u_max = Some(u);
                }
            } else if (expected - u) * dir > reach {
                return Err("Motor 6: something blocks the wrist in the upright pose".into());
            }
        }
        self.centre_free(J6).await
    }

    /// Puts a calibrated wrist/base joint to its straight position.
    async fn centre_free(&mut self, j: usize) -> CalResult<()> {
        let (lo, hi) = self.range(j).ok_or("range not known")?;
        let target = match j {
            J8 | J1 => (lo + hi) / 2,
            _ => self.u_for(j, 0.0).clamp(lo + 40, hi - 40),
        };
        self.move_joints(&[(j, target)], 700.0).await?;
        Ok(())
    }

    /// Forearm vertical with room to move on both sides of motor 4.
    async fn forearm_up(&mut self) -> CalResult<()> {
        for _ in 0..3 {
            match self.raise(J4).await? {
                Raise::Balanced => return Ok(()),
                Raise::BlockedUp(dir) => {
                    // Vertical is beyond this stop. Record the stop, then turn motor 3 (or 2)
                    // so that vertical comes inside the range of motor 4.
                    info!(
                        "Motor 4: upright lies beyond its stop going {:+}; turning motor 3 (or 2) 50 deg to make room",
                        dir
                    );
                    let (hit, u) = self.sweep(J4, dir, 400, Coupling::None).await?;
                    if hit {
                        self.set_stop(J4, dir, u);
                    }
                    let shift = (deg(50.0) * TICKS_PER_RAD) as i64;
                    let u3 = self.j[J3].u;
                    let u4 = self.j[J4].u;
                    self.move_joints(&[(J4, u4 - dir * shift)], MOVE_SPEED)
                        .await?;
                    if !self
                        .move_joints(&[(J3, u3 + dir * shift)], MOVE_SPEED)
                        .await?
                    {
                        let rest = u3 + dir * shift - self.j[J3].u;
                        let u2 = self.j[J2].u;
                        self.move_joints(&[(J2, u2 + rest)], MOVE_SPEED).await?;
                    }
                }
                other => {
                    return Err(
                        format!("Motor 4: cannot bring the forearm up ({:?})", other).into(),
                    )
                }
            }
        }
        Err("Motor 4: cannot bring the forearm up".into())
    }

    /// Moves one motor to a position in the phase where the pitch angles are not known yet.
    /// When the move stops because a holding motor (the shoulder) is loaded too much, motor 2
    /// re-balances the column and the move goes on. Returns false when it cannot get there.
    async fn move_rebalanced(&mut self, j: usize, target: i64) -> CalResult<bool> {
        let mut no_progress = 0;
        for _ in 0..12 {
            self.wait_fresh(&[j]).await?;
            let before = self.j[j].u;
            if self.move_joints(&[(j, target)], MOVE_SPEED).await? {
                return Ok(true);
            }
            if self.overloaded.is_none() {
                return Ok(false);
            }
            no_progress = if (self.j[j].u - before).abs() < 30 {
                no_progress + 1
            } else {
                0
            };
            if no_progress >= 2 || self.raise(J2).await? == Raise::Weak {
                return Ok(false);
            }
        }
        Ok(false)
    }

    /// Swings the forearm to both sides of where it stands, for the plumb line (see
    /// `PLUMB_SWING`). It stays clear of the stop of motor 4 that is already known; on the
    /// other side the next stop is more than 90 deg away. A swing that loads a holding motor
    /// too much is simply ended: the fit then works with what it has, or is not used.
    async fn plumb_swing(&mut self) -> CalResult<()> {
        self.wait_fresh(&[J4]).await?;
        let up = self.j[J4].u;
        let w = (deg(PLUMB_SWING) * TICKS_PER_RAD) as i64;
        let lo = self.j[J4]
            .u_min
            .map_or(up - w, |stop| (stop + 60).max(up - w))
            .min(up);
        let hi = self.j[J4]
            .u_max
            .map_or(up + w, |stop| (stop - 60).min(up + w))
            .max(up);
        for target in [hi, lo, up] {
            if !self.move_joints(&[(J4, target)], PLUMB_SWING_SPEED).await? {
                self.move_rebalanced(J4, up).await?;
                break;
            }
        }
        Ok(())
    }

    /// From "forearm up", one of the two stops of motor 4 is at most ~100 deg away and the
    /// forearm stays above the horizontal on the way there.
    async fn first_stop_of_forearm(&mut self) -> CalResult<()> {
        if self.j[J4].u_min.is_some() || self.j[J4].u_max.is_some() {
            return Ok(());
        }
        let up = self.j[J4].u;
        let reach = (deg(112.0) * TICKS_PER_RAD) as i64;
        for dir in [-1, 1] {
            let (hit, u) = self.sweep_balanced(J4, dir, reach, Coupling::None).await?;
            // Back up, with the shoulder re-balancing on the way: it was re-balanced for the
            // forearm at the far end of the sweep, and the way back shifts the weight again.
            self.move_rebalanced(J4, up).await?;
            if hit {
                self.set_stop(J4, dir, u);
                return Ok(());
            }
        }
        Err("Motor 4: no stop within reach of the upright forearm; is the arm standing on a level table?".into())
    }

    /// Motor 3 backwards to its stop while motor 4 turns the other way (forearm stays up).
    /// With the plumb line of the forearm this also gives the angle of motor 2. The plumb line
    /// comes from the load of motor 4 during all its moves since progress step 7 ("Motor 4:
    /// finding the first end") began (`plumb_fit`);
    /// "the forearm stands upright after `forearm_up`" is only the fallback.
    async fn first_stop_of_motor3(&mut self) -> CalResult<()> {
        self.forearm_up().await?;
        let (lo4, hi4) = self.range(J4).ok_or("motor 4 range not known")?;
        self.ensure_frame(J4, lo4, hi4).await?;
        self.wait_fresh(&[J2, J3, J4]).await?;
        let (u2_0, u3_0, u4_0) = (self.j[J2].u, self.j[J3].u, self.j[J4].u);
        let turn_0 = self.forearm_turn();
        if self.j[J3].u_min.is_none() {
            let cap = self.model.span_ticks(J3) as i64 + 200;
            let coupling = Coupling::Counter {
                slave: J4,
                master0: u3_0,
                slave0: u4_0,
            };
            let (hit, u) = self.sweep_balanced(J3, -1, cap, coupling).await?;
            if !hit {
                return Err("Motor 3: no stop found".into());
            }
            self.set_stop(J3, -1, u);
        }
        self.plumb_on = false;
        let samples = std::mem::take(&mut self.plumb);
        if self.j[J2].anchor.is_none() {
            let q3 = self.q(J3).ok_or("motor 3 angle not known")?;
            let q4 = self.q(J4).ok_or("motor 4 angle not known")?;
            // Forearm direction without the plumb line: taken as vertical after `forearm_up`,
            // then turned by motors 2, 3 and 4. The fallback, and in the log for comparison.
            let turned = self.forearm_turn() - turn_0;
            let upright = -FRAC_PI_2 + turned - q4 - q3;
            // (Every value the estimate is made of, so a wrong one shows its source.)
            info!(
                "Motor 2 estimate: motors 2/3/4 at {}/{}/{} after forearm-up, now at {}/{}/{}: forearm turned \
                 {:.1} deg; motor 3 at {:.1} deg, motor 4 at {:.1} deg",
                u2_0,
                u3_0,
                u4_0,
                self.j[J2].u,
                self.j[J3].u,
                self.j[J4].u,
                turned.to_degrees(),
                q3.to_degrees(),
                q4.to_degrees()
            );
            let fit = plumb_fit(&samples).and_then(|fit| {
                // `forearm_up` is rough, but not that rough.
                let lean = turn_0 - fit.up;
                if lean.abs() > PLUMB_MAX_LEAN {
                    return Err(format!(
                        "it puts the balanced forearm {:.0} deg off upright",
                        lean.to_degrees()
                    ));
                }
                Ok(fit)
            });
            let q2 = match &fit {
                Ok(fit) => {
                    info!(
                        "Plumb line from the load of motor 4 while it moved: {} samples over {:.0} deg, gravity {:.0}, \
                         friction {:.0}, scatter {:.0}, error {:.1} deg; after forearm-up the forearm leaned {:.1} deg",
                        fit.samples,
                        fit.range.to_degrees(),
                        fit.gravity,
                        fit.friction,
                        fit.scatter,
                        fit.error.to_degrees(),
                        (turn_0 - fit.up).to_degrees()
                    );
                    -FRAC_PI_2 + (self.forearm_turn() - fit.up) - q4 - q3
                }
                Err(why) => {
                    info!(
                        "No plumb line from the load of motor 4 ({}); the forearm is taken as upright after forearm-up",
                        why
                    );
                    upright
                }
            };
            #[cfg(test)]
            let q2 = test_probe::estimate(self.j[J2].raw, q2, upright, fit.is_ok());
            let jd = self.model.joints[J2];
            if q2 < jd.lower - deg(20.0) || q2 > jd.upper + deg(20.0) {
                return Err(format!(
                    "Motor 2: estimated angle {:.0} deg is impossible; is the arm standing on a level table?",
                    q2.to_degrees()
                )
                .into());
            }
            self.j[J2].anchor = Some((self.j[J2].u, q2.clamp(jd.lower, jd.upper)));
            info!(
                "Motor 2: estimated angle {:.1} deg ({:.1} deg with the forearm taken as upright)",
                q2.to_degrees(),
                upright.to_degrees()
            );
        }
        Ok(())
    }

    async fn stops_of_motor2(&mut self) -> CalResult<()> {
        if self.j[J2].u_min.is_some() && self.j[J2].u_max.is_some() {
            return Ok(());
        }
        let (lo, hi) = self.range(J2).ok_or("motor 2 angle not known")?;
        self.ensure_frame(J2, lo - 250, hi + 250).await?;
        let pose = self.tables[J2 - 1].pose(self.q(J2).ok_or("motor 2 angle not known")?);
        self.goto_pitch(pose).await?;
        // First stop: only an estimate of the angle exists (see `SHOULDER_SEARCH`).
        let near = (deg(SHOULDER_SEARCH) * TICKS_PER_RAD) as i64;
        let far = near + (deg(SHOULDER_SEARCH_MORE) * TICKS_PER_RAD) as i64;
        let travel = (lo - self.j[J2].u).abs() + near;
        let (mut hit, mut u) = self.sweep(J2, -1, travel, Coupling::Balanced).await?;
        if !hit && self.overloaded.is_none() {
            // Nothing where the estimate says: the shoulder was further forward than
            // estimated. The other two pitch motors already hold the pose for the back stop
            // (the balance table ends there), so motor 2 simply goes on.
            info!(
                "Motor 2: no stop within {:.0} deg of where the estimate puts it; searching {:.0} deg further",
                SHOULDER_SEARCH, SHOULDER_SEARCH_MORE
            );
            (hit, u) = self.sweep(J2, -1, far - near, Coupling::Balanced).await?;
        }
        if !hit {
            return Err(match self.overloaded {
                Some(holder) => format!(
                    "Motor 2: no stop found; motor {} is at its torque limit holding the arm",
                    holder + 1
                ),
                None => format!(
                    "Motor 2: no stop found within {:.0} deg of where its estimated angle puts it",
                    SHOULDER_SEARCH + SHOULDER_SEARCH_MORE
                ),
            }
            .into());
        }
        if u - lo > near {
            // Well before the expected place: a motor that stalls under the weight of the arm
            // gets further with more torque, a stop does not give.
            info!("Motor 2: stopped {} steps before the expected stop", u - lo);
            if self.raise_limit(J2) {
                let (hit2, u2) = self
                    .sweep(J2, -1, (u - lo).abs() + near, Coupling::Balanced)
                    .await?;
                let at_estimate = (u2 - lo).abs() <= near;
                let same_place = (u2 - u).abs() <= 2 * STALL_STEPS && u2 - lo <= far;
                if hit2 && (at_estimate || same_place) {
                    u = u2;
                } else {
                    return Err(self.too_weak(J2, "it stalls before its back stop"));
                }
            } else {
                return Err(self.too_weak(J2, "it stalls before its back stop"));
            }
        }
        // (How far off the estimate was: the stop is at the lower limit of the joint.)
        info!(
            "Motor 2: back stop found {:.1} deg {} where the estimate put it",
            ((u - lo).abs() as f64 / TICKS_PER_RAD).to_degrees(),
            if u < lo { "behind" } else { "before" }
        );
        self.j[J2].anchor = None;
        self.set_stop(J2, -1, u);
        self.find_predicted_stop(J2, 1, Coupling::Balanced).await
    }

    /// The folded rest pose: motor 2 at 1 %, motor 3 at 50 %, motor 4 at 95 % of
    /// their ranges. The arm lies folded on its own stops, so it stays put when the freeze
    /// command resets the motors (torque off).
    async fn rest_pose(&mut self) -> CalResult<()> {
        let at = |m: &ArmModel, j: usize, f: f64| m.joints[j].lower + f * m.joints[j].span();
        let q2 = at(&self.model, J2, 0.01);
        let folded = [q2, at(&self.model, J3, 0.5), at(&self.model, J4, 0.95)];
        // (A step that is done again after a pause may find the arm folded already, or on its
        // last leg down: there is no planned way back up from there, and none is needed.)
        let q = self.q_all();
        let now = [q[J2], q[J3], q[J4]];
        let is_folded = now.iter().zip(folded).all(|(a, b)| (a - b).abs() < deg(4.0))
            // The shoulder is down and the arm lies on the table or on itself: nothing can
            // drop from here either.
            || ((now[0] - folded[0]).abs() < deg(4.0) && self.model.clearance(&q) < 0.002);
        let last_leg = !self.path_is_clear(now, HUB_POSE) && self.path_is_clear(now, folded);
        if !is_folded && !last_leg {
            self.goto_pitch(HUB_POSE).await?;
            // Lay the column back along the balance table, then fold the forearm over it.
            for k in 1..=4 {
                let pose = self.tables[J2 - 1].pose(q2 * k as f64 / 4.0);
                self.goto_pitch(pose).await?;
            }
        }
        if !is_folded {
            self.goto_pitch(folded).await?;
        }
        // Lower the gripper until it is just above the table / base, so it has nowhere to
        // drop to when the torque goes off.
        let mut q = self.q_all();
        let mut park = q[J6];
        let top = self.model.joints[J6].upper - deg(4.0);
        // The folded arm is already close to itself; only stop when the gripper gets closer.
        let floor = self.model.clearance(&q).min(0.006) - 0.001;
        while park + deg(2.0) < top {
            q[J6] = park + deg(2.0);
            if self.model.clearance(&q) < floor {
                break;
            }
            park += deg(2.0);
        }
        self.move_joints(&[(J6, self.u_for(J6, park))], MOVE_SPEED)
            .await?;
        Ok(())
    }
}

/// Test hooks for the simulator: what the run estimated for the shoulder, and a way to make
/// that estimate wrong on purpose (the simulator's loads at rest are cleaner than a real
/// arm's, so its estimate is never as far off as the real one was).
#[cfg(test)]
pub(super) mod test_probe {
    use std::cell::Cell;

    #[derive(Clone, Copy, Debug)]
    pub struct Estimate {
        /// Raw position of motor 2 (0..4095) when the angle was estimated.
        pub raw: i64,
        /// Estimated angle of motor 2 (rad), before `BIAS`.
        pub q2: f64,
        /// The same with the forearm taken as upright after forearm-up (the fallback).
        pub upright: f64,
        /// True when `q2` comes from the plumb-line fit, false when it is `upright`.
        pub fitted: bool,
    }

    thread_local! {
        /// The next so many Offset writes of a pitch motor (2, 3, 4) that holds fail on the
        /// bus right after the torque was switched off, and the read after each fails too.
        pub static BREAK_OFFSET_WRITES: Cell<u32> = const { Cell::new(0) };
        static OFFSET_WRITE_BROKEN: Cell<bool> = const { Cell::new(false) };
        /// Added to the estimate (rad).
        pub static BIAS: Cell<f64> = const { Cell::new(0.0) };
        pub static ESTIMATE: Cell<Option<Estimate>> = const { Cell::new(None) };
        /// This step fails once, this many seconds after it started.
        pub static FAIL_STEP: Cell<Option<(u32, f64)>> = const { Cell::new(None) };
    }

    pub fn step_fails(step: u32, running_s: f64) -> bool {
        let fails = FAIL_STEP
            .get()
            .is_some_and(|(s, after)| s == step && running_s >= after);
        if fails {
            FAIL_STEP.set(None);
        }
        fails
    }

    pub fn break_offset_write(joint: usize) -> bool {
        let left = BREAK_OFFSET_WRITES.get();
        let broken = left > 0 && (1..=3).contains(&joint);
        if broken {
            BREAK_OFFSET_WRITES.set(left - 1);
            OFFSET_WRITE_BROKEN.set(true);
        }
        broken
    }

    pub fn read_fails_after_broken_offset_write() -> bool {
        OFFSET_WRITE_BROKEN.replace(false)
    }

    pub fn estimate(raw: i64, q2: f64, upright: f64, fitted: bool) -> f64 {
        ESTIMATE.set(Some(Estimate {
            raw,
            q2,
            upright,
            fitted,
        }));
        q2 + BIAS.get()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_offset_write_never_repeats_the_packet_header() {
        // -1 is written as FF FF: the packet the real arm did not answer.
        assert!(offset_packet(5, -1).repeats_header());
        for id in 1..=8u8 {
            for raw in 0..4096 {
                for displayed in [0, 1, 2047, 2048, 4094, 4095, raw, (raw + 1) % 4096] {
                    let o = pick_offset(id, raw, displayed);
                    assert!((-2047..=2047).contains(&o), "id {id} raw {raw} -> {o}");
                    assert!(
                        !offset_packet(id, o).repeats_header(),
                        "id {id} raw {raw} -> {o}"
                    );
                    // Within two steps of the position asked for.
                    let got = (raw - o).rem_euclid(4096);
                    let off = ((got - displayed.clamp(0, 4095)) + 2048).rem_euclid(4096) - 2048;
                    assert!(
                        off.abs() <= 2,
                        "id {id} raw {raw} displayed {displayed}: {got}"
                    );
                }
            }
        }
    }

    fn window(samples: &[(i64, i64)]) -> VecDeque<(Instant, i64, i64)> {
        let t = Instant::now();
        samples.iter().map(|&(p, load)| (t, p, load)).collect()
    }

    #[test]
    fn a_swing_that_comes_back_is_not_a_stop() {
        // The arm bounces back 80 steps and returns: first and last sample are the same.
        let w = window(&[
            (1000, 900),
            (960, -600),
            (920, -900),
            (950, 300),
            (1001, 900),
        ]);
        assert_eq!(judge_window(&w, 980.0).0, Contact::Moving);
    }

    #[test]
    fn standing_still_and_pushing_is_a_stop() {
        let w = window(&[(1000, 960), (1002, 980), (1003, 975), (1003, 980)]);
        assert_eq!(judge_window(&w, 980.0).0, Contact::Stop);
    }

    #[test]
    fn standing_still_without_pushing_is_not_a_stop() {
        // Turning point of a swing or a motor that brakes: still for a moment, load the wrong
        // way or small.
        let w = window(&[(1000, -450), (1001, -300), (1001, -440), (1002, 100)]);
        assert_eq!(judge_window(&w, 980.0).0, Contact::Idle);
        let w = window(&[(1000, 210), (1000, 205), (1001, 215)]);
        assert_eq!(judge_window(&w, 980.0).0, Contact::Idle);
    }

    /// One move of the forearm for `forearm_samples`: motor 4 runs at `speed` (steps/s) until
    /// the forearm leans `to` degrees from upright. With `counter` motor 3 turns the other way
    /// (as in `first_stop_of_motor3`): motor 4 runs through `to` degrees, the lean stays.
    struct Move {
        to: f64,
        speed: f64,
        counter: bool,
    }

    fn mv(to: f64, speed: f64) -> Move {
        Move {
            to,
            speed,
            counter: false,
        }
    }

    /// Samples of motor 4 on an arm like the real follower of 2026-12-07: gravity 92,
    /// friction 40, speed term 260 per 1000 steps/s, scatter about 20 (all 0.1 % duty). The
    /// forearm starts `start` degrees from upright and rests half a second after each move.
    /// At rest the joint sits on its goal with load 0, whatever gravity does, as the real
    /// one did after a leg downhill. `up` is the value of `turn` at upright.
    fn forearm_samples(up: f64, start: f64, moves: &[Move]) -> Vec<PlumbSample> {
        let mut noise = 12345u64;
        let mut samples = Vec::new();
        let (mut t, mut lean, mut u4) = (100.0, start.to_radians(), 0.0f64);
        let mut sample = |t: f64, lean: f64, u4: f64, speed: f64| {
            noise = noise
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            let scatter = ((noise >> 33) as f64 / (1u64 << 31) as f64 - 0.5) * 70.0;
            let moving = -92.0 * lean.sin() + 40.0 * speed.signum() + 0.26 * speed + scatter;
            PlumbSample {
                t,
                turn: up + lean,
                u4: u4.round() as i64,
                load: if speed == 0.0 { 0.0 } else { moving },
                usable: true,
            }
        };
        for m in moves {
            let way = if m.counter {
                m.to.to_radians()
            } else {
                m.to.to_radians() - lean
            };
            let speed = m.speed * way.signum();
            let mut left = way.abs() * TICKS_PER_RAD;
            while left > 0.0 {
                samples.push(sample(t, lean, u4, speed));
                let step = speed * 0.025;
                u4 += step;
                if !m.counter {
                    lean += step / TICKS_PER_RAD;
                }
                left -= step.abs();
                t += 0.025;
            }
            for _ in 0..20 {
                samples.push(sample(t, lean, u4, 0.0));
                t += 0.025;
            }
        }
        samples
    }

    #[test]
    fn plumb_fit_finds_upright_from_the_moves_of_a_run() {
        // What motor 4 does between "forearm up" and the estimate of the shoulder angle: out
        // to its first stop and back (sweep and move speed), a second `forearm_up` (slow
        // steps, here ending 20 deg off as in the two failed real runs), then it turns
        // against motor 3 with the forearm direction unchanged.
        let up = 7.3;
        let moves = [
            mv(-45.0, 500.0),
            mv(12.0, 400.0),
            mv(38.0, 160.0),
            mv(20.0, 320.0),
            Move {
                to: 60.0,
                speed: 500.0,
                counter: true,
            },
        ];
        let fit = plumb_fit(&forearm_samples(up, 12.0, &moves)).expect("a fit");
        assert!(
            (fit.up - up).abs() < deg(4.0),
            "upright off by {:.1} deg",
            (fit.up - up).to_degrees()
        );
        assert!(
            (fit.gravity - 92.0).abs() < 20.0,
            "gravity {:.0}",
            fit.gravity
        );
        // (20 deg off upright the load at rest would have said nothing: 92 * sin(20 deg) =
        // 31 is less than the friction.)
    }

    #[test]
    fn plumb_fit_works_when_every_move_has_the_same_speed() {
        // Friction and the speed term cannot be told apart then; upright can.
        let moves = [mv(-40.0, 400.0), mv(30.0, 400.0), mv(-10.0, 400.0)];
        let fit = plumb_fit(&forearm_samples(1.0, 10.0, &moves)).expect("a fit");
        assert!(
            (fit.up - 1.0).abs() < deg(4.0),
            "upright off by {:.1} deg",
            (fit.up - 1.0).to_degrees()
        );
    }

    #[test]
    fn plumb_fit_from_two_moves_only_is_rough_or_refused() {
        // One move out and one back at another speed: the difference between the speeds
        // looks like a bit of gravity. When such a fit is not refused it is rough, but still
        // far inside the search for the back stop of motor 2.
        for (start, far) in [(10.0, -40.0), (20.0, 75.0), (-15.0, 50.0)] {
            if let Ok(fit) = plumb_fit(&forearm_samples(
                -2.0,
                start,
                &[mv(far, 500.0), mv(start, 400.0)],
            )) {
                assert!(
                    (fit.up + 2.0).abs() < deg(15.0),
                    "upright off by {:.1} deg",
                    (fit.up + 2.0).to_degrees()
                );
            }
        }
    }

    #[test]
    fn plumb_fit_refuses_samples_that_cannot_show_upright() {
        // One direction only: friction cannot be told from gravity.
        assert!(plumb_fit(&forearm_samples(0.0, -50.0, &[mv(40.0, 500.0)])).is_err());
        // A few degrees only.
        let wiggle: Vec<Move> = (0..8)
            .map(|k| mv(if k % 2 == 0 { 12.0 } else { 0.0 }, 300.0))
            .collect();
        assert!(plumb_fit(&forearm_samples(0.0, 0.0, &wiggle)).is_err());
        // Standing still, and nothing at all.
        let still: Vec<Move> = (0..8).map(|_| mv(5.0, 300.0)).collect();
        assert!(plumb_fit(&forearm_samples(0.0, 5.0, &still)).is_err());
        assert!(plumb_fit(&[]).is_err());
    }

    /// Samples of motor 4 recorded on a real arm, one run per text. First line: label, the
    /// value of "turn" at upright, "turn" where `forearm_up` left the forearm (steps; turn =
    /// positions of motors 2, 3 and 4 added up). Then one line per sample: time (s), turn,
    /// position of motor 4, load (0.1 % duty), 1 when the motor was below its torque limit.
    /// Returns the samples, and how far the forearm really leaned after `forearm_up` (rad).
    fn recorded_run(text: &str) -> (String, Vec<PlumbSample>, f64, f64) {
        let mut lines = text
            .lines()
            .filter(|l| !l.starts_with('#') && !l.trim().is_empty());
        let head: Vec<&str> = lines.next().expect("a head line").split(',').collect();
        let (up, balanced): (f64, f64) = (head[1].parse().unwrap(), head[2].parse().unwrap());
        let samples = lines
            .map(|l| {
                let v: Vec<f64> = l.split(',').map(|x| x.parse().unwrap()).collect();
                PlumbSample {
                    t: v[0],
                    turn: v[1] / TICKS_PER_RAD,
                    u4: v[2] as i64,
                    load: v[3],
                    usable: v[4] != 0.0,
                }
            })
            .collect();
        (
            head[0].to_string(),
            samples,
            up / TICKS_PER_RAD,
            (balanced - up) / TICKS_PER_RAD,
        )
    }

    /// The fit on the recorded samples of a failed real run (S09, 2026-12-07, steps 7 and 8;
    /// angles from the calibration the arm had before the run, good to about 3 deg). After
    /// `forearm_up` the forearm leaned 20 deg, the shoulder estimate was 23 deg off and the
    /// back stop was not found.
    #[test]
    fn plumb_fit_sees_the_lean_of_the_failed_real_run() {
        let (_, samples, up, lean) = recorded_run(include_str!("testdata/plumb_s09.csv"));
        assert!((lean.to_degrees() - 19.7).abs() < 0.1);
        let fit = plumb_fit(&samples).expect("a fit");
        assert!(
            (fit.up - up).abs() < deg(5.0),
            "upright off by {:.1} deg",
            (fit.up - up).to_degrees()
        );
    }

    /// The same for every run exported to a folder (`PLUMB_RECORDED=<dir>`, one file per run
    /// in the format of `recorded_run`); prints one line per run.
    /// `PLUMB_RECORDED=<dir> cargo test -p st3215 --release plumb_fit_on_recorded_runs -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn plumb_fit_on_recorded_runs() {
        let dir = std::env::var("PLUMB_RECORDED").expect("PLUMB_RECORDED=<dir>");
        let mut files: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        files.sort();
        let mut errors = Vec::new();
        for file in files {
            let (label, samples, up, lean) = recorded_run(&std::fs::read_to_string(&file).unwrap());
            match plumb_fit(&samples) {
                Ok(fit) => {
                    println!(
                        "{:5} forearm_up left the forearm {:6.1} deg off; fit off by {:5.1} deg ({} samples over {:.0} deg, \
                         gravity {:.0}, friction {:.0}, scatter {:.0}, own error {:.1} deg)",
                        label,
                        lean.to_degrees(),
                        (fit.up - up).to_degrees(),
                        fit.samples,
                        fit.range.to_degrees(),
                        fit.gravity,
                        fit.friction,
                        fit.scatter,
                        fit.error.to_degrees()
                    );
                    errors.push((fit.up - up).to_degrees());
                }
                Err(why) => println!(
                    "{:5} forearm_up left the forearm {:6.1} deg off; no fit: {}",
                    label,
                    lean.to_degrees(),
                    why
                ),
            }
        }
        let worst = errors.iter().fold(0.0f64, |a, e| a.max(e.abs()));
        println!("{} fits, worst {:.1} deg", errors.len(), worst);
        assert!(worst < 10.0);
    }

    /// Wiggles of a real follower (2026-12-07/08, loads after the leg towards + and towards -).
    /// The first group was read with the arm lying stretched out on the table (start poses
    /// S04 and S05, the two failed validation runs, and the first wiggle of motor 4 of other
    /// runs that started with the hand on the table). Half of them were inside the friction
    /// band, their mean was near zero, and the joint was called balanced.
    #[test]
    fn a_joint_that_lies_on_the_table_is_not_balanced() {
        let lying = [
            // motor 4, V-A-S04, V-A-S05, set A S04, S05 (hand on the table, shoulder at its stop)
            (89.0, -77.0),
            (84.0, -69.0),
            (82.0, -76.0),
            (78.0, -61.0),
            // motor 3 in the same poses
            (192.0, -49.0),
            (180.0, -46.0),
            (212.0, -50.0),
            (200.0, -41.0),
            // motor 4, first wiggle of S02, S03, S06, S08, T01, T04, T07, R01
            (76.0, -88.0),
            (100.0, -56.0),
            (84.0, -121.0),
            (132.0, -101.0),
            (64.0, -129.0),
            (65.0, -124.0),
            (104.0, -80.0),
            (105.0, -60.0),
        ];
        for (plus, minus) in lying {
            assert!(
                rests_on_support(plus, minus, FOLLOWER_FRICTION_BAND, FOLLOWER_OUTWARD),
                "{} / {} must read as a support",
                plus,
                minus
            );
        }
        // The old test alone (difference above the friction band) saw 3 of the 16, all of
        // motor 3 and all within 22 of the band: a coin toss from run to run.
        let old = lying
            .iter()
            .filter(|(plus, minus)| plus - minus > FOLLOWER_FRICTION_BAND)
            .count();
        assert_eq!(old, 3);

        let free = [
            // upright and balanced (set A S04, second stand-up): one leg coasts to its goal
            (30.0, 0.0),
            (0.0, -49.0),
            (0.0, -44.0),
            (-24.0, 27.0),
            (-16.0, -5.0),
            (3.0, 36.0),
            (-17.0, -69.0),
            (-22.0, -5.0),
            (34.0, 31.0),
            (-19.0, -63.0),
            (-31.0, 17.0),
            (-54.0, -53.0),
            // in free air with the weight on the motor: both legs show gravity
            (-28.0, -136.0),
            (-24.0, -190.0),
            (-39.0, -146.0),
            (-36.0, -147.0),
        ];
        for (plus, minus) in free {
            assert!(
                !rests_on_support(plus, minus, FOLLOWER_FRICTION_BAND, FOLLOWER_OUTWARD),
                "{} / {} is a joint in free air",
                plus,
                minus
            );
        }
    }

    #[test]
    fn a_push_that_keeps_growing_is_a_press() {
        let travel = 284;
        // Lifting a weight: the load is there after a few degrees and stays.
        let lift: Vec<(i64, f64)> = (0..=travel)
            .step_by(4)
            .map(|x| (x, 140.0f64.min(20.0 + 2.0 * x as f64)))
            .collect();
        assert!(!push_was_a_press(&lift, travel));
        // Pressing on the table through soft neighbours: 1.6 per step (as motor 4 of the real
        // follower read), all the way. (Most presses stall first; this is the second net.)
        let press: Vec<(i64, f64)> = (0..=travel)
            .step_by(4)
            .map(|x| (x, 40.0 + 1.6 * x as f64))
            .collect();
        assert!(push_was_a_press(&press, travel));
        // Leaving the balance point: gravity grows with the sine, friction is constant. Also
        // for the shoulder with the whole arm on it and little friction.
        for (friction, gravity) in [(50.0, 150.0), (20.0, 330.0)] {
            let from_top: Vec<(i64, f64)> = (0..=travel)
                .step_by(4)
                .map(|x| (x, friction + gravity * (x as f64 / TICKS_PER_RAD).sin()))
                .collect();
            assert!(!push_was_a_press(&from_top, travel));
        }
        // Too few samples say nothing.
        assert!(!push_was_a_press(&[(0, 10.0), (280, 300.0)], travel));
    }

    /// The follower gripper of a real ElRobot (2026-12-07) measured 1568 steps between its
    /// stops, 132 more than the URDF span (1436); the gripper works normally. The other
    /// joints keep the tight tolerance.
    #[test]
    fn gripper_span_fits_a_real_gripper() {
        let follower = ArmModel::new(ArmVariant::Follower);
        let gripper = follower.span_ticks(J8);
        assert_eq!(gripper.round() as i64, 1436);
        assert!(span_fits(J8, 1568, gripper).unwrap());
        assert!(span_fits(J8, 1436 + 201, gripper).is_err());
        assert!(!span_fits(J8, 1436 - 201, gripper).unwrap());
        let shoulder = follower.span_ticks(J1);
        assert!(span_fits(J1, shoulder.round() as i64 + 80, shoulder).unwrap());
        assert!(range_warning(J1, shoulder.round() as i64 + 80, shoulder).is_none());
    }

    /// A range 80 to 160 steps longer than the model's is what a loose joint gives (real
    /// follower, 2026-12-09: motor 2 at 2182 steps for 2102): calibrated, with a warning.
    /// Longer than that is a wrong joint or a broken stop. The gripper keeps its own limit.
    #[test]
    fn a_range_a_little_too_long_fits_with_a_warning() {
        let follower = ArmModel::new(ArmVariant::Follower);
        let shoulder = follower.span_ticks(J2);
        let span = shoulder.round() as i64;
        for longer in [82, 120, 159] {
            assert!(span_fits(J2, span + longer, shoulder).unwrap());
            let warning = range_warning(J2, span + longer, shoulder).unwrap();
            assert!(
                warning.starts_with("Motor 2: range of") && warning.contains("screws"),
                "{}",
                warning
            );
        }
        assert!(span_fits(J2, span + 162, shoulder).is_err());
        let gripper = follower.span_ticks(J8);
        assert!(range_warning(J8, 1568, gripper).is_none());
        assert!(span_fits(J8, 1436 + 201, gripper).is_err());
    }

    /// The same margins on the short side: up to 80 steps short fits, 80 to 160 steps short
    /// is saved with a warning that says what to check, shorter is an error with the numbers
    /// (a real leader, 2026-12-31: the base turned 1656 steps of 2022).
    #[test]
    fn a_range_a_little_too_short_passes_with_a_warning() {
        let follower = ArmModel::new(ArmVariant::Follower);
        let shoulder = follower.span_ticks(J2);
        let span = shoulder.round() as i64;
        assert!(span_fits(J2, span - 79, shoulder).unwrap());
        assert!(range_warning(J2, span - 79, shoulder).is_none());
        for shorter in [82, 120, 159] {
            // "Too short" for the sweeps, so the torque limit is raised first.
            assert!(!span_fits(J2, span - shorter, shoulder).unwrap());
            assert!(short_span_passes(J2, span - shorter, shoulder));
            let warning = range_warning(J2, span - shorter, shoulder).unwrap();
            assert!(
                warning.contains(&format!("is {} shorter than expected", shorter))
                    && warning.contains("cable")
                    && !warning.contains("screws"),
                "{}",
                warning
            );
        }
        assert!(!short_span_passes(J2, span - 162, shoulder));
        let base = ArmModel::new(ArmVariant::Leader).span_ticks(J1);
        let error = short_range_error(J1, 1656, base);
        assert!(
            error.starts_with("Motor 1: range of 1656 steps is") && error.contains("cable"),
            "{}",
            error
        );
        // The gripper keeps its own limit: no warning zone on either side.
        let gripper = follower.span_ticks(J8);
        assert!(range_warning(J8, 1436 - 199, gripper).is_none());
        assert!(!short_span_passes(J8, 1436 - 201, gripper));
    }

    /// A range is judged against the span of the arm that is being calibrated only. Motor 8
    /// is the gripper on a follower (1436 steps) and the trigger on a leader (1252); motor 7
    /// turns 3869 steps on a follower and 4039 on a leader.
    #[test]
    fn a_range_that_fits_the_other_arm_only_does_not_fit() {
        let (follower, leader) = (
            ArmModel::new(ArmVariant::Follower),
            ArmModel::new(ArmVariant::Leader),
        );
        // A follower gripper that is blocked 300 steps before its stop is well inside the
        // tolerance of the leader trigger.
        assert!(span_fits(J8, 1136, leader.span_ticks(J8)).unwrap());
        assert!(!span_fits(J8, 1136, follower.span_ticks(J8)).unwrap());
        // A leader wrist roll that stops 170 steps short has the range of a follower's.
        assert!(span_fits(J7, 3869, follower.span_ticks(J7)).unwrap());
        assert!(!span_fits(J7, 3869, leader.span_ticks(J7)).unwrap());
        assert!(span_fits(J7, 4039, leader.span_ticks(J7)).unwrap());
        assert!(span_fits(J7, 4039, follower.span_ticks(J7)).is_err());
    }

    /// Present Load as read from an ElRobot follower (ST3215, firmware 3.10) on 2026-12-07:
    /// the gripper driven into its stop towards lower positions read 200 (sign bit clear),
    /// and driven towards higher positions read 0x400 | 80. The calibration wants the load
    /// signed like the drive: positive towards higher positions.
    #[test]
    fn present_load_sign_matches_a_real_servo() {
        assert_eq!(present_load(200), -200);
        assert_eq!(present_load(0x400 | 80), 80);
        assert_eq!(present_load(0), 0);
        // Bits above the sign bit are not part of the value.
        assert_eq!(present_load(0x800 | 0x400 | 5), 5);
    }
}
