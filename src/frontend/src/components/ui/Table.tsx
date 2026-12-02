import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { LoadingState } from './Spinner';
import { EmptyState, ErrorState } from './States';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  className?: string;
  width?: number | string;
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
}

/** Dense data table with built-in Loading / Error / Empty UI states. */
export function DataTable<T>({ columns, rows, rowKey, loading, error, onRetry, empty, rowClassName }: DataTableProps<T>) {
  if (error && !rows) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !rows) return <LoadingState />;
  if (!rows || rows.length === 0) return <>{empty ?? <EmptyState />}</>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.className} style={c.width ? { width: c.width } : undefined} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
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
