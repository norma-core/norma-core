//! Test-only simulator of the 8-servo ElRobot arm for the auto-calibration code.
//!
//! It is compiled only for `cargo test` (`#[cfg(test)]`): nothing of it ships
//! in the driver, and it needs no extra feature flag or dependency.
//!
//! Each trial runs the real calibration code on a single-thread tokio runtime
//! with paused (virtual) time, so a 3 minute calibration takes well under a
//! second of CPU. Run the Monte-Carlo with
//! `cargo test -p st3215 --release elrobot_sim_monte_carlo -- --ignored --nocapture`.
//!
//! Modelled (simple model, stage 1):
//! - servo registers as the calibration code uses them: EEPROM Offset with
//!   `displayed = raw - offset` (wrapping at 4096), position mode, goal
//!   position / speed / acceleration, torque enable, torque limit, protection
//!   current and overload protection, reg-write + action, sync write, reset;
//! - unknown horn mounting angle per motor (raw encoder <-> joint angle);
//! - P controller on the displayed position with a trapezoid speed profile,
//!   duty limited by the torque limit, DC-motor torque/speed line
//!   (`torque = stall * (duty - speed / no_load_speed)`);
//! - present load (= duty, sign bit 10), speed (sign bit 15), current, voltage,
//!   small read noise, one bus transaction every 3 ms (8 motors in 24 ms);
//! - hard stops at the URDF limits (stiff spring), gravity from the URDF masses
//!   through forward kinematics, gearbox Coulomb friction, rotor inertia;
//! - the table plane and self collision with capsules (`elrobot_model.rs`);
//! - supply profiles: follower 12 V 1:345, leader 7 V / 5 V with 1:191 / 1:147.
//! - on request (`Trial::loose`) one loose joint: play between the servo and the link, as
//!   loose screws of a servo or of its horn give. Inside the play the servo runs without
//!   load and the link moves on its own, without gearbox friction; the encoder is on the
//!   servo side, so the measured range is about the play longer than the true one. (The
//!   check model adds the same play to its gear backlash.)
//!
//! Not modelled: joint coupling (each joint is integrated on its own with a
//! pose-dependent inertia), gear backlash and elasticity, cables, contact
//! friction on the table, the real shape of the parts (capsules only), servo
//! temperature, random bus errors and timeouts (a test can ask for single ones:
//! `Trial::failed_read`, a lost Offset write), the I and D terms of the servo PID.
//!
//! # Two stages
//!
//! The model above ("simple model", `world.rs`) is stage 1: fast, used for every
//! iteration on the algorithm. Stage 2 is the "check model" (`check.rs`,
//! `geometry.rs`): the same servo registers, bus and scoring, but more detailed
//! physics. `Trial::model` selects it; the calibration code runs unchanged.
//! The two-stage run repeats every trial that passed stage 1 with the same seed
//! (same start pose, horn angles, register contents) on the check model and
//! lists the trials that flip from pass to fail:
//! `SIM_PROGRESS=1 cargo test -p st3215 --release elrobot_sim_two_stage -- --ignored --nocapture`
//! (about 1.5 min for stage 1 and 3 min for stage 2 on 24 cores; `SIM_PROFILES=2` or `1,2`
//! keeps only those supply profiles). One trial on
//! the check model: `SIM_MODEL=1 SIM_SEED=.. SIM_PROFILE=.. cargo test ... elrobot_sim_single ...`
//! (`SIM_CHECK_OFF=coupling,spread,backlash,elasticity,bus,quirks,table_friction` switches
//! parts of it off). `elrobot_sim_flip_causes` (ignored test, about 13 min) repeats every
//! flipped trial with one part of the check model off at a time, to find the cause.
//!
//! The check model adds:
//! - coupled rigid-body dynamics of the 8-joint chain: full mass matrix
//!   (composite bodies), Coriolis / centrifugal and gravity torques
//!   (Newton-Euler), with the URDF inertia tensors of the links and servos;
//!   the reflected rotor inertia sits on the motor side of each joint;
//! - a motor side and a link side per joint, joined by gear backlash
//!   (0.15-0.5 degrees of play, per joint and seed) and an elastic gear / horn
//!   (about 250 N*m/rad); the encoder reads the motor side, the hard stops and
//!   the scored "true" range belong to the link; gearbox friction acts on the
//!   motor side;
//! - table contact with Coulomb friction (sticks up to mu * normal force, then
//!   slides; mu 0.25-0.6 per seed);
//! - collision shapes from the STL meshes: about 6000 spheres fitted inside
//!   the meshes (built once per process), used for the table and for self
//!   contact; the contact force that is scored is the sum per body (table) or
//!   per pair of bodies (self);
//! - bus faults: dropped replies (the motor keeps its old sample, the bus waits
//!   out the 20 ms time-out), late replies and late commands, rare 50-150 ms
//!   stalls;
//! - Present Load as the low-passed duty (10 ms) with +-20 units of noise, and
//!   the +-1 step dead band of the position controller;
//! - spread per seed: link masses +-10 %, stall torque +-7 % and no-load speed
//!   +-5 % per motor (on top of the +-10 % per arm), gear stiffness +-30 %,
//!   backlash, gearbox and bearing friction, table friction.
//!
//! Reading the result: the servo controller is still P-only in both models. With
//! coupled joints this makes fast multi-joint moves of the light leader arm swing
//! more than a real servo with its D term may do, so flips caused by "joint
//! coupling" need a look at the real arm before they count as algorithm faults.
//! A lying arm can also wedge a part against another one close to a joint; its
//! own weight then gives a contact force above the 30 N pass limit before the run
//! starts. The two-stage report marks those flips ("force was there at rest").
//!
//! Still not modelled in the check model: cables, servo temperature and supply
//! sag, the I and D terms of the servo PID, encoder non-linearity, friction
//! between parts of the arm (self contact is frictionless), the gyroscopic
//! effect of the rotors, the moving gripper jaws (they are fixed to the gripper
//! body in the closed position; only the gear turns), a base that can tip or
//! slide (it is fixed to the table), corrupted bus data (only missing / late).
//! The mesh spheres lie inside the parts and are up to 4.5 mm in radius, so
//! sharp edges are rounded by about a millimetre.

pub mod bus;
pub mod check;
pub mod geometry;
pub mod harness;
pub mod world;

#[cfg(test)]
mod check_tests;
#[cfg(test)]
mod tests;
