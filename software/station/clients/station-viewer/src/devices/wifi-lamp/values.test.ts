import { describe, expect, it } from 'vitest';
import { wifi_lamp } from '@/api/proto.js';
import { wifiLampActionCommand, wifiLampBrightnessCommand, wifiLampColorCommand, wifiLampCommandFor, wifiLampJointCommand, wifiLampStopCommand } from './command-builders';
import { SLIDER_SENT_HOLD_MS, formatUptime, formatWifiLampCommand, ringColors, sliderKeepsOwnValue, sliderShouldSend, splitActions } from './values';

describe('wifi lamp values', () => {
  it('keeps a slider where the user put it until the lamp agrees or the command fails', () => {
    const now = 100_000;
    const idle = { dragging: false, sent: null, reported: 30, failed: false, now };
    const sent = { value: 50, at: now - 1000 };
    // A poll in the middle of a drag must not take the thumb away.
    expect(sliderKeepsOwnValue({ ...idle, dragging: true })).toBe(true);
    expect(sliderKeepsOwnValue(idle)).toBe(false);
    // Released: held while the lamp still reports the old target.
    expect(sliderKeepsOwnValue({ ...idle, sent })).toBe(true);
    expect(sliderKeepsOwnValue({ ...idle, sent, reported: 50 })).toBe(false);
    // A refused move goes back at once, a lost reply after the hold.
    expect(sliderKeepsOwnValue({ ...idle, sent, failed: true })).toBe(false);
    expect(sliderKeepsOwnValue({ ...idle, sent: { value: 50, at: now - SLIDER_SENT_HOLD_MS } })).toBe(false);
  });

  it('sends a released slider value unless it repeats the newest command', () => {
    const pending = { value: 30, at: 100_000 };
    expect(sliderShouldSend({ draft: null, sent: null, reported: 0 })).toBe(false);
    expect(sliderShouldSend({ draft: 30, sent: null, reported: 0 })).toBe(true);
    // Nothing pending: the lamp already has this value.
    expect(sliderShouldSend({ draft: 0, sent: null, reported: 0 })).toBe(false);
    // A release followed by a blur must not send the value twice.
    expect(sliderShouldSend({ draft: 30, sent: pending, reported: 0 })).toBe(false);
    // Back to what the lamp still reports while 30 is on its way: 0 must follow it.
    expect(sliderShouldSend({ draft: 0, sent: pending, reported: 0 })).toBe(true);
  });

  it('turns ring bytes into colours', () => {
    expect(ringColors(new Uint8Array([0, 10, 9, 255, 0, 16, 7]))).toEqual(['rgb(0, 10, 9)', 'rgb(255, 0, 16)']);
    expect(ringColors(undefined)).toEqual([]);
  });

  it('formats uptime', () => {
    expect(formatUptime(42)).toBe('42 s');
    expect(formatUptime(623)).toBe('10 min');
    expect(formatUptime(3 * 3600 + 120)).toBe('3 h 2 min');
    expect(formatUptime(50 * 3600)).toBe('2 d 2 h');
  });

  it('splits safe poses from gestures and drops actions the proto does not know', () => {
    const state = { actions: ['desk', 'rest', 'wake', 'dance', 'stop', 'yes'], safePoses: [{ name: 'desk' }, { name: 'rest' }] };
    const Action = wifi_lamp.LampAction;
    expect(splitActions(state)).toEqual({
      poses: [{ name: 'desk', action: Action.LAMP_ACTION_DESK }, { name: 'rest', action: Action.LAMP_ACTION_REST }],
      gestures: [{ name: 'wake', action: Action.LAMP_ACTION_WAKE }, { name: 'yes', action: Action.LAMP_ACTION_YES }],
    });
  });

  it('formats commands, round-tripping through protobuf', () => {
    const roundTrip = (command: wifi_lamp.ICommand) =>
      wifi_lamp.Command.decode(wifi_lamp.Command.encode(command).finish());
    expect(formatWifiLampCommand(roundTrip(wifiLampActionCommand(wifi_lamp.LampAction.LAMP_ACTION_WAKE)))).toBe('action wake');
    expect(formatWifiLampCommand(roundTrip(wifiLampStopCommand()))).toBe('stop');
    expect(formatWifiLampCommand(roundTrip({ torque: { on: false } }))).toBe('torque off');
    expect(formatWifiLampCommand(roundTrip(wifiLampBrightnessCommand(0)))).toBe('light bri 0');
    expect(formatWifiLampCommand(roundTrip(wifiLampColorCommand('#FFB15C')))).toBe('light #ffb15c');
    expect(formatWifiLampCommand(roundTrip({ pose: { joints: [{ name: 'shoulder', deg: 110 }, { name: 'elbow', deg: -40.4 }] } }))).toBe('pose shoulder 110 elbow -40');
    expect(formatWifiLampCommand(roundTrip(wifiLampJointCommand('yaw', 0)))).toBe('pose yaw 0');
    expect(formatWifiLampCommand(roundTrip(wifiLampJointCommand('roll', 300.6)))).toBe('pose roll 180');
  });

  it('addresses a command to one lamp and keeps its payload', () => {
    const sent = wifi_lamp.Command.decode(
      wifi_lamp.Command.encode(wifiLampCommandFor('192.168.0.57', wifiLampBrightnessCommand(40))).finish(),
    );
    expect(sent.target).toBe('192.168.0.57');
    expect(formatWifiLampCommand(sent)).toBe('light bri 40');
  });

  it('clamps brightness', () => {
    expect(wifiLampBrightnessCommand(300).light?.bri).toBe(255);
    expect(wifiLampBrightnessCommand(-3).light?.bri).toBe(0);
  });
});
