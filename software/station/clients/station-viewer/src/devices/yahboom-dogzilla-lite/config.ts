export const DOGZILLA_LITE_URDF = 'devices/yahboom-dogzilla-lite/lite3.urdf';

export const DOGZILLA_SERVO_COUNT = 15;

export const DEFAULT_SERVO_POSITIONS: readonly number[] = [
  128, 200, 110, 128, 200, 110, 128, 200, 110, 128, 200, 110,
  0, 255, 0,
];

export const DEFAULT_SERVO_ANGLES: readonly number[] = [
  -10, 55, 0, -10, 55, 0, -10, 55, 0, -10, 55, 0,
  0, 70, -85,
];

export interface DogzillaLeg {
  readonly prefix: 'FL' | 'FR' | 'RR' | 'RL';
  readonly hipSign: -1 | 1;
}

export const DOGZILLA_LEGS: readonly DogzillaLeg[] = [
  { prefix: 'FL', hipSign: -1 },
  { prefix: 'FR', hipSign: 1 },
  { prefix: 'RR', hipSign: 1 },
  { prefix: 'RL', hipSign: -1 },
];

export interface DogzillaServo {
  readonly index: number;
  readonly id: number;
  readonly joint: string | null;
  readonly sign: -1 | 0 | 1;
  readonly label: string;
}

/**
 * The 15 servos in driver order (`servo_positions` and `servo_angles`), mapped
 * to their URDF joints and signs. A joint's value in radians is
 * `sign * angle * Math.PI / 180`; index 12 (servo 51) is the gripper's raw
 * position (0 open to 255 closed), which drives no joint in the URDF.
 */
export const DOGZILLA_SERVOS: readonly DogzillaServo[] = [
  { index: 0, id: 11, joint: 'FL_shank_joint', sign: -1, label: 'FL shank' },
  { index: 1, id: 12, joint: 'FL_thigh_joint', sign: 1, label: 'FL thigh' },
  { index: 2, id: 13, joint: 'FL_hip_joint', sign: -1, label: 'FL hip' },
  { index: 3, id: 21, joint: 'FR_shank_joint', sign: -1, label: 'FR shank' },
  { index: 4, id: 22, joint: 'FR_thigh_joint', sign: 1, label: 'FR thigh' },
  { index: 5, id: 23, joint: 'FR_hip_joint', sign: 1, label: 'FR hip' },
  { index: 6, id: 31, joint: 'RR_shank_joint', sign: -1, label: 'RR shank' },
  { index: 7, id: 32, joint: 'RR_thigh_joint', sign: 1, label: 'RR thigh' },
  { index: 8, id: 33, joint: 'RR_hip_joint', sign: 1, label: 'RR hip' },
  { index: 9, id: 41, joint: 'RL_shank_joint', sign: -1, label: 'RL shank' },
  { index: 10, id: 42, joint: 'RL_thigh_joint', sign: 1, label: 'RL thigh' },
  { index: 11, id: 43, joint: 'RL_hip_joint', sign: -1, label: 'RL hip' },
  { index: 12, id: 51, joint: null, sign: 0, label: 'gripper' },
  { index: 13, id: 52, joint: 'forearm_joint', sign: 1, label: 'forearm' },
  { index: 14, id: 53, joint: 'mainarm_joint', sign: 1, label: 'mainarm' },
];

export const GRIPPER_SERVO_INDEX = 12;
export const FOREARM_SERVO_INDEX = 13;
export const MAIN_ARM_SERVO_INDEX = 14;

/** Foot geometry in each shank's own frame, used to place the body at its height above the floor. */
export const FOOT_CENTER_X = 0.0675;
export const FOOT_CENTER_Y = 0.0167;
export const FOOT_RADIUS = 0.0083;
export const BODY_BELLY_HEIGHT = 0.022;
