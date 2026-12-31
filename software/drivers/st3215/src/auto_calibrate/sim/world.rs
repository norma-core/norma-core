//! Physics and servo model of the simulated ElRobot arm. See `sim/mod.rs` for
//! the list of what is modelled and what is not.

use crate::auto_calibrate::elrobot_model::*;
use crate::protocol::{EepromRegister, RamRegister};
use crate::st3215_proto::TxEnvelope;

pub const REG_LEN: usize = 0x47;
pub const PHYSICS_DT: f64 = 0.0005;
const GRAVITY: f64 = 9.81;
const STOP_STIFFNESS: f64 = 1200.0; // N*m/rad
const CONTACT_STIFFNESS: f64 = 15_000.0; // N/m
const CONTACT_DAMPING: f64 = 40.0; // N*s/m
/// Duty reaches 100 % at this position error (steps) with P coefficient 16.
/// (The real follower is softer: its load grows by 0.44 % per step at P 16, so 100 % at about
/// 228 steps - recorded 2026-12-08. `World::full_duty_error` lets a trial use that.)
pub const FULL_DUTY_ERROR_AT_P16: f64 = 50.0;
/// The same as measured on a real ST3215 follower.
pub const FULL_DUTY_ERROR_REAL: f64 = 228.0;
const CURRENT_UNIT_A: f64 = 0.0065;

/// Fall detection: a pitch joint that moves with gravity faster than this ...
const FALL_SPEED: f64 = 0.25; // rad/s
/// ... for more than this angle, while its motor is off or saturated against the motion.
const FALL_ANGLE: f64 = 0.25; // rad
const PITCH_JOINTS: [usize; 4] = [1, 2, 3, 5];

pub struct Rng(pub u64);

impl Rng {
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// Uniform in [0, 1).
    pub fn uniform(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn range(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.uniform()
    }
}

#[derive(Clone, Debug)]
pub struct SupplyProfile {
    pub name: &'static str,
    pub variant: ArmVariant,
    /// Supply voltage as the motors report it (V).
    pub voltage: f64,
    /// Stall torque at the output shaft with 100 % duty (N*m).
    pub stall_torque: f64,
    /// No-load speed at 100 % duty (rad/s).
    pub no_load_speed: f64,
    /// Gearbox Coulomb friction at the output (N*m).
    pub friction: f64,
    /// Rotor inertia seen at the output (kg*m^2).
    pub rotor_inertia: f64,
    pub stall_current: f64,
}

/// Follower 12 V 1:345, and the four leader combinations. The leader numbers are the owner's
/// rough estimates (torque scales with gear ratio and voltage); friction and rotor inertia are
/// scaled with the gear ratio (friction ~ ratio, inertia ~ ratio^2).
pub fn supply_profiles() -> Vec<SupplyProfile> {
    // `voltage` is what the motor numbers are scaled with, `reads` what the motors report.
    let leader = |name, voltage: f64, reads: f64, ratio: f64, stall_torque| SupplyProfile {
        name,
        variant: ArmVariant::Leader,
        voltage: reads,
        stall_torque,
        no_load_speed: 4.71 * (345.0 / ratio) * (voltage / 7.4),
        friction: 0.12 * ratio / 345.0,
        rotor_inertia: 0.02 * (ratio / 345.0) * (ratio / 345.0),
        stall_current: 2.4 * voltage / 7.4,
    };
    vec![
        SupplyProfile {
            name: "follower 12V 1:345",
            variant: ArmVariant::Follower,
            voltage: 12.0,
            stall_torque: 2.94,
            no_load_speed: 4.71,
            friction: 0.12,
            rotor_inertia: 0.02,
            stall_current: 2.7,
        },
        // (The 7 V leaders report 7.1 V: the read noise is 0.1 V, and a motor that reads 6.9 V
        // is below the 7.0 V minimum of the calibration. A real 7 V supply has to be set a
        // little above 7.0 for the same reason. The motor numbers stay those of 7.0 V.)
        leader("leader 7V 1:191", 7.0, 7.1, 191.0, 1.0),
        leader("leader 7V 1:147", 7.0, 7.1, 147.0, 0.8),
        leader("leader 5V 1:191", 5.0, 5.0, 191.0, 0.7),
        leader("leader 5V 1:147", 5.0, 5.0, 147.0, 0.55),
    ]
}

#[derive(Clone)]
pub struct Servo {
    pub reg: [u8; REG_LEN],
    /// Raw encoder value at the joint's lower limit (the unknown horn mounting angle).
    pub horn: f64,
    /// Profile set-point in displayed steps, and its speed.
    sp: f64,
    sp_vel: f64,
    /// Commanded duty, -1..1, positive pushes towards larger encoder values.
    pub duty: f64,
    pending: Option<(usize, Vec<u8>)>,
    overload_time: f64,
    overcurrent_time: f64,
    overload_tripped: bool,
    pub status: u8,
    current_a: f64,
    pub offset_writes: u32,
    pub eeprom_writes: u32,
    /// Whole turns (in steps: a multiple of 4096) the servo's own position count is away from
    /// the 0..4095 window. The real servo goes on counting when its joint turns across the
    /// edge of the window (a real leader, 2026-12-31: a wrist roll read -595 where the window
    /// says 3501) and starts in the window again after a new Offset.
    pub turn: f64,
    /// Position in the window at the last step (to see the joint cross the edge).
    last_in_window: Option<f64>,
}

fn rd16(reg: &[u8], addr: u8) -> u16 {
    u16::from_le_bytes([reg[addr as usize], reg[addr as usize + 1]])
}
fn wr16(reg: &mut [u8], addr: u8, v: u16) {
    reg[addr as usize..addr as usize + 2].copy_from_slice(&v.to_le_bytes());
}

impl Servo {
    fn new(horn: f64) -> Self {
        let mut s = Self {
            reg: [0; REG_LEN],
            horn,
            sp: 0.0,
            sp_vel: 0.0,
            duty: 0.0,
            pending: None,
            overload_time: 0.0,
            overcurrent_time: 0.0,
            overload_tripped: false,
            status: 0,
            current_a: 0.0,
            offset_writes: 0,
            eeprom_writes: 0,
            turn: 0.0,
            last_in_window: None,
        };
        s.factory_reset();
        s
    }

