import { wifi_lamp } from '@/api/proto.js';
import { wifiLampActionByName, wifiLampActionName } from './command-builders';

export function wifiLampSignalLabel(signalType: wifi_lamp.WifiLampSignalType | null | undefined): string {
  switch (signalType) {
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_STATE:
      return 'polled';
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND:
      return 'sending';
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_SUCCESS:
      return 'done';
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_REJECTED:
      return 'rejected';
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_FAILED:
      return 'failed';
    case wifi_lamp.WifiLampSignalType.WIFI_LAMP_UNREACHABLE:
      return 'unreachable';
    default:
      return '--';
  }
}

export function isWifiLampFailure(signalType: wifi_lamp.WifiLampSignalType | null | undefined): boolean {
  return signalType === wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_FAILED
    || signalType === wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND_REJECTED
    || signalType === wifi_lamp.WifiLampSignalType.WIFI_LAMP_UNREACHABLE;
}

/** A slider value that was sent and that the lamp has not reported yet. */
export interface SentSliderValue {
  value: number;
  /** Date.now() when it was sent. */
  at: number;
}

/** How long a sent value holds the slider while the lamp has not reported it. */
export const SLIDER_SENT_HOLD_MS = 6000;

/**
 * Whether a slider keeps its own value when a new lamp entry arrives, instead
 * of going back to the reported one: always while it is being dragged, and
 * after the release until the lamp reports the sent value, the command fails
 * or the hold runs out.
 */
export function sliderKeepsOwnValue(slider: {
  dragging: boolean;
  sent: SentSliderValue | null;
  reported: number;
  /** The new entry says a command failed or was rejected. */
  failed: boolean;
  now: number;
}): boolean {
  if (slider.dragging) {
    return true;
  }
  const { sent } = slider;
  return !!sent && !slider.failed && sent.value !== slider.reported && slider.now - sent.at < SLIDER_SENT_HOLD_MS;
}

/**
 * Whether a released slider value is sent. It is compared with the newest
 * command while one is on its way, and with the reported value otherwise: a
 * return to what the lamp still reports must follow the command sent before it.
 */
export function sliderShouldSend(slider: {
  /** The slider's own value, null when it has none. */
  draft: number | null;
  sent: SentSliderValue | null;
  reported: number;
}): boolean {
  const { draft, sent, reported } = slider;
  return draft !== null && draft !== (sent ? sent.value : reported);
}

/** CSS colours of the ring pixels, 3 bytes (RGB) per LED. */
export function ringColors(pixels: Uint8Array | null | undefined): string[] {
  if (!pixels) {
    return [];
  }
  const colors: string[] = [];
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    colors.push(`rgb(${pixels[i]}, ${pixels[i + 1]}, ${pixels[i + 2]})`);
  }
  return colors;
}

/** "1 h 23 min", "5 min", "42 s". */
export function formatUptime(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  if (s < 60) {
    return `${s} s`;
  }
  const minutes = Math.floor(s / 60);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return `${hours} h ${minutes % 60} min`;
  }
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

export interface LampActionButton {
  name: string;
  action: wifi_lamp.LampAction;
}

/**
 * Gestures are the actions that are not safe poses. An action the lamp reports
 * but the proto does not know is left out: it could not be sent.
 */
export function splitActions(state: wifi_lamp.ILampState | null | undefined): { poses: LampActionButton[]; gestures: LampActionButton[] } {
  const poseNames = new Set((state?.safePoses ?? []).map((pose) => pose.name ?? ''));
  const known: LampActionButton[] = [];
  for (const name of state?.actions ?? []) {
    const action = wifiLampActionByName(name);
    if (action !== null) {
      known.push({ name, action });
    }
  }
  return {
    poses: known.filter(({ name }) => poseNames.has(name)),
    gestures: known.filter(({ name }) => !poseNames.has(name)),
  };
}

/** One line for a command: "action wake", "torque off", "light breathe #ffb15c bri 100", "pose yaw 0 shoulder 110". */
export function formatWifiLampCommand(command: wifi_lamp.ICommand | null | undefined): string {
  if (!command) {
    return '--';
  }
  if (command.action) {
    const name = wifiLampActionName(command.action.action);
    return name ? `action ${name}` : 'stop';
  }
  if (command.torque) {
    return `torque ${command.torque.on ? 'on' : 'off'}`;
  }
  if (command.light) {
    const light = command.light;
    const parts = ['light'];
    if (light.mode) parts.push(light.mode);
    if (light.color) parts.push(light.color);
    if (light.setBri) parts.push(`bri ${light.bri ?? 0}`);
    if (light.spd) parts.push(`spd ${light.spd}`);
    return parts.join(' ');
  }
  if (command.pose) {
    const p = command.pose;
    const parts = (p.joints ?? []).map((joint) => `${joint.name || '?'} ${Math.round(joint.deg ?? 0)}`);
    if (p.speed) parts.push(`speed ${p.speed}`);
    return parts.length > 0 ? `pose ${parts.join(' ')}` : 'pose (empty)';
  }
  return 'empty command';
}

/** One line for a recorded state: "torque on · wake · mood 100". */
export function formatWifiLampSummary(state: wifi_lamp.ILampState | null | undefined): string {
  if (!state) {
    return 'no state';
  }
  const parts = [`torque ${state.torque ? 'on' : 'off'}`];
  if (state.action) {
    parts.push(state.action);
  } else if (state.inSafePose) {
    parts.push('safe pose');
  }
  const light = state.light;
  if (light?.mode) {
    parts.push(`${light.mode} ${light.bri ?? 0}`);
  }
  return parts.join(' · ');
}

/** "0.6 / 109.8 / -40.0 / -29.8 / 0.0" in joint order. */
export function formatJointAngles(joints: wifi_lamp.IJoint[] | null | undefined): string {
  return (joints ?? []).map((joint) => (joint.deg ?? 0).toFixed(1)).join(' / ');
}
