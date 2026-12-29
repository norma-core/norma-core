//! The "check model": a second, more detailed physics model behind the same `World`
//! interface (servo registers, bus, scoring). See `sim/mod.rs` for the feature list.
//!
//! State: link angles `World::q` and, behind backlash and an elastic gear/horn, the motor
//! side `World::theta` (this is what the encoder reads). One step is linearly implicit:
//! all stiff one-sided springs (gear flanks, hard stops, contact normals, sticking friction
//! anchors) enter the 16x16 system matrix, Coulomb friction of the joints is then solved as
//! box-limited impulses on top (projected Gauss-Seidel).

use super::geometry::*;
use super::world::{Rng, World};
use crate::auto_calibrate::elrobot_model::*;

const GRAVITY: f64 = 9.81;
const STOP_STIFFNESS: f64 = 1200.0; // N*m/rad, as in the simple model
/// Total normal stiffness / damping of one body against the table or another body. The
/// touching spheres share it, so the forces compare with the simple model's capsule ends.
const CONTACT_STIFFNESS: f64 = 15_000.0; // N/m
const CONTACT_DAMPING: f64 = 40.0; // N*s/m
/// Sticking friction: spring between the contact point and its anchor on the table.
const STICK_STIFFNESS: f64 = 15_000.0; // N/m
const STICK_DAMPING: f64 = 20.0; // N*s/m
const GEAR_STIFFNESS: f64 = 250.0; // N*m/rad, gear train + horn + printed part
const RIGID_GEAR_STIFFNESS: f64 = 20_000.0;
const GEAR_DAMPING_RATIO: f64 = 0.15;
/// Viscous drag between motor side and link while the gear floats inside its backlash.
const FREE_PLAY_DAMPING: f64 = 0.002; // N*m*s/rad
const LINK_FRICTION: f64 = 0.004; // N*m, bearing/horn side of the backlash
const LINK_DAMPING: f64 = 0.0005; // N*m*s/rad
/// Time constant of the Present Load reading (s).
const LOAD_FILTER_S: f64 = 0.010;
const FALL_SPEED: f64 = 0.25;
const FALL_ANGLE: f64 = 0.25;
const PITCH_JOINTS: [usize; 4] = [1, 2, 3, 5];
const N: usize = 2 * JOINTS;
/// Largest contact push per body while the start pose settles (N).
const SETTLE_FORCE: f64 = 8.0;

/// What the check model switches on. `full()` is the stage-2 model; the tests switch parts
/// off to check the physics.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct CheckConfig {
    pub backlash: bool,
    pub elasticity: bool,
    /// Joint Coulomb friction, table friction and the small viscous terms.
    /// Off-diagonal terms of the mass matrix and the Coriolis / centrifugal torques.
    pub coupling: bool,
    pub friction: bool,
    /// Friction between the arm and the table (needs `friction`).
    pub table_friction: bool,
    pub contacts: bool,
    pub stops: bool,
    pub bus_faults: bool,
    /// Per-seed spread of masses, motor strength, gear stiffness, backlash, table friction.
    pub spread: bool,
    /// Dead band of the position controller and the filtered, noisier load reading.
    pub servo_quirks: bool,
}

impl CheckConfig {
    pub fn full() -> Self {
        Self {
            backlash: true,
            elasticity: true,
            coupling: true,
            friction: true,
            table_friction: true,
            contacts: true,
            stops: true,
            bus_faults: true,
            spread: true,
            servo_quirks: true,
        }
    }
    /// Rigid gears, nominal arm, perfect bus; contacts, stops and friction stay on.
    pub fn ideal() -> Self {
        Self {
            backlash: false,
            elasticity: false,
            bus_faults: false,
            spread: false,
            servo_quirks: false,
            ..Self::full()
        }
    }
}

#[derive(Clone, Copy)]
struct TableHit {
    body: usize,
    hull_index: usize,
    p: V3,
    r: f64,
    pen: f64,
}

#[derive(Clone, Copy)]
struct SelfHit {
    a: usize,
    b: usize,
    /// Point between the two surfaces and the unit normal from b towards a.
    x: V3,
    n: V3,
    pen: f64,
}

pub struct Dynamics {
    pub mass: [[f64; JOINTS]; JOINTS],
    /// Torque of gravity on every joint (acting, positive = towards larger angles).
    pub gravity: [f64; JOINTS],
    /// Coriolis and centrifugal torques that must be overcome (bias).
    pub coriolis: [f64; JOINTS],
    pub potential: f64,
}

