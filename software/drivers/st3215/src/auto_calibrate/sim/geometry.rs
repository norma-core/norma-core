//! Geometry of the check model, read once per test process from the URDF files and the STL
//! meshes in `hardware/elrobot/simulation`:
//! - the inertia tensor of every body (URDF `<inertia>` of the links that make up the body),
//! - a set of collision spheres per body, fitted inside the meshes (every sphere touches the
//!   mesh surface from the inside), with a "hull" subset for the table plane and clusters
//!   for the self-collision broad phase.
//!
//! Only `std` is used: a small URDF tag reader and a binary STL reader live here.

use crate::auto_calibrate::elrobot_model::*;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::OnceLock;

const SIM_DIR: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../../hardware/elrobot/simulation"
);

/// Largest sphere radius, and the smallest one that is kept (m).
const SPHERE_R: f64 = 0.0045;
const SPHERE_R_MIN: f64 = 0.0011;
/// Spacing of the surface sample points (m).
const SAMPLE_H: f64 = 0.0008;
/// One sphere candidate per surface cell of this size (m).
const CANDIDATE_CELL: f64 = 0.004;
/// Size of a self-collision cluster cell (m).
const CLUSTER_CELL: f64 = 0.02;

pub const BODIES: usize = JOINTS + 1;

pub fn mat_vec(m: &M3, v: V3) -> V3 {
    [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
}
pub fn mat_mul(a: &M3, b: &M3) -> M3 {
    let mut r = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
        }
    }
    r
}
pub fn transpose(a: &M3) -> M3 {
    [
        [a[0][0], a[1][0], a[2][0]],
        [a[0][1], a[1][1], a[2][1]],
        [a[0][2], a[1][2], a[2][2]],
    ]
}
const IDENTITY: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

/// Inertia of a point mass `m` at offset `d` from the reference point.
pub fn point_inertia(m: f64, d: V3) -> M3 {
    let dd = dot(d, d);
    let mut r = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            r[i][j] = m * (if i == j { dd } else { 0.0 } - d[i] * d[j]);
        }
    }
    r
}
pub fn mat_add(a: &M3, b: &M3) -> M3 {
    let mut r = *a;
    for i in 0..3 {
        for j in 0..3 {
            r[i][j] += b[i][j];
        }
    }
    r
}

fn rpy(r: f64, p: f64, y: f64) -> M3 {
    let (sr, cr) = r.sin_cos();
    let (sp, cp) = p.sin_cos();
    let (sy, cy) = y.sin_cos();
    [
        [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr],
        [sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr],
        [-sp, cp * sr, cp * cr],
    ]
}

#[derive(Clone, Copy)]
struct Tf {
    r: M3,
    t: V3,
}

impl Tf {
    const ID: Tf = Tf {
        r: IDENTITY,
        t: [0.0; 3],
    };
    fn mul(&self, o: &Tf) -> Tf {
        Tf {
            r: mat_mul(&self.r, &o.r),
            t: add(self.t, mat_vec(&self.r, o.t)),
        }
    }
    fn apply(&self, p: V3) -> V3 {
        add(self.t, mat_vec(&self.r, p))
    }
}

struct UrdfLink {
    name: String,
    inertial: Option<(Tf, f64, M3)>,
    meshes: Vec<(Tf, String, f64)>,
}

struct UrdfJoint {
    moves_body: bool,
    origin: Tf,
    parent: String,
    child: String,
}

fn attr<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut from = 0;
    loop {
        let at = from + tag[from..].find(name)?;
        let after = at + name.len();
        let boundary = at == 0 || tag.as_bytes()[at - 1].is_ascii_whitespace();
        if boundary && tag[after..].starts_with("=\"") {
            let v = &tag[after + 2..];
            return Some(&v[..v.find('"')?]);
        }
        from = after;
    }
}

fn nums(s: &str) -> Vec<f64> {
    s.split_whitespace()
        .filter_map(|v| v.parse().ok())
        .collect()
}

