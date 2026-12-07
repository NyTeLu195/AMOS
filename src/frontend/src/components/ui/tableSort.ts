/**
 * Client-side column sorting for `DataTable`: pure helpers, kept apart from the component so the
 * comparison rules (locale-aware text, numbers, dates, blanks last) live in one place.
 */

export type SortDirection = 'asc' | 'desc';

/** A value a column sorts by. `null`, `undefined` and blank text count as empty and always sort last. */
export type SortValue = string | number | boolean | Date | null | undefined;

export interface SortState {
  key: string;
  dir: SortDirection;
}

/** Sort query parameters of a server-paged list (the backend whitelists `sortBy` per list). */
export interface ServerSortParams {
  sortBy?: string;
  sortDir?: SortDirection;
}

/** The list query parameters for a header sort (`{}` when unsorted, so the list keeps its default order). */
export function toSortParams(sort: SortState | null): ServerSortParams {
  return sort ? { sortBy: sort.key, sortDir: sort.dir } : {};
}

/** Header click cycle: ascending → descending → unsorted. */
export function nextSort(current: SortState | null, key: string): SortState | null {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  if (current.dir === 'asc') return { key, dir: 'desc' };
  return null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function isEmpty(v: SortValue): v is null | undefined | '' {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (typeof v === 'number' && Number.isNaN(v));
}

/** Numbers, booleans and dates compare by value; ISO date strings as instants; other text by the collator. */
function toComparable(v: string | number | boolean | Date): number | string {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (ISO_DATE.test(v)) {
    const ms = Date.parse(v);
    if (!Number.isNaN(ms)) return ms;
  }
  return v;
}

const collators = new Map<string, Intl.Collator>();

/** Locale collator (Vietnamese diacritics aware) with numeric ordering, so "Đội 2" sorts before "Đội 10". */
export function collatorFor(locale: string | undefined): Intl.Collator {
  const k = locale || 'vi';
  let c = collators.get(k);
  if (!c) {
    try {
      c = new Intl.Collator(k, { numeric: true, sensitivity: 'base' });
    } catch {
      c = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    }
    collators.set(k, c);
  }
  return c;
}

/** Compares two sort values in the given direction; empty values go last in both directions. */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDirection, collator: Intl.Collator): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const ca = toComparable(a);
  const cb = toComparable(b);
  let r: number;
  if (typeof ca === 'number' && typeof cb === 'number') r = ca === cb ? 0 : ca < cb ? -1 : 1;
  else r = collator.compare(String(ca), String(cb));
  return dir === 'asc' ? r : -r;
}

/** Stable sort of a copy of `rows` by `value`. */
export function sortRows<T>(rows: readonly T[], value: (row: T) => SortValue, dir: SortDirection, collator: Intl.Collator): T[] {
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((x, y) => compareSortValues(x.v, y.v, dir, collator) || x.i - y.i)
    .map((x) => x.row);
}

/** True for a value a column can sort by without an explicit `sortValue`. */
export function isSortablePrimitive(v: unknown): boolean {
  return v === null || v === undefined || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date;
}