pub struct Check {
    pub cfg: CheckConfig,
    geom: &'static ArmGeom,
    /// Mass and inertia (about the centre of mass, zero-pose axes) of bodies 0..=8.
    pub mass: [f64; BODIES],
    inertia: [M3; BODIES],
    pub rotor: [f64; JOINTS],
    pub backlash_half: [f64; JOINTS],
    pub gear_k: [f64; JOINTS],
    pub stall: [f64; JOINTS],
    pub no_load: [f64; JOINTS],
    link_friction: [f64; JOINTS],
    pub table_mu: f64,
    /// Torque of the gear spring on the link in the last step (N*m).
    pub spring_torque: [f64; JOINTS],
    /// Low-passed duty per motor, what Present Load shows.
    pub load: [f64; JOINTS],
    pub bus_rng: Rng,
    /// Softer contacts while the start pose settles (a start pose that is clear for the
    /// capsules can overlap a little for the mesh shapes).
    pub settling: bool,
    /// Largest self-contact force so far: (body a, body b, N, time).
    pub worst_self: (usize, usize, f64, f64),
    /// Calibration phase and pose (degrees) at that moment.
    pub worst_self_when: (String, [f64; JOINTS]),
    /// Body pairs that are checked against each other.
    self_pairs: Vec<(usize, usize)>,
    /// Friction anchor on the table per body and hull sphere.
    anchors: Vec<Vec<Option<[f64; 2]>>>,
    anchors_used: [bool; BODIES],
    // scratch
    cluster_w: Vec<Vec<V3>>,
    sphere_w: Vec<Vec<V3>>,
    sphere_stamp: Vec<Vec<u32>>,
    tick: u32,
    table_hits: Vec<TableHit>,
    self_hits: Vec<SelfHit>,
}

fn world_point(frames: &Frames, body: usize, local: V3) -> V3 {
    if body == 0 {
        local
    } else {
        add(frames.origin[body], mat_vec(&frames.rot[body], local))
    }
}

impl Check {
    fn new(world: &World, cfg: CheckConfig, seed: u64) -> Self {
        let geom = arm_geom(world.model.variant);
        let mut rng = Rng(seed ^ 0xC4EC_0DE1_5EED_0001);
        let mut spread = |lo: f64, hi: f64, nominal: f64| {
            if cfg.spread {
                rng.range(lo, hi)
            } else {
                nominal
            }
        };
        let mut mass = [0.0; BODIES];
        let mut inertia = [[[0.0; 3]; 3]; BODIES];
        for b in 0..BODIES {
            let k = if b == 0 { 1.0 } else { spread(0.9, 1.1, 1.0) };
            mass[b] = world.model.bodies[b].mass * k;
            inertia[b] = geom.bodies[b].inertia;
            // The URDF rounds small tensors to zero: never less than a 8 mm ball of that mass.
            let floor = world.model.bodies[b].mass * 0.008 * 0.008 * 0.4;
            for (i, row) in inertia[b].iter_mut().enumerate() {
                row[i] = row[i].max(floor);
                for cell in row.iter_mut() {
                    *cell *= k;
                }
            }
        }
        let p = &world.profile;
        let mut stall = [p.stall_torque; JOINTS];
        let mut no_load = [p.no_load_speed; JOINTS];
        let mut gear_k = [if cfg.elasticity {
            GEAR_STIFFNESS
        } else {
            RIGID_GEAR_STIFFNESS
        }; JOINTS];
        let mut backlash_half = [0.0; JOINTS];
        let mut link_friction = [if cfg.friction { LINK_FRICTION } else { 0.0 }; JOINTS];
        for i in 0..JOINTS {
            stall[i] *= spread(0.93, 1.07, 1.0) * world.strength[i];
            no_load[i] *= spread(0.95, 1.05, 1.0);
            let k = spread(0.7, 1.3, 1.0);
            if cfg.elasticity {
                gear_k[i] *= k;
            }
            // Total play of 0.15 .. 0.5 degrees at the output.
            let play = spread(0.15, 0.5, 0.3);
            if cfg.backlash {
                backlash_half[i] = play.to_radians() / 2.0;
            }
            // A loose joint (`World::play_half`) is play too, whatever the switch says.
            backlash_half[i] += world.play_half[i];
            link_friction[i] *= spread(0.5, 1.5, 1.0);
        }
        let table_mu = spread(0.25, 0.6, 0.4);
        // Parts two joints apart are built to pass each other closely (and partly overlap
        // in the CAD at the joint limits): like the simple model, only parts at least two
        // joints apart are checked, and of those the ones listed in `SELF_SKIP` are left out.
        let mut self_pairs = Vec::new();
        for a in 2..BODIES {
            for b in 0..=a - 2 {
                if !self_skip(world.model.variant, a, b) {
                    self_pairs.push((a, b));
                }
            }
        }
        Self {
            cfg,
            geom,
            mass,
            inertia,
            rotor: [p.rotor_inertia; JOINTS],
            backlash_half,
            gear_k,
            stall,
            no_load,
            link_friction,
            table_mu,
            spring_torque: [0.0; JOINTS],
            load: [0.0; JOINTS],
            bus_rng: Rng(seed ^ 0xB05_FA17_0000_0002),
            settling: false,
            worst_self: (0, 0, 0.0, 0.0),
            worst_self_when: (String::new(), [0.0; JOINTS]),
            self_pairs,
            anchors: geom
                .bodies
                .iter()
                .map(|b| vec![None; b.hull.len()])
                .collect(),
            anchors_used: [false; BODIES],
            cluster_w: geom
                .bodies
                .iter()
                .map(|b| vec![[0.0; 3]; b.clusters.len()])
                .collect(),
            sphere_w: geom
                .bodies
                .iter()
                .map(|b| vec![[0.0; 3]; b.spheres.len()])
                .collect(),
            sphere_stamp: geom
                .bodies
                .iter()
                .map(|b| vec![0; b.spheres.len()])
                .collect(),
            tick: 0,
            table_hits: Vec::new(),
            self_hits: Vec::new(),
        }
    }