    /// Feetech factory values (as far as the calibration code cares). Keeps the ID.
    fn factory_reset(&mut self) {
        let r = &mut self.reg;
        wr16(r, EepromRegister::ModelNumber.address(), 777);
        wr16(r, EepromRegister::MinAngleLimit.address(), 0);
        wr16(r, EepromRegister::MaxAngleLimit.address(), 4095);
        wr16(r, EepromRegister::MaxTorque.address(), 1000);
        r[EepromRegister::PCoef.address() as usize] = 32;
        r[EepromRegister::DCoef.address() as usize] = 32;
        r[EepromRegister::ICoef.address() as usize] = 0;
        wr16(r, EepromRegister::ProtectionCurrent.address(), 500);
        wr16(r, EepromRegister::Offset.address(), 0);
        r[EepromRegister::Mode.address() as usize] = 0;
        r[EepromRegister::ProtectionTorque.address() as usize] = 20;
        r[EepromRegister::ProtectionTime.address() as usize] = 200;
        r[EepromRegister::OverloadTorque.address() as usize] = 80;
        r[EepromRegister::OverCurrentProtectionTime.address() as usize] = 200;
        r[RamRegister::TorqueEnable.address() as usize] = 0;
        r[RamRegister::Acc.address() as usize] = 0;
        wr16(r, RamRegister::GoalSpeed.address(), 0);
        wr16(r, RamRegister::TorqueLimit.address(), 1000);
        r[RamRegister::Lock.address() as usize] = 1;
        self.clear_protection();
    }

    /// What `port.rs::freeze_calibration` leaves in a calibrated motor.
    pub fn apply_frozen_config(&mut self) {
        use crate::presets::*;
        let r = &mut self.reg;
        r[EepromRegister::PCoef.address() as usize] = ELROBOT_PID.p;
        r[EepromRegister::ICoef.address() as usize] = ELROBOT_PID.i;
        r[EepromRegister::DCoef.address() as usize] = ELROBOT_PID.d;
        wr16(r, EepromRegister::MaxTorque.address(), DEFAULT_MAX_TORQUE);
        wr16(
            r,
            EepromRegister::ProtectionCurrent.address(),
            DEFAULT_PROTECTION_CURRENT,
        );
        r[EepromRegister::OverloadTorque.address() as usize] = DEFAULT_OVERLOAD_TORQUE;
        r[RamRegister::Acc.address() as usize] = DEFAULT_ACCEL;
        wr16(r, RamRegister::TorqueLimit.address(), DEFAULT_MAX_TORQUE);
    }

    fn clear_protection(&mut self) {
        self.overload_time = 0.0;
        self.overcurrent_time = 0.0;
        self.overload_tripped = false;
        self.status = 0;
    }

    pub fn offset(&self) -> f64 {
        rd16(&self.reg, EepromRegister::Offset.address()) as i16 as f64
    }
    pub fn torque_on(&self) -> bool {
        self.reg[RamRegister::TorqueEnable.address() as usize] != 0
    }
    fn torque_limit(&self) -> f64 {
        let mut lim =
            (rd16(&self.reg, RamRegister::TorqueLimit.address()) as f64 / 1000.0).clamp(0.0, 1.0);
        if self.overload_tripped {
            lim = lim
                .min(self.reg[EepromRegister::ProtectionTorque.address() as usize] as f64 / 100.0);
        }
        lim
    }
    pub fn saturated(&self) -> bool {
        self.torque_on() && self.duty.abs() >= self.torque_limit() - 1e-9
    }

