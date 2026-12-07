import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { Icon } from './Icon';
import { LoadingState } from './Spinner';
import { EmptyState, ErrorState } from './States';
import { collatorFor, isSortablePrimitive, nextSort, sortRows, type SortState, type SortValue } from './tableSort';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
  width?: number | string;
  /**
   * The value the column sorts by. Without it the column sorts by `row[key]` when that is a plain
   * value (text, number, boolean, date) in every row; give it when the cell shows something else
   * (a translated label, a looked-up name, a count).
   */
  sortValue?: (row: T) => SortValue;
  /** `false` turns sorting off for this column (actions, pictures, free-form cells). */
  sortable?: boolean;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  rowClassName?: (row: T) => string | undefined;
  /** `false` turns header sorting off for the whole table (rows whose order carries meaning). */
  sortable?: boolean;
  /**
   * For a table showing one page of a server-paged list: the rows can only be sorted when the
   * whole result fits on this page, since sorting one page of many would mislead.
   */
  serverPaged?: { totalCount: number; pageSize: number };
  /**
   * Sorting done by the server (a paged list whose API takes `sortBy` / `sortDir`): the header clicks
   * report the sort, the rows are shown as received. Only the columns whose key is in `keys` (the
   * API's whitelist) can be sorted; `serverPaged` is then not needed.
   */
  serverSort?: { sort: SortState | null; onSort: (sort: SortState | null) => void; keys: readonly string[] };
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The column's sort accessor, or `undefined` when the column cannot be sorted. */
function sortAccessor<T>(c: Column<T>, rows: readonly T[]): ((row: T) => SortValue) | undefined {
  if (c.sortable === false) return undefined;
  if (c.sortValue) return c.sortValue;
  if (c.className?.includes('table__actions')) return undefined;
  const get = (row: T) => (row as Record<string, unknown>)[c.key];
  let anyValue = false;
  let allIds = true;
  for (const row of rows) {
    const v = get(row);
    if (!isSortablePrimitive(v)) return undefined;
    if (v === null || v === undefined || v === '') continue;
    anyValue = true;
    if (!(typeof v === 'string' && GUID.test(v))) allIds = false;
  }
  // Ids are not what the cell shows (it shows a looked-up name): sorting by them would look random.
  if (!anyValue || allIds) return undefined;
  return get as (row: T) => SortValue;
}

/** Dense data table with built-in Loading / Error / Empty UI states and header-click sorting. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  rowClassName,
  sortable = true,
  serverPaged,
  serverSort,
}: DataTableProps<T>) {
  const { t, i18n } = useTranslation();
  const [localSort, setLocalSort] = useState<SortState | null>(null);
  const pagedOut = !serverSort && !!serverPaged && serverPaged.totalCount > serverPaged.pageSize;
  const enabled = sortable && !pagedOut;

  const accessors = useMemo(() => {
    const map = new Map<string, (row: T) => SortValue>();
    if (!enabled || !rows) return map;
    for (const c of columns) {
      if (serverSort) {
        if (c.sortable !== false && serverSort.keys.includes(c.key)) map.set(c.key, () => null);
        continue;
      }
      const a = sortAccessor(c, rows);
      if (a) map.set(c.key, a);
    }
    return map;
  }, [columns, rows, enabled, serverSort]);

  const sort = serverSort ? serverSort.sort : localSort;
  const setSort = serverSort ? serverSort.onSort : setLocalSort;
  const active = sort && accessors.has(sort.key) ? sort : null;
  const shown = useMemo(() => {
    if (!rows || !active || serverSort) return rows;
    return sortRows(rows, accessors.get(active.key)!, active.dir, collatorFor(i18n.language));
  }, [rows, active, accessors, i18n.language, serverSort]);

  if (error && !rows) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !rows) return <LoadingState />;
  if (!shown || shown.length === 0) return <>{empty ?? <EmptyState />}</>;
  const pagedHint = sortable && pagedOut ? t('common.sortPagedHint') : undefined;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => {
              const canSort = accessors.has(c.key);
              const dir = active?.key === c.key ? active.dir : undefined;
              const next = nextSort(active, c.key);
              const label = !next ? t('common.sortClear') : next.dir === 'asc' ? t('common.sortAsc') : t('common.sortDesc');
              return (
                <th
                  key={c.key}
                  className={c.className}
                  style={c.width ? { width: c.width } : undefined}
                  scope="col"
                  aria-sort={canSort ? (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none') : undefined}
                  title={!canSort && c.header && c.sortable !== false && !c.className?.includes('table__actions') ? pagedHint : undefined}
                >
                  {canSort ? (
                    <button
                      type="button"
                      className={`table__sort${dir ? ' table__sort--active' : ''}`}
                      title={label}
                      onClick={() => setSort(next)}
                    >
                      <span>{c.header}</span>
                      <Icon name={dir === 'asc' ? 'arrowUp' : dir === 'desc' ? 'arrowDown' : 'arrowUpDown'} size={12} className="table__sort-icon" />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={rowKey(row)} className={rowClassName?.(row)}>
              {columns.map((c) => (
                <td key={c.key} className={c.className}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="table-footer">
      <span>{t('common.total', { count: total })}</span>
      <div className="row">
        <span>{t('common.pageOf', { page, pages })}</span>
        <Button size="sm" iconOnly icon="chevronLeft" label={t('common.previous')} disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <Button size="sm" iconOnly icon="chevronRight" label={t('common.next')} disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
    </div>
  );
}