    /// Mass matrix (composite bodies), gravity and Coriolis torques (Newton-Euler), all in
    /// world coordinates.
    pub fn dynamics(&self, model: &ArmModel, frames: &Frames, qd: &[f64; JOINTS]) -> Dynamics {
        let mut com = [[0.0; 3]; BODIES];
        let mut iw = [[[0.0; 3]; 3]; BODIES];
        let mut potential = 0.0;
        for b in 1..BODIES {
            com[b] = model.point(frames, b, model.bodies[b].com);
            let r = &frames.rot[b];
            iw[b] = mat_mul(&mat_mul(r, &self.inertia[b]), &transpose(r));
            potential += self.mass[b] * GRAVITY * com[b][2];
        }
        let p = |i: usize| frames.origin[i + 1];

        // Mass matrix: joint i moves the composite of bodies i+1..=8.
        let mut mass = [[0.0; JOINTS]; JOINTS];
        let (mut mc, mut first, mut about_origin) = (0.0, [0.0; 3], [[0.0; 3]; 3]);
        for i in (0..JOINTS).rev() {
            let b = i + 1;
            mc += self.mass[b];
            first = add(first, scale(com[b], self.mass[b]));
            about_origin = mat_add(
                &about_origin,
                &mat_add(&iw[b], &point_inertia(self.mass[b], com[b])),
            );
            let cc = scale(first, 1.0 / mc);
            let shift = point_inertia(-mc, cc);
            let ic = mat_add(&about_origin, &shift);
            let a = frames.axis[i];
            let force = scale(cross(a, sub(cc, p(i))), mc);
            let moment = mat_vec(&ic, a);
            for j in 0..=i {
                let m = dot(frames.axis[j], add(moment, cross(sub(cc, p(j)), force)));
                mass[i][j] = m;
                mass[j][i] = m;
            }
        }

        // Gravity and velocity-dependent torques.
        let mut gravity = [0.0; JOINTS];
        let mut coriolis = [0.0; JOINTS];
        let (mut w, mut al, mut ap) = ([0.0; 3], [0.0; 3], [0.0; 3]);
        for i in 0..JOINTS {
            let b = i + 1;
            if i > 0 {
                let d = sub(p(i), p(i - 1));
                ap = add(ap, add(cross(al, d), cross(w, cross(w, d))));
            }
            let za = scale(frames.axis[i], qd[i]);
            al = add(al, cross(w, za));
            w = add(w, za);
            let r = sub(com[b], p(i));
            let ac = add(ap, add(cross(al, r), cross(w, cross(w, r))));
            let force = scale(ac, self.mass[b]);
            let moment = add(mat_vec(&iw[b], al), cross(w, mat_vec(&iw[b], w)));
            let weight = [0.0, 0.0, -self.mass[b] * GRAVITY];
            for j in 0..b {
                let lever = sub(com[b], p(j));
                coriolis[j] += dot(frames.axis[j], add(moment, cross(lever, force)));
                gravity[j] += dot(frames.axis[j], cross(lever, weight));
            }
        }
        Dynamics {
            mass,
            gravity,
            coriolis,
            potential,
        }
    }

