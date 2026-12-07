import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
  useToast,
  type BadgeTone,
  type Column,
  toSortParams,
  type SortState,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { ApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import { heroesApi, heroKeys, useSyncRun, useSyncRunItems, useSyncRuns } from './api';
import { asUtc, useHeroLabels, useUtcFormat } from './helpers';
import {
  HERO_SYNC_ITEM_RESULTS,
  HeroRealtimeEvents,
  type HeroSyncCompletedEvent,
  type HeroSyncItemResult,
  type HeroSyncRunDto,
  type HeroSyncRunItemDto,
} from './types';
import './heroes.css';

const RUN_PAGE_SIZE = 20;
const ITEM_PAGE_SIZE = 100;
/** Columns the hero sync API sorts by (HeroSyncService.ListRunsAsync / ListItemsAsync). */
const RUN_SORT_KEYS = ['started', 'status', 'source', 'received', 'created', 'updated', 'unchanged', 'failed', 'warnings', 'missing', 'assets', 'failure'];
const ITEM_SORT_KEYS = ['time', 'result', 'hero', 'error'];

/** Hero synchronization (§14, hero-synchronization.md §6.10): start a run, history, run detail with changes/errors. */
export default function HeroSyncPage() {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  const toast = useToast();
  const queryClient = useQueryClient();

  useRealtimeEvent(HeroRealtimeEvents.syncCompleted, (raw) => {
    const e = raw as HeroSyncCompletedEvent;
    void queryClient.invalidateQueries({ queryKey: heroKeys.syncRoot });
    void queryClient.invalidateQueries({ queryKey: heroKeys.all });
    if (e?.status) {
      const tone = e.status === 'Succeeded' ? 'success' : e.status === 'Failed' ? 'error' : 'warning';
      toast.show(t('heroes.sync.completedToast', { status: labels.runStatus(e.status) }), tone);
    }
  });

  return (
    <Routes>
      <Route index element={<RunsPage />} />
      <Route path="runs/:runId" element={<RunDetailPage />} />
      <Route path="*" element={<RunsPage />} />
    </Routes>
  );
}

function runStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'Running':
      return 'info';
    case 'Succeeded':
      return 'success';
    case 'PartiallySucceeded':
      return 'warning';
    default:
      return 'danger';
  }
}

function RunStatusBadge({ status }: { status: string }) {
  const labels = useHeroLabels();
  return (
    <Badge tone={runStatusTone(status)} dot>
      {status === 'Running' && <span className="hero-pulse" aria-hidden="true" />}
      {labels.runStatus(status)}
    </Badge>
  );
}

function processed(run: HeroSyncRunDto): number {
  return run.created + run.updated + run.unchanged + run.failed;
}

function RunProgress({ run }: { run: HeroSyncRunDto }) {
  const { t } = useTranslation();
  const done = processed(run);
  const total = run.totalReceived;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="hero-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={total > 0 ? pct : undefined}>
      <div className={`hero-progress__bar${total === 0 ? ' hero-progress__bar--indeterminate' : ''}`} style={total > 0 ? { width: `${pct}%` } : undefined} />
      <span className="hero-progress__label">
        {total > 0 ? t('heroes.sync.progress', { done, total, pct }) : t('heroes.sync.progressFetching')}
      </span>
    </div>
  );
}

function duration(run: HeroSyncRunDto, now: number): string {
  const start = Date.parse(asUtc(run.startedAt) ?? '');
  const end = run.finishedAt ? Date.parse(asUtc(run.finishedAt) ?? '') : now;
  if (Number.isNaN(start) || Number.isNaN(end)) return '—';
  const s = Math.max(0, Math.round((end - start) / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function StartSyncButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const [open, setOpen] = useState(false);
  if (!hasPermission(Permissions.HeroSyncExecute)) return null;
  const canView = hasPermission(Permissions.HeroSyncViewHistory);
  return (
    <>
      <Button variant="primary" icon="sync" onClick={() => setOpen(true)}>
        {t('heroes.sync.start')}
      </Button>
      <ConfirmDialog
        open={open}
        tone="primary"
        requireReason={false}
        title={t('heroes.sync.startTitle')}
        message={t('heroes.sync.startConfirm')}
        warning={t('heroes.sync.startWarning')}
        confirmLabel={t('heroes.sync.start')}
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          try {
            const { runId } = await heroesApi.startSync();
            toast.success(t('heroes.sync.started'));
            void queryClient.invalidateQueries({ queryKey: heroKeys.syncRoot });
            if (canView) navigate(`/heroes/sync/runs/${runId}`);
          } catch (error) {
            // 409 HERO_SYNC_ALREADY_RUNNING: show the error in the dialog and refresh the run list.
            void queryClient.invalidateQueries({ queryKey: heroKeys.syncRoot });
            throw error;
          }
        }}
      />
    </>
  );
}

