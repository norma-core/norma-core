import { DEVICES, type RobotDevice } from '../robot/identify.ts';

/**
 * The robots the console knows, and what tells one from another on a bus. A
 * bus says how many servos are on it and what voltage they run on, and that is
 * all: the arms each come as a leader and a follower, told apart by voltage,
 * and the lamp is one of a kind.
 */

export type RobotModel = 'so101' | 'elrobot' | 'lamp';
/** An arm's place in a pair: the one a hand moves, or the one that follows it. The lamp is neither. */
export type Role = 'leader' | 'follower' | 'standalone';
/** Where what is known about a thing came from. */
export type Origin = 'station' | 'default' | 'config';

export const MODELS: Readonly<Record<RobotModel, { readonly label: string; readonly servos: number; readonly roles: readonly Role[] }>> = {
  so101: { label: 'SO-101', servos: 6, roles: ['leader', 'follower'] },
  elrobot: { label: 'ElRobot', servos: 8, roles: ['leader', 'follower'] },
  lamp: { label: 'Lamp', servos: 5, roles: ['standalone'] },
};

/** The model with exactly this many servos, where one does. */
export function modelByServos(servos: number): RobotModel | null {
  return (Object.entries(MODELS).find(([, model]) => model.servos === servos)?.[0] as RobotModel | undefined) ?? null;
}

/**
 * A follower's servos run from 12 V and a leader's from 5 V, so anything
 * under this, in tenths of a volt, is a leader. It works before any mirroring
 * is configured, which is why the web viewer reads it too.
 */
export const LEADER_BELOW_DECIVOLTS = 90;

/** An arm's role from the voltage its servos report; null without a reading. */
export function roleByVoltage(voltageDecivolts: number | null): 'leader' | 'follower' | null {
  if (voltageDecivolts === null) {
    return null;
  }
  return voltageDecivolts < LEADER_BELOW_DECIVOLTS ? 'leader' : 'follower';
}

/** The lamp the repository describes under hardware/lamp: five servos on one bus, ids 1 at the base to 5 at the head. */
export const LAMP: RobotDevice = {
  id: 'lamp',
  label: 'Lamp',
  // Where the station serves it, beside the arms' descriptions.
  urdf: 'devices/lamp/nc_lamp.urdf',
  motors: ['base_yaw', 'shoulder', 'elbow', 'wrist', 'head_roll'].map((name) => [{ name }]),
  links: ['base_link', 'turntable', 'upper_arm', 'forearm', 'neck', 'head'],
  // Its description stands it the robotics way, z upwards, on its base's underside at the origin; its head reaches out along +x.
  stand: { at: [0, 0, 0], up: [0, 0, 1], front: [1, 0, 0] },
  // Its light shines out of the shade's opening, along the head's -z.
  point: { link: 'head', axis: [0, 0, -1], word: 'light', axisSaid: '-z' },
  frames: false,
};

/** The console's description of a model in a role, where it has one. */
export function deviceForModel(model: RobotModel | 'unknown' | 'none', role: Role | null): RobotDevice | null {
  if (model === 'lamp') {
    return role === null || role === 'standalone' ? LAMP : null;
  }
  if (model === 'so101' || model === 'elrobot') {
    return role === 'leader' || role === 'follower' ? (DEVICES.find((device) => device.id === `${model}-${role}`) ?? null) : null;
  }
  return null;
}