    /// Finds the spheres that are inside the table or inside a sphere of another body.
    fn collide(&mut self, frames: &Frames) {
        self.table_hits.clear();
        self.self_hits.clear();
        self.tick = self.tick.wrapping_add(1);
        let geom = self.geom;
        let mut bound = [[0.0; 3]; BODIES];
        for b in 0..BODIES {
            bound[b] = world_point(frames, b, geom.bodies[b].bound_c);
        }
        // Table: the base and the first link stand on it by design.
        for b in 2..BODIES {
            let g = &geom.bodies[b];
            if bound[b][2] - g.bound_r > 0.0 {
                if self.anchors_used[b] {
                    self.anchors[b].iter_mut().for_each(|a| *a = None);
                    self.anchors_used[b] = false;
                }
                continue;
            }
            for (k, &si) in g.hull.iter().enumerate() {
                let s = &g.spheres[si as usize];
                let p = world_point(frames, b, s.c);
                let pen = s.r - p[2];
                if pen > 0.0 {
                    self.table_hits.push(TableHit {
                        body: b,
                        hull_index: k,
                        p,
                        r: s.r,
                        pen,
                    });
                } else if self.anchors_used[b] {
                    self.anchors[b][k] = None;
                }
            }
        }
        // Self collision: body bounds, then clusters, then spheres.
        let mut clusters_done = [false; BODIES];
        for pair in 0..self.self_pairs.len() {
            let (a, b) = self.self_pairs[pair];
            let (ga, gb) = (&geom.bodies[a], &geom.bodies[b]);
            let d = sub(bound[a], bound[b]);
            let reach = ga.bound_r + gb.bound_r;
            if dot(d, d) > reach * reach {
                continue;
            }
            for body in [a, b] {
                if !clusters_done[body] {
                    clusters_done[body] = true;
                    for (k, c) in geom.bodies[body].clusters.iter().enumerate() {
                        self.cluster_w[body][k] = world_point(frames, body, c.c);
                    }
                }
            }
            for (ia, ca) in ga.clusters.iter().enumerate() {
                let pa = self.cluster_w[a][ia];
                let d = sub(pa, bound[b]);
                let reach = ca.r + gb.bound_r;
                if dot(d, d) > reach * reach {
                    continue;
                }
                for (ib, cb) in gb.clusters.iter().enumerate() {
                    let d = sub(pa, self.cluster_w[b][ib]);
                    let reach = ca.r + cb.r;
                    if dot(d, d) > reach * reach {
                        continue;
                    }
                    for &sa in &ca.members {
                        let wa = self.sphere_world(frames, a, sa as usize);
                        let ra = ga.spheres[sa as usize].r;
                        let d = sub(wa, self.cluster_w[b][ib]);
                        let reach = ra + cb.r;
                        if dot(d, d) > reach * reach {
                            continue;
                        }
                        for &sb in &cb.members {
                            let wb = self.sphere_world(frames, b, sb as usize);
                            let rb = gb.spheres[sb as usize].r;
                            let d = sub(wa, wb);
                            let dist2 = dot(d, d);
                            if dist2 < (ra + rb) * (ra + rb) {
                                let dist = dist2.sqrt();
                                let n = if dist > 1e-9 {
                                    scale(d, 1.0 / dist)
                                } else {
                                    [0.0, 0.0, 1.0]
                                };
                                let pen = ra + rb - dist;
                                let x = add(wb, scale(n, rb - pen / 2.0));
                                self.self_hits.push(SelfHit { a, b, x, n, pen });
                            }
                        }
                    }
                }
            }
        }
    }

