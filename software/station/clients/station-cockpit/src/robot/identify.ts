import {
  ELROBOT_MOTOR_COUNT,
  SO101_MOTOR_COUNT,
  elrobotBasePos,
  elrobotBaseRpy,
  resolveElrobotJointNames,
  resolveElrobotUrdfPath,
  resolveSo101UrdfPath,
  so101BasePos,
  so101BaseRpy,
  so101JointNames,
} from './devices.mjs';
import type { Pose } from './urdf.ts';

/** How a servo drives one joint of the description: straight across its range, or the other way about. */
export interface DrivenJoint {
  readonly name: string;
  /** True where the joint runs from its upper limit downwards as the servo runs upwards. */
  readonly mirror?: boolean;
}

/** The joints each servo drives, in servo order: one, or the several it moves together. */
export type Drives = readonly (readonly DrivenJoint[])[];

/** A robot the console knows how to draw: where its description is, which joints each servo drives, and how it stands. */
export interface RobotDevice {
  readonly id: string;
  readonly label: string;
  /** Its URDF, where the station serves its web interface. */
  readonly urdf: string;
  readonly motors: Drives;
  /**
   * The links of its description, from the base outwards along the arm; the
   * first is the root, which every other hangs from. Something may be fixed
   * to any of them (`hud/robot.ts`, `mount`): a camera, say.
   */
  readonly links: readonly string[];
  /** How the robot stands in its own scene: where its base is, and how the description's frame is turned upright. */
  readonly base: Pose;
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

/** Every robot the web viewer describes. */
export const DEVICES: readonly RobotDevice[] = [
  {
    id: 'so101-follower',
    label: 'SO-101',
    urdf: resolveSo101UrdfPath('follower'),
    motors: straight(so101JointNames),
    links: [...SO101_LINKS, 'moving_jaw_so101_v1'],
    base: { xyz: so101BasePos, rpy: so101BaseRpy },
    frames: true,
  },
  {
    id: 'so101-leader',
    label: 'SO-101 leader',
    urdf: resolveSo101UrdfPath('leader'),
    motors: straight(so101JointNames),
    links: [...SO101_LINKS, 'leader_trigger_so101_scale_1_1000'],
    base: { xyz: so101BasePos, rpy: so101BaseRpy },
    frames: false,
  },
  {
    id: 'elrobot-follower',
    label: 'ElRobot',
    urdf: resolveElrobotUrdfPath('follower'),
    motors: [...straight(resolveElrobotJointNames('follower').slice(0, 7) as readonly string[]), GRIPPER],
    links: [...ELROBOT_ARM, 'Gripper_Base_v1_1', 'ST3215_8_v1_1', 'Gripper_Gear_v1_1', 'Gripper_Jaw_01_v1_1', 'Gripper_Jaw_02_v1_1'],
    base: { xyz: elrobotBasePos, rpy: elrobotBaseRpy },
    frames: true,
  },
  {
    id: 'elrobot-leader',
    label: 'ElRobot leader',
    // The leader's last servo works a trigger in place of the gripper.
    urdf: resolveElrobotUrdfPath('leader'),
    motors: straight(resolveElrobotJointNames('leader') as readonly string[]),
    links: [...ELROBOT_ARM, 'Wrist_Roll_SO101_1', 'Trigger_SO101_1'],
    base: { xyz: elrobotBasePos, rpy: elrobotBaseRpy },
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
