import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { wifi_lamp } from '@/api/proto.js';
import WifiLampExpanded from './WifiLampExpanded';

// WebGL does not run here; the 3D view has its own mapping test (arm.test.ts).
vi.mock('@/devices/wifi-lamp/ui/LampArm3D', () => ({ default: () => null }));
import { formatJointAngles, formatWifiLampSummary } from '@/devices/wifi-lamp/values';

const Signal = wifi_lamp.WifiLampSignalType;

function decodeRx(rx: wifi_lamp.IRxEnvelope) {
  return wifi_lamp.RxEnvelope.decode(wifi_lamp.RxEnvelope.encode(rx).finish());
}

const STATE: wifi_lamp.ILampState = {
  torque: true,
  action: 'wake',
  joints: [
    { name: 'yaw', id: 1, ok: true, deg: 0.6, target: 0, min: -90, max: 90, temp: 31, ma: 13 },
    { name: 'shoulder', id: 2, ok: false, deg: 109.8, target: 110, min: 35, max: 135 },
  ],
  light: { mode: 'mood', color: '#ffb15c', bri: 100, pixels: Uint8Array.of(255, 0, 0, 0, 255, 0) },
  wifiSsid: 'IKT',
  wifiRssi: -65,
  uptimeS: 623,
  appVersion: '1.0',
};

describe('WifiLampExpanded', () => {
  it('shows the state, the command, the light and every joint', () => {
    const html = renderToStaticMarkup(createElement(WifiLampExpanded, { data: decodeRx({
      signalType: Signal.WIFI_LAMP_COMMAND_SUCCESS,
      address: 'http://192.168.0.56',
      online: true,
      state: STATE,
      command: { commandId: Uint8Array.of(0, 7), command: { action: { action: wifi_lamp.LampAction.LAMP_ACTION_WAKE } } },
    }) }));

    expect(html).toContain('Lamp online');
    expect(html).toContain('done');
    expect(html).toContain('http://192.168.0.56');
    expect(html).toContain('action wake');
    expect(html).toContain('0007');
    expect(html).toContain('#ffb15c');
    expect(html).toContain('shoulder');
    expect(html).toContain('no reply');
    expect(html).toContain('109.8');
    expect(html).toContain('10 min');
    expect(html).toContain('rgb(255, 0, 0)');
  });

  it('shows an unreachable lamp with its error and last state', () => {
    const html = renderToStaticMarkup(createElement(WifiLampExpanded, { data: decodeRx({
      signalType: Signal.WIFI_LAMP_UNREACHABLE,
      online: false,
      error: 'http://192.168.0.56 did not answer within 5 s',
    }) }));
    expect(html).toContain('Lamp offline');
    expect(html).toContain('unreachable');
    expect(html).toContain('did not answer');
    expect(html).toContain('No state yet');
  });

  it('shows a TX entry as its command', () => {
    const tx = wifi_lamp.TxEnvelope.decode(wifi_lamp.TxEnvelope.encode({ command: { torque: { on: false } } }).finish());
    const html = renderToStaticMarkup(createElement(WifiLampExpanded, { data: tx }));
    expect(html).toContain('torque off');
  });

  it('formats the one-line summary', () => {
    expect(formatWifiLampSummary(STATE)).toBe('torque on · wake · mood 100');
    expect(formatWifiLampSummary({ torque: false, inSafePose: true })).toBe('torque off · safe pose');
    expect(formatWifiLampSummary(null)).toBe('no state');
    expect(formatJointAngles(STATE.joints)).toBe('0.6 / 109.8');
  });
});
