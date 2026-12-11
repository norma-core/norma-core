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
  sliderKeepsOwnValue,
  sliderShouldSend,
  splitActions,
  wifiLampSignalLabel,
  type SentSliderValue,
} from '../values';

export interface WifiLampLiveViewProps {
  rx?: wifi_lamp.IRxEnvelope;
}

const BUTTON =
  'inline-flex h-6 items-center justify-center rounded border px-1.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const PLAIN = `${BUTTON} border-border-subtle text-text-secondary hover:bg-surface-tertiary`;

/** `target` is the lamp's id: the address its RX entries carry. */
function send(target: string, command: wifi_lamp.ICommand) {
  sendWifiLampCommand(target, command).catch((error: unknown) => {
    console.error('Failed to send lamp command:', error);
  });
}

/** What the sliders need to know about the newest lamp entry. */
interface LampEntry {
  /** Changes with every entry that carries a new state (not a command echo). */
  key: string;
  /** That entry says a command failed or was rejected. */
  failed: boolean;
}

/**
 * A slider's local value while it is dragged and until the lamp reports it.
 * A lamp entry that arrives during the drag does not move the slider, and a
 * failed command lets it go back to what the lamp reports. `commit` sends each
 * value once, so a release followed by a blur does not send it twice.
 */
function useSliderDraft(reported: number, entry: LampEntry, disabled: boolean, onSend: (value: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const sent = useRef<SentSliderValue | null>(null);
  const dragging = useRef(false);
  const { key, failed } = entry;
  useEffect(() => {
    // A slider that got disabled under the finger never sees the release.
    if (disabled) dragging.current = false;
    if (sliderKeepsOwnValue({ dragging: dragging.current, sent: sent.current, reported, failed, now: Date.now() })) return;
    sent.current = null;
    setDraft(null);
  }, [key, failed, reported, disabled]);
  const drag = (value: number) => {
    dragging.current = true;
    setDraft(value);
  };
  const commit = () => {
    dragging.current = false;
    if (draft === null || !sliderShouldSend({ draft, sent: sent.current, reported })) return;
    sent.current = { value: draft, at: Date.now() };
    onSend(draft);
  };
  return { shown: draft ?? reported, drag, commit };
}

/**
 * The colour swatch. The pick is sent once, when the browser's picker closes
 * (the native `change` event; React's onChange fires on every drag inside the
 * picker) or, failing that, when the swatch loses focus. Mount it with the
 * lamp's colour as `key`, so a new lamp colour starts it afresh.
 */
function ColorSwatch({ target, color, disabled }: { target: string; color: string; disabled: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#000000';
  const lastRef = useRef(shown);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const pick = () => {
      if (input.value === lastRef.current) return;
      lastRef.current = input.value;
      send(target, wifiLampColorCommand(input.value));
    };
    input.addEventListener('change', pick);
    input.addEventListener('blur', pick);
    return () => {
      input.removeEventListener('change', pick);
      input.removeEventListener('blur', pick);
    };
  }, [target]);
  return (
    <input
      ref={inputRef}
      type="color"
      className="h-6 w-8 shrink-0 cursor-pointer rounded border border-border-subtle bg-transparent"
      defaultValue={shown}
      disabled={disabled}
      aria-label="Light colour"
    />
  );
}

function BrightnessSlider({ target, value, entry, disabled }: { target: string; value: number; entry: LampEntry; disabled: boolean }) {
  const id = useId();
  const { shown, drag, commit } = useSliderDraft(value, entry, disabled, (bri) => send(target, wifiLampBrightnessCommand(bri)));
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
        onChange={(event) => drag(event.currentTarget.valueAsNumber)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  );
}

