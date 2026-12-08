// Pure command builders (no websocket), shared by the card and the tests.
import { wifi_lamp } from '@/api/proto.js';

export const WIFI_LAMP_BRI_MAX = 255;

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

const ACTION_PREFIX = 'LAMP_ACTION_';

/** The action behind a name the lamp reports ("wake"), or null when the proto does not know it. */
export function wifiLampActionByName(name: string | null | undefined): wifi_lamp.LampAction | null {
  const action = (wifi_lamp.LampAction as Record<string, unknown>)[ACTION_PREFIX + (name ?? '').toUpperCase()];
  return typeof action === 'number' && action !== wifi_lamp.LampAction.LAMP_ACTION_STOP ? action : null;
}

/** The lamp's own name for an action: "wake"; "" for stop or an unknown number. */
export function wifiLampActionName(action: wifi_lamp.LampAction | null | undefined): string {
  const key = wifi_lamp.LampAction[action ?? wifi_lamp.LampAction.LAMP_ACTION_STOP];
  if (typeof key !== 'string' || action === wifi_lamp.LampAction.LAMP_ACTION_STOP) {
    return '';
  }
  return key.slice(ACTION_PREFIX.length).toLowerCase();
}

/** The command addressed to one lamp. */
export function wifiLampCommandFor(target: string, command: wifi_lamp.ICommand): wifi_lamp.ICommand {
  return { ...command, target };
}

export function wifiLampActionCommand(action: wifi_lamp.LampAction): wifi_lamp.ICommand {
  return { action: { action } };
}

export function wifiLampStopCommand(): wifi_lamp.ICommand {
  return { action: { action: wifi_lamp.LampAction.LAMP_ACTION_STOP } };
}

export function wifiLampTorqueCommand(on: boolean): wifi_lamp.ICommand {
  return { torque: { on } };
}

export function wifiLampModeCommand(mode: string): wifi_lamp.ICommand {
  return { light: { mode } };
}

export function wifiLampColorCommand(color: string): wifi_lamp.ICommand {
  return { light: { color: color.toLowerCase() } };
}

export function wifiLampBrightnessCommand(bri: number): wifi_lamp.ICommand {
  const value = Number.isFinite(bri) ? clamp(bri, 0, WIFI_LAMP_BRI_MAX) : 0;
  return { light: { setBri: true, bri: value } };
}

/** The lamp's joint names, base to head, as /api/pose takes them. */
export const WIFI_LAMP_JOINTS = ['yaw', 'shoulder', 'elbow', 'wrist', 'roll'] as const;
export type WifiLampJointName = (typeof WIFI_LAMP_JOINTS)[number];

export function isWifiLampJointName(name: string | null | undefined): name is WifiLampJointName {
  return (WIFI_LAMP_JOINTS as readonly string[]).includes(name ?? '');
}

/** Moves one joint; the lamp keeps the others at their target. */
export function wifiLampJointCommand(joint: WifiLampJointName, deg: number): wifi_lamp.ICommand {
  const value = Number.isFinite(deg) ? Math.round(Math.min(180, Math.max(-180, deg))) : 0;
  return { pose: { joints: [{ name: joint, deg: value }] } };
}