    /// Applies a register write. `displayed_before` is the present position in the frame
    /// *before* the write.
    fn write(
        &mut self,
        addr: usize,
        data: &[u8],
        displayed_before: f64,
        restart_profile_on_offset: bool,
    ) {
        if addr + data.len() > REG_LEN {
            return;
        }
        let old_offset = self.offset();
        let was_on = self.torque_on();
        self.reg[addr..addr + data.len()].copy_from_slice(data);
        if addr < RamRegister::TorqueEnable.address() as usize {
            self.eeprom_writes += 1;
        }
        let off_addr = EepromRegister::Offset.address() as usize;
        if addr <= off_addr + 1 && addr + data.len() > off_addr {
            self.offset_writes += 1;
            let new_offset = self.offset();
            if new_offset != old_offset {
                self.turn = 0.0;
                self.last_in_window = None;
            }
            if new_offset != old_offset && restart_profile_on_offset {
                // The trajectory generator restarts from the (re-labelled) present position and
                // heads for the unchanged goal number at the goal speed.
                self.sp = (displayed_before + old_offset - new_offset).rem_euclid(TICKS_PER_REV);
                self.sp_vel = 0.0;
            }
        }
        let te = RamRegister::TorqueEnable.address() as usize;
        let goal = RamRegister::GoalPosition.address() as usize;
        if addr <= goal + 1 && addr + data.len() > goal && !self.torque_on() {
            // Writing a goal position switches the torque on (as the real servo does).
            self.reg[te] = 1;
        }
        if (addr <= te && addr + data.len() > te) || (!was_on && self.torque_on()) {
            if self.torque_on() {
                if !was_on {
                    self.sp = displayed_before;
                    self.sp_vel = 0.0;
                }
                self.clear_protection();
            } else {
                // Torque off: the goal register keeps its value. Switching the torque back on
                // makes the motor go to that (possibly stale) goal.
                self.duty = 0.0;
            }
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Metrics {
    pub max_table_force: f64,
    /// Time of the largest table force.
    pub max_table_at: f64,
    pub max_self_force: f64,
    pub max_stop_torque: f64,
    /// (motor id, time) of that largest stop torque.
    pub max_stop_at: (u8, f64),
    /// (motor id, time) of the first detected fall.
    pub fell: Option<(u8, f64)>,
    /// Largest P gain any motor ran with while its torque was on.
    pub max_p_with_torque: u8,
    /// When the first "Standing up" step began (s).
    pub stand_up_started: Option<f64>,
    /// The true state of the arm when that step ended.
    pub stood: Option<Stood>,
    /// Joint angles when the first step ("Holding all motors") began.
    held_from: Option<[f64; JOINTS]>,
    /// The most any joint turned during that step (encoder steps): holding moves nothing.
    pub hold_travel: Option<f64>,
}

/// The arm at the end of the first stand-up, as the simulator knows it. (Clearance and lean
/// are only printed, with the outcome of a single trial.)
#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct Stood {
    /// How long the step took (s).
    pub seconds: f64,
    /// Smallest gap between the arm (from the upper arm on) and the table (m).
    pub clearance: f64,
    /// Angle between the forearm and straight up (deg).
    pub lean_deg: f64,
    /// Height of the wrist above the table (m).
    pub wrist_height: f64,
}

pub struct World {
    pub model: ArmModel,
    pub profile: SupplyProfile,
    pub q: [f64; JOINTS],
    pub qd: [f64; JOINTS],
    pub servos: Vec<Servo>,
    pub t: f64,
    pub rng: Rng,
    pub metrics: Metrics,
    pub phase: String,
    pub frozen_arcs: Option<Vec<(u32, u32, u32)>>,
    /// false = pessimistic firmware model: an Offset write does not restart the trajectory, the
    /// set-point number stays and the motor is pulled to it with full (limited) torque.
    pub offset_write_restarts_profile: bool,
    pub(super) fall_angle: [f64; JOINTS],
    pub(super) friction: [f64; JOINTS],
    /// Position error (steps) at which the servo reaches full duty with P 16.
    pub(super) full_duty_error: f64,
    /// Stall torque of every motor as a fraction of the profile's.
    pub(super) strength: [f64; JOINTS],
    /// A servo (index) whose motor gets no drive for a duty of this sign (a dead half of its
    /// bridge): the duty register shows the command, the motor gives no torque and no current.
    pub no_drive: Option<(usize, f64)>,
    /// From this time (s) on the motors report this supply voltage (V). Only the reading
    /// changes, not the strength of the motors.
    pub supply_falls: Option<(f64, f64)>,
    /// A loose joint (screws of the servo or of its horn): half of the play between the servo
    /// and the link (rad, 0 = tight). The encoder is on the servo side, the stops on the link.
    /// The check model adds it to its gear backlash. The simple model keeps `play`, the angle
    /// of the servo ahead of the link, `play_rate`, its rate, and `play_free`: the servo is
    /// inside the play and its torque does not reach the link. At a stop the servo reads
    /// `play_half` further than the link.
    pub play_half: [f64; JOINTS],
    pub(super) play: [f64; JOINTS],
    pub(super) play_rate: [f64; JOINTS],
    pub(super) play_free: [bool; JOINTS],
    /// Largest contact force (N) of the last physics step.
    pub(super) last_contact: f64,
    /// Contact force (N) of the resting arm before the run started.
    pub rest_contact: f64,
    /// The check model (`sim/check.rs`) is in use: `theta` / `thetad` are the motor side
    /// of every joint (what the encoder reads), `q` / `qd` the link side.
    pub detailed: bool,
    pub theta: [f64; JOINTS],
    pub thetad: [f64; JOINTS],
    pub check: Option<Box<super::check::Check>>,
}

impl World {
    pub fn new(profile: SupplyProfile, seed: u64) -> Self {
        let mut rng = Rng(seed);
        let model = ArmModel::new(profile.variant);
        let servos = (0..JOINTS)
            .map(|_| Servo::new(rng.range(0.0, TICKS_PER_REV)))
            .collect();
        let friction = [profile.friction; JOINTS];
        let mut w = Self {
            model,
            profile,
            q: [0.0; JOINTS],
            qd: [0.0; JOINTS],
            servos,
            t: 0.0,
            rng,
            metrics: Metrics::default(),
            phase: String::new(),
            frozen_arcs: None,
            offset_write_restarts_profile: true,
            fall_angle: [0.0; JOINTS],
            friction,
            full_duty_error: FULL_DUTY_ERROR_AT_P16,
            strength: [1.0; JOINTS],
            no_drive: None,
            supply_falls: None,
            play_half: [0.0; JOINTS],
            play: [0.0; JOINTS],
            play_rate: [0.0; JOINTS],
            play_free: [false; JOINTS],
            last_contact: 0.0,
            rest_contact: 0.0,
            detailed: false,
            theta: [0.0; JOINTS],
            thetad: [0.0; JOINTS],
            check: None,
        };
        for i in 0..JOINTS {
            w.servos[i].reg[EepromRegister::ID.address() as usize] = i as u8 + 1;
            w.friction[i] *= w.rng.range(0.7, 1.3);
        }
        w
    }

    pub fn raw(&self, i: usize) -> f64 {
        let jd = &self.model.joints[i];
        let angle = if self.detailed {
            self.theta[i]
        } else {
            self.q[i] + self.play[i]
        };
        (self.servos[i].horn + jd.enc_dir * (angle - jd.lower) * TICKS_PER_RAD)
            .rem_euclid(TICKS_PER_REV)
    }

    /// Present position as the servo counts it: in 0..4095, or whole turns off it after the
    /// joint crossed the edge of that window (see `Servo::turn`).
    pub fn displayed(&self, i: usize) -> f64 {
        self.in_window(i) + self.servos[i].turn
    }

    /// One step of the servo's position count: a joint that crossed the edge of the window
    /// since the last step is counted on (see `Servo::turn`). Returns the counted position.
    pub(super) fn count_position(&mut self, i: usize) -> f64 {
        let w = self.in_window(i);
        if let Some(last) = self.servos[i].last_in_window {
            if w - last > TICKS_PER_REV / 2.0 {
                self.servos[i].turn -= TICKS_PER_REV;
            } else if w - last < -TICKS_PER_REV / 2.0 {
                self.servos[i].turn += TICKS_PER_REV;
            }
        }
        self.servos[i].last_in_window = Some(w);
        w + self.servos[i].turn
    }

    fn in_window(&self, i: usize) -> f64 {
        (self.raw(i) - self.servos[i].offset()).rem_euclid(TICKS_PER_REV)
    }

    /// Test setup: the servo of motor `i` counts its position `turns` whole turns off the
    /// window, as after its joint was turned across the edge.
    pub fn count_turns_off(&mut self, i: usize, turns: i32) {
        self.servos[i].turn = turns as f64 * TICKS_PER_REV;
    }

    /// Test setup: every servo counts its position inside the window, as after power-on.
    pub fn count_from_window(&mut self) {
        for s in self.servos.iter_mut() {
            s.turn = 0.0;
            s.last_in_window = None;
        }
    }

    /// True hard-stop arc of motor `i` in raw encoder steps: (min, max).
    pub fn true_arc(&self, i: usize) -> (f64, f64) {
        let jd = &self.model.joints[i];
        let at_lower = self.servos[i].horn;
        let at_upper =
            (self.servos[i].horn + jd.enc_dir * jd.span_ticks()).rem_euclid(TICKS_PER_REV);
        if jd.enc_dir > 0.0 {
            (at_lower, at_upper)
        } else {
            (at_upper, at_lower)
        }
    }

    pub fn set_phase(&mut self, phase: &str) {
        const STAND_UP: &str = "Standing up";
        if phase == "Holding all motors" && self.metrics.held_from.is_none() {
            self.metrics.held_from = Some(self.q);
        }
        if let (STAND_UP, Some(from), None) =
            (phase, self.metrics.held_from, self.metrics.hold_travel)
        {
            let travel = (0..JOINTS)
                .map(|i| (self.q[i] - from[i]).abs() * TICKS_PER_RAD)
                .fold(0.0, f64::max);
            self.metrics.hold_travel = Some(travel);
        }
        if phase == STAND_UP && self.metrics.stand_up_started.is_none() {
            self.metrics.stand_up_started = Some(self.t);
        }
        // (Only when the run goes on to its next step: a stand-up that ends with an error has
        // not called the arm standing.)
        let next_step = self.phase == STAND_UP && phase.starts_with("Motor ");
        if let (Some(started), None, true) =
            (self.metrics.stand_up_started, self.metrics.stood, next_step)
        {
            // Forearm: from the axis of motor 4 to the axis of the wrist pitch (motor 6).
            let frames = self.model.fk(&self.q);
            let (elbow, wrist) = (frames.origin[4], frames.origin[6]);
            let along = sub(wrist, elbow);
            let lean = (along[2] / norm(along))
                .clamp(-1.0, 1.0)
                .acos()
                .to_degrees();
            self.metrics.stood = Some(Stood {
                seconds: self.t - started,
                clearance: self.clearance(),
                lean_deg: lean,
                wrist_height: wrist[2],
            });
        }
        self.phase = phase.to_string();
    }

    pub fn advance(&mut self, duration: f64) {
        let steps = (duration / PHYSICS_DT).round() as usize;
        for _ in 0..steps {
            self.step(PHYSICS_DT);
        }
    }

    fn step(&mut self, dt: f64) {
        if self.detailed {
            return self.step_check(dt);
        }
        let frames = self.model.fk(&self.q);
        let mut tau = [0.0; JOINTS];
        let mut inertia = [self.profile.rotor_inertia + 2e-4; JOINTS];

        // Gravity and a simple diagonal link inertia.
        for b in 1..=JOINTS {
            let body = &self.model.bodies[b];
            let com = self.model.point(&frames, b, body.com);
            let weight = [0.0, 0.0, -body.mass * GRAVITY];
            for i in 0..b {
                let r = sub(com, frames.origin[i + 1]);
                tau[i] += dot(frames.axis[i], cross(r, weight));
                let perp = cross(frames.axis[i], r);
                inertia[i] += body.mass * dot(perp, perp);
            }
        }
        let tau_gravity = tau;

        // Table and self contact: penalty springs along the contact normal, no friction.
        let qd = self.qd;
        let point_velocity = |body: usize, p: V3| -> V3 {
            let mut v = [0.0; 3];
            for i in 0..body {
                v = add(
                    v,
                    scale(cross(frames.axis[i], sub(p, frames.origin[i + 1])), qd[i]),
                );
            }
            v
        };
        let mut max_table: f64 = 0.0;
        let mut max_self: f64 = 0.0;
        self.model.for_each_proximity(&frames, 0.0, |p| {
            let va = point_velocity(p.body_a, p.point_a);
            let vb = p
                .body_b
                .map(|b| point_velocity(b, p.point_b))
                .unwrap_or([0.0; 3]);
            let vn = dot(sub(va, vb), p.normal);
            let force = (CONTACT_STIFFNESS * (-p.gap) - CONTACT_DAMPING * vn).max(0.0);
            let f = scale(p.normal, force);
            for i in 0..p.body_a {
                tau[i] += dot(
                    frames.axis[i],
                    cross(sub(p.point_a, frames.origin[i + 1]), f),
                );
            }
            match p.body_b {
                Some(b) => {
                    for i in 0..b {
                        tau[i] -= dot(
                            frames.axis[i],
                            cross(sub(p.point_b, frames.origin[i + 1]), f),
                        );
                    }
                    max_self = max_self.max(force);
                }
                None => max_table = max_table.max(force),
            }
        });
        if max_table > self.metrics.max_table_force {
            self.metrics.max_table_at = self.t;
        }
        self.metrics.max_table_force = self.metrics.max_table_force.max(max_table);
        self.metrics.max_self_force = self.metrics.max_self_force.max(max_self);
        self.last_contact = max_table.max(max_self);

        // Hard stops.
        for i in 0..JOINTS {
            let jd = &self.model.joints[i];
            let over = if self.q[i] > jd.upper {
                self.q[i] - jd.upper
            } else if self.q[i] < jd.lower {
                self.q[i] - jd.lower
            } else {
                0.0
            };
            if over != 0.0 {
                let spring = -STOP_STIFFNESS * over;
                let damping = -(STOP_STIFFNESS * inertia[i]).sqrt() * self.qd[i];
                tau[i] += spring + damping;
                if spring.abs() > self.metrics.max_stop_torque {
                    self.metrics.max_stop_torque = spring.abs();
                    self.metrics.max_stop_at = (i as u8 + 1, self.t);
                }
            }
        }

        // Servos.
        for i in 0..JOINTS {
            let displayed = self.count_position(i);
            // rad/s in encoder direction
            let enc_speed = self.model.joints[i].enc_dir * (self.qd[i] + self.play_rate[i]);
            let (stall, no_load) = (self.profile.stall_torque, self.profile.no_load_speed);
            let motor = self.servo_step(
                i,
                displayed,
                enc_speed,
                dt,
                stall * self.strength[i],
                no_load,
                0.0,
            );
            // A loose joint. Inside the play the servo runs without load (speed = duty times
            // no-load speed, standing still with its torque off) and the link moves on its
            // own, without the friction of the gearbox. On a flank they move together.
            let half = self.play_half[i];
            self.play_free[i] = false;
            if half > 0.0 {
                let free_speed = self.model.joints[i].enc_dir * self.servos[i].duty * no_load;
                let closing = free_speed - self.qd[i];
                let play = (self.play[i] + closing * dt).clamp(-half, half);
                self.play_rate[i] = (play - self.play[i]) / dt;
                self.play[i] = play;
                let on_flank =
                    (play >= half && closing >= 0.0) || (play <= -half && closing <= 0.0);
                if !on_flank {
                    self.play_free[i] = true;
                    continue;
                }
            }
            tau[i] += motor;
        }

        // Integrate with Coulomb friction (never reverses the motion within a step).
        for i in 0..JOINTS {
            let v_free = self.qd[i] + dt * tau[i] / inertia[i];
            let needed = -v_free * inertia[i] / dt;
            let friction = if self.play_free[i] {
                0.0
            } else {
                self.friction[i]
            };
            let fr = needed.clamp(-friction, friction);
            self.qd[i] = v_free + dt * fr / inertia[i];
            self.q[i] += dt * self.qd[i];
        }

        // Fall detection.
        for &i in &PITCH_JOINTS {
            let s = &self.servos[i];
            let enc_speed = self.model.joints[i].enc_dir * self.qd[i];
            let powerless = !s.torque_on() || (s.saturated() && s.duty * enc_speed < 0.0);
            let with_gravity = self.qd[i] * tau_gravity[i] > 0.0;
            if powerless && with_gravity && self.qd[i].abs() > FALL_SPEED {
                self.fall_angle[i] += self.qd[i].abs() * dt;
                if self.fall_angle[i] > FALL_ANGLE && self.metrics.fell.is_none() {
                    self.metrics.fell = Some((i as u8 + 1, self.t));
                }
            } else {
                self.fall_angle[i] = 0.0;
            }
        }

        self.t += dt;
    }

    /// One control step of servo `i`: trajectory, P controller, protections. `displayed` and
    /// `enc_speed` (rad/s) are what the encoder sees. Returns the motor torque at the output
    /// (N*m, in joint direction). `deadband`: position error (steps) that is not corrected;
    /// with 0 nothing is ignored (an error of exactly 0 gives no duty anyway).
    #[allow(clippy::too_many_arguments)]
    pub(super) fn servo_step(
        &mut self,
        i: usize,
        displayed: f64,
        enc_speed: f64,
        dt: f64,
        stall_torque: f64,
        no_load_speed: f64,
        deadband: f64,
    ) -> f64 {
        let jd = self.model.joints[i];
        let profile = &self.profile;
        let s = &mut self.servos[i];
        let mut motor = 0.0;
        if s.torque_on() {
            let p = s.reg[EepromRegister::PCoef.address() as usize];
            self.metrics.max_p_with_torque = self.metrics.max_p_with_torque.max(p);
            let goal = rd16(&s.reg, RamRegister::GoalPosition.address()).min(4095) as f64;
            let speed_reg = rd16(&s.reg, RamRegister::GoalSpeed.address()) & 0x7FFF;
            let vmax = if speed_reg == 0 {
                no_load_speed * TICKS_PER_RAD
            } else {
                speed_reg as f64
            };
            let acc_reg = s.reg[RamRegister::Acc.address() as usize];
            let amax = if acc_reg == 0 {
                1e6
            } else {
                acc_reg as f64 * 100.0
            };
            let dist = goal - s.sp;
            let v_des = dist.signum() * vmax.min((2.0 * amax * dist.abs()).sqrt());
            s.sp_vel += (v_des - s.sp_vel).clamp(-amax * dt, amax * dt);
            let step = s.sp_vel * dt;
            if step.abs() >= dist.abs() && step * dist >= 0.0 {
                s.sp = goal;
                s.sp_vel = 0.0;
            } else {
                s.sp += step;
            }
            let kp = s.reg[EepromRegister::PCoef.address() as usize] as f64
                / 16.0
                / self.full_duty_error;
            let lim = s.torque_limit();
            let mut error = s.sp - displayed;
            if error.abs() <= deadband {
                error = 0.0;
            }
            s.duty = (kp * error).clamp(-lim, lim);
            let mut enc_torque = stall_torque * (s.duty - enc_speed / no_load_speed);
            if matches!(self.no_drive, Some((dead, sign)) if dead == i && s.duty * sign > 0.0) {
                enc_torque = 0.0;
            }
            motor = jd.enc_dir * enc_torque;
            s.current_a = (enc_torque.abs() / stall_torque) * profile.stall_current;

            // Protections.
            let overload_at =
                s.reg[EepromRegister::OverloadTorque.address() as usize] as f64 / 100.0;
            if overload_at > 0.0 && s.duty.abs() >= overload_at && !s.overload_tripped {
                s.overload_time += dt;
                if s.overload_time
                    >= s.reg[EepromRegister::ProtectionTime.address() as usize] as f64 * 0.01
                {
                    s.overload_tripped = true;
                    s.status |= 1 << 5;
                }
            } else {
                s.overload_time = 0.0;
            }
            let current_limit =
                rd16(&s.reg, EepromRegister::ProtectionCurrent.address()) as f64 * CURRENT_UNIT_A;
            if s.current_a > current_limit {
                s.overcurrent_time += dt;
                if s.overcurrent_time
                    >= s.reg[EepromRegister::OverCurrentProtectionTime.address() as usize] as f64
                        * 0.01
                {
                    s.reg[RamRegister::TorqueEnable.address() as usize] = 0;
                    s.status |= 1 << 3;
                    s.duty = 0.0;
                    motor = 0.0;
                }
            } else {
                s.overcurrent_time = 0.0;
            }
        } else {
            s.duty = 0.0;
            s.current_a = 0.0;
            s.sp = displayed;
            s.sp_vel = 0.0;
        }
        motor
    }

    /// Refreshes the read-only registers of motor `i` (what a bus read returns).
    pub fn sample_registers(&mut self, i: usize) {
        let displayed = self.displayed(i);
        let rate = if self.detailed {
            self.thetad[i]
        } else {
            self.qd[i] + self.play_rate[i]
        };
        let enc_speed = self.model.joints[i].enc_dir * rate * TICKS_PER_RAD;
        let pos_noise = self.rng.range(-0.7, 0.7);
        let mut load_noise = self.rng.range(-8.0, 8.0);
        // Check model: Present Load is the low-passed duty with more noise on it.
        let filtered_load = self
            .check
            .as_ref()
            .filter(|c| c.cfg.servo_quirks)
            .map(|c| c.load[i]);
        if filtered_load.is_some() {
            load_noise *= 2.5;
        }
        let speed_noise = self.rng.range(-2.0, 2.0);
        let supply = match self.supply_falls {
            Some((after, reads)) if self.t >= after => reads,
            _ => self.profile.voltage,
        };
        let voltage = supply * 10.0 + self.rng.range(-0.9, 0.9);
        let s = &mut self.servos[i];
        // Sign and magnitude, like the real servo: bit 15 is the sign.
        let pos = (displayed + pos_noise).round();
        let pos = if pos < 0.0 {
            0x8000 | (-pos).min(32767.0) as u16
        } else {
            pos.min(32767.0) as u16
        };
        wr16(&mut s.reg, RamRegister::PresentPosition.address(), pos);
        let speed = (enc_speed + speed_noise).round();
        let speed_reg = (speed.abs().min(32767.0) as u16) | if speed < 0.0 { 0x8000 } else { 0 };
        wr16(&mut s.reg, RamRegister::PresentSpeed.address(), speed_reg);
        let load = if s.torque_on() {
            (filtered_load.unwrap_or(s.duty) * 1000.0 + load_noise).round()
        } else {
            0.0
        };
        // Like the real servo: the sign bit is set while the motor drives towards higher
        // positions (see `present_load`).
        let load_reg = (load.abs().min(1000.0) as u16) | if load > 0.0 { 0x400 } else { 0 };
        wr16(&mut s.reg, RamRegister::PresentLoad.address(), load_reg);
        s.reg[RamRegister::PresentVoltage.address() as usize] = voltage.round() as u8;
        s.reg[RamRegister::PresentTemperature.address() as usize] = 30;
        s.reg[RamRegister::Status.address() as usize] = s.status;
        s.reg[RamRegister::Moving.address() as usize] = (speed.abs() > 3.0) as u8;
        wr16(
            &mut s.reg,
            RamRegister::PresentCurrent.address(),
            (s.current_a / CURRENT_UNIT_A).round() as u16,
        );
    }

    fn write_reg(&mut self, motor_id: u32, addr: u32, data: &[u8]) {
        if !(1..=JOINTS as u32).contains(&motor_id) {
            return;
        }
        let i = motor_id as usize - 1;
        let displayed = self.displayed(i);
        let restart = self.offset_write_restarts_profile;
        self.servos[i].write(addr as usize, data, displayed, restart);
    }

    /// True when this motor holds a buffered write of its Offset register (it waits for the
    /// Action command).
    pub fn offset_write_is_buffered(&self, motor_id: u32) -> bool {
        (1..=JOINTS as u32).contains(&motor_id)
            && self.servos[motor_id as usize - 1]
                .pending
                .as_ref()
                .is_some_and(|p| p.0 == EepromRegister::Offset.address() as usize)
    }

    /// Executes one bus command. Returns the motor ids whose `last_command` must be updated.
    pub fn apply_command(&mut self, cmd: &TxEnvelope) -> Vec<u32> {
        if let Some(w) = &cmd.write {
            self.write_reg(w.motor_id, w.address, &w.value);
            vec![w.motor_id]
        } else if let Some(w) = &cmd.reg_write {
            if (1..=JOINTS as u32).contains(&w.motor_id) {
                self.servos[w.motor_id as usize - 1].pending =
                    Some((w.address as usize, w.value.to_vec()));
            }
            vec![w.motor_id]
        } else if let Some(a) = &cmd.action {
            if (1..=JOINTS as u32).contains(&a.motor_id) {
                if let Some((addr, data)) = self.servos[a.motor_id as usize - 1].pending.take() {
                    self.write_reg(a.motor_id, addr as u32, &data);
                }
            }
            vec![a.motor_id]
        } else if let Some(sw) = &cmd.sync_write {
            for m in &sw.motors {
                self.write_reg(m.motor_id, sw.address, &m.value);
            }
            sw.motors.iter().map(|m| m.motor_id).collect()
        } else if let Some(r) = &cmd.reset {
            if (1..=JOINTS as u32).contains(&r.motor_id) {
                let i = r.motor_id as usize - 1;
                self.servos[i].factory_reset();
                let present = self.in_window(i).round() as u16 & 0x0FFF;
                self.poke16(i, RamRegister::GoalPosition.address(), present);
            }
            vec![r.motor_id]
        } else if let Some(f) = &cmd.freeze_calibration {
            // Same effect as port.rs: factory reset (torque off), then the standard settings
            // and the offset that centres the arc.
            self.frozen_arcs = Some(
                f.arcs
                    .iter()
                    .map(|a| (a.motor_id, a.min_angle, a.max_angle))
                    .collect(),
            );
            for arc in &f.arcs {
                if (1..=JOINTS as u32).contains(&arc.motor_id) {
                    let s = &mut self.servos[arc.motor_id as usize - 1];
                    s.factory_reset();
                    s.apply_frozen_config();
                    let mut correction = arc.midpoint as i32 - 2048;
                    if correction > 2047 {
                        correction -= 4096;
                    }
                    wr16(
                        &mut s.reg,
                        EepromRegister::Offset.address(),
                        correction.clamp(-2047, 2047) as i16 as u16,
                    );
                }
            }
            Vec::new()
        } else {
            Vec::new()
        }
    }

    /// Smallest gap to the table / itself in the current pose (m).
    pub fn clearance(&self) -> f64 {
        self.model.clearance(&self.q)
    }

    pub fn reset_metrics(&mut self) {
        self.metrics = Metrics::default();
        self.fall_angle = [0.0; JOINTS];
        if let Some(c) = &mut self.check {
            c.worst_self = (0, 0, 0.0, 0.0);
        }
        for s in &mut self.servos {
            s.offset_writes = 0;
            s.eeprom_writes = 0;
        }
    }

    /// Direct register poke for test setup (no write counters, no side effects).
    pub fn poke16(&mut self, i: usize, addr: u8, v: u16) {
        wr16(&mut self.servos[i].reg, addr, v);
    }

    /// Test setup: torque on, holding the present position.
    pub fn hold_here(&mut self, i: usize) {
        let d = self.in_window(i);
        let s = &mut self.servos[i];
        wr16(
            &mut s.reg,
            RamRegister::GoalPosition.address(),
            d.round() as u16,
        );
        s.sp = d;
        s.sp_vel = 0.0;
        s.reg[RamRegister::TorqueEnable.address() as usize] = 1;
    }
}