// ------------------------------------------------------------------ Run list

function RunsPage() {
  const { t } = useTranslation();
  const fmt = useUtcFormat();
  const labels = useHeroLabels();
  const { hasPermission } = useAuth();
  const canView = hasPermission(Permissions.HeroSyncViewHistory);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const runs = useSyncRuns({ page, pageSize: RUN_PAGE_SIZE, ...toSortParams(sort) }, canView);
  const anyRunning = !!runs.data?.items.some((r) => r.status === 'Running');
  const now = useNow(anyRunning);

  const columns: Column<HeroSyncRunDto>[] = [
    {
      key: 'started',
      header: t('heroes.sync.columns.startedAt'),
      className: 'nowrap',
      sortValue: (r) => r.startedAt,
      render: (r) => (
        <Link to={`runs/${r.id}`}>
          {fmt.dateTime(r.startedAt)}
        </Link>
      ),
    },
    {
      key: 'status',
      header: t('heroes.sync.columns.status'),
      sortValue: (r) => labels.runStatus(r.status),
      render: (r) => (
        <div className="stack-sm">
          <RunStatusBadge status={r.status} />
          {r.status === 'Running' && <RunProgress run={r} />}
        </div>
      ),
    },
    { key: 'source', header: t('heroes.sync.columns.source'), sortValue: (r) => r.sourceCode, render: (r) => <span className="mono">{r.sourceCode}</span> },
    { key: 'duration', header: t('heroes.sync.columns.duration'), className: 'nowrap', sortValue: (r) => (r.finishedAt ? Date.parse(asUtc(r.finishedAt) ?? '') : now) - Date.parse(asUtc(r.startedAt) ?? ''), render: (r) => duration(r, now) },
    { key: 'received', header: t('heroes.sync.stats.totalReceived'), className: 'num', sortValue: (r) => r.totalReceived, render: (r) => r.totalReceived },
    { key: 'created', header: t('heroes.sync.stats.created'), className: 'num', render: (r) => <Count value={r.created} tone="success" /> },
    { key: 'updated', header: t('heroes.sync.stats.updated'), className: 'num', render: (r) => <Count value={r.updated} tone="info" /> },
    { key: 'unchanged', header: t('heroes.sync.stats.unchanged'), className: 'num', render: (r) => r.unchanged },
    { key: 'failed', header: t('heroes.sync.stats.failed'), className: 'num', render: (r) => <Count value={r.failed} tone="danger" /> },
    { key: 'warnings', header: t('heroes.sync.stats.warnings'), className: 'num', render: (r) => <Count value={r.warnings} tone="warning" /> },
    {
      key: 'missing',
      header: t('heroes.sync.stats.missingFromSource'),
      className: 'num',
      sortValue: (r) => r.missingFromSource,
      render: (r) => <Count value={r.missingFromSource} tone="warning" />,
    },
    {
      key: 'assets',
      header: t('heroes.sync.columns.assets'),
      className: 'nowrap',
      sortValue: (r) => r.assetsDownloaded,
      render: (r) => (
        <span>
          {r.assetsDownloaded}
          {r.assetsFailed > 0 && (
            <>
              {' / '}
              <Count value={r.assetsFailed} tone="danger" />
            </>
          )}
        </span>
      ),
    },
    {
      key: 'failure',
      header: t('heroes.sync.columns.failure'),
      sortValue: (r) => r.failureCode,
      render: (r) => (r.failureCode ? <span className="mono hero-error-code">{r.failureCode}</span> : null),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (r) => (
        <Link className="btn btn--ghost btn--sm" to={`runs/${r.id}`}>
          {t('heroes.sync.details')}
        </Link>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.heroSync')}
        subtitle={t('heroes.sync.subtitle')}
        actions={
          <>
            <Link className="btn btn--secondary" to="/heroes">
              {t('heroes.sync.backToHeroes')}
            </Link>
            {canView && (
              <Button icon="refresh" onClick={() => void runs.refetch()} loading={runs.isFetching && !runs.isLoading}>
                {t('common.refresh')}
              </Button>
            )}
            <StartSyncButton />
          </>
        }
      />
      {anyRunning && <Alert tone="info">{t('heroes.sync.runningHint')}</Alert>}
      {canView ? (
        <Card title={t('heroes.sync.history')} flush>
          <DataTable
            columns={columns}
            rows={runs.data?.items}
            rowKey={(r) => r.id}
            serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: RUN_SORT_KEYS }}
            loading={runs.isLoading}
            error={runs.error}
            onRetry={() => void runs.refetch()}
            empty={<EmptyState icon="sync" title={t('heroes.sync.noRuns')} description={t('heroes.sync.noRunsHint')} />}
          />
          {runs.data && runs.data.totalCount > 0 && (
            <Pagination page={runs.data.page} pageSize={runs.data.pageSize} total={runs.data.totalCount} onPage={setPage} />
          )}
        </Card>
      ) : (
        <Alert tone="info">{t('heroes.sync.noHistoryPermission')}</Alert>
      )}
    </div>
  );
}