fn parse_urdf(text: &str) -> (Vec<UrdfLink>, Vec<UrdfJoint>) {
    #[derive(PartialEq)]
    enum Section {
        None,
        Inertial,
        Visual,
        Other,
    }
    let mut links = Vec::new();
    let mut joints = Vec::new();
    let mut link: Option<UrdfLink> = None;
    let mut joint: Option<(UrdfJoint, String, bool)> = None;
    let mut section = Section::None;
    let mut origin = Tf::ID;
    let mut mesh: Option<(String, f64)> = None;
    let mut inertial: (f64, M3) = (0.0, [[0.0; 3]; 3]);
    let mut pos = 0;
    while let Some(s) = text[pos..].find('<') {
        let start = pos + s;
        if text[start..].starts_with("<!--") {
            pos = start
                + text[start..]
                    .find("-->")
                    .map(|e| e + 3)
                    .unwrap_or(text.len() - start);
            continue;
        }
        let Some(e) = text[start..].find('>') else {
            break;
        };
        let tag = text[start + 1..start + e].trim();
        pos = start + e + 1;
        let name = tag
            .split(|c: char| c.is_whitespace() || c == '/')
            .find(|t| !t.is_empty())
            .unwrap_or("");
        let closing = tag.starts_with('/');
        match (name, closing) {
            ("link", false) => {
                link = Some(UrdfLink {
                    name: attr(tag, "name").unwrap_or("").to_string(),
                    inertial: None,
                    meshes: Vec::new(),
                });
                section = Section::None;
            }
            ("link", true) => links.extend(link.take()),
            ("joint", false) => {
                joint = Some((
                    UrdfJoint {
                        moves_body: false,
                        origin: Tf::ID,
                        parent: String::new(),
                        child: String::new(),
                    },
                    attr(tag, "type").unwrap_or("").to_string(),
                    false,
                ));
            }
            ("joint", true) => {
                if let Some((mut j, kind, mimic)) = joint.take() {
                    j.moves_body = kind == "revolute" && !mimic;
                    joints.push(j);
                }
            }
            ("mimic", false) => {
                if let Some(j) = &mut joint {
                    j.2 = true;
                }
            }
            ("parent", false) | ("child", false) => {
                if let Some(j) = &mut joint {
                    let l = attr(tag, "link").unwrap_or("").to_string();
                    if name == "parent" {
                        j.0.parent = l;
                    } else {
                        j.0.child = l;
                    }
                }
            }
            ("inertial", false) => {
                section = Section::Inertial;
                origin = Tf::ID;
                inertial = (0.0, [[0.0; 3]; 3]);
            }
            ("inertial", true) => {
                if let Some(l) = &mut link {
                    l.inertial = Some((origin, inertial.0, inertial.1));
                }
                section = Section::None;
            }
            ("visual", false) => {
                section = Section::Visual;
                origin = Tf::ID;
                mesh = None;
            }
            ("visual", true) => {
                if let (Some(l), Some((file, scale))) = (&mut link, mesh.take()) {
                    l.meshes.push((origin, file, scale));
                }
                section = Section::None;
            }
            ("collision", false) => section = Section::Other,
            ("collision", true) => section = Section::None,
            ("origin", false) => {
                let xyz = nums(attr(tag, "xyz").unwrap_or("0 0 0"));
                let a = nums(attr(tag, "rpy").unwrap_or("0 0 0"));
                let tf = Tf {
                    r: rpy(a[0], a[1], a[2]),
                    t: [xyz[0], xyz[1], xyz[2]],
                };
                if let Some(j) = &mut joint {
                    j.0.origin = tf;
                } else if section == Section::Inertial || section == Section::Visual {
                    origin = tf;
                }
            }
            ("mass", false) => {
                inertial.0 = attr(tag, "value")
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0.0)
            }
            ("inertia", false) => {
                let g = |n: &str| {
                    attr(tag, n)
                        .and_then(|v| v.parse::<f64>().ok())
                        .unwrap_or(0.0)
                };
                let (xx, yy, zz, xy, xz, yz) =
                    (g("ixx"), g("iyy"), g("izz"), g("ixy"), g("ixz"), g("iyz"));
                inertial.1 = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]];
            }
            ("mesh", false) if section == Section::Visual => {
                let scale = nums(attr(tag, "scale").unwrap_or("1 1 1"))[0];
                mesh = Some((attr(tag, "filename").unwrap_or("").to_string(), scale));
            }
            _ => {}
        }
    }
    (links, joints)
}

