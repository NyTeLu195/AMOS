import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, DateTimePicker, EmptyState, Input, PageHeader, Pagination, Select, type Column, toSortParams, type SortState } from '@/components/ui';
import { useFormat, useLabels } from '@/i18n/helpers';
import { useAuditActions, useAuditLogs, type AuditLogDto, type AuditQuery } from './api';
import { AuditDetailModal } from './AuditDetailModal';
import { asUtc } from './diff';
import { actionKey, useActors } from './hooks';
import './audit.css';

const PAGE_SIZE = 50;
/** Columns the audit API sorts by (AuditController.List). */
const SORT_KEYS = ['time', 'action', 'entity', 'reason'];
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Filters {
  from: string;
  to: string;
  action: string;
  entityType: string;
  entityId: string;
  actorUserId: string;
  tournamentId: string;
  matchId: string;
}

const EMPTY: Filters = { from: '', to: '', action: '', entityType: '', entityId: '', actorUserId: '', tournamentId: '', matchId: '' };

/** datetime-local value (local time) → ISO UTC. */
function toIso(local: string): string | undefined {
  if (!local) return undefined;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** Read-only Audit Log viewer (§42): filters per the API, paged list, entry detail with old/new diff. */
export default function AuditLogPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useLabels();
  const actors = useActors();
  const actorName = actors.name;
  const actions = useAuditActions();

  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [selected, setSelected] = useState<AuditLogDto | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => setPage(1), [filters]);

  const invalid = {
    actorUserId: draft.actorUserId && !GUID.test(draft.actorUserId.trim()),
    tournamentId: draft.tournamentId && !GUID.test(draft.tournamentId.trim()),
    matchId: draft.matchId && !GUID.test(draft.matchId.trim()),
    range: !!draft.from && !!draft.to && new Date(draft.from) > new Date(draft.to),
  };
  const hasInvalid = Object.values(invalid).some(Boolean);

  const query: AuditQuery = {
    action: filters.action || undefined,
    entityType: filters.entityType.trim() || undefined,
    entityId: filters.entityId.trim() || undefined,
    actorUserId: filters.actorUserId.trim() || undefined,
    tournamentId: filters.tournamentId.trim() || undefined,
    matchId: filters.matchId.trim() || undefined,
    from: toIso(filters.from),
    to: toIso(filters.to),
    page,
    pageSize: PAGE_SIZE,
    ...toSortParams(sort),
  };
  const logs = useAuditLogs(query);

  const apply = (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (hasInvalid) return;
    setFilters(draft);
  };

  const reset = () => {
    setDraft(EMPTY);
    setFilters(EMPTY);
    setTouched(false);
  };

  const applyPartial = (patch: Partial<Filters>) => {
    const next = { ...EMPTY, ...patch };
    setDraft(next);
    setFilters(next);
    setSelected(null);
  };

  const actionLabel = (a: string) => t(actionKey(a), { defaultValue: a });
  const set = (key: keyof Filters) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const activeCount = Object.values(filters).filter(Boolean).length;

  const actionOptions = useMemo(() => {
    const list = actions.data ?? [];
    const prefixes = Array.from(new Set(list.filter((a) => a.includes('.')).map((a) => a.split('.')[0])))
      .filter((p) => list.filter((a) => a.startsWith(`${p}.`)).length > 1)
      .sort();
    return [
      { value: '', label: t('audit.filters.allActions') },
      ...prefixes.map((p) => ({ value: `${p}.`, label: t('audit.filters.actionGroup', { group: p }) })),
      ...list.map((a) => ({ value: a, label: `${t(actionKey(a), { defaultValue: a })} (${a})` })),
    ];
  }, [actions.data, t]);

  const columns: Column<AuditLogDto>[] = [
    {
      key: 'time',
      header: t('audit.columns.timestamp'),
      className: 'nowrap',
      sortValue: (a) => asUtc(a.timestamp),
      render: (a) => (
        <span>
          {fmt.dateTime(asUtc(a.timestamp))}
          <span className="table__cell-sub mono">#{a.id}</span>
        </span>
      ),
    },
    {
      key: 'action',
      header: t('audit.columns.action'),
      sortValue: (a) => actionLabel(a.action),
      render: (a) => (
        <span>
          <span className="audit-action">{actionLabel(a.action)}</span>
          <span className="table__cell-sub mono">{a.action}</span>
        </span>
      ),
    },
    {
      key: 'entity',
      header: t('audit.columns.entity'),
      sortValue: (a) => a.entityType,
      render: (a) => (
        <span>
          {a.entityType}
          {a.entityId && (
            <span className="table__cell-sub mono" title={a.entityId}>
              {a.entityId.length > 13 ? `${a.entityId.slice(0, 8)}…` : a.entityId}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'actor',
      header: t('audit.columns.actor'),
      sortValue: (a) => (a.actorUserId ? actorName(a.actorUserId) ?? a.actorUserId : t('audit.system')),
      render: (a) => (
        <span>
          {a.actorUserId ? actorName(a.actorUserId) ?? <span className="mono" title={a.actorUserId}>{a.actorUserId.slice(0, 8)}…</span> : t('audit.system')}
          {a.actorRole && <span className="table__cell-sub">{labels.role(a.actorRole)}</span>}
        </span>
      ),
    },
    {
      key: 'reason',
      header: t('audit.columns.reason'),
      render: (a) => (a.reason ? <span className="audit-reason" title={a.reason}>{a.reason}</span> : <span className="subtle">—</span>),
    },
    {
      key: 'changes',
      header: t('audit.columns.values'),
      className: 'nowrap',
      sortable: false,
      render: (a) => (
        <span className="row">
          {a.oldValue && <Badge>{t('audit.old')}</Badge>}
          {a.newValue && <Badge tone="info">{t('audit.new')}</Badge>}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (a) => (
        <Button size="sm" variant="ghost" icon="eye" onClick={() => setSelected(a)}>
          {t('audit.details')}
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.auditLog')}
        subtitle={t('audit.subtitle')}
        actions={
          <Button icon="refresh" onClick={() => void logs.refetch()} loading={logs.isFetching && !logs.isLoading}>
            {t('common.refresh')}
          </Button>
        }
      />
      <Card flush>
        <form className="audit-filters" onSubmit={apply}>
          <DateTimePicker label={t('audit.filters.from')} value={draft.from} onChange={(v) => set('from')({ target: { value: v } })} />
          <DateTimePicker
            label={t('audit.filters.to')}
            value={draft.to}
            onChange={(v) => set('to')({ target: { value: v } })}
            error={touched && invalid.range ? t('audit.filters.rangeInvalid') : undefined}
          />
          <Select label={t('audit.filters.action')} value={draft.action} onChange={set('action')} options={actionOptions} />
          {actors.users ? (
            <Select
              label={t('audit.filters.actor')}
              value={draft.actorUserId}
              onChange={set('actorUserId')}
              options={[
                { value: '', label: t('audit.filters.anyActor') },
                ...actors.users.map((u) => ({ value: u.id, label: `${u.displayName} (${u.userName})` })),
              ]}
            />
          ) : (
            <Input
              label={t('audit.filters.actorId')}
              value={draft.actorUserId}
              onChange={set('actorUserId')}
              placeholder={t('audit.filters.guidPlaceholder')}
              error={touched && invalid.actorUserId ? t('audit.filters.guidInvalid') : undefined}
            />
          )}
          <Input label={t('audit.filters.entityType')} value={draft.entityType} onChange={set('entityType')} placeholder={t('audit.filters.entityTypePlaceholder')} />
          <Input label={t('audit.filters.entityId')} value={draft.entityId} onChange={set('entityId')} />
          <Input
            label={t('audit.filters.tournamentId')}
            value={draft.tournamentId}
            onChange={set('tournamentId')}
            placeholder={t('audit.filters.guidPlaceholder')}
            error={touched && invalid.tournamentId ? t('audit.filters.guidInvalid') : undefined}
          />
          <Input
            label={t('audit.filters.matchId')}
            value={draft.matchId}
            onChange={set('matchId')}
            placeholder={t('audit.filters.guidPlaceholder')}
            error={touched && invalid.matchId ? t('audit.filters.guidInvalid') : undefined}
          />
          <div className="audit-filters__actions">
            <Button type="submit" variant="primary" icon="search">
              {t('audit.filters.apply')}
            </Button>
            <Button onClick={reset} disabled={activeCount === 0 && JSON.stringify(draft) === JSON.stringify(EMPTY)}>
              {t('audit.filters.reset')}
            </Button>
          </div>
        </form>
        <div className="audit-hint subtle">
          {activeCount > 0 ? t('audit.filters.active', { count: activeCount }) : t('audit.filters.none')} · {t('audit.immutableHint')}
        </div>
        <DataTable
          columns={columns}
          rows={logs.data?.items}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          rowKey={(a) => String(a.id)}
          loading={logs.isLoading}
          error={logs.error}
          onRetry={() => void logs.refetch()}
          empty={<EmptyState icon="file" title={activeCount > 0 ? t('audit.noMatch') : t('audit.empty')} />}
        />
        {logs.data && logs.data.totalCount > 0 && (
          <Pagination page={logs.data.page} pageSize={logs.data.pageSize} total={logs.data.totalCount} onPage={setPage} />
        )}
      </Card>

      <AuditDetailModal
        entry={selected}
        actorName={actorName}
        onClose={() => setSelected(null)}
        onFilterEntity={(a) => applyPartial({ entityType: a.entityType, entityId: a.entityId ?? '' })}
        onFilterMatch={(matchId) => applyPartial({ matchId })}
        onFilterActor={(actorUserId) => applyPartial({ actorUserId })}
      />
    </div>
  );
}
