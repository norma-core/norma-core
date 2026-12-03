// Pure command builders (no websocket), shared by the card and the tests.
import { wifi_lamp } from '@/api/proto.js';

export const WIFI_LAMP_BRI_MAX = 255;

function clamp(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

export function wifiLampActionCommand(name: string): wifi_lamp.ICommand {
  return { action: name };
}

export function wifiLampStopCommand(): wifi_lamp.ICommand {
  return { action: '' };
}

export function wifiLampTorqueCommand(on: boolean): wifi_lamp.ICommand {
  return { torque: on };
}

export function wifiLampModeCommand(mode: string): wifi_lamp.ICommand {
  return { light: { mode } };
}

export function wifiLampColorCommand(color: string): wifi_lamp.ICommand {
  return { light: { color: color.toLowerCase() } };
}

export function wifiLampBrightnessCommand(bri: number): wifi_lamp.ICommand {
  const value = Number.isFinite(bri) ? clamp(bri, 0, WIFI_LAMP_BRI_MAX) : 0;
  return { light: { hasBri: true, bri: value } };
}