/// Triangles of a binary STL file.
fn read_stl(path: &str) -> Vec<[V3; 3]> {
    let data = std::fs::read(path).unwrap_or_else(|e| panic!("cannot read {}: {}", path, e));
    assert!(data.len() >= 84, "{} is not a binary STL", path);
    let count = u32::from_le_bytes([data[80], data[81], data[82], data[83]]) as usize;
    assert!(data.len() >= 84 + count * 50, "{} is cut short", path);
    let f =
        |at: usize| f32::from_le_bytes([data[at], data[at + 1], data[at + 2], data[at + 3]]) as f64;
    (0..count)
        .map(|i| {
            let base = 84 + i * 50 + 12;
            let v = |k: usize| [f(base + k * 12), f(base + k * 12 + 4), f(base + k * 12 + 8)];
            [v(0), v(1), v(2)]
        })
        .collect()
}

#[derive(Clone, Copy, Debug)]
pub struct Sphere {
    /// Centre relative to the joint that moves the body, zero-pose base axes (body 0: base
    /// coordinates).
    pub c: V3,
    pub r: f64,
}

#[derive(Clone, Debug)]
pub struct Cluster {
    pub c: V3,
    pub r: f64,
    /// Indices into `BodyGeom::spheres`.
    pub members: Vec<u32>,
}

#[derive(Clone, Debug, Default)]
pub struct BodyGeom {
    /// Inertia tensor about the body's centre of mass (the one of `ArmModel`), zero-pose axes.
    pub inertia: M3,
    /// Mass and centre of mass as the URDF gives them (for the consistency test).
    pub urdf_mass: f64,
    pub urdf_com: V3,
    pub spheres: Vec<Sphere>,
    /// Spheres that can touch a plane (they lie on the convex hull of the set).
    pub hull: Vec<u32>,
    pub clusters: Vec<Cluster>,
    /// Bounding sphere of all spheres.
    pub bound_c: V3,
    pub bound_r: f64,
    /// Lowest mesh point in the zero pose (m), for the table-height check.
    pub min_z: f64,
}

pub struct ArmGeom {
    pub bodies: Vec<BodyGeom>,
}

type Cell = (i32, i32, i32);
fn cell(p: V3, size: f64) -> Cell {
    (
        (p[0] / size).floor() as i32,
        (p[1] / size).floor() as i32,
        (p[2] / size).floor() as i32,
    )
}

