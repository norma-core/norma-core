import Long from 'long';

export interface Signal {
  path: string;
  value: number;
}

export interface ExtractOptions {
  /** Fields that list other things (process tables, user lists) instead of describing this sample. */
  ignoreFields?: ReadonlySet<string>;
  /** Arrays longer than this are listings, not per-sample state, and are not walked. */
  maxArrayLength?: number;
  maxSignals?: number;
}

const DEFAULT_IGNORE_FIELDS: ReadonlySet<string> = new Set(['processes', 'users']);
/** Fields that say when or in which run a sample was taken, not what it measured. */
const METADATA = /(StampNs|AppStartId)$/i;
const DEFAULT_MAX_ARRAY_LENGTH = 64;
const DEFAULT_MAX_SIGNALS = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Lists every numeric leaf of a decoded payload as a `path`/`value` pair.
 *
 * Timestamps are left out because they are the time axis, not signals. Bytes
 * and strings carry no number. Booleans become 0 and 1.
 */
export function extractSignals(root: unknown, options: ExtractOptions = {}): Signal[] {
  const ignore = options.ignoreFields ?? DEFAULT_IGNORE_FIELDS;
  const maxArrayLength = options.maxArrayLength ?? DEFAULT_MAX_ARRAY_LENGTH;
  const maxSignals = options.maxSignals ?? DEFAULT_MAX_SIGNALS;
  const signals: Signal[] = [];
  const path: string[] = [];

  const visit = (value: unknown): void => {
    if (signals.length >= maxSignals) {
      return;
    }
    if (typeof value === 'number') {
      if (Number.isFinite(value)) {
        signals.push({ path: path.join(''), value });
      }
      return;
    }
    if (Long.isLong(value)) {
      signals.push({ path: path.join(''), value: value.toNumber() });
      return;
    }
    if (typeof value === 'boolean') {
      signals.push({ path: path.join(''), value: value ? 1 : 0 });
      return;
    }
    if (Array.isArray(value)) {
      if (value.length > maxArrayLength) {
        return;
      }
      for (let i = 0; i < value.length; i += 1) {
        path.push(`[${i}]`);
        visit(value[i]);
        path.pop();
      }
      return;
    }
    if (value instanceof Uint8Array || value instanceof ArrayBuffer || !isRecord(value)) {
      return;
    }
    for (const field of Object.keys(value)) {
      if (ignore.has(field) || METADATA.test(field)) {
        continue;
      }
      path.push(path.length > 0 ? `.${field}` : field);
      visit(value[field]);
      path.pop();
    }
  };

  visit(root);
  return signals;
}

/** The value of one signal path, as produced by `extractSignals`; null when the path is absent. */
export function pickSignal(root: unknown, path: string): number | null {
  let value: unknown = root;
  for (const step of path.split('.')) {
    const field = step.match(/^([^[\]]+)((\[\d+\])*)$/);
    if (!field) {
      return null;
    }
    if (field[1]) {
      if (!isRecord(value)) {
        return null;
      }
      value = value[field[1]];
    }
    for (const index of field[2].matchAll(/\[(\d+)\]/g)) {
      if (!Array.isArray(value)) {
        return null;
      }
      value = value[Number(index[1])];
    }
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Long.isLong(value)) {
    return value.toNumber();
  }
  return typeof value === 'boolean' ? (value ? 1 : 0) : null;
}
