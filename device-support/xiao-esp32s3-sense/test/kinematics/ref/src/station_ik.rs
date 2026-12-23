pub const NC_IK_MAX_DOF: u32 = 16;
pub const NC_CLEAR_MAX_SEEDS: u32 = 11;
macro_rules! zero { ($($t:ident)*) => { $(impl Default for $t { fn default() -> Self { unsafe { std::mem::zeroed() } } })* } }
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_pose { pub r: [f64; 9], pub p: [f64; 3] }
pub type nc_joint_kind = u32; pub const NC_REVOLUTE: u32 = 0; pub const NC_PRISMATIC: u32 = 1;
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_joint { pub origin: nc_pose, pub axis: [f64; 3], pub lower: f64, pub upper: f64, pub kind: nc_joint_kind }
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_model { pub count: u32, pub joints: [nc_joint; 16], pub tip: nc_pose }
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_ik_options { pub max_iterations: u32, pub position_tolerance: f64, pub angle_tolerance: f64, pub orientation_scale: f64, pub damping: f64, pub max_step: [f64; 16], pub position_only: i32 }
pub type nc_ik_status = u32; pub const NC_IK_CONVERGED: u32 = 0; pub const NC_IK_NO_CONVERGENCE: u32 = 1; pub const NC_IK_NUMERIC: u32 = 3;
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_ik_result { pub q: [f64; 16], pub position_error: f64, pub angle_error: f64, pub iterations: u32, pub status: nc_ik_status }
#[repr(C)] #[derive(Clone, Copy)] pub struct nc_ik_workspace { pub links: [nc_pose; 16], pub end: nc_pose, pub axes: [[f64; 3]; 16], pub origins: [[f64; 3]; 16], pub jacobian: [[f64; 16]; 6], pub error: [f64; 6],
    pub h: [[f64; 16]; 16], pub rhs: [f64; 16], pub q: [f64; 16], pub trial: [f64; 16], pub step: [f64; 16], pub low: [f64; 16], pub high: [f64; 16] }
pub type nc_shape_kind = u32; pub const NC_BOX: u32 = 2; pub const NC_CONVEX: u32 = 3;
#[repr(C)] #[derive(Clone, Copy)] pub struct nc_mesh { pub vertices: *const [f64; 3], pub vertex_count: u32, pub triangles: *const [u32; 3], pub triangle_count: u32 }
#[repr(C)] #[derive(Clone, Copy)] pub struct nc_shape { pub kind: nc_shape_kind, pub link: i32, pub local: nc_pose, pub a: [f64; 3], pub b: [f64; 3], pub radius: f64, pub half_extents: [f64; 3], pub mesh: nc_mesh }
#[repr(C)] #[derive(Clone, Copy, Debug)] pub struct nc_collision_pair { pub a: u32, pub b: u32 }
#[repr(C)] pub struct nc_scene { pub shapes: *const nc_shape, pub shape_count: u32, pub pairs: *const nc_collision_pair, pub pair_count: u32 }
#[repr(C)] pub struct nc_collision_workspace { pub simplex: [[f64; 3]; 4], pub a: nc_pose, pub b: nc_pose }
pub type nc_clear_status = u32; pub const NC_CLEAR_FOUND: u32 = 0; pub const NC_CLEAR_BLOCKED: u32 = 1; pub const NC_CLEAR_NO_CONVERGENCE: u32 = 2;
#[repr(C)] pub struct nc_clear_workspace { pub results: [nc_ik_result; 11], pub kinematics: nc_ik_workspace, pub geometry: nc_collision_workspace }
#[repr(C)] pub struct nc_clear_result { pub status: nc_clear_status, pub seed: u32, pub collision: u32, pub pair: u32, pub fraction: f64, pub converged: u32, pub checked: u32 }
zero! { nc_pose nc_joint nc_model nc_ik_options nc_ik_result nc_ik_workspace nc_mesh nc_shape nc_clear_workspace nc_clear_result }
unsafe extern "C" {
    pub fn nc_model_valid(model: *const nc_model) -> i32;
    pub fn nc_pose_valid(pose: *const nc_pose) -> i32;
    pub fn nc_ik_options_default(options: *mut nc_ik_options);
    pub fn nc_fk(model: *const nc_model, q: *const f64, workspace: *mut nc_ik_workspace) -> i32;
    pub fn nc_ik_solve(model: *const nc_model, target: *const nc_pose, seed: *const f64, options: *const nc_ik_options, workspace: *mut nc_ik_workspace, result: *mut nc_ik_result) -> nc_ik_status;
    pub fn nc_ik_solve_clear(model: *const nc_model, target: *const nc_pose, seeds: *const [f64; 16], count: u32, options: *const nc_ik_options, scene: *const nc_scene, motion_model: *const nc_model, start: *const f64,
        workspace: *mut nc_clear_workspace, result: *mut nc_clear_result) -> nc_clear_status;
}
