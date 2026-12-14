use anyhow::{Context, Result, bail, ensure};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};

mod queue;
pub use queue::start;

#[allow(non_camel_case_types, dead_code)]
mod native {
    include!(concat!(env!("OUT_DIR"), "/station_ik.rs"));
}

const MAX_JOINTS: usize = native::NC_IK_MAX_DOF as usize;
const MAX_SEEDS: usize = native::NC_CLEAR_MAX_SEEDS as usize;
/// Extra seeds stay within this fraction of each joint's range around its middle.
const SEED_SPAN: f64 = 0.6;
const TABLE: &str = "table";
/// Measured start positions may pass a joint limit by this much.
const START_TOLERANCE: f64 = 0.1;
/// Longest accepted distance from the tip link to the target point.
const MAX_TOOL_OFFSET: f64 = 1.0;

struct Builtin {
    id: &'static str,
    base_link: &'static str,
    tip_link: &'static str,
    /// Where Station's web interface serves this same URDF, with its meshes beside it.
    web_path: &'static str,
    /// The point a target places, in the tip link's frame.
    tip_point: [f64; 3],
    /// What that point is and how the tip link's axes lie, for whoever chooses a target.
    comment: &'static str,
    urdf: &'static str,
    /// Output of hardware/build_collision_hulls.py.
    collision: Option<&'static str>,
}

/// Centre of the lamp's light disc in the head link's frame, from `meshes/disc.stl`.
const LIGHT_CENTRE: [f64; 3] = [0.005, 0., -0.0895];

const BUILTINS: [Builtin; 6] = [
    Builtin {
        id: "elrobot-follower",
        web_path: "/devices/elrobot/elrobot_follower.urdf",
        base_link: "base_link",
        tip_link: "Gripper_Base_v1_1",
        tip_point: [0.; 3],
        comment: "The target point is the origin of the gripper base, behind the jaws. The gripper points along that link's +y; the centre of the closed jaw tips is tool offset [0.0018, 0.104, 0.0003]. The table is the plane z = 0 of the base frame, and the arm faces +y.",
        urdf: include_str!("../../../../../hardware/elrobot/simulation/elrobot_follower.urdf"),
        collision: Some(include_str!(
            "../../../../../hardware/elrobot/simulation/elrobot_follower.collision.json"
        )),
    },
    Builtin {
        id: "elrobot-leader",
        web_path: "/devices/elrobot/elrobot_leader.urdf",
        base_link: "base_link",
        tip_link: "Wrist_Roll_SO101_1",
        tip_point: [0.; 3],
        comment: "The target point is the origin of the wrist roll link, which carries the leader's handle.",
        urdf: include_str!("../../../../../hardware/elrobot/simulation/elrobot_leader.urdf"),
        collision: Some(include_str!(
            "../../../../../hardware/elrobot/simulation/elrobot_leader.collision.json"
        )),
    },
    Builtin {
        id: "nc-lamp",
        web_path: "/devices/lamp/nc_lamp.urdf",
        base_link: "base_link",
        tip_link: "head",
        tip_point: LIGHT_CENTRE,
        comment: "The target point is the centre of the light, on the face of the lamp's head. The light shines along the head link's -z.",
        urdf: include_str!("../../../../../hardware/lamp/simulation/nc_lamp.urdf"),
        collision: Some(include_str!(
            "../../../../../hardware/lamp/simulation/nc_lamp.collision.json"
        )),
    },
    Builtin {
        id: "so101-follower",
        web_path: "/devices/so101/so101_robot_follower.urdf",
        base_link: "base",
        tip_link: "gripperframe",
        tip_point: [0.; 3],
        comment: "The target point is the gripper frame of the description, between the jaws.",
        urdf: include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_follower.urdf"
        ),
        collision: Some(include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_follower.collision.json"
        )),
    },
    Builtin {
        id: "so101-pgripper-follower",
        web_path: "/devices/so101/so101_pgripper_follower.urdf",
        base_link: "base",
        tip_link: "gripperframe",
        tip_point: [0.; 3],
        comment: "The SO-101 follower with the NormaCore parallel jaw gripper. The target point is the gripper frame of the description, 95 mm from the wrist roll joint along the gripper.",
        urdf: include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_pgripper_follower.urdf"
        ),
        collision: Some(include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_pgripper_follower.collision.json"
        )),
    },
    Builtin {
        id: "so101-leader",
        web_path: "/devices/so101/so101_robot_leader.urdf",
        base_link: "base",
        tip_link: "gripperframe",
        tip_point: [0.; 3],
        comment: "The target point is the gripper frame of the description, between the jaws.",
        urdf: include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_leader.urdf"
        ),
        collision: Some(include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_leader.collision.json"
        )),
    },
];

impl Builtin {
    /// The collision file is served beside the URDF.
    fn collision_web_path(&self) -> String {
        match (self.collision, self.web_path.strip_suffix(".urdf")) {
            (Some(_), Some(stem)) => format!("{stem}.collision.json"),
            _ => String::new(),
        }
    }
}

