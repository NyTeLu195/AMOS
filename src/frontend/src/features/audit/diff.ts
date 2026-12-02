/** Old/new value comparison for audit entries (values are JSON strings or plain text). */

export type Parsed = { kind: 'empty' } | { kind: 'object'; value: Record<string, unknown> } | { kind: 'json'; value: unknown } | { kind: 'text'; value: string };

export function parseValue(raw: string | null | undefined): Parsed {
  if (raw === null || raw === undefined || raw === '') return { kind: 'empty' };
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) return { kind: 'object', value: value as Record<string, unknown> };
    return { kind: 'json', value };
  } catch {
    return { kind: 'text', value: raw };
  }
}

export function pretty(p: Parsed): string {
  switch (p.kind) {
    case 'empty':
      return '';
    case 'text':
      return p.value;
    default:
      return JSON.stringify(p.value, null, 2);
  }
}

export interface DiffRow {
  key: string;
  oldValue: unknown;
  newValue: unknown;
  hasOld: boolean;
  hasNew: boolean;
  changed: boolean;
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/** Key-level diff when at least one side is an object (the other may be empty). Returns null otherwise. */
export function keyDiff(oldP: Parsed, newP: Parsed): DiffRow[] | null {
  const oldObj = oldP.kind === 'object' ? oldP.value : oldP.kind === 'empty' ? {} : null;
  const newObj = newP.kind === 'object' ? newP.value : newP.kind === 'empty' ? {} : null;
  if (!oldObj || !newObj) return null;
  if (oldP.kind === 'empty' && newP.kind === 'empty') return null;
  const keys: string[] = [];
  for (const k of [...Object.keys(oldObj), ...Object.keys(newObj)]) if (!keys.includes(k)) keys.push(k);
  return keys.map((key) => {
    const hasOld = key in oldObj;
    const hasNew = key in newObj;
    return {
      key,
      oldValue: oldObj[key],
      newValue: newObj[key],
      hasOld,
      hasNew,
      changed: hasOld !== hasNew || stable(oldObj[key]) !== stable(newObj[key]),
    };
  });
}

export function displayValue(value: unknown): string {
  if (value === undefined) return '';
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

/** Timestamps are UTC but serialized without zone designator. */
export function asUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}