function Count({ value, tone }: { value: number; tone: BadgeTone }) {
  if (!value) return <span className="subtle">0</span>;
  return <Badge tone={tone}>{value}</Badge>;
}

// ------------------------------------------------------------------ Run detail

function RunDetailPage() {
  const { runId = '' } = useParams();
  const { t } = useTranslation();
  const fmt = useUtcFormat();
  const errorText = useErrorText();
  const labels = useHeroLabels();
  const run = useSyncRun(runId);
  const [result, setResult] = useState<HeroSyncItemResult | ''>('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const running = run.data?.status === 'Running';
  const items = useSyncRunItems(runId, { result: result || undefined, page, pageSize: ITEM_PAGE_SIZE, ...toSortParams(sort) }, running);
  const now = useNow(running);

  useEffect(() => setPage(1), [result]);

  const header = (
    <PageHeader
      title={t('heroes.sync.runTitle')}
      subtitle={run.data ? fmt.dateTime(run.data.startedAt) : undefined}
      actions={
        <>
          <Link className="btn btn--secondary" to="..">
            {t('heroes.sync.backToHistory')}
          </Link>
          <Button icon="refresh" onClick={() => void Promise.all([run.refetch(), items.refetch()])} loading={run.isFetching && !run.isLoading}>
            {t('common.refresh')}
          </Button>
          <StartSyncButton />
        </>
      }
    />
  );

  if (run.error && !run.data) {
    return (
      <div className="page">
        {header}
        <ErrorState error={run.error} onRetry={() => void run.refetch()} />
      </div>
    );
  }
  if (!run.data) {
    return (
      <div className="page">
        {header}
        <LoadingState />
      </div>
    );
  }
  const r = run.data;

  const itemColumns: Column<HeroSyncRunItemDto>[] = [
    { key: 'time', header: t('heroes.sync.columns.time'), className: 'nowrap', sortValue: (i) => i.createdAt, render: (i) => fmt.dateTime(i.createdAt) },
    { key: 'result', header: t('heroes.sync.columns.result'), sortValue: (i) => labels.itemResult(i.result), render: (i) => <Badge tone={itemTone(i.result)}>{labels.itemResult(i.result)}</Badge> },
    {
      key: 'hero',
      header: t('heroes.sync.columns.hero'),
      sortValue: (i) => i.heroCode,
      render: (i) => (
        <span>
          <span className="mono">{i.heroCode ?? '—'}</span>
          {i.externalId && <span className="table__cell-sub">{t('heroes.sync.externalId', { id: i.externalId })}</span>}
        </span>
      ),
    },
    { key: 'changes', header: t('heroes.sync.columns.changes'), sortable: false, render: (i) => <ChangedFields json={i.changedFields} /> },
    {
      key: 'error',
      header: t('heroes.sync.columns.error'),
      sortValue: (i) => (i.errorCode ? errorText(new ApiError(0, i.errorCode)) : null),
      render: (i) =>
        i.errorCode ? (
          <span>
            <span>{errorText(new ApiError(0, i.errorCode))}</span>
            <span className="table__cell-sub mono">
              {i.errorCode}
              {i.errorMessage ? ` · ${i.errorMessage}` : ''}
            </span>
          </span>
        ) : null,
    },
  ];

  return (
    <div className="page">
      {header}
      <Card
        title={
          <span className="row">
            <RunStatusBadge status={r.status} /> <span className="mono">{r.sourceCode}</span>
          </span>
        }
      >
        <div className="stack">
          {r.status === 'Running' && <RunProgress run={r} />}
          {r.failureCode && (
            <Alert tone="danger" detail={<span className="mono">{[r.failureCode, r.failureMessage].filter(Boolean).join(' · ')}</span>}>
              {errorText(new ApiError(0, r.failureCode))}
            </Alert>
          )}
          <div className="hero-stats">
            <Stat label={t('heroes.sync.stats.totalReceived')} value={r.totalReceived} />
            <Stat label={t('heroes.sync.stats.created')} value={r.created} tone="success" />
            <Stat label={t('heroes.sync.stats.updated')} value={r.updated} tone="info" />
            <Stat label={t('heroes.sync.stats.unchanged')} value={r.unchanged} />
            <Stat label={t('heroes.sync.stats.failed')} value={r.failed} tone="danger" />
            <Stat label={t('heroes.sync.stats.warnings')} value={r.warnings} tone="warning" />
            <Stat label={t('heroes.sync.stats.missingFromSource')} value={r.missingFromSource} tone="warning" />
            <Stat label={t('heroes.sync.stats.assetsDownloaded')} value={r.assetsDownloaded} />
            <Stat label={t('heroes.sync.stats.assetsFailed')} value={r.assetsFailed} tone="danger" />
          </div>
          <dl className="kv">
            <dt>{t('heroes.sync.columns.startedAt')}</dt>
            <dd>{fmt.dateTime(r.startedAt)}</dd>
            <dt>{t('heroes.sync.columns.finishedAt')}</dt>
            <dd>{r.finishedAt ? fmt.dateTime(r.finishedAt) : <span className="subtle">{t('heroes.sync.inProgress')}</span>}</dd>
            <dt>{t('heroes.sync.columns.duration')}</dt>
            <dd>{duration(r, now)}</dd>
            <dt>{t('heroes.sync.columns.correlationId')}</dt>
            <dd className="mono">{r.correlationId ?? '—'}</dd>
            <dt>{t('heroes.sync.columns.runId')}</dt>
            <dd className="mono subtle">{r.id}</dd>
          </dl>
        </div>
      </Card>

      <Card
        title={t('heroes.sync.itemsTitle')}
        subtitle={t('heroes.sync.itemsHint')}
        actions={
          <Select
            aria-label={t('heroes.sync.columns.result')}
            value={result}
            onChange={(e) => setResult(e.target.value as HeroSyncItemResult | '')}
            options={[
              { value: '', label: t('heroes.sync.allResults') },
              ...HERO_SYNC_ITEM_RESULTS.filter((x) => x !== 'Unchanged').map((x) => ({ value: x, label: labels.itemResult(x) })),
            ]}
          />
        }
        flush
      >
        <DataTable
          columns={itemColumns}
          rows={items.data?.items}
          rowKey={(i) => i.id}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: ITEM_SORT_KEYS }}
          loading={items.isLoading}
          error={items.error}
          onRetry={() => void items.refetch()}
          empty={<EmptyState icon="inbox" title={t('heroes.sync.noItems')} />}
          rowClassName={(i) => (i.result === 'Failed' ? 'hero-row--failed' : undefined)}
        />
        {items.data && items.data.totalCount > 0 && (
          <Pagination page={items.data.page} pageSize={items.data.pageSize} total={items.data.totalCount} onPage={setPage} />
        )}
      </Card>
    </div>
  );
}

