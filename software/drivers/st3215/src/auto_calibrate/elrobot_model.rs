//! Kinematic model of the ElRobot arm.
//!
//! Numbers come from `hardware/elrobot/simulation/elrobot_follower.urdf` and
//! `elrobot_leader.urdf` (joint origins, axes, limits, masses, centres of
//! mass). All URDF frames are parallel to the base frame in the zero pose, so
//! every point is stored in base coordinates of the zero pose and moved by the
//! joint rotations in front of it.
//!
//! Collision shapes are hand-made capsules fitted to the mesh bounding boxes.
//! They are approximations (round, a bit thinner than the real parts) and are
//! used for two things: the any-pose calibration checks its planned moves
//! against the table and the arm itself, and the test simulator uses the same
//! shapes as its "truth".
//!
//! Base frame: z up, table surface at z = 0, the arm in the zero pose stands
//! up along +z and its forearm points along +y.

pub const JOINTS: usize = 8;
pub const TICKS_PER_REV: f64 = 4096.0;
pub const TICKS_PER_RAD: f64 = TICKS_PER_REV / std::f64::consts::TAU;

pub type V3 = [f64; 3];
pub type M3 = [[f64; 3]; 3];

pub fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn scale(a: V3, s: f64) -> V3 {
    [a[0] * s, a[1] * s, a[2] * s]
}
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn norm(a: V3) -> f64 {
    dot(a, a).sqrt()
}
fn normalized(a: V3) -> V3 {
    scale(a, 1.0 / norm(a))
}
fn mat_vec(m: &M3, v: V3) -> V3 {
    [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
}
fn mat_mul(a: &M3, b: &M3) -> M3 {
    let mut r = [[0.0; 3]; 3];
    for (i, row) in r.iter_mut().enumerate() {
        for (j, cell) in row.iter_mut().enumerate() {
            *cell = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
        }
    }
    r
}
const IDENTITY: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

/// Rotation matrix for `angle` around unit `axis` (Rodrigues).
fn rot_axis(axis: V3, angle: f64) -> M3 {
    let (s, c) = angle.sin_cos();
    let t = 1.0 - c;
    let [x, y, z] = axis;
    [
        [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
        [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
        [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
    ]
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ArmVariant {
    /// 12 V arm with the gripper.
    Follower,
    /// 5-7 V arm with the handle and trigger instead of the gripper.
    Leader,
}

#[derive(Clone, Copy, Debug)]
pub struct JointDef {
    /// Joint origin in base coordinates, zero pose (m).
    pub pos: V3,
    /// Joint axis in base coordinates, zero pose (unit vector).
    pub axis: V3,
    /// Hard stops (rad).
    pub lower: f64,
    pub upper: f64,
    /// +1: encoder steps grow with the URDF angle, -1: opposite.
    /// Motors 1-7 are +1 and the gripper is -1 (same table as
    /// `elrobot_ik/calibration/mapper.py`, checked there on a real follower).
    pub enc_dir: f64,
}

impl JointDef {
    pub fn span(&self) -> f64 {
        self.upper - self.lower
    }
    pub fn span_ticks(&self) -> f64 {
        self.span() * TICKS_PER_RAD
    }
}

#[derive(Clone, Copy, Debug)]
pub struct BodyDef {
    pub mass: f64,
    /// Centre of mass in base coordinates, zero pose (m).
    pub com: V3,
}

#[derive(Clone, Copy, Debug)]
pub struct Capsule {
    /// 0 = base, n = the part moved by joints 1..=n.
    pub body: usize,
    pub a: V3,
    pub b: V3,
    pub r: f64,
}

/// Something close to (or inside) something else.
/// (The contact details are read by the test simulator only.)
#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct Proximity {
    pub body_a: usize,
    /// `None` = the table.
    pub body_b: Option<usize>,
    /// Surface gap in metres; negative = penetration.
    pub gap: f64,
    /// Contact point on body a (on the capsule axis, good enough for levers).
    pub point_a: V3,
    pub point_b: V3,
    /// Unit vector from b towards a.
    pub normal: V3,
}

#[derive(Clone, Debug)]
pub struct Frames {
    /// Rotation of body n (0 = base).
    pub rot: [M3; JOINTS + 1],
    /// World position of the joint that moves body n (index 0 unused).
    pub origin: [V3; JOINTS + 1],
    /// World axis of joint i (0-based).
    pub axis: [V3; JOINTS],
}

#[derive(Clone, Debug)]
pub struct ArmModel {
    #[allow(dead_code)] // kept for logs and tests
    pub variant: ArmVariant,
    pub joints: [JointDef; JOINTS],
    pub bodies: [BodyDef; JOINTS + 1],
    pub capsules: Vec<Capsule>,
}

fn combine(parts: &[(f64, V3)]) -> BodyDef {
    let mass: f64 = parts.iter().map(|p| p.0).sum();
    let mut com = [0.0; 3];
    for (m, c) in parts {
        com = add(com, scale(*c, *m));
    }
    BodyDef {
        mass,
        com: scale(com, 1.0 / mass),
    }
}

const SERVO_MASS: f64 = 0.031_906_66;

impl ArmModel {
    pub fn new(variant: ArmVariant) -> Self {
        let j = |pos: V3, axis: V3, lower: f64, upper: f64, enc_dir: f64| JointDef {
            pos,
            axis: normalized(axis),
            lower,
            upper,
            enc_dir,
        };
        let (j7_lower, j7_upper) = match variant {
            ArmVariant::Follower => (-3.2014, 2.7336),
            // The real leader's wrist roll turns 4039 steps (355 deg) between hard stops
            // (2026-12-25). Upper limit as before; the travel added lies past the lower stop
            // (see the comment in elrobot_leader.urdf).
            ArmVariant::Leader => (-4.1406, 2.05521),
        };
        let j8 = match variant {
            ArmVariant::Follower => j(
                [0.003701, 0.304808, 0.218483],
                [0.017144, 0.999812, -0.009029],
                0.0,
                2.2028,
                -1.0,
            ),
            // Trigger: lower limit = trigger against the grip = calibrated minimum.
            ArmVariant::Leader => j(
                [-0.010808, 0.283073, 0.204228],
                [0.0, 1.0, 0.0],
                -0.174533,
                1.74533,
                1.0,
            ),
        };
        let joints = [
            j(
                [0.0, 0.042489, 0.049005],
                [0.0, -0.008727, 0.999962],
                -1.5509,
                1.5509,
                1.0,
            ),
            j(
                [-0.019668, 0.042123, 0.090938],
                [-0.999962, -7.6e-5, 0.008726],
                -1.6122,
                1.6122,
                1.0,
            ),
            j(
                [-0.01979, 0.041327, 0.182173],
                [-0.999848, -0.000152, 0.017452],
                -1.7610,
                1.7610,
                1.0,
            ),
            j(
                [-0.018817, 0.078489, 0.219238],
                [-0.99981, 0.008574, 0.017527],
                -1.7533,
                1.7533,
                1.0,
            ),
            j(
                [0.001897, 0.161352, 0.219254],
                [-0.008573, -0.999963, 0.000151],
                -2.62,
                3.252,
                1.0,
            ),
            j(
                [-0.018026, 0.204259, 0.219604],
                [-0.999697, 0.0173, 0.017525],
                -1.3775,
                1.7641,
                1.0,
            ),
            j(
                [0.002925, 0.259566, 0.218892],
                [-0.017144, -0.999812, 0.009029],
                j7_lower,
                j7_upper,
                1.0,
            ),
            j8,
        ];

        // (mass, centre of mass) of the URDF links that make up each body.
        let last_body = match variant {
            ArmVariant::Follower => combine(&[
                (0.046_895, [0.003486, 0.291486, 0.218297]), // Gripper_Base
                (SERVO_MASS, [0.003155, 0.285882, 0.206277]), // ST3215_8
                (0.012_492, [-0.024022, 0.322510, 0.221424]), // Gripper_Jaw_02
                (0.012_492, [0.032056, 0.321515, 0.217681]), // Gripper_Jaw_01
            ]),
            ArmVariant::Leader => combine(&[
                (0.087, [0.003395, 0.284745, 0.218342]), // Wrist_Roll_SO101 + handle + servo
            ]),
        };
        let trigger_or_gear = match variant {
            ArmVariant::Follower => BodyDef {
                mass: 0.002_479,
                com: [0.003765, 0.308564, 0.218449],
            },
            ArmVariant::Leader => BodyDef {
                mass: 0.012,
                com: [-0.010808, 0.283073, 0.204228],
            },
        };
        let bodies = [
            combine(&[
                (0.068_312, [0.0, 0.013084, 0.019551]),
                (SERVO_MASS, [0.0, 0.030275, 0.030076]),
            ]),
            combine(&[
                (0.036_025, [0.000193, 0.053024, 0.046102]),
                (SERVO_MASS, [-0.000799, 0.042237, 0.078394]),
            ]),
            combine(&[
                (0.043_134, [0.000519, 0.041762, 0.131427]),
                (SERVO_MASS, [-0.001031, 0.041442, 0.169466]),
            ]),
            combine(&[
                (0.037_055, [0.001593, 0.043924, 0.210746]),
                (SERVO_MASS, [0.000049, 0.065949, 0.218795]),
            ]),
            combine(&[
                (0.049_105, [0.001598, 0.124837, 0.219711]),
                (SERVO_MASS, [0.001957, 0.142531, 0.231634]),
            ]),
            combine(&[
                (0.015_030, [0.000446, 0.176238, 0.219493]),
                (SERVO_MASS, [0.000733, 0.191553, 0.219271]),
            ]),
            combine(&[
                (0.037_277, [0.002408, 0.236236, 0.219960]),
                (SERVO_MASS, [0.002825, 0.240856, 0.231438]),
            ]),
            last_body,
            trigger_or_gear,
        ];

        let c = |body: usize, a: V3, b: V3, r: f64| Capsule { body, a, b, r };
        let mut capsules = vec![
            c(0, [-0.030, 0.023, 0.030], [0.030, 0.023, 0.030], 0.030),
            c(1, [0.0, 0.042, 0.050], [0.0, 0.042, 0.085], 0.020),
            c(2, [0.0, 0.042, 0.105], [0.0, 0.042, 0.175], 0.016),
            c(3, [0.0, 0.045, 0.195], [0.0, 0.070, 0.219], 0.016),
            c(4, [0.0, 0.090, 0.229], [0.0, 0.155, 0.229], 0.014),
            c(5, [0.0, 0.170, 0.220], [0.0, 0.200, 0.220], 0.016),
            c(6, [0.0, 0.215, 0.225], [0.0, 0.250, 0.228], 0.018),
        ];
        match variant {
            ArmVariant::Follower => {
                capsules.push(c(7, [0.0, 0.272, 0.217], [0.0, 0.345, 0.218], 0.026));
            }
            ArmVariant::Leader => {
                capsules.push(c(7, [0.0, 0.270, 0.219], [0.0, 0.292, 0.219], 0.026));
                // Handle; its real direction around the roll axis is not in the URDF zero pose
                // in an obvious way, "down" is used here.
                capsules.push(c(7, [0.0, 0.285, 0.195], [0.0, 0.285, 0.135], 0.014));
            }
        }

        Self {
            variant,
            joints,
            bodies,
            capsules,
        }
    }

    /// Clamps an angle into the joint range, staying `margin` rad away from the stops.
    pub fn clamp_angle(&self, joint: usize, q: f64, margin: f64) -> f64 {
        let jd = &self.joints[joint];
        q.clamp(jd.lower + margin, jd.upper - margin)
    }

    pub fn fk(&self, q: &[f64; JOINTS]) -> Frames {
        let mut rot = [IDENTITY; JOINTS + 1];
        let mut origin = [[0.0; 3]; JOINTS + 1];
        let mut axis = [[0.0; 3]; JOINTS];
        // The follower gripper joint (8) only moves the jaw gear; it hangs off body 7 like
        // any other joint, so one plain chain is enough.
        for i in 0..JOINTS {
            let jd = &self.joints[i];
            let parent_rot = rot[i];
            // position of joint i: carried by body i
            let p = if i == 0 {
                jd.pos
            } else {
                add(
                    origin[i],
                    mat_vec(&parent_rot, sub(jd.pos, self.joints[i - 1].pos)),
                )
            };
            axis[i] = mat_vec(&parent_rot, jd.axis);
            rot[i + 1] = mat_mul(&parent_rot, &rot_axis(jd.axis, q[i]));
            origin[i + 1] = p;
        }
        Frames { rot, origin, axis }
    }

    /// World position of a point given in zero-pose base coordinates and attached to `body`.
    pub fn point(&self, frames: &Frames, body: usize, p0: V3) -> V3 {
        if body == 0 {
            return p0;
        }
        add(
            frames.origin[body],
            mat_vec(&frames.rot[body], sub(p0, self.joints[body - 1].pos)),
        )
    }

    /// Calls `f` for every table or self proximity whose gap is below `max_gap`.
    pub fn for_each_proximity(&self, frames: &Frames, max_gap: f64, mut f: impl FnMut(Proximity)) {
        let n = self.capsules.len();
        let mut ends = [([0.0; 3], [0.0; 3]); 12];
        for (i, cap) in self.capsules.iter().enumerate() {
            ends[i] = (
                self.point(frames, cap.body, cap.a),
                self.point(frames, cap.body, cap.b),
            );
        }
        for i in 0..n {
            let ca = &self.capsules[i];
            // Table: the base and the first link stand on it by design.
            if ca.body >= 2 {
                for p in [ends[i].0, ends[i].1] {
                    let gap = p[2] - ca.r;
                    if gap < max_gap {
                        f(Proximity {
                            body_a: ca.body,
                            body_b: None,
                            gap,
                            point_a: p,
                            point_b: [p[0], p[1], 0.0],
                            normal: [0.0, 0.0, 1.0],
                        });
                    }
                }
            }
            for k in 0..i {
                let cb = &self.capsules[k];
                // Neighbours touch at the joint by design; the mechanical limits keep them apart.
                if ca.body < cb.body + 2 {
                    continue;
                }
                let (pa, pb) = closest_points(ends[i].0, ends[i].1, ends[k].0, ends[k].1);
                let d = sub(pa, pb);
                let dist = norm(d);
                let gap = dist - ca.r - cb.r;
                if gap < max_gap {
                    let normal = if dist > 1e-9 {
                        scale(d, 1.0 / dist)
                    } else {
                        [0.0, 0.0, 1.0]
                    };
                    f(Proximity {
                        body_a: ca.body,
                        body_b: Some(cb.body),
                        gap,
                        point_a: pa,
                        point_b: pb,
                        normal,
                    });
                }
            }
        }
    }

    /// Smallest gap (m) between the arm and the table or itself; negative = penetration.
    pub fn clearance(&self, q: &[f64; JOINTS]) -> f64 {
        let frames = self.fk(q);
        let mut min_gap = 1.0;
        self.for_each_proximity(&frames, 1.0, |p| {
            if p.gap < min_gap {
                min_gap = p.gap;
            }
        });
        min_gap
    }

    /// Torque of gravity around every joint (N*m, positive = pushes towards larger angles).
    pub fn gravity_torques(&self, q: &[f64; JOINTS]) -> [f64; JOINTS] {
        let frames = self.fk(q);
        let mut tau = [0.0; JOINTS];
        for b in 1..=JOINTS {
            let body = &self.bodies[b];
            let com = self.point(&frames, b, body.com);
            let weight = [0.0, 0.0, -body.mass * 9.81];
            for (i, t) in tau.iter_mut().enumerate().take(b) {
                *t += dot(
                    frames.axis[i],
                    cross(sub(com, frames.origin[i + 1]), weight),
                );
            }
        }
        tau
    }

    /// Encoder steps between the two hard stops.
    pub fn span_ticks(&self, joint: usize) -> f64 {
        self.joints[joint].span_ticks()
    }
}

/// Index of the three pitch motors 2, 3, 4 that carry the arm.
pub const PITCH: [usize; 3] = [1, 2, 3];
/// Upright pose with zero gravity load on motors 2, 3, 4 (column up, forearm up).
pub const HUB_POSE: [f64; 3] = [0.0, -0.785, -0.785];

/// For one "master" pitch motor: the angles of the other two that keep the gravity load on
/// motors 2, 3, 4 as small as possible (and the arm clear of the table and itself) for every
/// master angle. Used to carry the arm through a sweep of the master with little torque.
#[derive(Clone, Debug)]
pub struct BalanceTable {
    /// Master joint index (1, 2 or 3).
    pub master: usize,
    /// The two other pitch joints, in ascending order.
    pub others: [usize; 2],
    lower: f64,
    step: f64,
    rows: Vec<[f64; 2]>,
    /// Largest modelled gravity torque (N*m) on motors 2-4 per row.
    #[allow(dead_code)] // checked by the tests
    pub load: Vec<f64>,
}

impl BalanceTable {
    /// Angles of `others` for a master angle (linear interpolation).
    pub fn at(&self, master_angle: f64) -> [f64; 2] {
        let x = ((master_angle - self.lower) / self.step).clamp(0.0, (self.rows.len() - 1) as f64);
        let i = (x.floor() as usize).min(self.rows.len() - 2);
        let f = x - i as f64;
        [
            self.rows[i][0] + (self.rows[i + 1][0] - self.rows[i][0]) * f,
            self.rows[i][1] + (self.rows[i + 1][1] - self.rows[i][1]) * f,
        ]
    }

    /// Full (motor 2, 3, 4) pose for a master angle.
    pub fn pose(&self, master_angle: f64) -> [f64; 3] {
        let o = self.at(master_angle);
        let mut p = [0.0; 3];
        p[self.master - 1] = master_angle;
        p[self.others[0] - 1] = o[0];
        p[self.others[1] - 1] = o[1];
        p
    }
}

impl ArmModel {
    /// Largest gravity torque on motors 2, 3, 4 for a pitch pose (wrist straight), N*m.
    pub fn pitch_load(&self, pitch: [f64; 3]) -> f64 {
        let mut q = [0.0; JOINTS];
        q[1..4].copy_from_slice(&pitch);
        let t = self.gravity_torques(&q);
        t[1].abs().max(t[2].abs()).max(t[3].abs())
    }

    fn pitch_clearance(&self, pitch: [f64; 3]) -> f64 {
        let mut q = [0.0; JOINTS];
        q[1..4].copy_from_slice(&pitch);
        self.clearance(&q)
    }

    /// Builds the balance table of one master joint, walking outwards from the hub pose so
    /// that neighbouring rows stay close to each other.
    pub fn balance_table(&self, master: usize) -> BalanceTable {
        const ROWS: usize = 49;
        const MIN_CLEARANCE: f64 = 0.008;
        let margin = 2.0f64.to_radians();
        let jd = &self.joints[master];
        let lower = jd.lower + margin;
        let step = (jd.span() - 2.0 * margin) / (ROWS - 1) as f64;
        let others: Vec<usize> = PITCH.into_iter().filter(|&j| j != master).collect();
        let others = [others[0], others[1]];
        let hub = [HUB_POSE[others[0] - 1], HUB_POSE[others[1] - 1]];
        let start = (((HUB_POSE[master - 1] - lower) / step).round() as usize).min(ROWS - 1);
        let mut rows = vec![hub; ROWS];
        let mut load = vec![0.0; ROWS];
        let grid = 3.0f64.to_radians();
        let solve = |m: f64, prev: [f64; 2]| -> ([f64; 2], f64) {
            let mut best = (prev, f64::INFINITY, f64::INFINITY);
            for da in -7..=7 {
                for db in -7..=7 {
                    let a = self.clamp_angle(
                        others[0],
                        prev[0] + da as f64 * grid,
                        3.0f64.to_radians(),
                    );
                    let b = self.clamp_angle(
                        others[1],
                        prev[1] + db as f64 * grid,
                        3.0f64.to_radians(),
                    );
                    let mut pitch = [0.0; 3];
                    pitch[master - 1] = m;
                    pitch[others[0] - 1] = a;
                    pitch[others[1] - 1] = b;
                    if self.pitch_clearance(pitch) < MIN_CLEARANCE {
                        continue;
                    }
                    let l = self.pitch_load(pitch);
                    // Small price for moving away from the previous row keeps the path smooth.
                    let cost = l + 0.02 * ((a - prev[0]).abs() + (b - prev[1]).abs());
                    if cost < best.1 {
                        best = ([a, b], cost, l);
                    }
                }
            }
            (best.0, best.2)
        };
        let mut prev = hub;
        for i in start..ROWS {
            let (r, l) = solve(lower + step * i as f64, prev);
            rows[i] = r;
            load[i] = l;
            prev = r;
        }
        prev = rows[start];
        for i in (0..start).rev() {
            let (r, l) = solve(lower + step * i as f64, prev);
            rows[i] = r;
            load[i] = l;
            prev = r;
        }
        BalanceTable {
            master,
            others,
            lower,
            step,
            rows,
            load,
        }
    }
}

/// Closest points between segments p1-q1 and p2-q2.
fn closest_points(p1: V3, q1: V3, p2: V3, q2: V3) -> (V3, V3) {
    let d1 = sub(q1, p1);
    let d2 = sub(q2, p2);
    let r = sub(p1, p2);
    let a = dot(d1, d1);
    let e = dot(d2, d2);
    let f = dot(d2, r);
    let (s, t);
    if a <= 1e-12 && e <= 1e-12 {
        return (p1, p2);
    }
    if a <= 1e-12 {
        s = 0.0;
        t = (f / e).clamp(0.0, 1.0);
    } else {
        let c = dot(d1, r);
        if e <= 1e-12 {
            t = 0.0;
            s = (-c / a).clamp(0.0, 1.0);
        } else {
            let b = dot(d1, d2);
            let denom = a * e - b * b;
            let mut s0 = if denom > 1e-12 {
                ((b * f - c * e) / denom).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let mut t0 = (b * s0 + f) / e;
            if t0 < 0.0 {
                t0 = 0.0;
                s0 = (-c / a).clamp(0.0, 1.0);
            } else if t0 > 1.0 {
                t0 = 1.0;
                s0 = ((b - c) / a).clamp(0.0, 1.0);
            }
            s = s0;
            t = t0;
        }
    }
    (add(p1, scale(d1, s)), add(p2, scale(d2, t)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_pose_matches_urdf_and_is_clear() {
        for variant in [ArmVariant::Follower, ArmVariant::Leader] {
            let m = ArmModel::new(variant);
            let q = [0.0; JOINTS];
            let f = m.fk(&q);
            for i in 0..JOINTS {
                let d = norm(sub(f.origin[i + 1], m.joints[i].pos));
                assert!(d < 1e-12, "joint {} moved in zero pose", i + 1);
            }
            assert!(
                m.clearance(&q) > 0.005,
                "{:?} zero pose clearance {}",
                variant,
                m.clearance(&q)
            );
        }
    }

    #[test]
    fn positive_pitch_tilts_forward_and_down() {
        let m = ArmModel::new(ArmVariant::Follower);
        // Motor 2 +90 deg lays the column forward (+y); motor 3 ends at the height of motor 2.
        let mut q = [0.0; JOINTS];
        q[1] = std::f64::consts::FRAC_PI_2;
        let f = m.fk(&q);
        assert!(f.origin[3][1] > m.joints[1].pos[1] + 0.08);
        assert!((f.origin[3][2] - m.joints[1].pos[2]).abs() < 0.005);
    }

    #[test]
    fn each_joint_reaches_both_stops_in_the_candle_pose() {
        // Column up, forearm up: every wrist joint and the base must be free over the whole range.
        for variant in [ArmVariant::Follower, ArmVariant::Leader] {
            let m = ArmModel::new(variant);
            let candle = [0.0, 0.0, -0.785, -0.785, 0.0, 0.0, 0.0, 0.0];
            for joint in [0usize, 4, 5, 6, 7] {
                for k in 0..=40 {
                    let mut q = candle;
                    let jd = &m.joints[joint];
                    q[joint] = jd.lower + jd.span() * k as f64 / 40.0;
                    assert!(
                        m.clearance(&q) > 0.0,
                        "{:?} joint {} blocked at {:.2} rad",
                        variant,
                        joint + 1,
                        q[joint]
                    );
                }
            }
        }
    }

    #[test]
    fn balance_tables_keep_the_load_small() {
        for variant in [ArmVariant::Follower, ArmVariant::Leader] {
            let m = ArmModel::new(variant);
            for master in PITCH {
                let t = m.balance_table(master);
                let worst = t.load.iter().cloned().fold(0.0, f64::max);
                assert!(
                    worst.is_finite(),
                    "{:?} master {}: no clear pose for a row",
                    variant,
                    master + 1
                );
                // Motor 2 lying flat forward is the heaviest case (about 0.4 N*m).
                assert!(
                    worst < 0.5,
                    "{:?} master {}: load {:.2}",
                    variant,
                    master + 1,
                    worst
                );
                if std::env::var("SIM_VERBOSE").is_ok() {
                    println!(
                        "{:?} master {} worst {:.2} ends {:.2} / {:.2}",
                        variant,
                        master + 1,
                        worst,
                        t.load[0],
                        t.load[t.load.len() - 1]
                    );
                }
            }
        }
    }

    #[test]
    fn shoulder_sweeps_stay_clear_with_a_wrong_angle_estimate() {
        // The first sweeps of motor 2 run on an estimate of its angle (any-pose calibration,
        // `stops_of_motor2`): the other two pitch motors take the balance pose for the
        // believed angle, not for the true one. A real follower's estimate was off by up to
        // 23 deg. Whatever the error up to 50 deg either way, the arm must stay clear of the
        // table and of itself all the way to both stops.
        for variant in [ArmVariant::Follower, ArmVariant::Leader] {
            let m = ArmModel::new(variant);
            let table = m.balance_table(1);
            let jd = m.joints[1];
            for error_deg in (-50..=50).step_by(5) {
                let error = (error_deg as f64).to_radians();
                let mut truth = jd.lower;
                while truth <= jd.upper {
                    let others = table.at(truth + error);
                    let mut q = [0.0; JOINTS];
                    q[1] = truth;
                    q[2] = others[0];
                    q[3] = others[1];
                    let clearance = m.clearance(&q);
                    assert!(
                        clearance > 0.012,
                        "{:?}: estimate off by {} deg, motor 2 at {:.0} deg: clearance {:.3} m",
                        variant,
                        error_deg,
                        truth.to_degrees(),
                        clearance
                    );
                    truth += 0.5f64.to_radians();
                }
            }
        }
    }

    #[test]
    fn spans_of_both_variants() {
        let (follower, leader) = (
            ArmModel::new(ArmVariant::Follower),
            ArmModel::new(ArmVariant::Leader),
        );
        assert!((follower.span_ticks(1) - 2102.0).abs() < 2.0);
        assert!((follower.span_ticks(1) - leader.span_ticks(1)).abs() < 1.0);
        // The wrist roll and motor 8 (gripper / trigger) differ.
        assert!((follower.span_ticks(6) - 3869.0).abs() < 2.0);
        assert!((leader.span_ticks(6) - 4039.0).abs() < 2.0);
        assert!((follower.span_ticks(7) - 1436.0).abs() < 2.0);
        assert!((leader.span_ticks(7) - 1252.0).abs() < 2.0);
    }
}
