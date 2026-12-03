import { useEffect, useId, useRef, useState } from 'react';
import { wifi_lamp } from '@/api/proto.js';
import DeviceMetricPill from '@/components/DeviceMetricPill';
import DeviceStatusBadge from '@/components/DeviceStatusBadge';
import DeviceWidgetShell from '@/components/DeviceWidgetShell';
import LampArm3D from './LampArm3D';
import Ring from './Ring';
import {
  WIFI_LAMP_BRI_MAX,
  isWifiLampJointName,
  sendWifiLampCommand,
  wifiLampActionCommand,
  wifiLampBrightnessCommand,
  wifiLampColorCommand,
  wifiLampJointCommand,
  wifiLampModeCommand,
  wifiLampStopCommand,
  wifiLampTorqueCommand,
} from '../commands';
import {
  formatUptime,
  isWifiLampFailure,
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

/** How long a sent value holds the slider while the lamp has not reported it. */
const SENT_HOLD_MS = 6000;

/**
 * A slider's local value while it is dragged and until the lamp reports it.
 * `commit` sends each value once, so a release followed by a blur does not
 * send it twice, and a poll in between does not snap the slider back.
 */
function useSliderDraft(reported: number, stateKey: string, onSend: (value: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const sent = useRef<{ value: number; at: number } | null>(null);
  useEffect(() => {
    const pending = sent.current;
    if (pending && pending.value !== reported && Date.now() - pending.at < SENT_HOLD_MS) return;
    sent.current = null;
    setDraft(null);
  }, [stateKey, reported]);
  const commit = () => {
    if (draft === null || draft === reported || draft === sent.current?.value) return;
    sent.current = { value: draft, at: Date.now() };
    onSend(draft);
  };
  return { shown: draft ?? reported, setDraft, commit };
}

function BrightnessSlider({ value, stateKey, disabled }: { value: number; stateKey: string; disabled: boolean }) {
  const id = useId();
  const { shown, setDraft, commit } = useSliderDraft(value, stateKey, (bri) => send(wifiLampBrightnessCommand(bri)));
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

function JointSlider({ joint, stateKey, disabled }: { joint: wifi_lamp.IJoint; stateKey: string; disabled: boolean }) {
  const id = useId();
  const name = joint.name ?? '';
  const min = Math.round(joint.min ?? -90);
  const max = Math.round(joint.max ?? 90);
  const target = Math.round(joint.target ?? 0);
  const { shown, setDraft, commit } = useSliderDraft(target, stateKey, (deg) => {
    if (isWifiLampJointName(name)) send(wifiLampJointCommand(name, deg));
  });
  return (
    <div className={`min-w-0 ${joint.ok ? '' : 'text-accent-critical'}`}>
      <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] uppercase text-text-label">
        <label htmlFor={id}>{name || `#${joint.id ?? '?'}`}{joint.ok ? '' : ' · no reply'}</label>
        <span className="font-mono text-xs normal-case text-text-primary" title="target → measured">
          {shown}° <span className="text-text-muted">→ {(joint.deg ?? 0).toFixed(1)}°</span>
          <span className="ml-1.5 text-text-muted">{joint.temp ?? 0}°C {joint.ma ?? 0} mA</span>
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="w-full"
        min={min}
        max={max}
        step={1}
        value={Math.min(max, Math.max(min, shown))}
        disabled={disabled || !isWifiLampJointName(name)}
        onChange={(event) => setDraft(event.currentTarget.valueAsNumber)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  );
}

function Joints({ joints, stateKey, disabled }: { joints: wifi_lamp.IJoint[]; stateKey: string; disabled: boolean }) {
  if (joints.length === 0) {
    return null;
  }
  return (
    <div className="grid grid-cols-1 gap-1">
      {joints.map((joint) => (
        <JointSlider key={joint.id ?? joint.name} joint={joint} stateKey={stateKey} disabled={disabled} />
      ))}
    </div>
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
                    if (event.currentTarget.value !== light?.color?.toLowerCase()) {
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
            <LampArm3D joints={state.joints ?? []} pixels={light?.pixels} />
            <div className="mt-1.5 mb-1 text-[10px] uppercase text-text-label">
              Joints{!state.torque && <span className="normal-case text-text-muted"> · turn torque on to move</span>}
            </div>
            <Joints joints={state.joints ?? []} stateKey={stateKeyRef.current} disabled={disabled || !state.torque} />
          </div>
        </div>
      )}
    </DeviceWidgetShell>
  );
}

export default WifiLampLiveView;