/// Spheres inside one closed mesh, each touching the surface from the inside.
fn fit_spheres(tris: &[[V3; 3]]) -> Vec<Sphere> {
    // Outward normals follow the vertex order; a mesh with a negative volume is inside out.
    let volume: f64 = tris.iter().map(|t| dot(t[0], cross(t[1], t[2]))).sum();
    let flip = if volume < 0.0 { -1.0 } else { 1.0 };

    let mut cloud: Vec<(V3, V3)> = Vec::new();
    let mut seen: HashSet<Cell> = HashSet::new();
    for t in tris {
        let (e1, e2) = (sub(t[1], t[0]), sub(t[2], t[0]));
        let n = cross(e1, e2);
        let len = norm(n);
        if len < 1e-14 {
            continue;
        }
        let n = scale(n, flip / len);
        let longest = norm(e1).max(norm(e2)).max(norm(sub(t[2], t[1])));
        let k = ((longest / SAMPLE_H).ceil() as usize).clamp(1, 400);
        for i in 0..=k {
            for j in 0..=k - i {
                let p = add(
                    t[0],
                    add(
                        scale(e1, i as f64 / k as f64),
                        scale(e2, j as f64 / k as f64),
                    ),
                );
                if seen.insert(cell(p, SAMPLE_H * 0.75)) {
                    cloud.push((p, n));
                }
            }
        }
    }
    let mut grid: HashMap<Cell, Vec<u32>> = HashMap::new();
    for (i, (p, _)) in cloud.iter().enumerate() {
        grid.entry(cell(*p, SPHERE_R)).or_default().push(i as u32);
    }
    // Distance from `c` to the nearest surface sample (searched up to SPHERE_R).
    let nearest = |c: V3| -> f64 {
        let (cx, cy, cz) = cell(c, SPHERE_R);
        let mut best = f64::INFINITY;
        for dx in -1..=1 {
            for dy in -1..=1 {
                for dz in -1..=1 {
                    if let Some(list) = grid.get(&(cx + dx, cy + dy, cz + dz)) {
                        for &i in list {
                            let d = sub(cloud[i as usize].0, c);
                            best = best.min(dot(d, d));
                        }
                    }
                }
            }
        }
        best.sqrt()
    };

    let mut spheres: Vec<Sphere> = Vec::new();
    let mut by_cell: HashMap<Cell, Vec<u32>> = HashMap::new();
    let mut tried: HashSet<Cell> = HashSet::new();
    for (p, n) in &cloud {
        if !tried.insert(cell(*p, CANDIDATE_CELL)) {
            continue;
        }
        for depth in [SPHERE_R, SPHERE_R * 0.5, SPHERE_R * 0.25] {
            let c = sub(*p, scale(*n, depth));
            // Nothing of the surface is closer than the start point: the centre is inside.
            let d = nearest(c);
            if d < 0.9 * depth {
                continue;
            }
            let r = d.min(depth);
            if r < SPHERE_R_MIN {
                break;
            }
            let (cx, cy, cz) = cell(c, SPHERE_R);
            let mut covered = false;
            'search: for dx in -1..=1 {
                for dy in -1..=1 {
                    for dz in -1..=1 {
                        if let Some(list) = by_cell.get(&(cx + dx, cy + dy, cz + dz)) {
                            for &i in list {
                                let o = &spheres[i as usize];
                                let dist = norm(sub(o.c, c));
                                if dist + r <= o.r + 0.0004 || dist < 0.0015 {
                                    covered = true;
                                    break 'search;
                                }
                            }
                        }
                    }
                }
            }
            if !covered {
                by_cell
                    .entry((cx, cy, cz))
                    .or_default()
                    .push(spheres.len() as u32);
                spheres.push(Sphere { c, r });
            }
            break;
        }
    }
    spheres
}

fn finish_body(spheres: Vec<Sphere>) -> (Vec<u32>, Vec<Cluster>, V3, f64) {
    if spheres.is_empty() {
        return (Vec::new(), Vec::new(), [0.0; 3], 0.0);
    }
    // Hull subset: the spheres that reach furthest in one of many directions.
    let mut on_hull = vec![false; spheres.len()];
    const DIRS: usize = 800;
    let golden = std::f64::consts::PI * (3.0 - 5.0f64.sqrt());
    for k in 0..DIRS {
        let z = 1.0 - 2.0 * (k as f64 + 0.5) / DIRS as f64;
        let rad = (1.0 - z * z).sqrt();
        let a = golden * k as f64;
        let d = [rad * a.cos(), rad * a.sin(), z];
        let reach = |s: &Sphere| dot(s.c, d) + s.r;
        let far = spheres.iter().map(reach).fold(f64::NEG_INFINITY, f64::max);
        for (i, s) in spheres.iter().enumerate() {
            if reach(s) > far - 0.0003 {
                on_hull[i] = true;
            }
        }
    }
    let hull = (0..spheres.len() as u32)
        .filter(|&i| on_hull[i as usize])
        .collect();

    let mut cells: BTreeMap<Cell, Vec<u32>> = BTreeMap::new();
    for (i, s) in spheres.iter().enumerate() {
        cells
            .entry(cell(s.c, CLUSTER_CELL))
            .or_default()
            .push(i as u32);
    }
    let bound = |members: &[u32]| -> (V3, f64) {
        let mut c = [0.0; 3];
        for &i in members {
            c = add(c, spheres[i as usize].c);
        }
        let c = scale(c, 1.0 / members.len() as f64);
        let r = members
            .iter()
            .map(|&i| norm(sub(spheres[i as usize].c, c)) + spheres[i as usize].r)
            .fold(0.0, f64::max);
        (c, r)
    };
    let clusters = cells
        .into_values()
        .map(|members| {
            let (c, r) = bound(&members);
            Cluster { c, r, members }
        })
        .collect();
    let all: Vec<u32> = (0..spheres.len() as u32).collect();
    let (c, r) = bound(&all);
    (hull, clusters, c, r)
}

