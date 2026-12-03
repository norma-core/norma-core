import { useEffect, useId, useRef, useState } from 'react';
import { wifi_lamp } from '@/api/proto.js';
import DeviceMetricPill from '@/components/DeviceMetricPill';
import DeviceStatusBadge from '@/components/DeviceStatusBadge';
import DeviceWidgetShell from '@/components/DeviceWidgetShell';
import {
  WIFI_LAMP_BRI_MAX,
  sendWifiLampCommand,
  wifiLampActionCommand,
  wifiLampBrightnessCommand,
  wifiLampColorCommand,
  wifiLampModeCommand,
  wifiLampStopCommand,
  wifiLampTorqueCommand,
} from '../commands';
import {
  formatUptime,
  isWifiLampFailure,
  ringColors,
  splitActions,
  wifiLampSignalLabel,
} from '../values';

export interface WifiLampLiveViewProps {
  rx?: wifi_lamp.IRxEnvelope;
}

const BUTTON =
  'inline-flex h-6 items-center justify-center rounded border px-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const PLAIN = `${BUTTON} border-border-subtle text-text-secondary hover:bg-surface-tertiary`;

function send(command: wifi_lamp.ICommand) {
  sendWifiLampCommand(command).catch((error: unknown) => {
    console.error('Failed to send lamp command:', error);
  });
}

function Ring({ pixels }: { pixels: Uint8Array | null | undefined }) {
  const colors = ringColors(pixels);
  if (colors.length === 0) {
    return null;
  }
  const size = 64;
  const radius = 26;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0" aria-label="LED ring">
      <circle cx={size / 2} cy={size / 2} r={radius + 4} fill="#111" />
      {colors.map((color, led) => {
        const a = (led / colors.length) * 2 * Math.PI - Math.PI / 2;
        return (
          <circle
            // The LED number is the pixel's identity on the ring.
            key={`led-${led}`}
            cx={size / 2 + radius * Math.cos(a)}
            cy={size / 2 + radius * Math.sin(a)}
            r={1.9}
            fill={color}
          />
        );
      })}
    </svg>
  );
}

function BrightnessSlider({ value, stateKey, disabled }: { value: number; stateKey: string; disabled: boolean }) {
  const id = useId();
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [stateKey]);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) {
      send(wifiLampBrightnessCommand(draft));
    }
  };
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-0.5 flex items-center justify-between text-[10px] uppercase text-text-label">
        <label htmlFor={id}>Brightness</label>
        <span className="font-mono text-xs normal-case text-text-primary">{shown}</span>
      </div>
      <input
        id={id}
        type="range"
        className="w-full"
        min={0}
        max={WIFI_LAMP_BRI_MAX}
        step={1}
        value={shown}
        disabled={disabled}
        onChange={(event) => setDraft(event.currentTarget.valueAsNumber)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  );
}

