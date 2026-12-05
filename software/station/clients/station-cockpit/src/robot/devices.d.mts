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
