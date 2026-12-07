import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Modal,
  Select,
  useToast,
  type BadgeTone,
  type Column,
} from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { syncApi, useSyncConflicts, useSyncMutation } from '../api';
import { CONFLICT_STATUSES, type ConflictResolution, type ConflictStatus, type SyncConflictDto, type SyncStatusDto } from '../types';
import { shortId, shortTypeName, useServerNow, useTournamentNames, When } from './shared';

const STATUS_TONE: Record<string, BadgeTone> = {
  Pending: 'warning',
  AcceptedIncoming: 'success',
  KeptCurrent: 'info',
  Superseded: 'neutral',
};

const REASON_TONE: Record<string, BadgeTone> = {
  ConcurrentChange: 'warning',
  LeaseNotHeld: 'danger',
  ApplyFailed: 'danger',
};

function useConflictLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      status: (s: string) => t(`sync.conflicts.status.${s}`, { defaultValue: s }),
      reason: (r: string) => t(`sync.conflicts.reason.${r}`, { defaultValue: r }),
      reasonHint: (r: string) => t(`sync.conflicts.reasonHint.${r}`, { defaultValue: '' }),
      operation: (o: string) => t(`sync.conflicts.operation.${o}`, { defaultValue: o }),
    }),
    [t],
  );
}

/** Conflicts (both roles): status filter, list, detail with current vs incoming payload, resolve. */
export function ConflictsPanel({ status }: { status: SyncStatusDto }) {
  const { t } = useTranslation();
  const labels = useConflictLabels();
  const fmt = useFormat();
  const now = useServerNow();
  const [filter, setFilter] = useState<ConflictStatus>('Pending');
  const [selected, setSelected] = useState<SyncConflictDto | null>(null);
  const conflicts = useSyncConflicts(filter);
  const tournaments = useTournamentNames(status.leases);

  const tournamentLabel = (id: string | null) => (id ? (tournaments.names.get(id) ?? shortId(id)) : '—');

  const columns: Column<SyncConflictDto>[] = [
    { key: 'detectedAt', header: t('sync.conflicts.columns.detectedAt'), render: (c) => <When iso={c.detectedAt} now={now} /> },
    {
      key: 'reason',
      header: t('sync.conflicts.columns.reason'),
      sortValue: (c) => labels.reason(c.reason),
      render: (c) => (
        <Badge tone={REASON_TONE[c.reason] ?? 'neutral'} title={labels.reasonHint(c.reason) || undefined}>
          {labels.reason(c.reason)}
        </Badge>
      ),
    },
    { key: 'source', header: t('sync.conflicts.columns.source'), sortValue: (c) => c.sourceNodeName ?? shortId(c.sourceNodeId), render: (c) => c.sourceNodeName ?? <span className="mono">{shortId(c.sourceNodeId)}</span> },
    {
      key: 'entity',
      header: t('sync.conflicts.columns.entity'),
      sortValue: (c) => shortTypeName(c.entityType),
      render: (c) => (
        <span>
          <span title={c.entityType}>{shortTypeName(c.entityType)}</span>
          <span className="table__cell-sub mono" title={c.entityKey}>
            {c.entityKey.length > 40 ? `${c.entityKey.slice(0, 39)}…` : c.entityKey}
          </span>
        </span>
      ),
    },
    {
      key: 'tournament',
      header: t('sync.conflicts.columns.tournament'),
      sortValue: (c) => (c.tournamentId ? tournamentLabel(c.tournamentId) : null),
      render: (c) => <span title={c.tournamentId ?? undefined}>{tournamentLabel(c.tournamentId)}</span>,
    },
    { key: 'operation', header: t('sync.conflicts.columns.operation'), sortValue: (c) => labels.operation(c.incomingOperation), render: (c) => <Badge>{labels.operation(c.incomingOperation)}</Badge> },
    {
      key: 'error',
      header: t('sync.conflicts.columns.error'),
      render: (c) => (c.error ? <span className="sync-error mono">{c.error.length > 80 ? `${c.error.slice(0, 79)}…` : c.error}</span> : null),
    },
    ...(filter !== 'Pending'
      ? [
          {
            key: 'resolution',
            header: t('sync.conflicts.columns.resolution'),
            sortValue: (c: SyncConflictDto) => labels.status(c.status),
            render: (c: SyncConflictDto) => (
              <span>
                <Badge tone={STATUS_TONE[c.status] ?? 'neutral'}>{labels.status(c.status)}</Badge>
                {c.resolvedAt && <span className="table__cell-sub nowrap">{fmt.dateTime(c.resolvedAt)}</span>}
              </span>
            ),
          } as Column<SyncConflictDto>,
        ]
      : []),
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (c) => (
        <Button size="sm" variant={c.status === 'Pending' ? 'primary' : 'ghost'} onClick={() => setSelected(c)}>
          {c.status === 'Pending' ? t('sync.conflicts.resolve') : t('sync.conflicts.view')}
        </Button>
      ),
    },
  ];

  return (
    <Card
      title={
        <span className="row">
          <span>{t('sync.conflicts.title')}</span>
          {status.pendingConflicts > 0 && <Badge tone="danger">{status.pendingConflicts}</Badge>}
        </span>
      }
      subtitle={t('sync.conflicts.subtitle')}
      actions={
        <>
          <Select
            aria-label={t('sync.conflicts.statusFilter')}
            value={filter}
            onChange={(e) => setFilter(e.target.value as ConflictStatus)}
            options={CONFLICT_STATUSES.map((s) => ({ value: s, label: labels.status(s) }))}
          />
          <Button icon="refresh" iconOnly label={t('common.refresh')} onClick={() => void conflicts.refetch()} loading={conflicts.isFetching && !conflicts.isLoading} />
        </>
      }
      flush
    >
      <DataTable
        columns={columns}
        rows={conflicts.data}
        rowKey={(c) => c.id}
        loading={conflicts.isLoading}
        error={conflicts.error}
        onRetry={() => void conflicts.refetch()}
        empty={<EmptyState icon="check" title={filter === 'Pending' ? t('sync.conflicts.emptyPending') : t('sync.conflicts.empty')} />}
      />
      <ConflictDetailModal conflict={selected} tournamentLabel={tournamentLabel} onClose={() => setSelected(null)} />
    </Card>
  );
}

