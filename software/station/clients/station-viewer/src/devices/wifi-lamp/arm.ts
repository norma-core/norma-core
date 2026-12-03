import type { wifi_lamp } from '@/api/proto.js';
import type { WifiLampJointName } from './command-builders';

/** Lamp joint name (firmware, /api/lamp) -> URDF joint in nc_lamp.urdf. */
const LAMP_URDF_JOINTS: Readonly<Record<WifiLampJointName, string>> = {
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
    const urdf = (LAMP_URDF_JOINTS as Readonly<Record<string, string>>)[joint.name ?? ''];
    if (urdf && joint.ok && Number.isFinite(joint.deg)) {
      angles[urdf] = ((joint.deg ?? 0) * Math.PI) / 180;
    }
  }
  return angles;
}

/**
 * The printed lamp's look, by URDF material name: every printed part in QIDI
 * PLA Rapido Metal Blue (#4A6992), black servos, the clear window disc.
 */
export const LAMP_PRINT_LOOK: Readonly<Record<string, { color: string; metalness: number; roughness: number; opacity?: number }>> = {
  dark: { color: '#4a6992', metalness: 0.25, roughness: 0.38 },
  white: { color: '#4a6992', metalness: 0.25, roughness: 0.38 },
  servo: { color: '#141414', metalness: 0.1, roughness: 0.6 },
  clear: { color: '#dfe8f0', metalness: 0, roughness: 0.2, opacity: 0.55 },
};

/**
 * What the ring lights the window disc with: the mean of the lit pixels, scaled
 * so the brightest channel is full, or null when the ring is dark.
 */
export function ringGlow(pixels: Uint8Array | null | undefined): [number, number, number] | null {
  if (!pixels || pixels.length < 3) return null;
  let r = 0;
  let g = 0;
  let b = 0;
  let lit = 0;
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    if (pixels[i] + pixels[i + 1] + pixels[i + 2] === 0) continue;
    r += pixels[i];
    g += pixels[i + 1];
    b += pixels[i + 2];
    lit += 1;
  }
  const peak = Math.max(r, g, b);
  if (lit === 0 || peak === 0) return null;
  return [r / peak, g / peak, b / peak];
}