    fn sphere_world(&mut self, frames: &Frames, body: usize, index: usize) -> V3 {
        if self.sphere_stamp[body][index] != self.tick {
            self.sphere_stamp[body][index] = self.tick;
            self.sphere_w[body][index] =
                world_point(frames, body, self.geom.bodies[body].spheres[index].c);
        }
        self.sphere_w[body][index]
    }

    /// Deepest overlap (m) with the table and per checked body pair in a pose; for tests.
    pub fn overlaps(
        &mut self,
        model: &ArmModel,
        q: &[f64; JOINTS],
    ) -> (f64, Vec<(usize, usize, f64)>) {
        let frames = model.fk(q);
        self.collide(&frames);
        let table = self.table_hits.iter().map(|h| h.pen).fold(0.0, f64::max);
        let mut pairs: Vec<(usize, usize, f64)> = Vec::new();
        for h in &self.self_hits {
            match pairs.iter_mut().find(|p| p.0 == h.a && p.1 == h.b) {
                Some(p) => p.2 = p.2.max(h.pen),
                None => pairs.push((h.a, h.b, h.pen)),
            }
        }
        (table, pairs)
    }
}

/// Body pairs (a > b) left out of the self-collision check: the mesh spheres of these
/// neighbours-of-neighbours overlap inside the normal joint range (see `check_tests`).
fn self_skip(_variant: ArmVariant, _a: usize, _b: usize) -> bool {
    false
}

/// Solves `a x = b` for a symmetric positive definite matrix given as its Cholesky factor.
// (Index loops: the plain form of the matrix algorithm.)
#[allow(clippy::needless_range_loop)]
fn cholesky(a: &mut [[f64; N]; N]) {
    for j in 0..N {
        for k in 0..j {
            let f = a[j][k];
            if f != 0.0 {
                for i in j..N {
                    a[i][j] -= a[i][k] * f;
                }
            }
        }
        let d = a[j][j].sqrt();
        for i in j..N {
            a[i][j] /= d;
        }
    }
}

fn cholesky_solve(l: &[[f64; N]; N], b: &mut [f64; N]) {
    for i in 0..N {
        let mut s = b[i];
        for k in 0..i {
            s -= l[i][k] * b[k];
        }
        b[i] = s / l[i][i];
    }
    for i in (0..N).rev() {
        let mut s = b[i];
        for k in i + 1..N {
            s -= l[k][i] * b[k];
        }
        b[i] = s / l[i][i];
    }
}

/// Adds a spring-damper along `j` (link coordinates only) to the implicit system:
/// force = -k * (e + dt * j.v) - d * j.v.
#[allow(clippy::too_many_arguments)]
fn add_row(
    a: &mut [[f64; N]; N],
    rhs: &mut [f64; N],
    j: &[f64; JOINTS],
    upto: usize,
    k: f64,
    d: f64,
    e: f64,
    dt: f64,
) {
    let w = dt * dt * k + dt * d;
    let push = -dt * k * e;
    for r in 0..upto {
        let jr = j[r];
        if jr == 0.0 {
            continue;
        }
        rhs[r] += push * jr;
        let wj = w * jr;
        for c in 0..upto {
            a[r][c] += wj * j[c];
        }
    }
}

/// Normal contact spring of one sphere. While the start pose settles the push is limited to
/// `SETTLE_FORCE` per body, so that a start pose that overlaps is pushed apart gently.
#[allow(clippy::too_many_arguments)]
fn push_apart(
    a: &mut [[f64; N]; N],
    rhs: &mut [f64; N],
    j: &[f64; JOINTS],
    upto: usize,
    k: f64,
    d: f64,
    pen: f64,
    weight: f64,
    settling: bool,
    dt: f64,
) {
    if settling && k * pen > SETTLE_FORCE * weight {
        add_row(a, rhs, j, upto, 0.0, d, 0.0, dt);
        for r in 0..upto {
            rhs[r] += dt * SETTLE_FORCE * weight * j[r];
        }
    } else {
        add_row(a, rhs, j, upto, k, d, -pen, dt);
    }
}

impl World {
    /// Switches this world to the check model. Call after the start pose is set.
    pub fn enable_check(&mut self, cfg: CheckConfig, seed: u64) {
        self.detailed = true;
        self.theta = self.q;
        self.thetad = self.qd;
        if !cfg.friction {
            self.friction = [0.0; JOINTS];
        }
        self.check = Some(Box::new(Check::new(self, cfg, seed)));
    }