function itemTone(result: string): BadgeTone {
  switch (result) {
    case 'Created':
      return 'success';
    case 'Updated':
      return 'info';
    case 'Failed':
      return 'danger';
    case 'Warning':
    case 'MissingFromSource':
      return 'warning';
    default:
      return 'neutral';
  }
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: BadgeTone }) {
  return (
    <div className={`hero-stat${tone && value > 0 ? ` hero-stat--${tone}` : ''}`}>
      <div className="hero-stat__value">{value}</div>
      <div className="hero-stat__label">{label}</div>
    </div>
  );
}

function shortValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '∅';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  // Content hashes: show a short prefix.
  if (/^[0-9a-f]{40,}$/i.test(text)) return `#${text.slice(0, 8)}`;
  return text.length > 48 ? `${text.slice(0, 47)}…` : text;
}

/** changedFields JSON { field: { old, new } } → "field: old → new" lines. */
function ChangedFields({ json }: { json: string | null }) {
  const { t } = useTranslation();
  if (!json) return null;
  let parsed: Record<string, { old?: unknown; new?: unknown }>;
  try {
    parsed = JSON.parse(json) as Record<string, { old?: unknown; new?: unknown }>;
  } catch {
    return <span className="mono">{json}</span>;
  }
  return (
    <ul className="hero-changes">
      {Object.entries(parsed).map(([field, change]) => (
        <li key={field}>
          <span className="hero-changes__field">{t(`heroes.sync.fields.${field}`, { defaultValue: field })}</span>{' '}
          <span className="mono subtle" title={String(change?.old ?? '')}>
            {shortValue(change?.old)}
          </span>{' '}
          → <span className="mono" title={String(change?.new ?? '')}>{shortValue(change?.new)}</span>
        </li>
      ))}
    </ul>
  );
}