fn build(variant: ArmVariant) -> ArmGeom {
    let model = ArmModel::new(variant);
    let file = match variant {
        ArmVariant::Follower => "elrobot_follower.urdf",
        ArmVariant::Leader => "elrobot_leader.urdf",
    };
    let text = std::fs::read_to_string(format!("{}/{}", SIM_DIR, file)).expect("URDF file");
    let (links, joints) = parse_urdf(&text);

    // Zero-pose placement and body number of every link.
    let mut placed: HashMap<&str, (Tf, usize)> = HashMap::new();
    let root = links
        .iter()
        .find(|l| !joints.iter().any(|j| j.child == l.name))
        .expect("root link");
    placed.insert(&root.name, (Tf::ID, 0));
    loop {
        let mut progress = false;
        for j in &joints {
            if placed.contains_key(j.child.as_str()) {
                continue;
            }
            if let Some(&(tf, body)) = placed.get(j.parent.as_str()) {
                placed.insert(&j.child, (tf.mul(&j.origin), body + j.moves_body as usize));
                progress = true;
            }
        }
        if !progress {
            break;
        }
    }

    let mut bodies = vec![BodyGeom::default(); BODIES];
    let mut spheres: Vec<Vec<Sphere>> = vec![Vec::new(); BODIES];
    for b in bodies.iter_mut() {
        b.min_z = f64::INFINITY;
    }
    for l in &links {
        let Some(&(tf, body)) = placed.get(l.name.as_str()) else {
            continue;
        };
        assert!(body < BODIES, "link {} is behind too many joints", l.name);
        let anchor = if body == 0 {
            [0.0; 3]
        } else {
            model.joints[body - 1].pos
        };
        if let Some((origin, mass, inertia)) = &l.inertial {
            let frame = tf.mul(origin);
            let com = frame.t;
            let world_inertia = mat_mul(&mat_mul(&frame.r, inertia), &transpose(&frame.r));
            let g = &mut bodies[body];
            // Collected about the ArmModel centre of mass of the body.
            let d = sub(com, model.bodies[body].com);
            g.inertia = mat_add(
                &g.inertia,
                &mat_add(&world_inertia, &point_inertia(*mass, d)),
            );
            g.urdf_com = add(g.urdf_com, scale(com, *mass));
            g.urdf_mass += mass;
        }
        for (origin, file, scale_by) in &l.meshes {
            let frame = tf.mul(origin);
            let tris: Vec<[V3; 3]> = read_stl(&format!("{}/{}", SIM_DIR, file))
                .into_iter()
                .map(|t| t.map(|p| frame.apply(scale(p, *scale_by))))
                .collect();
            for t in &tris {
                for p in t {
                    bodies[body].min_z = bodies[body].min_z.min(p[2]);
                }
            }
            spheres[body].extend(fit_spheres(&tris).into_iter().map(|s| Sphere {
                c: sub(s.c, anchor),
                r: s.r,
            }));
        }
    }
    for (b, list) in spheres.into_iter().enumerate() {
        let g = &mut bodies[b];
        if g.urdf_mass > 0.0 {
            g.urdf_com = scale(g.urdf_com, 1.0 / g.urdf_mass);
            // Same mass as the kinematic model uses.
            let k = model.bodies[b].mass / g.urdf_mass;
            for row in g.inertia.iter_mut() {
                for v in row.iter_mut() {
                    *v *= k;
                }
            }
        }
        let (hull, clusters, c, r) = finish_body(list.clone());
        g.spheres = list;
        g.hull = hull;
        g.clusters = clusters;
        g.bound_c = c;
        g.bound_r = r;
    }
    ArmGeom { bodies }
}

/// The geometry of one arm variant; built on first use (about a second), then shared.
pub fn arm_geom(variant: ArmVariant) -> &'static ArmGeom {
    static FOLLOWER: OnceLock<ArmGeom> = OnceLock::new();
    static LEADER: OnceLock<ArmGeom> = OnceLock::new();
    match variant {
        ArmVariant::Follower => FOLLOWER.get_or_init(|| build(variant)),
        ArmVariant::Leader => LEADER.get_or_init(|| build(variant)),
    }
}