// ------------------------------------------------------------------ Detail + payload diff

type Parsed = { ok: true; value: unknown } | { ok: false; raw: string } | null;

function parsePayload(json: string | null): Parsed {
  if (json === null || json === undefined || json === '') return null;
  try {
    return { ok: true, value: JSON.parse(json) as unknown };
  } catch {
    return { ok: false, raw: json };
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Top-level keys whose values differ (missing on one side counts as different). */
function differingKeys(a: Parsed, b: Parsed): Set<string> {
  const result = new Set<string>();
  const av = a?.ok && isRecord(a.value) ? a.value : null;
  const bv = b?.ok && isRecord(b.value) ? b.value : null;
  if (!av || !bv) return result;
  for (const key of new Set([...Object.keys(av), ...Object.keys(bv)])) {
    if (!(key in av) || !(key in bv) || JSON.stringify(av[key]) !== JSON.stringify(bv[key])) result.add(key);
  }
  return result;
}

function PayloadView({ title, parsed, diff }: { title: string; parsed: Parsed; diff: Set<string> }) {
  const { t } = useTranslation();
  let body;
  if (!parsed) {
    body = <div className="sync-json sync-json--empty subtle">{t('sync.conflicts.absent')}</div>;
  } else if (!parsed.ok) {
    body = (
      <>
        <Alert tone="warning">{t('sync.conflicts.invalidJson')}</Alert>
        <pre className="sync-json">{parsed.raw}</pre>
      </>
    );
  } else if (isRecord(parsed.value)) {
    const entries = Object.entries(parsed.value);
    body = (
      <pre className="sync-json">
        {'{\n'}
        {entries.map(([key, value], i) => {
          const text = JSON.stringify(value, null, 2).replace(/\n/g, '\n  ');
          return (
            <span key={key} className={diff.has(key) ? 'sync-json__line sync-json__line--diff' : 'sync-json__line'}>
              {`  ${JSON.stringify(key)}: ${text}${i < entries.length - 1 ? ',' : ''}\n`}
            </span>
          );
        })}
        {'}'}
      </pre>
    );
  } else {
    body = <pre className="sync-json">{JSON.stringify(parsed.value, null, 2)}</pre>;
  }
  return (
    <div className="sync-payload">
      <div className="sync-payload__title">{title}</div>
      {body}
    </div>
  );
}

function ConflictDetailModal({
  conflict,
  tournamentLabel,
  onClose,
}: {
  conflict: SyncConflictDto | null;
  tournamentLabel: (id: string | null) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const labels = useConflictLabels();
  const [resolution, setResolution] = useState<ConflictResolution | null>(null);
  const resolve = useSyncMutation((a: { id: string; resolution: ConflictResolution; reason: string }) => syncApi.resolve(a.id, a.resolution, a.reason));

  const current = useMemo(() => parsePayload(conflict?.currentPayload ?? null), [conflict]);
  const incoming = useMemo(() => parsePayload(conflict?.incomingPayload ?? null), [conflict]);
  const diff = useMemo(() => differingKeys(current, incoming), [current, incoming]);

  if (!conflict) return null;
  const source = conflict.sourceNodeName ?? shortId(conflict.sourceNodeId);
  const pending = conflict.status === 'Pending';
  const bothObjects = current?.ok && incoming?.ok && isRecord(current.value) && isRecord(incoming.value);

  return (
    <>
      <Modal
        open={resolution === null}
        title={t('sync.conflicts.detailTitle')}
        size="lg"
        onClose={onClose}
        footer={
          pending ? (
            <>
              <Button onClick={onClose}>{t('common.close')}</Button>
              <Button onClick={() => setResolution('KeepCurrent')}>{t('sync.conflicts.keepCurrent')}</Button>
              <Button variant="primary" onClick={() => setResolution('AcceptIncoming')}>
                {t('sync.conflicts.acceptIncoming')}
              </Button>
            </>
          ) : (
            <Button onClick={onClose}>{t('common.close')}</Button>
          )
        }
      >
        <div className="stack">
          <div className="row">
            <Badge tone={STATUS_TONE[conflict.status] ?? 'neutral'}>{labels.status(conflict.status)}</Badge>
            <Badge tone={REASON_TONE[conflict.reason] ?? 'neutral'}>{labels.reason(conflict.reason)}</Badge>
            <Badge>{labels.operation(conflict.incomingOperation)}</Badge>
          </div>
          {labels.reasonHint(conflict.reason) && <p className="muted">{labels.reasonHint(conflict.reason)}</p>}
          <dl className="kv">
            <dt>{t('sync.conflicts.columns.detectedAt')}</dt>
            <dd>{fmt.dateTime(conflict.detectedAt)}</dd>
            <dt>{t('sync.conflicts.columns.source')}</dt>
            <dd>{source}</dd>
            <dt>{t('sync.conflicts.incomingOccurredAt')}</dt>
            <dd>{fmt.dateTime(conflict.incomingOccurredAt)}</dd>
            <dt>{t('sync.conflicts.entityType')}</dt>
            <dd>
              {shortTypeName(conflict.entityType)} <span className="subtle mono">{conflict.entityType}</span>
            </dd>
            <dt>{t('sync.conflicts.entityKey')}</dt>
            <dd className="mono">{conflict.entityKey}</dd>
            <dt>{t('sync.conflicts.columns.tournament')}</dt>
            <dd>
              {tournamentLabel(conflict.tournamentId)} {conflict.tournamentId && <span className="subtle mono">{conflict.tournamentId}</span>}
            </dd>
            {conflict.matchId && (
              <>
                <dt>{t('sync.conflicts.matchId')}</dt>
                <dd className="mono">{conflict.matchId}</dd>
              </>
            )}
            {conflict.error && (
              <>
                <dt>{t('sync.conflicts.columns.error')}</dt>
                <dd className="mono sync-error">{conflict.error}</dd>
              </>
            )}
            {conflict.resolvedAt && (
              <>
                <dt>{t('sync.conflicts.resolvedAt')}</dt>
                <dd>{fmt.dateTime(conflict.resolvedAt)}</dd>
                <dt>{t('sync.conflicts.resolutionReason')}</dt>
                <dd>{conflict.resolutionReason ?? '—'}</dd>
              </>
            )}
          </dl>
          {bothObjects && (
            <div className="subtle">
              {diff.size > 0 ? (
                <>
                  {t('sync.conflicts.differences', { count: diff.size })}:{' '}
                  {[...diff].map((k) => (
                    <code key={k} className="sync-diff-key">
                      {k}
                    </code>
                  ))}
                </>
              ) : (
                t('sync.conflicts.noDifferences')
              )}
            </div>
          )}
          <div className="sync-compare">
            <PayloadView title={t('sync.conflicts.current')} parsed={current} diff={diff} />
            <PayloadView title={t('sync.conflicts.incoming', { source })} parsed={incoming} diff={diff} />
          </div>
          {pending && (
            <ul className="sync-choices">
              <li>
                <strong>{t('sync.conflicts.acceptIncoming')}</strong>: {t('sync.conflicts.acceptIncomingMessage', { source })}
              </li>
              <li>
                <strong>{t('sync.conflicts.keepCurrent')}</strong>: {t('sync.conflicts.keepCurrentMessage')}
              </li>
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={resolution !== null}
        tone={resolution === 'AcceptIncoming' ? 'danger' : 'primary'}
        title={resolution === 'AcceptIncoming' ? t('sync.conflicts.acceptIncomingTitle') : t('sync.conflicts.keepCurrentTitle')}
        message={resolution === 'AcceptIncoming' ? t('sync.conflicts.acceptIncomingMessage', { source }) : t('sync.conflicts.keepCurrentMessage')}
        warning={t('sync.conflicts.resolveWarning')}
        confirmLabel={resolution === 'AcceptIncoming' ? t('sync.conflicts.acceptIncoming') : t('sync.conflicts.keepCurrent')}
        onClose={() => setResolution(null)}
        onConfirm={async (reason) => {
          if (!resolution) return;
          await resolve.mutateAsync({ id: conflict.id, resolution, reason });
          toast.success(t('sync.conflicts.resolved'));
          onClose();
        }}
      />
    </>
  );
}
