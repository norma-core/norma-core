import { describe, expect, it } from 'vitest';
import { wifi_lamp } from '@/api/proto.js';
import { wifiLampBrightnessCommand, wifiLampColorCommand, wifiLampJointCommand, wifiLampStopCommand } from './command-builders';
import { formatUptime, formatWifiLampCommand, ringColors, splitActions, wifiLampSignalLabel } from './values';

describe('wifi lamp values', () => {
  it('labels signals', () => {
    expect(wifiLampSignalLabel(wifi_lamp.WifiLampSignalType.WIFI_LAMP_STATE)).toBe('polled');
    expect(wifiLampSignalLabel(wifi_lamp.WifiLampSignalType.WIFI_LAMP_UNREACHABLE)).toBe('unreachable');
    expect(wifiLampSignalLabel(null)).toBe('--');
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

  it('splits safe poses from gestures', () => {
    const state = { actions: ['desk', 'rest', 'wake', 'yes'], safePoses: [{ name: 'desk' }, { name: 'rest' }] };
    expect(splitActions(state)).toEqual({ poses: ['desk', 'rest'], gestures: ['wake', 'yes'] });
  });

  it('formats commands, round-tripping through protobuf', () => {
    const roundTrip = (command: wifi_lamp.ICommand) =>
      wifi_lamp.Command.decode(wifi_lamp.Command.encode(command).finish());
    expect(formatWifiLampCommand(roundTrip({ action: { name: 'wake' } }))).toBe('action wake');
    expect(formatWifiLampCommand(roundTrip(wifiLampStopCommand()))).toBe('stop');
    expect(formatWifiLampCommand(roundTrip({ torque: { on: false } }))).toBe('torque off');
    expect(formatWifiLampCommand(roundTrip(wifiLampBrightnessCommand(0)))).toBe('light bri 0');
    expect(formatWifiLampCommand(roundTrip(wifiLampColorCommand('#FFB15C')))).toBe('light #ffb15c');
    expect(formatWifiLampCommand(roundTrip({ pose: { joints: [{ name: 'shoulder', deg: 110 }, { name: 'elbow', deg: -40.4 }] } }))).toBe('pose shoulder 110 elbow -40');
    expect(formatWifiLampCommand(roundTrip(wifiLampJointCommand('yaw', 0)))).toBe('pose yaw 0');
    expect(formatWifiLampCommand(roundTrip(wifiLampJointCommand('roll', 300.6)))).toBe('pose roll 180');
  });

  it('clamps brightness', () => {
    expect(wifiLampBrightnessCommand(300).light?.bri).toBe(255);
    expect(wifiLampBrightnessCommand(-3).light?.bri).toBe(0);
  });
});