function Joints({ joints }: { joints: wifi_lamp.IJoint[] }) {
  if (joints.length === 0) {
    return null;
  }
  return (
    <table className="w-full text-[11px]">
      <thead>
        <tr className="text-[10px] uppercase text-text-label">
          <th className="text-left font-normal">Joint</th>
          <th className="text-right font-normal">Deg</th>
          <th className="text-right font-normal">Target</th>
          <th className="text-right font-normal">°C</th>
          <th className="text-right font-normal">mA</th>
        </tr>
      </thead>
      <tbody className="font-mono text-text-primary">
        {joints.map((joint) => (
          <tr key={joint.id ?? joint.name} className={joint.ok ? '' : 'text-accent-critical'}>
            <td className="font-sans">{joint.name || `#${joint.id ?? '?'}`}</td>
            <td className="text-right">{(joint.deg ?? 0).toFixed(1)}</td>
            <td className="text-right text-text-muted">{(joint.target ?? 0).toFixed(0)}</td>
            <td className="text-right">{joint.temp ?? 0}</td>
            <td className="text-right">{joint.ma ?? 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WifiLampLiveView({ rx }: WifiLampLiveViewProps) {
  const state = rx?.state ?? null;
  const light = state?.light ?? null;
  const online = !!rx?.online;
  const signal = rx?.signalType ?? null;
  const disabled = !online;
  // A command echo still carries the old state: keep a released slider where it
  // was until the reply (or a poll) arrives.
  const stateKeyRef = useRef('');
  if (signal !== wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND) {
    stateKeyRef.current = `${rx?.monotonicStampNs?.toString() ?? ''}:${signal ?? ''}`;
  }
  const { poses, gestures } = splitActions(state);
  const moving = !!state?.action;

  return (
    <DeviceWidgetShell title="Lamp" subtitle={rx?.address || '--'} error={rx?.error || null}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <DeviceStatusBadge tone={online ? 'success' : 'critical'}>{online ? 'online' : 'offline'}</DeviceStatusBadge>
        <DeviceMetricPill
          label="Last"
          value={wifiLampSignalLabel(signal)}
          tone={isWifiLampFailure(signal) ? 'text-accent-warning' : 'text-accent-data'}
        />
        {state && (
          <>
            <DeviceMetricPill label="RSSI" value={`${state.wifiRssi ?? 0} dBm`} tone="text-text-primary" />
            <DeviceMetricPill label="Chip" value={`${(state.chipTemp ?? 0).toFixed(0)} °C`} tone="text-text-primary" />
            <DeviceMetricPill label="Up" value={formatUptime(state.uptimeS)} tone="text-text-primary" />
          </>
        )}
      </div>

      {!state ? (
        <div className="text-xs text-text-muted">No state yet</div>
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          <div className="flex items-center gap-2 rounded bg-surface-primary/70 px-2 py-1.5">
            <Ring pixels={light?.pixels} />
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
              <div className="flex items-center gap-1.5">
                <select
                  className="h-6 min-w-0 flex-1 rounded border border-border-subtle bg-surface-primary text-xs text-text-primary"
                  value={light?.mode ?? ''}
                  disabled={disabled}
                  aria-label="Light mode"
                  onChange={(event) => send(wifiLampModeCommand(event.currentTarget.value))}
                >
                  {(light?.modes ?? []).map((mode) => (
                    <option key={mode} value={mode}>{mode}</option>
                  ))}
                </select>
                <input
                  type="color"
                  className="h-6 w-8 shrink-0 cursor-pointer rounded border border-border-subtle bg-transparent"
                  // Uncontrolled: React's onChange fires on every drag in the picker; the
                  // pick is sent once on blur, and a new lamp colour re-mounts the input.
                  key={light?.color ?? ''}
                  defaultValue={/^#[0-9a-f]{6}$/i.test(light?.color ?? '') ? light?.color ?? '#000000' : '#000000'}
                  disabled={disabled}
                  aria-label="Light colour"
                  onBlur={(event) => {
                    if (event.currentTarget.value !== light?.color) {
                      send(wifiLampColorCommand(event.currentTarget.value));
                    }
                  }}
                />
              </div>
              <BrightnessSlider value={light?.bri ?? 0} stateKey={stateKeyRef.current} disabled={disabled} />
            </div>
          </div>

          <div className="rounded bg-surface-primary/70 px-2 py-1.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase text-text-label">
                Motion {moving ? <span className="normal-case text-accent-data">· {state.action}</span> : null}
              </span>
              <div className="flex gap-1">
                {moving && (
                  <button type="button" disabled={disabled} className={PLAIN} onClick={() => send(wifiLampStopCommand())}>
                    Stop
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={!!state.torque}
                  title={state.torque ? 'Motors hold the pose' : 'Motors off'}
                  onClick={() => send(wifiLampTorqueCommand(!state.torque))}
                  className={`${BUTTON} min-w-16 ${state.torque
                    ? 'border-accent-warning bg-accent-warning/20 text-accent-warning hover:bg-accent-warning/30'
                    : 'border-border-subtle text-text-muted hover:bg-surface-tertiary'}`}
                >
                  {state.torque ? 'Torque on' : 'Torque off'}
                </button>
              </div>
            </div>
            {poses.length > 0 && (
              <div className="mb-1 flex flex-wrap gap-1" aria-label="Safe poses">
                {poses.map((name) => (
                  <button key={name} type="button" disabled={disabled} className={PLAIN} onClick={() => send(wifiLampActionCommand(name))}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            {gestures.length > 0 && (
              <div className="flex flex-wrap gap-1" aria-label="Gestures">
                {gestures.map((name) => (
                  <button
                    key={name}
                    type="button"
                    disabled={disabled}
                    className={`${BUTTON} border-border-subtle text-accent-data hover:bg-surface-tertiary`}
                    onClick={() => send(wifiLampActionCommand(name))}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded bg-surface-primary/70 px-2 py-1.5">
            <Joints joints={state.joints ?? []} />
          </div>
        </div>
      )}
    </DeviceWidgetShell>
  );
}

export default WifiLampLiveView;
