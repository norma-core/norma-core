import type { wifi_lamp } from '@/api/proto.js';

/** Lamp joint name (firmware, /api/lamp) -> URDF joint in nc_lamp.urdf. */
export const LAMP_URDF_JOINTS: Readonly<Record<string, string>> = {
  yaw: 'base_yaw',
  shoulder: 'shoulder',
  elbow: 'elbow',
  wrist: 'wrist',
  roll: 'head_roll',
};

/**
 * URDF joint angles in radians from the lamp's joints. The firmware's degrees
 * follow the URDF convention, so only the unit changes. Joints the lamp did not
 * read (ok = false) are left out, keeping their last drawn angle.
 */
export function urdfJointAngles(joints: readonly wifi_lamp.IJoint[] | null | undefined): Record<string, number> {
  const angles: Record<string, number> = {};
  for (const joint of joints ?? []) {
    const urdf = LAMP_URDF_JOINTS[joint.name ?? ''];
    if (urdf && joint.ok && Number.isFinite(joint.deg)) {
      angles[urdf] = ((joint.deg ?? 0) * Math.PI) / 180;
    }
  }
  return angles;
}