function JointSlider({ target: lamp, joint, entry, disabled }: { target: string; joint: wifi_lamp.IJoint; entry: LampEntry; disabled: boolean }) {
  const id = useId();
  const name = joint.name ?? '';
  const min = Math.round(joint.min ?? -90);
  const max = Math.round(joint.max ?? 90);
  const target = Math.round(joint.target ?? 0);
  const { shown, drag, commit } = useSliderDraft(target, entry, disabled, (deg) => {
    if (isWifiLampJointName(name)) send(lamp, wifiLampJointCommand(name, deg));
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
        onChange={(event) => drag(event.currentTarget.valueAsNumber)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  );
}

function Joints({ target, joints, entry, disabled }: { target: string; joints: wifi_lamp.IJoint[]; entry: LampEntry; disabled: boolean }) {
  if (joints.length === 0) {
    return null;
  }
  return (
    <div className="grid grid-cols-1 gap-1">
      {joints.map((joint) => (
        <JointSlider key={joint.id ?? joint.name} target={target} joint={joint} entry={entry} disabled={disabled} />
      ))}
    </div>
  );
}

function WifiLampLiveView({ rx }: WifiLampLiveViewProps) {
  const state = rx?.state ?? null;
  const target = rx?.address ?? '';
  const light = state?.light ?? null;
  const online = !!rx?.online;
  const signal = rx?.signalType ?? null;
  const disabled = !online;
  // A command echo still carries the old state: keep a released slider where it
  // was until the reply (or a poll) arrives.
  const entryRef = useRef<LampEntry>({ key: '', failed: false });
  if (signal !== wifi_lamp.WifiLampSignalType.WIFI_LAMP_COMMAND) {
    const key = `${rx?.monotonicStampNs?.toString() ?? ''}:${signal ?? ''}`;
    if (key !== entryRef.current.key) {
      entryRef.current = { key, failed: isWifiLampFailure(signal) };
    }
  }
  const entry = entryRef.current;
  // Outside a safe pose the arm does not stand by itself: with the motors off it drops.
  const toggleTorque = () => {
    if (
      state?.torque
      && !state.inSafePose
      && !window.confirm('The lamp is not in a safe pose: with the motors off the arm will drop. Turn the motors off?')
    ) {
      return;
    }
    send(target, wifiLampTorqueCommand(!state?.torque));
  };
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
                  onChange={(event) => send(target, wifiLampModeCommand(event.currentTarget.value))}
                >
                  {(light?.modes ?? []).map((mode) => (
                    <option key={mode} value={mode}>{mode}</option>
                  ))}
                </select>
                <ColorSwatch key={light?.color ?? ''} target={target} color={light?.color ?? ''} disabled={disabled} />
              </div>
              <BrightnessSlider target={target} value={light?.bri ?? 0} entry={entry} disabled={disabled} />
            </div>
          </div>

          <div className="rounded bg-surface-primary/70 px-2 py-1.5">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase text-text-label">
                Motion {moving ? <span className="normal-case text-accent-data">· {state.action}</span> : null}
              </span>
              <div className="flex gap-1">
                {moving && (
                  <button type="button" disabled={disabled} className={PLAIN} onClick={() => send(target, wifiLampStopCommand())}>
                    Stop
                  </button>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={!!state.torque}
                  title={state.torque ? 'Motors hold the pose' : 'Motors off'}
                  onClick={toggleTorque}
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
                {poses.map(({ name, action }) => (
                  <button key={name} type="button" disabled={disabled} className={PLAIN} onClick={() => send(target, wifiLampActionCommand(action))}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            {gestures.length > 0 && (
              <div className="flex flex-wrap gap-1" aria-label="Gestures">
                {gestures.map(({ name, action }) => (
                  <button
                    key={name}
                    type="button"
                    disabled={disabled}
                    className={`${BUTTON} border-border-subtle text-accent-data hover:bg-surface-tertiary`}
                    onClick={() => send(target, wifiLampActionCommand(action))}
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
            <Joints target={target} joints={state.joints ?? []} entry={entry} disabled={disabled || !state.torque} />
          </div>
        </div>
      )}
    </DeviceWidgetShell>
  );
}

export default WifiLampLiveView;
