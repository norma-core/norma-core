import { wifi_lamp } from '@/api/proto.js';
import Ring from '@/devices/wifi-lamp/ui/Ring';
import LampArm3D from '@/devices/wifi-lamp/ui/LampArm3D';
import {
  formatUptime,
  formatWifiLampCommand,
  isWifiLampFailure,
  wifiLampSignalLabel,
} from '@/devices/wifi-lamp/values';

interface WifiLampExpandedProps {
  data: wifi_lamp.IRxEnvelope | wifi_lamp.ITxEnvelope;
}

function commandId(bytes: Uint8Array | null | undefined): string {
  if (!bytes || bytes.length === 0) {
    return '--';
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function CommandBox({ envelope }: { envelope: wifi_lamp.ITxEnvelope }) {
  return (
    <div className="rounded bg-surface-primary p-2 text-xs">
      <span className="text-text-label">Command </span>
      <span className="font-mono text-accent-data">{formatWifiLampCommand(envelope.command)}</span>
      <span className="ml-2 font-mono text-text-muted">id {commandId(envelope.commandId)}</span>
    </div>
  );
}

function Field({ label, value, tone = 'text-text-primary' }: { label: string; value: string; tone?: string }) {
  return (
    <span>
      <span className="text-text-label">{label} </span>
      <span className={`font-mono ${tone}`}>{value}</span>
    </span>
  );
}

function JointsTable({ joints }: { joints: wifi_lamp.IJoint[] }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="text-left text-[10px] uppercase text-text-label">
          <th className="pb-1 pr-2 font-normal">Joint</th>
          <th className="pb-1 pr-2 text-right font-normal">Deg</th>
          <th className="pb-1 pr-2 text-right font-normal">Target</th>
          <th className="pb-1 pr-2 text-right font-normal">Limits</th>
          <th className="pb-1 pr-2 text-right font-normal">Ticks</th>
          <th className="pb-1 pr-2 text-right font-normal">Load</th>
          <th className="pb-1 pr-2 text-right font-normal">mA</th>
          <th className="pb-1 pr-2 text-right font-normal">V</th>
          <th className="pb-1 text-right font-normal">°C</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {joints.map((joint) => (
          <tr key={joint.id ?? joint.name} className={`border-t border-border-default ${joint.ok ? 'text-text-primary' : 'text-accent-critical'}`}>
            <td className="py-1 pr-2 font-sans">
              {joint.name || '?'} <span className="text-text-muted">#{joint.id ?? '?'}</span>
              {!joint.ok && <span className="ml-1">no reply</span>}
            </td>
            <td className="py-1 pr-2 text-right">{(joint.deg ?? 0).toFixed(1)}</td>
            <td className="py-1 pr-2 text-right text-text-muted">{(joint.target ?? 0).toFixed(1)}</td>
            <td className="py-1 pr-2 text-right text-text-muted">{joint.min ?? 0}..{joint.max ?? 0}</td>
            <td className="py-1 pr-2 text-right">{joint.ticks ?? 0}</td>
            <td className="py-1 pr-2 text-right">{joint.load ?? 0}</td>
            <td className="py-1 pr-2 text-right">{joint.ma ?? 0}</td>
            <td className="py-1 pr-2 text-right">{(joint.volts ?? 0).toFixed(1)}</td>
            <td className="py-1 text-right">{joint.temp ?? 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function isRx(data: WifiLampExpandedProps['data']): data is wifi_lamp.IRxEnvelope {
  return data instanceof wifi_lamp.RxEnvelope;
}

export default function WifiLampExpanded({ data }: WifiLampExpandedProps) {
  if (!isRx(data)) {
    return <CommandBox envelope={data} />;
  }

  const signal = data.signalType ?? null;
  const state = data.state ?? null;
  const light = state?.light ?? null;

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className={data.online ? 'text-accent-success' : 'text-accent-critical'}>
          {data.online ? 'Lamp online' : 'Lamp offline'}
        </span>
        <span className={isWifiLampFailure(signal) ? 'text-accent-warning' : 'text-accent-data'}>
          {wifiLampSignalLabel(signal)}
        </span>
        {data.address && <span className="font-mono text-text-muted">{data.address}</span>}
      </div>

      {data.error && (
        <div className="rounded bg-surface-primary px-2 py-1 text-accent-critical">{data.error}</div>
      )}

      {data.command && <CommandBox envelope={data.command} />}

      {!state ? (
        <div className="text-text-muted">No state yet</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Field label="Torque" value={state.torque ? 'on' : 'off'} tone={state.torque ? 'text-accent-warning' : 'text-text-muted'} />
            <Field label="Action" value={state.action || '--'} tone={state.action ? 'text-accent-data' : 'text-text-muted'} />
            <Field label="Safe pose" value={state.inSafePose ? 'yes' : 'no'} />
            {state.floorBlocked && <Field label="Floor" value="blocked" tone="text-accent-critical" />}
            <Field label="Speed" value={`${state.speed ?? 0} / acc ${state.acc ?? 0}`} />
            {state.searchOn && <Field label="Search" value={state.searchState || 'on'} tone="text-accent-data" />}
          </div>

          <div className="flex items-center gap-3 rounded bg-surface-primary p-2">
            <Ring pixels={light?.pixels} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Field label="Light" value={light?.mode || '--'} tone="text-accent-data" />
              <span className="inline-flex items-center gap-1">
                <span className="text-text-label">Colour</span>
                <span
                  className="inline-block h-3 w-3 rounded-full border border-border-subtle"
                  style={{ backgroundColor: light?.color || 'transparent' }}
                  aria-hidden="true"
                />
                <span className="font-mono text-text-primary">{light?.color || '--'}</span>
              </span>
              <Field label="Brightness" value={`${light?.bri ?? 0}`} />
              <Field label="Speed" value={`${light?.spd ?? 0}`} />
              {light?.idleSet && <Field label="Idle" value={`${light.idleSet} (${light.idleNow || '--'})`} />}
            </div>
          </div>

          {(state.joints ?? []).length > 0 && (
            <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,20rem)_1fr]">
              <LampArm3D joints={state.joints ?? []} pixels={light?.pixels} />
              <JointsTable joints={state.joints ?? []} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-text-muted">
            <Field label="WiFi" value={`${state.wifiSsid || '--'} ${state.wifiRssi ?? 0} dBm`} />
            <Field label="Chip" value={`${(state.chipTemp ?? 0).toFixed(1)} °C`} />
            <Field label="Up" value={formatUptime(state.uptimeS)} />
            <Field label="Heap" value={`${Math.round((state.heapFree ?? 0) / 1024)} KB`} />
            <Field label="Firmware" value={`${state.appVersion || '--'} ${state.appSlot || ''}`} />
            {state.bootReason && <Field label="Boot" value={state.bootReason} />}
            <Field label="Camera" value={state.camPresent ? 'yes' : 'no'} />
          </div>
        </>
      )}
    </div>
  );
}