pub struct Catalogue(BTreeMap<&'static str, Model>);

impl Catalogue {
    pub fn load() -> Result<Self> {
        let mut models = BTreeMap::new();
        for entry in &BUILTINS {
            let model = Model::load(entry).with_context(|| format!("IK model {}", entry.id))?;
            ensure!(
                models.insert(entry.id, model).is_none(),
                "duplicate model ID"
            );
        }
        Ok(Self(models))
    }

    fn models(&self) -> impl Iterator<Item = &Model> {
        self.0.values()
    }

    pub fn get(&self, id: &str) -> Option<&Model> {
        self.0.get(id)
    }
}

pub struct Model {
    pub info: ModelInfo,
    pub urdf: &'static str,
    native: native::nc_model,
    collision: Option<Collision>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CollisionFile {
    ignored_pairs: Vec<[String; 2]>,
    joint_ranges: HashMap<String, [f64; 2]>,
    shapes: Vec<ShapeFile>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ShapeFile {
    part: String,
    link: String,
    #[serde(default)]
    table_only: bool,
    vertices: Vec<[f64; 3]>,
}

struct Part {
    name: String,
    /// Active joint that moves the part, or -1 for the base.
    link: i32,
    local: native::nc_pose,
    table_only: bool,
    vertices: Vec<[f64; 3]>,
}

struct Collision {
    /// The model with joint ranges reduced to avoid contact between neighbouring parts.
    model: native::nc_model,
    parts: Vec<Part>,
    self_pairs: Vec<native::nc_collision_pair>,
    table_pairs: Vec<native::nc_collision_pair>,
}

impl Collision {
    fn load(
        text: &str,
        mut model: native::nc_model,
        joints: &[JointInfo],
        frames: &HashMap<String, (i32, native::nc_pose)>,
    ) -> Result<Self> {
        let file: CollisionFile = serde_json::from_str(text).context("invalid collision file")?;
        for (name, [lower, upper]) in &file.joint_ranges {
            let index = joints
                .iter()
                .position(|joint| joint.name == *name)
                .with_context(|| format!("unknown collision joint {name}"))?;
            let joint = &mut model.joints[index];
            ensure!(
                joint.lower <= *lower && lower < upper && *upper <= joint.upper,
                "collision range of {name} exceeds its limits"
            );
            (joint.lower, joint.upper) = (*lower, *upper);
        }
        let parts = file
            .shapes
            .into_iter()
            .map(|shape| {
                let (link, local) = *frames
                    .get(&shape.link)
                    .with_context(|| format!("collision link {} is off the chain", shape.link))?;
                ensure!(!shape.vertices.is_empty(), "{} has no vertices", shape.part);
                Ok(Part {
                    name: shape.part,
                    link,
                    local,
                    table_only: shape.table_only,
                    vertices: shape.vertices,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let names: HashSet<_> = parts.iter().map(|part| part.name.as_str()).collect();
        ensure!(names.len() == parts.len(), "duplicate collision part");
        for name in file.ignored_pairs.iter().flatten() {
            ensure!(names.contains(name.as_str()), "unknown ignored part {name}");
        }
        let (mut self_pairs, mut table_pairs) = (Vec::new(), Vec::new());
        for (b, second) in parts.iter().enumerate() {
            for (a, first) in parts[..b].iter().enumerate() {
                let ignored = file.ignored_pairs.iter().any(|[x, y]| {
                    (*x == first.name && *y == second.name)
                        || (*x == second.name && *y == first.name)
                });
                if first.link != second.link && !ignored && !first.table_only && !second.table_only
                {
                    self_pairs.push(native::nc_collision_pair {
                        a: a as u32,
                        b: b as u32,
                    });
                }
            }
            if second.link >= 0 {
                // The table follows the parts in the scene.
                table_pairs.push(native::nc_collision_pair {
                    a: b as u32,
                    b: parts.len() as u32,
                });
            }
        }
        Ok(Self {
            model,
            parts,
            self_pairs,
            table_pairs,
        })
    }

    /// Shapes for the C scene. They borrow the vertices of `self`.
    fn shapes(&self) -> Vec<native::nc_shape> {
        let mut shapes: Vec<_> = self
            .parts
            .iter()
            .map(|part| native::nc_shape {
                kind: native::NC_CONVEX,
                link: part.link,
                local: part.local,
                mesh: native::nc_mesh {
                    vertices: part.vertices.as_ptr(),
                    vertex_count: part.vertices.len() as u32,
                    ..Default::default()
                },
                ..Default::default()
            })
            .collect();
        let mut local = identity();
        local.p[2] = -0.5;
        shapes.push(native::nc_shape {
            kind: native::NC_BOX,
            link: -1,
            local,
            half_extents: [5., 5., 0.5],
            ..Default::default()
        });
        shapes
    }

    fn pairs(&self, avoid: Avoid) -> Vec<native::nc_collision_pair> {
        let mut pairs = self.self_pairs.clone();
        if avoid == Avoid::SelfAndTable {
            pairs.extend_from_slice(&self.table_pairs);
        }
        pairs
    }

    fn part_name(&self, index: u32) -> &str {
        self.parts
            .get(index as usize)
            .map_or(TABLE, |part| part.name.as_str())
    }
}

/// The request's seed, the zero configuration, and fixed quasi-random configurations.
fn seeds(model: &native::nc_model, first: [f64; MAX_JOINTS]) -> [[f64; MAX_JOINTS]; MAX_SEEDS] {
    const PRIMES: [u32; MAX_JOINTS] = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53];
    let joints = &model.joints[..model.count as usize];
    let mut seeds = [[0.; MAX_JOINTS]; MAX_SEEDS];
    for (s, seed) in seeds.iter_mut().enumerate() {
        for (i, joint) in joints.iter().enumerate() {
            seed[i] = match s {
                0 => first[i],
                1 => 0.,
                _ => {
                    let (mut n, mut scale, mut fraction) = (s as u32 - 1, 1., 0.);
                    while n > 0 {
                        scale /= f64::from(PRIMES[i]);
                        fraction += scale * f64::from(n % PRIMES[i]);
                        n /= PRIMES[i];
                    }
                    f64::midpoint(joint.lower, joint.upper)
                        + (fraction - 0.5) * SEED_SPAN * (joint.upper - joint.lower)
                }
            }
            .clamp(joint.lower, joint.upper);
        }
    }
    seeds
}

pub struct ModelInfo {
    id: &'static str,
    name: String,
    base_link: &'static str,
    tip_link: &'static str,
    tip_point: [f64; 3],
    comment: &'static str,
    web_path: &'static str,
    collision_web_path: String,
    collision_checked: bool,
    joints: Vec<JointInfo>,
}

struct JointInfo {
    name: String,
    kind: JointKind,
    lower: f64,
    upper: f64,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
enum JointKind {
    Fixed,
    Revolute,
    Prismatic,
    #[serde(other)]
    Unsupported,
}

#[derive(Deserialize)]
#[serde(rename = "robot")]
struct Robot {
    #[serde(rename = "@name")]
    name: String,
    #[serde(rename = "link")]
    links: Vec<Link>,
    #[serde(rename = "joint", default)]
    joints: Vec<Joint>,
}

#[derive(Deserialize)]
struct Link {
    #[serde(rename = "@name")]
    name: String,
}

#[derive(Deserialize)]
struct LinkRef {
    #[serde(rename = "@link")]
    link: String,
}

#[derive(Deserialize)]
struct Joint {
    #[serde(rename = "@name")]
    name: String,
    #[serde(rename = "@type")]
    kind: JointKind,
    parent: LinkRef,
    child: LinkRef,
    origin: Option<Origin>,
    axis: Option<Axis>,
    limit: Option<Limit>,
    mimic: Option<serde::de::IgnoredAny>,
}

#[derive(Deserialize)]
struct Origin {
    #[serde(rename = "@xyz")]
    xyz: Option<String>,
    #[serde(rename = "@rpy")]
    rpy: Option<String>,
}

#[derive(Deserialize)]
struct Axis {
    #[serde(rename = "@xyz")]
    xyz: String,
}

#[derive(Deserialize)]
struct Limit {
    #[serde(rename = "@lower")]
    lower: Option<f64>,
    #[serde(rename = "@upper")]
    upper: Option<f64>,
}

fn vector(value: Option<&str>, default: [f64; 3]) -> Result<[f64; 3]> {
    let Some(value) = value else {
        return Ok(default);
    };
    let components = value
        .split_whitespace()
        .map(str::parse::<f64>)
        .collect::<Result<Vec<_>, _>>()?;
    let components: [f64; 3] = components
        .try_into()
        .map_err(|_| anyhow::anyhow!("expected three components in vector {value:?}"))?;
    ensure!(components.iter().all(|v| v.is_finite()), "nonfinite vector");
    Ok(components)
}

/// The model with its tip moved to a point given in the tip link's frame. Only the solved
/// pose depends on the tip; collision shapes and the motion check do not.
fn with_tool(mut model: native::nc_model, offset: [f64; 3]) -> native::nc_model {
    let mut tool = identity();
    tool.p = offset;
    model.tip = compose(model.tip, tool);
    model
}

fn identity() -> native::nc_pose {
    native::nc_pose {
        r: [1., 0., 0., 0., 1., 0., 0., 0., 1.],
        p: [0.; 3],
    }
}

fn origin_pose(origin: Option<&Origin>) -> Result<native::nc_pose> {
    let Some(origin) = origin else {
        return Ok(identity());
    };
    let [roll, pitch, yaw] = vector(origin.rpy.as_deref(), [0.; 3])?;
    let (sr, cr) = roll.sin_cos();
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    Ok(native::nc_pose {
        r: [
            cy * cp,
            cy * sp * sr - sy * cr,
            cy * sp * cr + sy * sr,
            sy * cp,
            sy * sp * sr + cy * cr,
            sy * sp * cr - cy * sr,
            -sp,
            cp * sr,
            cp * cr,
        ],
        p: vector(origin.xyz.as_deref(), [0.; 3])?,
    })
}

fn compose(a: native::nc_pose, b: native::nc_pose) -> native::nc_pose {
    native::nc_pose {
        r: std::array::from_fn(|i| {
            let (row, column) = (i / 3, i % 3);
            (0..3).map(|k| a.r[3 * row + k] * b.r[3 * k + column]).sum()
        }),
        p: std::array::from_fn(|i| a.p[i] + (0..3).map(|k| a.r[3 * i + k] * b.p[k]).sum::<f64>()),
    }
}

/// A rotation matrix as a unit quaternion x, y, z, w with w >= 0.
fn quaternion(r: &[f64; 9]) -> [f64; 4] {
    let (xx, yy, zz) = (r[0], r[4], r[8]);
    // The largest of the four squared components is divided by, so none is cancelled away.
    let q = if xx + yy + zz > 0. {
        let w = (1. + xx + yy + zz).sqrt() / 2.;
        [
            (r[7] - r[5]) / (4. * w),
            (r[2] - r[6]) / (4. * w),
            (r[3] - r[1]) / (4. * w),
            w,
        ]
    } else if xx >= yy && xx >= zz {
        let x = (1. + xx - yy - zz).sqrt() / 2.;
        [
            x,
            (r[1] + r[3]) / (4. * x),
            (r[2] + r[6]) / (4. * x),
            (r[7] - r[5]) / (4. * x),
        ]
    } else if yy >= zz {
        let y = (1. - xx + yy - zz).sqrt() / 2.;
        [
            (r[1] + r[3]) / (4. * y),
            y,
            (r[5] + r[7]) / (4. * y),
            (r[2] - r[6]) / (4. * y),
        ]
    } else {
        let z = (1. - xx - yy + zz).sqrt() / 2.;
        [
            (r[2] + r[6]) / (4. * z),
            (r[5] + r[7]) / (4. * z),
            z,
            (r[3] - r[1]) / (4. * z),
        ]
    };
    let norm = q.iter().map(|v| v * v).sum::<f64>().sqrt();
    let sign = if q[3] < 0. { -1. } else { 1. };
    q.map(|v| sign * v / norm)
}

/// Where joint positions put the model's tip. The core's forward kinematics takes only
/// positions within the limits, so the limits of this copy are widened to hold them.
fn pose_at(mut model: native::nc_model, joints: &[f64]) -> Result<Pose> {
    let mut q = [0.; MAX_JOINTS];
    for ((joint, value), q) in model.joints.iter_mut().zip(joints).zip(&mut q) {
        joint.lower = joint.lower.min(*value);
        joint.upper = joint.upper.max(*value);
        *q = *value;
    }
    let mut workspace = native::nc_ik_workspace::default();
    // SAFETY: the model, the complete joint array and the workspace are distinct values
    // with the C extents generated by bindgen.
    ensure!(
        unsafe { native::nc_fk(&model, q.as_ptr(), &mut workspace) } != 0,
        "the pose could not be computed"
    );
    Ok(Pose {
        position_m: workspace.end.p,
        quaternion_xyzw: quaternion(&workspace.end.r),
    })
}

impl Model {
    /// The pose of the model's point at joint positions; nothing is solved or checked.
    pub fn forward(&self, request: ForwardRequest) -> Result<SolveResponse> {
        let tool = request.tool_offset_m.unwrap_or_default();
        ensure!(
            tool.iter().all(|value| value.abs() <= MAX_TOOL_OFFSET),
            "tool_offset_m must be within {MAX_TOOL_OFFSET} m"
        );
        let count = self.info.joints.len();
        ensure!(
            request.joints.len() == count,
            "joints must have {count} values"
        );
        // A servo reads a little past a joint's limit; as for a motion's start, that much
        // is taken.
        for (value, joint) in request.joints.iter().zip(&self.info.joints) {
            ensure!(
                (joint.lower - START_TOLERANCE..=joint.upper + START_TOLERANCE).contains(value),
                "joints are outside the limits of {}",
                joint.name
            );
        }
        Ok(SolveResponse {
            model_id: self.info.id,
            status: SolveStatus::Pose,
            pose: Some(pose_at(with_tool(self.native, tool), &request.joints)?),
            joints: Some(request.joints),
            position_error_m: None,
            angle_error_rad: None,
            iterations: 0,
            collision_checked: false,
            path_checked: false,
            collision: None,
            collision_at: None,
        })
    }

    fn load(entry: &Builtin) -> Result<Self> {
        let robot: Robot = quick_xml::de::from_str(entry.urdf).context("invalid URDF")?;
        let links: HashSet<_> = robot.links.iter().map(|link| link.name.as_str()).collect();
        ensure!(links.len() == robot.links.len(), "duplicate link name");
        ensure!(links.contains(entry.base_link), "unknown base link");
        ensure!(links.contains(entry.tip_link), "unknown tip link");

        let mut by_child = HashMap::new();
        let mut joint_names = HashSet::new();
        for joint in &robot.joints {
            ensure!(
                joint_names.insert(joint.name.as_str()),
                "duplicate joint name"
            );
            ensure!(
                links.contains(joint.parent.link.as_str())
                    && links.contains(joint.child.link.as_str()),
                "joint {} references an unknown link",
                joint.name
            );
            ensure!(
                by_child.insert(joint.child.link.as_str(), joint).is_none(),
                "link {} has multiple parent joints",
                joint.child.link
            );
        }

        let mut chain = Vec::new();
        let mut current = entry.tip_link;
        while current != entry.base_link {
            ensure!(chain.len() < links.len(), "cycle on the selected chain");
            let joint = by_child
                .get(current)
                .with_context(|| format!("tip is not descended from base at {current}"))?;
            chain.push(*joint);
            current = &joint.parent.link;
        }

        let mut model = native::nc_model::default();
        let mut joints = Vec::new();
        let mut fixed = identity();
        let mut frames = HashMap::from([(entry.base_link.to_owned(), (-1, fixed))]);
        for joint in chain.into_iter().rev() {
            fixed = compose(fixed, origin_pose(joint.origin.as_ref())?);
            let kind = match joint.kind {
                JointKind::Fixed => {
                    frames.insert(joint.child.link.clone(), (joints.len() as i32 - 1, fixed));
                    continue;
                }
                JointKind::Revolute => native::NC_REVOLUTE,
                JointKind::Prismatic => native::NC_PRISMATIC,
                JointKind::Unsupported => bail!("unsupported joint {}", joint.name),
            };
            ensure!(
                joint.mimic.is_none(),
                "mimic joint {} on selected chain",
                joint.name
            );
            let limit = joint
                .limit
                .as_ref()
                .with_context(|| format!("missing limits for {}", joint.name))?;
            let (Some(lower), Some(upper)) = (limit.lower, limit.upper) else {
                bail!("missing position limits for {}", joint.name);
            };
            let axis = vector(
                joint.axis.as_ref().map(|axis| axis.xyz.as_str()),
                [1., 0., 0.],
            )?;
            let length = axis[0].hypot(axis[1]).hypot(axis[2]);
            ensure!(
                length.is_finite() && length > 0.,
                "invalid axis on {}",
                joint.name
            );
            let slot = model
                .joints
                .get_mut(joints.len())
                .context("chain has too many active joints")?;
            *slot = native::nc_joint {
                origin: fixed,
                axis: axis.map(|value| value / length),
                lower,
                upper,
                kind,
            };
            joints.push(JointInfo {
                name: joint.name.clone(),
                kind: joint.kind,
                lower,
                upper,
            });
            fixed = identity();
            frames.insert(joint.child.link.clone(), (joints.len() as i32 - 1, fixed));
        }
        model.count = joints.len() as u32;
        model.tip = fixed;
        let model = with_tool(model, entry.tip_point);
        // SAFETY: bindgen's model is fully initialized, without any interior pointers.
        ensure!(
            unsafe { native::nc_model_valid(&model) } != 0,
            "chain is outside the IK model domain"
        );
        let collision = entry
            .collision
            .map(|text| Collision::load(text, model, &joints, &frames))
            .transpose()?;

        Ok(Self {
            info: ModelInfo {
                id: entry.id,
                name: robot.name,
                base_link: entry.base_link,
                tip_link: entry.tip_link,
                tip_point: entry.tip_point,
                comment: entry.comment,
                web_path: entry.web_path,
                collision_web_path: entry.collision_web_path(),
                collision_checked: collision.is_some(),
                joints,
            },
            urdf: entry.urdf,
            native: model,
            collision,
        })
    }

    pub fn solve(&self, request: SolveRequest) -> Result<SolveResponse> {
        let target = request.target()?;
        let tool = request.tool_offset_m.unwrap_or_default();
        ensure!(
            tool.iter().all(|value| value.abs() <= MAX_TOOL_OFFSET),
            "tool_offset_m must be within {MAX_TOOL_OFFSET} m"
        );
        let mut seed = [0.; MAX_JOINTS];
        let count = self.info.joints.len();
        if let Some(values) = &request.seed {
            ensure!(values.len() == count, "seed must have {count} values");
        }
        if let Some(values) = &request.start {
            ensure!(values.len() == count, "start must have {count} values");
            for (value, joint) in values.iter().zip(&self.info.joints) {
                ensure!(
                    (joint.lower - START_TOLERANCE..=joint.upper + START_TOLERANCE).contains(value),
                    "start is outside the limits of {}",
                    joint.name
                );
            }
            ensure!(
                self.collision.is_some() && request.avoid != Some(Avoid::None),
                "start requires a collision check"
            );
        }
        for (i, joint) in self.info.joints.iter().enumerate() {
            let value = match (&request.seed, &request.start) {
                (Some(values), _) => values[i],
                (None, Some(values)) => values[i].clamp(joint.lower, joint.upper),
                (None, None) => 0.0_f64.clamp(joint.lower, joint.upper),
            };
            ensure!(
                (joint.lower..=joint.upper).contains(&value),
                "seed is outside the limits of {}",
                joint.name
            );
            seed[i] = value;
        }

        match (&self.collision, request.avoid) {
            (Some(collision), None) => {
                return self.solve_clear(
                    collision,
                    Avoid::SelfAndTable,
                    &request,
                    &target,
                    seed,
                    tool,
                );
            }
            (Some(collision), Some(avoid)) if avoid != Avoid::None => {
                return self.solve_clear(collision, avoid, &request, &target, seed, tool);
            }
            (None, Some(avoid)) => {
                ensure!(
                    avoid == Avoid::None,
                    "{} has no collision shapes",
                    self.info.id
                );
            }
            _ => {}
        }

        let mut options = native::nc_ik_options::default();
        let mut workspace = native::nc_ik_workspace::default();
        let mut result = native::nc_ik_result::default();
        // SAFETY: all inputs have the C extents generated by bindgen. The model
        // is immutable and the workspace and result are distinct per call.
        let outcome = unsafe {
            native::nc_ik_options_default(&mut options);
            options.position_only = i32::from(request.quaternion_xyzw.is_none());
            native::nc_ik_solve(
                &with_tool(self.native, tool),
                &target,
                seed.as_ptr(),
                &options,
                &mut workspace,
                &mut result,
            )
        };
        let status = match outcome {
            native::NC_IK_CONVERGED => SolveStatus::Converged,
            native::NC_IK_NO_CONVERGENCE => SolveStatus::NoConvergence,
            _ => SolveStatus::NumericFailure,
        };
        let converged = status == SolveStatus::Converged;
        Ok(SolveResponse {
            model_id: self.info.id,
            status,
            pose: converged
                .then(|| pose_at(with_tool(self.native, tool), &result.q[..count]))
                .transpose()?,
            joints: converged.then(|| result.q[..count].to_vec()),
            position_error_m: (status != SolveStatus::NumericFailure)
                .then_some(result.position_error),
            angle_error_rad: (request.quaternion_xyzw.is_some()
                && status != SolveStatus::NumericFailure)
                .then_some(result.angle_error),
            iterations: result.iterations,
            collision_checked: false,
            path_checked: false,
            collision: None,
            collision_at: None,
        })
    }

    fn solve_clear(
        &self,
        collision: &Collision,
        avoid: Avoid,
        request: &SolveRequest,
        target: &native::nc_pose,
        first: [f64; MAX_JOINTS],
        tool: [f64; 3],
    ) -> Result<SolveResponse> {
        let shapes = collision.shapes();
        let pairs = collision.pairs(avoid);
        let scene = native::nc_scene {
            shapes: shapes.as_ptr(),
            shape_count: shapes.len() as u32,
            pairs: pairs.as_ptr(),
            pair_count: pairs.len() as u32,
        };
        let seeds = seeds(&collision.model, first);
        // The start may lie outside the reduced ranges that apply to solutions.
        let motion = request.start.as_ref().map(|values| {
            let mut model = self.native;
            let mut start = [0.; MAX_JOINTS];
            for ((joint, value), start) in model.joints.iter_mut().zip(values).zip(&mut start) {
                joint.lower = joint.lower.min(*value);
                joint.upper = joint.upper.max(*value);
                *start = *value;
            }
            (model, start)
        });
        let mut options = native::nc_ik_options::default();
        let mut workspace = Box::<native::nc_clear_workspace>::default();
        let mut result = native::nc_clear_result::default();
        // SAFETY: the options are a plain struct the call fills.
        unsafe { native::nc_ik_options_default(&mut options) };
        options.position_only = i32::from(request.quaternion_xyzw.is_none());
        let model = with_tool(collision.model, tool);
        let mut solve = |count: usize| {
            // SAFETY: the scene borrows `shapes`, `pairs` and the hull vertices in `collision`,
            // which all outlive the call, as does `motion`. The workspace and result are
            // distinct per call, and `count` is within `seeds`.
            unsafe {
                native::nc_ik_solve_clear(
                    &model,
                    target,
                    seeds.as_ptr(),
                    count as u32,
                    &options,
                    &scene,
                    motion.as_ref().map_or(std::ptr::null(), |(model, _)| model),
                    motion
                        .as_ref()
                        .map_or(std::ptr::null(), |(_, start)| start.as_ptr()),
                    &mut *workspace,
                    &mut result,
                )
            }
        };
        // Among clear solutions the core prefers the one farthest from joint limits, which
        // can be far from where the arm stands. A caller that said where it stands gets the
        // solution from that configuration if it is clear, and the wider search only if not.
        let near = request.seed.is_some() || request.start.is_some();
        let outcome = match near.then(|| solve(1)) {
            Some(native::NC_CLEAR_FOUND) => native::NC_CLEAR_FOUND,
            _ => solve(seeds.len()),
        };
        let status = match outcome {
            native::NC_CLEAR_FOUND => SolveStatus::Converged,
            native::NC_CLEAR_BLOCKED => SolveStatus::Collision,
            native::NC_CLEAR_NO_CONVERGENCE => SolveStatus::NoConvergence,
            _ => bail!("collision scene was rejected"),
        };
        // Without a converged solution, report the attempt from the request's seed.
        let best = &workspace.results[match status {
            SolveStatus::NoConvergence => 0,
            _ => result.seed as usize,
        }];
        let numeric = best.status == native::NC_IK_NUMERIC;
        let joints =
            (status == SolveStatus::Converged).then(|| best.q[..self.info.joints.len()].to_vec());
        Ok(SolveResponse {
            model_id: self.info.id,
            status,
            pose: joints
                .as_deref()
                .map(|joints| pose_at(model, joints))
                .transpose()?,
            joints,
            position_error_m: (!numeric).then_some(best.position_error),
            angle_error_rad: (request.quaternion_xyzw.is_some() && !numeric)
                .then_some(best.angle_error),
            iterations: best.iterations,
            collision_checked: true,
            path_checked: motion.is_some(),
            collision_at: (status == SolveStatus::Collision && motion.is_some())
                .then_some(result.fraction),
            collision: (status == SolveStatus::Collision)
                .then(|| {
                    let pair = pairs.get(result.pair as usize)?;
                    Some([pair.a, pair.b].map(|index| collision.part_name(index).to_owned()))
                })
                .flatten(),
        })
    }
}

pub struct SolveRequest {
    position_m: [f64; 3],
    quaternion_xyzw: Option<[f64; 4]>,
    seed: Option<Vec<f64>>,
    /// Current joint positions. Requests a check of the motion from here.
    start: Option<Vec<f64>>,
    avoid: Option<Avoid>,
    /// The target point in the tip link's frame, instead of the link's origin.
    tool_offset_m: Option<[f64; 3]>,
}

pub struct ForwardRequest {
    /// One value per joint in the model's order.
    joints: Vec<f64>,
    /// The point in the tip link's frame, instead of the link's origin.
    tool_offset_m: Option<[f64; 3]>,
}

/// Where the model's point is and how its tip link is turned, in the base frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    position_m: [f64; 3],
    quaternion_xyzw: [f64; 4],
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Avoid {
    None,
    SelfOnly,
    SelfAndTable,
}

impl SolveRequest {
    fn target(&self) -> Result<native::nc_pose> {
        let mut target = identity();
        target.p = self.position_m;
        if let Some(q) = self.quaternion_xyzw {
            let norm = q.iter().map(|v| v * v).sum::<f64>().sqrt();
            ensure!(
                (norm - 1.).abs() <= 1e-6,
                "quaternion must have unit length"
            );
            let [x, y, z, w] = q.map(|value| value / norm);
            target.r = [
                1. - 2. * (y * y + z * z),
                2. * (x * y - z * w),
                2. * (x * z + y * w),
                2. * (x * y + z * w),
                1. - 2. * (x * x + z * z),
                2. * (y * z - x * w),
                2. * (x * z - y * w),
                2. * (y * z + x * w),
                1. - 2. * (x * x + y * y),
            ];
        }
        // SAFETY: target is a fully initialized value of the C pose type.
        ensure!(
            unsafe { native::nc_pose_valid(&target) } != 0,
            "target position is outside the IK pose domain"
        );
        Ok(target)
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SolveStatus {
    Converged,
    /// Solutions exist, but none was certified clear.
    Collision,
    NoConvergence,
    NumericFailure,
    /// The pose at the request's joints; nothing was solved.
    Pose,
}

pub struct SolveResponse {
    model_id: &'static str,
    status: SolveStatus,
    joints: Option<Vec<f64>>,
    /// The pose at `joints`.
    pose: Option<Pose>,
    position_error_m: Option<f64>,
    angle_error_rad: Option<f64>,
    iterations: u32,
    /// Covers the returned configuration.
    collision_checked: bool,
    /// Covers the straight joint-space motion from the start.
    path_checked: bool,
    /// Parts that blocked the best solution.
    collision: Option<[String; 2]>,
    /// Where they met, from 0 at the start to 1 at the solution.
    collision_at: Option<f64>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_each_model_on_the_web_as_the_solver_holds_it() {
        let public = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../clients/station-viewer/public");
        for entry in &BUILTINS {
            let read = |path: &str| {
                std::fs::read_to_string(public.join(path.trim_start_matches('/')))
                    .unwrap_or_else(|error| panic!("{path}: {error}"))
            };
            assert_eq!(read(entry.web_path), entry.urdf, "{}", entry.id);
            let shapes = read(&entry.collision_web_path());
            assert_eq!(Some(shapes.as_str()), entry.collision, "{}", entry.id);
        }
    }

    #[test]
    fn preloads_all_builtin_chains_and_solves_known_positions() {
        let catalogue = Catalogue::load().unwrap();
        let models = [
            ("elrobot-follower", 7),
            ("elrobot-leader", 7),
            ("nc-lamp", 5),
            ("so101-follower", 5),
            ("so101-leader", 5),
            ("so101-pgripper-follower", 5),
        ];
        assert_eq!(catalogue.models().count(), models.len());
        for (id, count) in models {
            let model = catalogue.get(id).unwrap();
            assert_eq!(model.info.joints.len(), count, "{id}");
            let mut q = [0.; MAX_JOINTS];
            for (value, joint) in q.iter_mut().zip(&model.info.joints) {
                *value = f64::midpoint(joint.lower, joint.upper);
            }
            let mut workspace = native::nc_ik_workspace::default();
            // SAFETY: the model, complete joint array, and output workspace are distinct.
            assert_ne!(
                unsafe { native::nc_fk(&model.native, q.as_ptr(), &mut workspace) },
                0
            );
            let result = model
                .solve(SolveRequest {
                    position_m: workspace.end.p,
                    quaternion_xyzw: None,
                    seed: Some(q[..count].to_vec()),
                    start: None,
                    avoid: Some(Avoid::None),
                    tool_offset_m: None,
                })
                .unwrap();
            assert_eq!(result.status, SolveStatus::Converged, "{id}");
            assert_eq!(result.joints.unwrap(), q[..count], "{id}");
        }
    }

    #[test]
    fn solves_for_a_point_offset_from_the_tip_link() {
        let catalogue = Catalogue::load().unwrap();
        let model = catalogue.get("elrobot-follower").unwrap();
        let jaw_tips = [0.0018, 0.104, 0.0003];
        let mut q = [0.; MAX_JOINTS];
        for (value, joint) in q.iter_mut().zip(&model.info.joints) {
            *value = f64::midpoint(joint.lower, joint.upper);
        }
        let pose_of = |model: &native::nc_model| {
            let mut workspace = native::nc_ik_workspace::default();
            // SAFETY: the model, complete joint array, and output workspace are distinct.
            assert_ne!(
                unsafe { native::nc_fk(model, q.as_ptr(), &mut workspace) },
                0
            );
            workspace.end
        };
        let (link, tips) = (
            pose_of(&model.native),
            pose_of(&with_tool(model.native, jaw_tips)),
        );
        let apart = (0..3).map(|i| (tips.p[i] - link.p[i]).powi(2)).sum::<f64>();
        assert!((apart.sqrt() - 0.104).abs() < 1e-3);
        assert_eq!(tips.r, link.r);

        let request = |tool_offset_m| SolveRequest {
            position_m: tips.p,
            quaternion_xyzw: None,
            seed: Some(q[..7].to_vec()),
            start: None,
            avoid: Some(Avoid::None),
            tool_offset_m,
        };
        let result = model.solve(request(Some(jaw_tips))).unwrap();
        assert_eq!(result.status, SolveStatus::Converged);
        assert_eq!(result.joints.unwrap(), q[..7]);
        // The same target for the link origin needs another configuration.
        let moved = model.solve(request(None)).unwrap();
        assert_ne!(moved.joints.unwrap_or_default(), q[..7]);

        for far in [[0., 1.5, 0.], [f64::NAN, 0., 0.]] {
            let error = model.solve(request(Some(far))).err().unwrap();
            assert_eq!(error.to_string(), "tool_offset_m must be within 1 m");
        }
    }

    #[test]
    fn rejects_configurations_that_hit_the_table_or_the_arm() {
        let catalogue = Catalogue::load().unwrap();
        let model = catalogue.get("elrobot-follower").unwrap();
        let collision = model.collision.as_ref().unwrap();
        let joints = &collision.model.joints[..7];
        let solve = |q: &[f64; MAX_JOINTS], avoid| {
            let mut workspace = native::nc_ik_workspace::default();
            // SAFETY: the model, complete joint array, and output workspace are distinct.
            assert_ne!(
                unsafe { native::nc_fk(&model.native, q.as_ptr(), &mut workspace) },
                0
            );
            let request = SolveRequest {
                position_m: workspace.end.p,
                quaternion_xyzw: None,
                seed: Some(q[..7].to_vec()),
                start: None,
                avoid,
                tool_offset_m: None,
            };
            (workspace.end.p, model.solve(request).unwrap())
        };
        let (_, home) = solve(&[0.; MAX_JOINTS], None);
        assert_eq!(home.status, SolveStatus::Converged);
        assert!(home.collision_checked);

        // Positions well below the table are reachable but must be refused.
        let mut below = 0;
        for i in 0..200 {
            let mut candidate = [0.; MAX_JOINTS];
            for (j, (value, joint)) in candidate.iter_mut().zip(joints).enumerate() {
                let fraction =
                    (f64::from(i) * [0.618, 0.414, 0.732, 0.236, 0.317, 0.146, 0.873][j]).fract();
                *value = joint.lower + fraction * (joint.upper - joint.lower);
            }
            let (position, blocked) = solve(&candidate, None);
            if position[2] >= -0.1 {
                continue;
            }
            below += 1;
            assert_ne!(blocked.status, SolveStatus::Converged);
            assert!(blocked.joints.is_none());
            if blocked.status == SolveStatus::Collision {
                assert!(blocked.collision.is_some());
            }
            let (_, free) = solve(&candidate, Some(Avoid::None));
            assert_eq!(free.status, SolveStatus::Converged);
            assert!(!free.collision_checked);
        }
        assert!(below > 0);
    }

    #[test]
    fn stays_with_a_clear_solution_near_the_start() {
        // Recorded on an arm: two joints stand near their limits, and the start already
        // reaches the target. The zero seed's solution is farther from every limit.
        let start = vec![-0.05, -1.565, -0.214, 1.692, 0.077, 0.221, -2.952];
        let catalogue = Catalogue::load().unwrap();
        let model = catalogue.get("elrobot-follower").unwrap();
        for (seed, from) in [(None, Some(start.clone())), (Some(start.clone()), None)] {
            let response = model
                .solve(SolveRequest {
                    position_m: [0.002, 0.089, 0.121],
                    quaternion_xyzw: None,
                    seed,
                    start: from,
                    avoid: None,
                    tool_offset_m: None,
                })
                .unwrap();
            assert_eq!(response.status, SolveStatus::Converged);
            assert!(response.collision_checked);
            for (joint, was) in response.joints.unwrap().iter().zip(&start) {
                assert!((joint - was).abs() < 0.05, "{joint} moved from {was}");
            }
        }
    }

    #[test]
    fn checks_the_motion_from_the_start() {
        let catalogue = Catalogue::load().unwrap();
        let model = catalogue.get("elrobot-follower").unwrap();
        let collision = model.collision.as_ref().unwrap();
        let sample = |i: i32| {
            let mut q = [0.; MAX_JOINTS];
            let steps = [0.618, 0.414, 0.732, 0.236, 0.317, 0.146, 0.873];
            for ((value, joint), step) in q.iter_mut().zip(&collision.model.joints).zip(steps) {
                let fraction = (f64::from(i) * step).fract();
                *value = joint.lower + fraction * (joint.upper - joint.lower);
            }
            q
        };
        let (shapes, pairs) = (collision.shapes(), collision.pairs(Avoid::SelfAndTable));
        let scene = native::nc_scene {
            shapes: shapes.as_ptr(),
            shape_count: shapes.len() as u32,
            pairs: pairs.as_ptr(),
            pair_count: pairs.len() as u32,
        };
        let mut workspace = native::nc_ik_workspace::default();
        let mut geometry = native::nc_collision_workspace::default();
        // SAFETY: the scene borrows live vectors, and the workspaces are distinct.
        let mut clear = |q: &[f64; MAX_JOINTS]| unsafe {
            native::nc_scene_check(
                &model.native,
                &scene,
                q.as_ptr(),
                &mut workspace,
                &mut geometry,
                std::ptr::null_mut(),
            ) == native::NC_COLLISION_CLEAR
        };
        let mut found = 0;
        for i in 0..40 {
            let (start, goal) = (sample(i), sample(i + 1));
            if !clear(&start) {
                continue;
            }
            let mut end = native::nc_ik_workspace::default();
            // SAFETY: the model, complete joint array, and output workspace are distinct.
            unsafe { native::nc_fk(&model.native, goal.as_ptr(), &mut end) };
            let result = model
                .solve(SolveRequest {
                    position_m: end.end.p,
                    quaternion_xyzw: None,
                    seed: None,
                    start: Some(start[..7].to_vec()),
                    avoid: None,
                    tool_offset_m: None,
                })
                .unwrap();
            assert!(result.path_checked);
            let Some(joints) = result.joints else {
                continue;
            };
            found += 1;
            for step in 0..=200 {
                let mut q = [0.; MAX_JOINTS];
                for j in 0..7 {
                    let (low, high) = (start[j].min(joints[j]), start[j].max(joints[j]));
                    let value = start[j] + (joints[j] - start[j]) * f64::from(step) / 200.;
                    q[j] = value.clamp(low, high);
                }
                assert!(clear(&q), "motion {i} collides at step {step}");
            }
        }
        assert!(found > 5);
    }

    #[test]
    fn refuses_motion_checks_without_a_valid_start() {
        let catalogue = Catalogue::load().unwrap();
        for (id, start, avoid) in [
            ("nc-lamp", vec![0.; 5], None),
            ("elrobot-follower", vec![0.; 7], Some(Avoid::None)),
            ("elrobot-follower", vec![0.; 6], None),
            ("elrobot-follower", vec![9.; 7], None),
            ("elrobot-follower", vec![f64::NAN; 7], None),
        ] {
            let request = SolveRequest {
                position_m: [0.2, 0., 0.2],
                quaternion_xyzw: None,
                seed: None,
                start: Some(start),
                avoid,
                tool_offset_m: None,
            };
            assert!(catalogue.get(id).unwrap().solve(request).is_err());
        }
    }

    #[test]
    fn checks_every_builtin_model_for_collisions() {
        let catalogue = Catalogue::load().unwrap();
        for model in catalogue.models() {
            assert!(model.info.collision_checked, "{}", model.info.id);
        }
    }

    #[test]
    fn gives_the_pose_at_joint_positions_and_a_solve_returns_to_them() {
        let catalogue = Catalogue::load().unwrap();
        for model in catalogue.models() {
            let id = model.info.id;
            let count = model.info.joints.len();
            let joints: Vec<f64> = model
                .info
                .joints
                .iter()
                .map(|joint| joint.lower + 0.4 * (joint.upper - joint.lower))
                .collect();
            let forward = |tool_offset_m| {
                model
                    .forward(ForwardRequest {
                        joints: joints.clone(),
                        tool_offset_m,
                    })
                    .unwrap()
            };
            let answer = forward(None);
            assert_eq!(answer.status, SolveStatus::Pose, "{id}");
            assert_eq!(answer.joints.as_deref(), Some(joints.as_slice()), "{id}");
            let pose = answer.pose.unwrap();

            // The same pose as the core's, its matrix said as a quaternion.
            let mut q = [0.; MAX_JOINTS];
            q[..count].copy_from_slice(&joints);
            let mut workspace = native::nc_ik_workspace::default();
            // SAFETY: the model, complete joint array, and output workspace are distinct.
            assert_ne!(
                unsafe { native::nc_fk(&model.native, q.as_ptr(), &mut workspace) },
                0
            );
            assert_eq!(pose.position_m, workspace.end.p, "{id}");
            let [x, y, z, w] = pose.quaternion_xyzw;
            assert!(w >= 0., "{id}");
            let matrix = [
                1. - 2. * (y * y + z * z),
                2. * (x * y - z * w),
                2. * (x * z + y * w),
                2. * (x * y + z * w),
                1. - 2. * (x * x + z * z),
                2. * (y * z - x * w),
                2. * (x * z - y * w),
                2. * (y * z + x * w),
                1. - 2. * (x * x + y * y),
            ];
            for (said, held) in matrix.iter().zip(&workspace.end.r) {
                assert!((said - held).abs() < 1e-12, "{id}");
            }

            // Solving for that pose from those joints returns them, with the pose it reached.
            let solved = model
                .solve(SolveRequest {
                    position_m: pose.position_m,
                    quaternion_xyzw: Some(pose.quaternion_xyzw),
                    seed: Some(joints.clone()),
                    start: None,
                    avoid: Some(Avoid::None),
                    tool_offset_m: None,
                })
                .unwrap();
            assert_eq!(solved.status, SolveStatus::Converged, "{id}");
            assert_eq!(solved.joints.as_deref(), Some(joints.as_slice()), "{id}");
            assert_eq!(solved.pose, Some(pose), "{id}");

            // A tool offset moves the point and leaves the tip link's turn.
            let tool = forward(Some([0., 0.05, 0.])).pose.unwrap();
            let apart = (0..3)
                .map(|i| (tool.position_m[i] - pose.position_m[i]).powi(2))
                .sum::<f64>();
            assert!((apart.sqrt() - 0.05).abs() < 1e-12, "{id}");
            assert_eq!(tool.quaternion_xyzw, pose.quaternion_xyzw, "{id}");
        }
    }

    #[test]
    fn takes_joints_a_little_past_their_limits_and_no_further() {
        let catalogue = Catalogue::load().unwrap();
        let model = catalogue.get("so101-follower").unwrap();
        let at = |past: f64| {
            let mut joints: Vec<f64> = model.info.joints.iter().map(|j| j.upper).collect();
            joints[0] += past;
            model.forward(ForwardRequest {
                joints,
                tool_offset_m: None,
            })
        };
        assert!(at(0.05).unwrap().pose.is_some());
        let name = &model.info.joints[0].name;
        for past in [0.2, f64::NAN, f64::INFINITY] {
            assert_eq!(
                at(past).err().unwrap().to_string(),
                format!("joints are outside the limits of {name}")
            );
        }
        let short = model.forward(ForwardRequest {
            joints: vec![0.; 4],
            tool_offset_m: None,
        });
        assert_eq!(
            short.err().unwrap().to_string(),
            "joints must have 5 values"
        );
    }

    #[test]
    fn says_every_rotation_as_a_unit_quaternion() {
        // Half turns about each axis take the branches a trace above zero does not.
        for (matrix, expected) in [
            ([1., 0., 0., 0., 1., 0., 0., 0., 1.], [0., 0., 0., 1.]),
            ([1., 0., 0., 0., -1., 0., 0., 0., -1.], [1., 0., 0., 0.]),
            ([-1., 0., 0., 0., 1., 0., 0., 0., -1.], [0., 1., 0., 0.]),
            ([-1., 0., 0., 0., -1., 0., 0., 0., 1.], [0., 0., 1., 0.]),
            (
                [0., -1., 0., 1., 0., 0., 0., 0., 1.],
                [0., 0., 0.5_f64.sqrt(), 0.5_f64.sqrt()],
            ),
        ] {
            for (said, wanted) in quaternion(&matrix).iter().zip(&expected) {
                assert!((said - wanted).abs() < 1e-15, "{matrix:?}");
            }
        }
    }

    #[test]
    fn folds_fixed_transforms_in_urdf_order() {
        let entry = Builtin {
            id: "fixture",
            web_path: "",
            base_link: "base",
            tip_link: "tip",
            tip_point: [0.; 3],
            comment: "",
            urdf: r#"<robot name="fixture">
                <link name="base"/>
                <link name="slide"/>
                <link name="tip"/>
                <joint name="tool" type="fixed">
                    <parent link="slide"/><child link="tip"/><origin xyz="0.5 0 0"/>
                </joint>
                <link name="frame"/>
                <joint name="mount" type="fixed">
                    <parent link="base"/><child link="frame"/>
                    <origin xyz="1 2 3" rpy="0 0 1.5707963267948966"/>
                </joint>
                <joint name="travel" type="prismatic">
                    <parent link="frame"/><child link="slide"/><origin xyz="0 1 0"/>
                    <axis xyz="2 0 0"/><limit lower="-1" upper="1"/>
                </joint>
            </robot>"#,
            collision: None,
        };
        let model = Model::load(&entry).unwrap();
        assert_eq!(model.info.joints[0].name, "travel");
        let result = model
            .solve(SolveRequest {
                position_m: [0., 2.75, 3.],
                quaternion_xyzw: Some([0., 0., 0.5_f64.sqrt(), 0.5_f64.sqrt()]),
                seed: Some(vec![0.]),
                start: None,
                avoid: None,
                tool_offset_m: None,
            })
            .unwrap();
        assert_eq!(result.status, SolveStatus::Converged);
        assert!((result.joints.unwrap()[0] - 0.25).abs() <= 0.003);
        let checked = SolveRequest {
            position_m: [0., 2.75, 3.],
            quaternion_xyzw: None,
            seed: None,
            start: None,
            avoid: Some(Avoid::SelfAndTable),
            tool_offset_m: None,
        };
        assert!(model.solve(checked).is_err(), "no shapes to check against");
    }
}