    /// Kinetic + potential + spring energy of the check model (J).
    pub fn check_energy(&self) -> f64 {
        let c = self.check.as_ref().expect("check model");
        let frames = self.model.fk(&self.q);
        let d = c.dynamics(&self.model, &frames, &self.qd);
        let mut e = d.potential;
        for i in 0..JOINTS {
            for j in 0..JOINTS {
                e += 0.5 * self.qd[i] * d.mass[i][j] * self.qd[j];
            }
            e += 0.5 * c.rotor[i] * self.thetad[i] * self.thetad[i];
            let rel = self.theta[i] - self.q[i];
            let stretch = (rel.abs() - c.backlash_half[i]).max(0.0);
            e += 0.5 * c.gear_k[i] * stretch * stretch;
        }
        e
    }

    pub(super) fn step_check(&mut self, dt: f64) {
        let mut c = self.check.take().expect("check model");
        let frames = self.model.fk(&self.q);
        let mut dynamics = c.dynamics(&self.model, &frames, &self.qd);
        if !c.cfg.coupling {
            for i in 0..JOINTS {
                dynamics.coriolis[i] = 0.0;
                for (j, cell) in dynamics.mass[i].iter_mut().enumerate() {
                    if i != j {
                        *cell = 0.0;
                    }
                }
            }
        }
        let m = &dynamics.mass;

        let mut a = [[0.0; N]; N];
        let mut v = [0.0; N];
        let mut tau = [0.0; N];
        for i in 0..JOINTS {
            a[i][..JOINTS].copy_from_slice(&m[i]);
            a[JOINTS + i][JOINTS + i] = c.rotor[i];
            v[i] = self.qd[i];
            v[JOINTS + i] = self.thetad[i];
            tau[i] = dynamics.gravity[i] - dynamics.coriolis[i];
            if c.cfg.friction {
                tau[i] -= LINK_DAMPING * self.qd[i];
            }
        }

        // Servos: they see and drive the motor side.
        let deadband = if c.cfg.servo_quirks { 1.0 } else { 0.0 };
        for i in 0..JOINTS {
            let displayed = self.displayed(i);
            let enc_speed = self.model.joints[i].enc_dir * self.thetad[i];
            tau[JOINTS + i] = self.servo_step(
                i,
                displayed,
                enc_speed,
                dt,
                c.stall[i],
                c.no_load[i],
                deadband,
            );
            c.load[i] += (self.servos[i].duty - c.load[i]) * (dt / LOAD_FILTER_S).min(1.0);
        }

        let mut rhs = [0.0; N];
        for i in 0..N {
            let mut s = dt * tau[i];
            for j in 0..N {
                s += a[i][j] * v[j];
            }
            rhs[i] = s;
        }

        // Gear: two flanks with play in between, elastic when a flank carries.
        for i in 0..JOINTS {
            let rel = self.theta[i] - self.q[i];
            let half = c.backlash_half[i];
            let e = if rel > half {
                rel - half
            } else if rel < -half {
                rel + half
            } else {
                0.0
            };
            let (k, d) = if e != 0.0 || half == 0.0 {
                let k = c.gear_k[i];
                let reduced = m[i][i] * c.rotor[i] / (m[i][i] + c.rotor[i]);
                (k, 2.0 * GEAR_DAMPING_RATIO * (k * reduced).sqrt())
            } else {
                (
                    0.0,
                    if c.cfg.friction {
                        FREE_PLAY_DAMPING
                    } else {
                        0.0
                    },
                )
            };
            let w = dt * dt * k + dt * d;
            let mi = JOINTS + i;
            a[i][i] += w;
            a[mi][mi] += w;
            a[i][mi] -= w;
            a[mi][i] -= w;
            rhs[i] += dt * k * e;
            rhs[mi] -= dt * k * e;
            c.spring_torque[i] = k * e;
        }

        // Hard stops.
        if c.cfg.stops {
            for i in 0..JOINTS {
                let jd = &self.model.joints[i];
                let over = if self.q[i] > jd.upper {
                    self.q[i] - jd.upper
                } else if self.q[i] < jd.lower {
                    self.q[i] - jd.lower
                } else {
                    continue;
                };
                let d = (STOP_STIFFNESS * m[i][i]).sqrt();
                a[i][i] += dt * dt * STOP_STIFFNESS + dt * d;
                rhs[i] -= dt * STOP_STIFFNESS * over;
                let spring = (STOP_STIFFNESS * over).abs();
                if spring > self.metrics.max_stop_torque {
                    self.metrics.max_stop_torque = spring;
                    self.metrics.max_stop_at = (i as u8 + 1, self.t);
                }
            }
        }

        // Contacts.
        let mut max_table: f64 = 0.0;
        let mut max_self: f64 = 0.0;
        if c.cfg.contacts {
            c.collide(&frames);
            let lever = |i: usize, x: V3| cross(frames.axis[i], sub(x, frames.origin[i + 1]));

            // Table, body by body (the hits are grouped by body).
            let hits = std::mem::take(&mut c.table_hits);
            let mut at = 0;
            while at < hits.len() {
                let body = hits[at].body;
                let end = at + hits[at..].iter().take_while(|h| h.body == body).count();
                let total_pen: f64 = hits[at..end].iter().map(|h| h.pen).sum();
                let mut body_force = 0.0;
                for h in &hits[at..end] {
                    let weight = h.pen / total_pen;
                    let x = [h.p[0], h.p[1], h.p[2] - h.r];
                    let (mut jn, mut jx, mut jy) = ([0.0; JOINTS], [0.0; JOINTS], [0.0; JOINTS]);
                    let (mut vn, mut vx, mut vy) = (0.0, 0.0, 0.0);
                    for i in 0..body {
                        let l = lever(i, x);
                        jx[i] = l[0];
                        jy[i] = l[1];
                        jn[i] = l[2];
                        vx += l[0] * self.qd[i];
                        vy += l[1] * self.qd[i];
                        vn += l[2] * self.qd[i];
                    }
                    let k = CONTACT_STIFFNESS * weight;
                    let d = CONTACT_DAMPING * weight;
                    let force = k * h.pen - d * vn;
                    if force <= 0.0 {
                        continue;
                    }
                    body_force += force;
                    push_apart(
                        &mut a, &mut rhs, &jn, body, k, d, h.pen, weight, c.settling, dt,
                    );
                    if !c.cfg.friction || !c.cfg.table_friction {
                        continue;
                    }
                    c.anchors_used[body] = true;
                    let anchor = c.anchors[body][h.hull_index].get_or_insert([x[0], x[1]]);
                    let s = [x[0] - anchor[0], x[1] - anchor[1]];
                    let kt = STICK_STIFFNESS * weight;
                    let stretch = (s[0] * s[0] + s[1] * s[1]).sqrt();
                    let limit = c.table_mu * force;
                    if kt * stretch <= limit {
                        let dt_c = STICK_DAMPING * weight;
                        add_row(&mut a, &mut rhs, &jx, body, kt, dt_c, s[0], dt);
                        add_row(&mut a, &mut rhs, &jy, body, kt, dt_c, s[1], dt);
                    } else {
                        // Sliding: the anchor is dragged along, the force stays at the limit.
                        let keep = limit / (kt * stretch);
                        *anchor = [x[0] - s[0] * keep, x[1] - s[1] * keep];
                        let (fx, fy) = (-limit * s[0] / stretch, -limit * s[1] / stretch);
                        // A little implicit drag keeps a sliding light part from chattering.
                        let drag = limit / (vx * vx + vy * vy).sqrt().max(0.05);
                        add_row(&mut a, &mut rhs, &jx, body, 0.0, drag * 0.1, 0.0, dt);
                        add_row(&mut a, &mut rhs, &jy, body, 0.0, drag * 0.1, 0.0, dt);
                        for i in 0..body {
                            rhs[i] += dt * (fx * jx[i] + fy * jy[i]);
                        }
                    }
                }
                max_table = max_table.max(body_force);
                at = end;
            }
            c.table_hits = hits;

            // Self contact, pair by pair (the hits are grouped by pair). No friction.
            let hits = std::mem::take(&mut c.self_hits);
            let mut at = 0;
            while at < hits.len() {
                let (ba, bb) = (hits[at].a, hits[at].b);
                let end = at
                    + hits[at..]
                        .iter()
                        .take_while(|h| h.a == ba && h.b == bb)
                        .count();
                let total_pen: f64 = hits[at..end].iter().map(|h| h.pen).sum();
                let mut pair_force = 0.0;
                for h in &hits[at..end] {
                    let weight = h.pen / total_pen;
                    let mut jn = [0.0; JOINTS];
                    let mut vn = 0.0;
                    // Joints in front of both bodies move them together.
                    for i in bb..ba {
                        jn[i] = dot(h.n, lever(i, h.x));
                        vn += jn[i] * self.qd[i];
                    }
                    let k = CONTACT_STIFFNESS * weight;
                    let d = CONTACT_DAMPING * weight;
                    let force = k * h.pen - d * vn;
                    if force <= 0.0 {
                        continue;
                    }
                    pair_force += force;
                    push_apart(
                        &mut a, &mut rhs, &jn, ba, k, d, h.pen, weight, c.settling, dt,
                    );
                }
                max_self = max_self.max(pair_force);
                if pair_force > c.worst_self.2 && !c.settling {
                    c.worst_self = (ba, bb, pair_force, self.t);
                    c.worst_self_when = (
                        format!(
                            "{} duty% {:?}",
                            self.phase,
                            self.servos
                                .iter()
                                .map(|s| (s.duty * 100.0).round())
                                .collect::<Vec<_>>()
                        ),
                        self.q.map(|v| v.to_degrees().round()),
                    );
                }
                at = end;
            }
            c.self_hits = hits;
        }
        if !c.settling {
            if max_table > self.metrics.max_table_force {
                self.metrics.max_table_force = max_table;
                self.metrics.max_table_at = self.t;
            }
            self.metrics.max_self_force = self.metrics.max_self_force.max(max_self);
        }
        self.last_contact = max_table.max(max_self);

        // Solve for the new velocities.
        cholesky(&mut a);
        let mut v_new = rhs;
        cholesky_solve(&a, &mut v_new);

        // Coulomb friction: gearbox on the motor side, a little on the link side.
        if c.cfg.friction {
            let mut inv = [[0.0; N]; N];
            for k in 0..N {
                let mut col = [0.0; N];
                col[k] = 1.0;
                cholesky_solve(&a, &mut col);
                for r in 0..N {
                    inv[r][k] = col[r];
                }
            }
            let mut bound = [0.0; N];
            for i in 0..JOINTS {
                bound[i] = c.link_friction[i] * dt;
                bound[JOINTS + i] = self.friction[i] * dt;
            }
            let mut impulse = [0.0; N];
            for _ in 0..12 {
                let mut change: f64 = 0.0;
                for k in 0..N {
                    let wanted = (impulse[k] - v_new[k] / inv[k][k]).clamp(-bound[k], bound[k]);
                    let delta = wanted - impulse[k];
                    if delta != 0.0 {
                        impulse[k] = wanted;
                        for r in 0..N {
                            v_new[r] += inv[r][k] * delta;
                        }
                        change = change.max(delta.abs() / bound[k]);
                    }
                }
                if change < 1e-6 {
                    break;
                }
            }
        }

        self.qd.copy_from_slice(&v_new[..JOINTS]);
        self.thetad.copy_from_slice(&v_new[JOINTS..2 * JOINTS]);
        for i in 0..JOINTS {
            self.q[i] += dt * self.qd[i];
            self.theta[i] += dt * self.thetad[i];
        }

        // Fall detection, same rule as the simple model.
        for &i in &PITCH_JOINTS {
            let s = &self.servos[i];
            let enc_speed = self.model.joints[i].enc_dir * self.qd[i];
            let powerless = !s.torque_on() || (s.saturated() && s.duty * enc_speed < 0.0);
            let with_gravity = self.qd[i] * dynamics.gravity[i] > 0.0;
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
        self.check = Some(c);
    }

    /// True when nothing moves (used to wait for the start pose to settle).
    pub fn at_rest(&self) -> bool {
        self.qd.iter().all(|v| v.abs() < 0.005)
            && (!self.detailed || self.thetad.iter().all(|v| v.abs() < 0.005))
    }

    /// Lets the unpowered arm settle from its start pose (soft contacts first, so that an
    /// overlap of the start pose is pushed apart gently).
    pub fn settle_check(&mut self) {
        if let Some(c) = &mut self.check {
            c.settling = true;
        }
        self.advance(1.5);
        if let Some(c) = &mut self.check {
            c.settling = false;
        }
    }
}
