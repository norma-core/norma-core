use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

#[allow(non_camel_case_types, dead_code)]
mod native {
    include!(concat!(env!("OUT_DIR"), "/station_ik.rs"));
}

const MAX_JOINTS: usize = native::NC_IK_MAX_DOF as usize;

struct Builtin {
    id: &'static str,
    base_link: &'static str,
    tip_link: &'static str,
    urdf: &'static str,
}

const BUILTINS: [Builtin; 5] = [
    Builtin {
        id: "elrobot-follower",
        base_link: "base_link",
        tip_link: "Gripper_Base_v1_1",
        urdf: include_str!("../../../../../hardware/elrobot/simulation/elrobot_follower.urdf"),
    },
    Builtin {
        id: "elrobot-leader",
        base_link: "base_link",
        tip_link: "Wrist_Roll_SO101_1",
        urdf: include_str!("../../../../../hardware/elrobot/simulation/elrobot_leader.urdf"),
    },
    Builtin {
        id: "nc-lamp",
        base_link: "base_link",
        tip_link: "head",
        urdf: include_str!("../../../../../hardware/lamp/simulation/nc_lamp.urdf"),
    },
    Builtin {
        id: "so101-follower",
        base_link: "base",
        tip_link: "gripperframe",
        urdf: include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_follower.urdf"
        ),
    },
    Builtin {
        id: "so101-leader",
        base_link: "base",
        tip_link: "gripperframe",
        urdf: include_str!(
            "../../../clients/station-viewer/public/devices/so101/so101_robot_leader.urdf"
        ),
    },
];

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

    pub fn models(&self) -> impl Iterator<Item = &ModelInfo> {
        self.0.values().map(|model| &model.info)
    }

    pub fn get(&self, id: &str) -> Option<&Model> {
        self.0.get(id)
    }
}

pub struct Model {
    pub info: ModelInfo,
    pub urdf: &'static str,
    native: native::nc_model,
}

#[derive(Serialize)]
pub struct ModelInfo {
    id: &'static str,
    name: String,
    base_link: &'static str,
    tip_link: &'static str,
    joints: Vec<JointInfo>,
}

#[derive(Serialize)]
struct JointInfo {
    name: String,
    kind: JointKind,
    lower: f64,
    upper: f64,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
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

impl Model {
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
        for joint in chain.into_iter().rev() {
            fixed = compose(fixed, origin_pose(joint.origin.as_ref())?);
            let kind = match joint.kind {
                JointKind::Fixed => continue,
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
        }
        model.count = joints.len() as u32;
        model.tip = fixed;
        // SAFETY: bindgen's model is fully initialized, without any interior pointers.
        ensure!(
            unsafe { native::nc_model_valid(&model) } != 0,
            "chain is outside the IK model domain"
        );

        Ok(Self {
            info: ModelInfo {
                id: entry.id,
                name: robot.name,
                base_link: entry.base_link,
                tip_link: entry.tip_link,
                joints,
            },
            urdf: entry.urdf,
            native: model,
        })
    }

    pub fn solve(&self, request: SolveRequest) -> Result<SolveResponse> {
        let target = request.target()?;
        let mut seed = [0.; MAX_JOINTS];
        let count = self.info.joints.len();
        if let Some(values) = &request.seed {
            ensure!(values.len() == count, "seed must have {count} values");
        }
        for (i, joint) in self.info.joints.iter().enumerate() {
            let value = request.seed.as_ref().map_or_else(
                || 0.0_f64.clamp(joint.lower, joint.upper),
                |values| values[i],
            );
            ensure!(
                (joint.lower..=joint.upper).contains(&value),
                "seed is outside the limits of {}",
                joint.name
            );
            seed[i] = value;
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
                &self.native,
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
            joints: converged.then(|| result.q[..count].to_vec()),
            position_error_m: (status != SolveStatus::NumericFailure)
                .then_some(result.position_error),
            angle_error_rad: (request.quaternion_xyzw.is_some()
                && status != SolveStatus::NumericFailure)
                .then_some(result.angle_error),
            iterations: result.iterations,
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SolveRequest {
    position_m: [f64; 3],
    quaternion_xyzw: Option<[f64; 4]>,
    seed: Option<Vec<f64>>,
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

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SolveStatus {
    Converged,
    NoConvergence,
    NumericFailure,
}

#[derive(Serialize)]
pub struct SolveResponse {
    model_id: &'static str,
    status: SolveStatus,
    joints: Option<Vec<f64>>,
    position_error_m: Option<f64>,
    angle_error_rad: Option<f64>,
    iterations: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preloads_all_builtin_chains_and_solves_known_positions() {
        let catalogue = Catalogue::load().unwrap();
        let models = [
            ("elrobot-follower", 7),
            ("elrobot-leader", 7),
            ("nc-lamp", 5),
            ("so101-follower", 5),
            ("so101-leader", 5),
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
                })
                .unwrap();
            assert_eq!(result.status, SolveStatus::Converged, "{id}");
            assert_eq!(result.joints.unwrap(), q[..count], "{id}");
        }
    }

    #[test]
    fn folds_fixed_transforms_in_urdf_order() {
        let entry = Builtin {
            id: "fixture",
            base_link: "base",
            tip_link: "tip",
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
        };
        let model = Model::load(&entry).unwrap();
        assert_eq!(model.info.joints[0].name, "travel");
        let result = model
            .solve(SolveRequest {
                position_m: [0., 2.75, 3.],
                quaternion_xyzw: Some([0., 0., 0.5_f64.sqrt(), 0.5_f64.sqrt()]),
                seed: Some(vec![0.]),
            })
            .unwrap();
        assert_eq!(result.status, SolveStatus::Converged);
        assert!((result.joints.unwrap()[0] - 0.25).abs() <= 0.003);
    }
}
