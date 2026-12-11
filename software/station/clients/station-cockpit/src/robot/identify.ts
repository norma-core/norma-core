import { ELROBOT_MOTOR_COUNT, SO101_MOTOR_COUNT, resolveElrobotJointNames, resolveElrobotUrdfPath, resolveSo101UrdfPath, so101JointNames } from './devices.mjs';
import type { Vec3 } from './kinematics.ts';

/** How a servo drives one joint of the description: straight across its range, or the other way about. */
export interface DrivenJoint {
  readonly name: string;
  /** True where the joint runs from its upper limit downwards as the servo runs upwards. */
  readonly mirror?: boolean;
}

/** The joints each servo drives, in servo order: one, or the several it moves together. */
export type Drives = readonly (readonly DrivenJoint[])[];

/**
 * How a robot stands, in its description's own frame. The robot's own frame
 * is this one: its origin where its base meets what it is fixed to, its y up
 * and its z the way it faces. That is the frame it is placed by on a bench,
 * and the frame of what is placed on it without a link.
 *
 * - `at`: on the axis of its first joint, the one that turns the rest of it
 *   about its base, at the underside of its base.
 * - `up`: along that axis, away from the base.
 * - `front`: the way its arm reaches with every joint in the middle of its
 *   range, made square to `up`.
 *
 * Measured from the description and its meshes; `stand.test.ts` measures
 * them again and holds these to it.
 */
export interface Stand {
  readonly at: Vec3;
  readonly up: Vec3;
  readonly front: Vec3;
}

/**
 * A robot's own point: the link that is "it" when an agent says where the
 * robot goes, and the axis of that link that points, with a word for what
 * points (the Lamp's head, and its light along the head's -z). The axis is
 * in the link's own frame.
 */
export interface RobotPoint {
  readonly link: string;
  readonly axis: Vec3;
  /** What points along the axis, in a word: "light". */
  readonly word: string;
  /** The axis as it is written beside the link: "-z". */
  readonly axisSaid: string;
}

/** A robot the console knows how to draw: where its description is, which joints each servo drives, and how it stands. */
export interface RobotDevice {
  readonly id: string;
  readonly label: string;
  /** Its URDF, where the station serves its web interface. */
  readonly urdf: string;
  readonly motors: Drives;
  /**
   * The links of its description, from the base outwards along the arm; the
   * first is the root, which every other hangs from. Something may be placed
   * on any of them (`place.link`): a camera, say, which then moves with it.
   */
  readonly links: readonly string[];
  readonly stand: Stand;
  /** Its own point, where its description names one; a robot without one is planned for and said by its joints alone. */
  readonly point?: RobotPoint;
  /**
   * The robot a frame with that many servos is taken to be. A frame says
   * nothing about the arm's role, and a policy acts on the follower, as the
   * web viewer reasons too.
   */
  readonly frames: boolean;
}

/** One joint per servo, driven straight across its range. */
const straight = (names: readonly string[]): Drives => names.map((name) => [{ name }]);

/**
 * The ElRobot's gripper: one servo closes both jaws and turns the gear. The
 * jaws slide, and run opposite ways, which the viewer writes as every joint
 * but the first running from its upper limit down (`resolveElrobotJointValue`).
 */
const GRIPPER: readonly DrivenJoint[] = [
  { name: 'rev_motor_08', mirror: true },
  { name: 'rev_motor_08_1' },
  { name: 'rev_motor_08_2', mirror: true },
];

/** The SO-101's links, from its base to the frame between its jaws; what moves its last servo is named with each role. */
const SO101_LINKS = ['base', 'baseframe', 'shoulder', 'upper_arm', 'lower_arm', 'wrist', 'gripper', 'gripperframe'] as const;
/** The ElRobot's links as far as the wrist: a motor and the joint it turns, six times over. */
const ELROBOT_ARM = ['base_link', 'ST3215_1_v1_1', 'Joint_01_1', 'ST3215_2_v1_1', 'Joint_02_1', 'ST3215_3_v1_1', 'Joint_03_v1_1', 'ST3215_4_v1_1', 'Joint_04_v1_1', 'ST3215_5_v1_1', 'Joint_05_v1_1', 'ST3215_6_v1_1', 'Joint_06_v1_1', 'ST3215_7_v1_1'] as const;

/** The SO-101 faces -x of its description: the arm leans that way at the middle of its joints. Its first joint's axis points down the description's z, and up is the other way. */
const SO101_STAND: Stand = { at: [-0.124202, -0.168068, 0.030082], up: [0, 0, 1], front: [-1, 0, 0] };
/** The ElRobot faces +y of its description, and its first joint leans half a degree off the description's z. */
const ELROBOT_STAND: Stand = { at: [0, 0.042918, -0.000112], up: [0, -0.008727, 0.999962], front: [0, 1, 0] };

/** Every robot the web viewer describes. */
export const DEVICES: readonly RobotDevice[] = [
  {
    id: 'so101-follower',
    label: 'SO-101',
    urdf: resolveSo101UrdfPath('follower'),
    motors: straight(so101JointNames),
    links: [...SO101_LINKS, 'moving_jaw_so101_v1'],
    stand: SO101_STAND,
    frames: true,
  },
  {
    id: 'so101-leader',
    label: 'SO-101 leader',
    urdf: resolveSo101UrdfPath('leader'),
    motors: straight(so101JointNames),
    links: [...SO101_LINKS, 'leader_trigger_so101_scale_1_1000'],
    stand: SO101_STAND,
    frames: false,
  },
  {
    id: 'elrobot-follower',
    label: 'ElRobot',
    urdf: resolveElrobotUrdfPath('follower'),
    motors: [...straight(resolveElrobotJointNames('follower').slice(0, 7) as readonly string[]), GRIPPER],
    links: [...ELROBOT_ARM, 'Gripper_Base_v1_1', 'ST3215_8_v1_1', 'Gripper_Gear_v1_1', 'Gripper_Jaw_01_v1_1', 'Gripper_Jaw_02_v1_1'],
    stand: ELROBOT_STAND,
    frames: true,
  },
  {
    id: 'elrobot-leader',
    label: 'ElRobot leader',
    // The leader's last servo works a trigger in place of the gripper.
    urdf: resolveElrobotUrdfPath('leader'),
    motors: straight(resolveElrobotJointNames('leader') as readonly string[]),
    links: [...ELROBOT_ARM, 'Wrist_Roll_SO101_1', 'Trigger_SO101_1'],
    stand: ELROBOT_STAND,
    frames: false,
  },
];

/**
 * Which robot a frame of servos is from, told by how many servos report in
 * it. That is all a frame says about its robot; the web viewer tells them
 * apart the same way.
 */
export function deviceFor(servoCount: number): RobotDevice | null {
  return DEVICES.find((device) => device.frames && device.motors.length === servoCount) ?? null;
}

/** A described robot by its id, as a person or an agent names it. */
export function deviceById(id: string): RobotDevice | null {
  return DEVICES.find((device) => device.id === id) ?? null;
}

export { ELROBOT_MOTOR_COUNT, SO101_MOTOR_COUNT };
