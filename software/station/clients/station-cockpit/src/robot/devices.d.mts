/** The shape of what `devices.mjs` re-exports from the web viewer's device configurations. */
export declare const ELROBOT_MOTOR_COUNT: number;
export declare const SO101_MOTOR_COUNT: number;
export declare const elrobotFollowerJointNames: ReadonlyArray<string | readonly string[]>;
export declare const so101JointNames: readonly string[];
export declare function resolveElrobotJointNames(role: 'leader' | 'follower'): ReadonlyArray<string | readonly string[]>;
export declare function resolveElrobotUrdfPath(role: 'leader' | 'follower'): string;
export declare function resolveSo101UrdfPath(role: 'leader' | 'follower'): string;
/** Where the viewer stands each robot's base, and how it turns it: the description's own frame is not upright. */
export declare const elrobotBasePos: readonly [number, number, number];
export declare const elrobotBaseRpy: readonly [number, number, number];
export declare const so101BasePos: readonly [number, number, number];
export declare const so101BaseRpy: readonly [number, number, number];
export interface DogzillaLeg {
  readonly prefix: 'FL' | 'FR' | 'RR' | 'RL';
  readonly hipSign: -1 | 1;
}
export interface DogzillaServo {
  readonly index: number;
  readonly id: number;
  readonly joint: string | null;
  readonly sign: -1 | 0 | 1;
  readonly label: string;
}
export declare const DOGZILLA_LITE_URDF: string;
export declare const DOGZILLA_SERVO_COUNT: number;
export declare const DEFAULT_SERVO_POSITIONS: readonly number[];
export declare const DEFAULT_SERVO_ANGLES: readonly number[];
export declare const DOGZILLA_LEGS: readonly DogzillaLeg[];
export declare const DOGZILLA_SERVOS: readonly DogzillaServo[];
export declare const GRIPPER_SERVO_INDEX: number;
export declare const FOOT_CENTER_X: number;
export declare const FOOT_CENTER_Y: number;
export declare const FOOT_RADIUS: number;
export declare const BODY_BELLY_HEIGHT: number;
