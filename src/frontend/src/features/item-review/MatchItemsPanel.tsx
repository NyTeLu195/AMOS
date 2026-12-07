import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { Alert, Button, Card, ConfirmDialog, EmptyState, ErrorState, LoadingState, Select, useToast } from '@/components/ui';
import { TeamLogo } from '@/features/matches';
import { itemReviewApi, usePreMatchMutation } from '@/features/prematch/api';
import { VenueLine, WindowBadge } from '@/features/prematch/components';
import type { ItemDto } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';
import { useReviewMatch } from './api';
import { ApproveDialog } from './ApproveDialog';
import { ItemRow } from './ItemRow';
import { NO_FILTERS, REVIEW_STATUSES, matchAreas, matchClosed, matchesFilters, sortForReview, type ItemFilters } from './logic';
import { PrintDialog } from './PrintDialog';

type Pending =
  | { kind: 'approve'; item: ItemDto }
  | { kind: 'reject'; item: ItemDto }
  | { kind: 'unapprove'; item: ItemDto }
  | { kind: 'approveAll'; teamId: string; teamName: string; count: number };

/** Items of one match, per team, with filters, review actions and the per-area print. */
export function MatchItemsPanel({ matchId }: { matchId: string }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const fmt = useFormat();
  const toast = useToast();
  const query = useReviewMatch(matchId);
  const [filters, setFilters] = useState<ItemFilters>(NO_FILTERS);
  const [action, setAction] = useState<Pending | null>(null);
  const [printing, setPrinting] = useState(false);

  const reject = usePreMatchMutation((a: { id: string; reason: string }) => itemReviewApi.reject(a.id, a.reason));
  const unapprove = usePreMatchMutation((a: { id: string; reason: string }) => itemReviewApi.unapprove(a.id, a.reason));
  const approveAll = usePreMatchMutation((teamId: string) => itemReviewApi.approveAll(matchId, teamId));

  const data = query.data;
  const areas = useMemo(() => (data ? matchAreas(data.match, data.items) : []), [data]);

  if (query.isLoading) return <LoadingState />;
  if (query.error || !data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const m = data.match;
  const closed = matchClosed(m);
  const canAct = data.canReview && !closed;
  const teams = [
    { id: m.teamAId, name: m.teamAName, logo: m.teamALogo },
    { id: m.teamBId, name: m.teamBName, logo: m.teamBLogo },
  ];
  const filtered = data.items.filter((i) => matchesFilters(i, filters));
  const hasFilters = filters.area !== '' || filters.status !== '' || filters.team !== '';
  const set = (patch: Partial<ItemFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const hasApproved = data.items.some((i) => i.status === 'Approved');

  return (
    <div className="stack">
      <Card
        title={
          <span className="row">
            <span className="mono">{m.code}</span>
            <span>
              {m.teamAName} – {m.teamBName}
            </span>
          </span>
        }
        subtitle={
          <span className="row">
            <span>{m.scheduledStartTime ? fmt.dateTime(m.scheduledStartTime) : t('itemReview.matches.noTime')}</span>
            <VenueLine venue={m.venue} />
            <WindowBadge window={m.itemWindow} label={t('itemReview.itemWindow')} />
          </span>
        }
        actions={
          <Button icon="printer" onClick={() => setPrinting(true)} disabled={!m.venue || !hasApproved}>
            {t('itemReview.action.print')}
          </Button>
        }
        flush
      >
        <div className="toolbar">
          <Select
            label={t('itemReview.filters.area')}
            value={filters.area}
            onChange={(e) => set({ area: e.target.value })}
            options={[{ value: '', label: t('itemReview.filters.allAreas') }, ...areas.map((a) => ({ value: a.id, label: localName(a) }))]}
          />
          <Select
            label={t('itemReview.filters.status')}
            value={filters.status}
            onChange={(e) => set({ status: e.target.value })}
            options={[{ value: '', label: t('itemReview.filters.allStatuses') }, ...REVIEW_STATUSES.map((s) => ({ value: s, label: t(`prematch.status.${s}`) }))]}
          />
          <Select
            label={t('itemReview.filters.team')}
            value={filters.team}
            onChange={(e) => set({ team: e.target.value })}
            options={[{ value: '', label: t('itemReview.filters.allTeams') }, ...teams.map((x) => ({ value: x.id, label: x.name }))]}
          />
          {hasFilters && (
            <Button variant="ghost" icon="x" onClick={() => setFilters(NO_FILTERS)}>
              {t('itemReview.filters.clear')}
            </Button>
          )}
        </div>
        {(!data.canReview || closed) && (
          <div className="ir-notice">
            <Alert tone="info">{closed ? t('itemReview.closed') : t('itemReview.readOnly')}</Alert>
          </div>
        )}
      </Card>

      {teams
        .filter((team) => !filters.team || filters.team === team.id)
        .map((team) => {
          const all = data.items.filter((i) => i.teamId === team.id);
          const shown = sortForReview(filtered.filter((i) => i.teamId === team.id));
          const pending = all.filter((i) => i.status === 'Pending').length;
          return (
            <Card
              key={team.id}
              title={
                <span className="row">
                  <TeamLogo src={team.logo} name={team.name} size={28} />
                  {team.name}
                </span>
              }
              subtitle={t('itemReview.team.summary', { total: all.length, pending })}
              actions={
                canAct && pending > 0 ? (
                  <Button variant="primary" icon="check" onClick={() => setAction({ kind: 'approveAll', teamId: team.id, teamName: team.name, count: pending })}>
                    {t('itemReview.action.approveAll', { count: pending })}
                  </Button>
                ) : undefined
              }
              flush
            >
              {shown.length === 0 ? (
                <EmptyState icon="package" title={all.length === 0 ? t('itemReview.team.empty') : t('itemReview.team.noMatch')} />
              ) : (
                <ul className="ir-items">
                  {shown.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      canAct={canAct}
                      onApprove={() => setAction({ kind: 'approve', item })}
                      onReject={() => setAction({ kind: 'reject', item })}
                      onUnapprove={() => setAction({ kind: 'unapprove', item })}
                    />
                  ))}
                </ul>
              )}
            </Card>
          );
        })}

      {action?.kind === 'approve' && <ApproveDialog key={action.item.id} item={action.item} onClose={() => setAction(null)} />}
      <ConfirmDialog
        open={action?.kind === 'reject'}
        title={action?.kind === 'reject' ? t('itemReview.reject.title', { name: action.item.name }) : ''}
        message={t('itemReview.reject.message')}
        confirmLabel={t('itemReview.action.reject')}
        onClose={() => setAction(null)}
        onConfirm={async (reason) => {
          if (action?.kind !== 'reject') return;
          await reject.mutateAsync({ id: action.item.id, reason });
          toast.success(t('itemReview.toast.rejected', { name: action.item.name }));
        }}
      />
      <ConfirmDialog
        open={action?.kind === 'unapprove'}
        title={action?.kind === 'unapprove' ? t('itemReview.unapprove.title', { name: action.item.name }) : ''}
        message={t('itemReview.unapprove.message')}
        confirmLabel={t('itemReview.action.unapprove')}
        onClose={() => setAction(null)}
        onConfirm={async (reason) => {
          if (action?.kind !== 'unapprove') return;
          await unapprove.mutateAsync({ id: action.item.id, reason });
          toast.success(t('itemReview.toast.unapproved', { name: action.item.name }));
        }}
      />
      <ConfirmDialog
        open={action?.kind === 'approveAll'}
        title={action?.kind === 'approveAll' ? t('itemReview.approveAll.title', { team: action.teamName }) : ''}
        message={action?.kind === 'approveAll' ? t('itemReview.approveAll.message', { count: action.count }) : undefined}
        tone="primary"
        requireReason={false}
        confirmLabel={t('itemReview.action.approve')}
        onClose={() => setAction(null)}
        onConfirm={async () => {
          if (action?.kind !== 'approveAll') return;
          await approveAll.mutateAsync(action.teamId);
          toast.success(t('itemReview.toast.approvedAll', { team: action.teamName }));
        }}
      />
      {printing && <PrintDialog match={m} items={data.items} areas={areas} onClose={() => setPrinting(false)} />}
    </div>
  );
}
