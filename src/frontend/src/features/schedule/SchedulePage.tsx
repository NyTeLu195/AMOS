import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocalName } from '@/features/prematch/names';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Icon,
  Input,
  PageHeader,
  Pagination,
  Select,
  useToast,
  type Column,
  type SortState,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  EDITABLE_MATCH_STATUSES,
  MATCH_STATUSES,
  MatchStatusBadge,
  ResetMatchDialog,
  ResultTypeBadge,
  TeamLogo,
  asUtc,
  localDateToUtcIso,
  matchesApi,
  useMatchCommand,
  useMatchLabels,
  useSidePriority,
  useMatchResetEnabled,
  useMatches,
  type MatchListFilter,
  type MatchStatus,
  type MatchSummaryDto,
  type ScheduleMatchRequest,
} from '@/features/matches';
import { useSeasons, useSeasonTeams, useStages, useTournaments } from '@/features/tournaments/api';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi } from '@/features/competition/api';
import { PendingBracketTable } from '@/features/competition/components/PendingBracketTable';
import type { PendingBracketMatchDto } from '@/features/competition/types';
import { MatchFormModal } from './MatchFormModal';
import { PendingMatchFormModal } from './PendingMatchFormModal';
import './schedule.css';

const PAGE_SIZE = 50;
/** Columns the matches API sorts by (ScheduleService.ListAsync). */
const SORT_KEYS = ['code', 'scheduled', 'status'];
const FILTER_KEYS = ['tournamentId', 'seasonId', 'stageId', 'teamId', 'status', 'from', 'to'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; match: MatchSummaryDto }
  | { kind: 'postpone'; match: MatchSummaryDto }
  | { kind: 'cancel'; match: MatchSummaryDto }
  | { kind: 'reset'; match: MatchSummaryDto };

/**
 * Match schedule (§9). Everyone with Matches.ViewSchedule sees the filtered list; Matches.Schedule (Referee Lead /
 * Admin) can create, edit (Scheduled / Postponed only), postpone and cancel. Rows open the Referee or OBS workspace.
 * Matches.Reset (test support, server switch Matches:ResetEnabled) adds "Reset (test)" on matches that left Scheduled.
 */
export default function SchedulePage() {
  const { t } = useTranslation();
  const localName = useLocalName();
  const labels = useMatchLabels();
  const sidePriority = useSidePriority();
  const fmt = useFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canSchedule = hasPermission(Permissions.MatchesSchedule);
  const canCreateTieBreak = hasPermission(Permissions.MatchesCreateTieBreak);
  const canCreate = canSchedule || canCreateTieBreak;
  const canManageBracket = hasPermission(Permissions.CompetitionManage);
  const canLookup = hasPermission(Permissions.TournamentsView);
  const canOperate = hasPermission(Permissions.MatchesOperate);
  const canViewLive = hasPermission(Permissions.MatchesViewLive);

  const [params, setParams] = useSearchParams();
  const get = (k: FilterKey) => params.get(k) ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const setFilter = (patch: Partial<Record<FilterKey | 'page', string>>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const filter: MatchListFilter = useMemo(
    () => ({
      tournamentId: get('tournamentId') || undefined,
      seasonId: get('seasonId') || undefined,
      stageId: get('stageId') || undefined,
      teamId: get('teamId') || undefined,
      status: (get('status') || undefined) as MatchStatus | undefined,
      from: localDateToUtcIso(get('from')) ?? undefined,
      to: localDateToUtcIso(get('to'), true) ?? undefined,
      page,
      pageSize: PAGE_SIZE,
      sortBy: params.get('sort') || undefined,
      sortDir: params.get('dir') === 'desc' ? 'desc' : params.get('sort') ? 'asc' : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [params],
  );
  const sort: SortState | null = filter.sortBy ? { key: filter.sortBy, dir: filter.sortDir ?? 'asc' } : null;
  const setSort = (s: SortState | null) => {
    const next = new URLSearchParams(params);
    if (s) {
      next.set('sort', s.key);
      next.set('dir', s.dir);
    } else {
      next.delete('sort');
      next.delete('dir');
    }
    next.delete('page');
    setParams(next, { replace: true });
  };
  const query = useMatches(filter);
  // The reset switch is server configuration: probed once with the preview of any listed match.
  const canReset = useMatchResetEnabled(query.data?.items[0]?.id, hasPermission(Permissions.MatchesReset));

  const tournaments = useTournaments();
  const seasons = useSeasons(canLookup ? filter.tournamentId : undefined);
  const stages = useStages(canLookup ? filter.seasonId : undefined);
  const teams = useSeasonTeams(canLookup ? filter.seasonId : undefined);
  const tournamentName = (id: string) => tournaments.data?.find((x) => x.id === id)?.name;
  const seasonName = (id: string) => seasons.data?.find((x) => x.id === id)?.name;
  const stageName = (id: string | null) => (id ? stages.data?.find((x) => x.id === id)?.name : undefined);

  const [dialog, setDialog] = useState<Dialog | null>(null);
  /** Bracket match still waiting for its teams: only its time is edited. */
  const [pendingEdit, setPendingEdit] = useState<PendingBracketMatchDto | null>(null);
  const queryClient = useQueryClient();
  const save = useMatchCommand(null, ({ id, request, reason }: { id: string | null; request: ScheduleMatchRequest; reason: string | null }) =>
    id ? matchesApi.update(id, request, reason) : matchesApi.create(request),
  );
  const postpone = useMatchCommand(null, ({ id, reason }: { id: string; reason: string }) => matchesApi.postpone(id, reason));
  const cancel = useMatchCommand(null, ({ id, reason }: { id: string; reason: string }) => matchesApi.cancel(id, reason));

  const openMatch = (m: MatchSummaryDto) => {
    if (canOperate) navigate(`/referee?matchId=${encodeURIComponent(m.id)}`);
    else if (canViewLive) navigate(`/obs?matchId=${encodeURIComponent(m.id)}`);
  };
  const canOpen = canOperate || canViewLive;

  const columns: Column<MatchSummaryDto>[] = [
    {
      key: 'code',
      header: t('schedule.columns.code'),
      className: 'nowrap',
      render: (m) => (
        <span>
          <span className="mono">{m.code}</span>
          {m.kind !== 'Regular' && (
            <span className="table__cell-sub">
              <Badge tone={m.kind === 'TieBreak' ? 'warning' : 'info'}>{labels.matchKind(m.kind)}</Badge>
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'scheduled',
      header: t('schedule.columns.scheduled'),
      className: 'nowrap',
      sortValue: (m) => m.scheduledStartTime,
      render: (m) => (
        <span>
          {m.scheduledStartTime ? fmt.dateTime(asUtc(m.scheduledStartTime)) : <span className="subtle">{t('schedule.notScheduled')}</span>}
          {(m.round != null || m.matchOrder != null) && (
            <span className="table__cell-sub">
              {[m.round != null ? t('schedule.round', { round: m.round }) : null, m.matchOrder != null ? t('schedule.order', { order: m.matchOrder }) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'competition',
      header: t('schedule.columns.competition'),
      sortValue: (m) => tournamentName(m.tournamentId),
      render: (m) => (
        <span>
          {tournamentName(m.tournamentId) ?? <span className="subtle mono">{m.tournamentId.slice(0, 8)}</span>}
          {(seasonName(m.seasonId) || stageName(m.stageId) || m.bracketPosition) && (
            <span className="table__cell-sub">
              {[seasonName(m.seasonId), stageName(m.stageId), m.bracketPosition ? t('schedule.bracket', { position: m.bracketPosition }) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
          {m.venueName && (
            <span className="table__cell-sub" title={t('venues.schedule.column')}>
              <Icon name="pin" size={12} /> {localName({ name: m.venueName, nameEn: m.venueNameEn })}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'match',
      header: t('schedule.columns.match'),
      sortValue: (m) => `${m.teamAName} ${m.teamBName}`,
      render: (m) => (
        <span className="schedule-teams">
          <span className={`schedule-teams__team${m.winnerTeamId === m.teamAId ? ' schedule-teams__team--winner' : ''}`}>
            <TeamLogo src={m.teamALogo} name={m.teamAName} size={22} />
            {m.teamAName}
          </span>
          <span className="subtle">{t('matches.vs')}</span>
          <span className={`schedule-teams__team${m.winnerTeamId === m.teamBId ? ' schedule-teams__team--winner' : ''}`}>
            <TeamLogo src={m.teamBLogo} name={m.teamBName} size={22} />
            {m.teamBName}
          </span>
        </span>
      ),
    },
    {
      key: 'score',
      header: t('schedule.columns.score'),
      className: 'nowrap',
      sortValue: (m) => (m.status === 'Scheduled' || m.status === 'Postponed' || m.status === 'Cancelled' ? null : `${m.teamAScore} – ${m.teamBScore}`),
      render: (m) =>
        m.status === 'Scheduled' || m.status === 'Postponed' || m.status === 'Cancelled' ? (
          <span className="subtle">—</span>
        ) : (
          <span>
            <strong className="schedule-score">
              {m.teamAScore} – {m.teamBScore}
            </strong>
            {(m.actualTeamAScore !== m.teamAScore || m.actualTeamBScore !== m.teamBScore) && (
              <span className="table__cell-sub">{t('schedule.actualScore', { a: m.actualTeamAScore, b: m.actualTeamBScore })}</span>
            )}
          </span>
        ),
    },
    {
      key: 'format',
      header: t('schedule.columns.format'),
      className: 'nowrap',
      sortValue: (m) => m.bestOf,
      render: (m) => {
        const priority = sidePriority(m);
        return (
          <span>
            {labels.bestOf(m.bestOf)}
            {priority && <span className="table__cell-sub">{t('schedule.sidePriority.summary', priority)}</span>}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: t('schedule.columns.status'),
      sortValue: (m) => labels.matchStatus(m.status),
      render: (m) => (
        <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          <MatchStatusBadge status={m.status} />
          <ResultTypeBadge resultType={m.resultType} />
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (m) => {
        const editable = EDITABLE_MATCH_STATUSES.includes(m.status);
        return (
          <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
            {canOpen && (
              <Button
                size="sm"
                variant="ghost"
                icon={canOperate ? 'whistle' : 'broadcast'}
                title={canOperate ? t('schedule.actions.openReferee') : t('schedule.actions.openObs')}
                onClick={() => openMatch(m)}
              >
                {t('schedule.actions.open')}
              </Button>
            )}
            {canSchedule && editable && (
              <Button size="sm" variant="ghost" icon="edit" onClick={() => setDialog({ kind: 'edit', match: m })}>
                {t('schedule.actions.edit')}
              </Button>
            )}
            {canSchedule && m.status === 'Scheduled' && (
              <Button size="sm" variant="ghost" icon="calendar" onClick={() => setDialog({ kind: 'postpone', match: m })}>
                {t('schedule.actions.postpone')}
              </Button>
            )}
            {canSchedule && editable && (
              <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setDialog({ kind: 'cancel', match: m })}>
                {t('schedule.actions.cancel')}
              </Button>
            )}
            {canReset && m.status !== 'Scheduled' && (
              <Button
                size="sm"
                variant="danger-ghost"
                icon="refresh"
                title={t('matches.reset.action')}
                onClick={() => setDialog({ kind: 'reset', match: m })}
              >
                {t('matches.reset.actionShort')}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const hasFilters = FILTER_KEYS.some((k) => get(k));
  const d = dialog;
  const confirmMatch = d && (d.kind === 'postpone' || d.kind === 'cancel') ? d.match : null;

  return (
    <div className="page">
      <PageHeader
        title={t('nav.schedule')}
        subtitle={t('schedule.subtitle')}
        actions={
          <>
            <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
              {t('common.refresh')}
            </Button>
            {canCreate && (
              <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'create' })}>
                {t('schedule.newMatch')}
              </Button>
            )}
          </>
        }
      />

      {!canCreate && <Alert tone="info">{t('schedule.readOnly')}</Alert>}

      <Card flush>
        <div className="toolbar schedule-filters">
          {canLookup && (
            <>
              <Select
                label={t('schedule.filters.tournament')}
                value={get('tournamentId')}
                onChange={(e) => setFilter({ tournamentId: e.target.value, seasonId: '', stageId: '', teamId: '' })}
                options={[
                  { value: '', label: t('schedule.filters.allTournaments') },
                  ...(tournaments.data ?? []).map((x) => ({ value: x.id, label: x.name })),
                ]}
              />
              <Select
                label={t('schedule.filters.season')}
                value={get('seasonId')}
                disabled={!get('tournamentId')}
                onChange={(e) => setFilter({ seasonId: e.target.value, stageId: '', teamId: '' })}
                options={[{ value: '', label: t('schedule.filters.allSeasons') }, ...(seasons.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
              />
              <Select
                label={t('schedule.filters.stage')}
                value={get('stageId')}
                disabled={!get('seasonId')}
                onChange={(e) => setFilter({ stageId: e.target.value })}
                options={[{ value: '', label: t('schedule.filters.allStages') }, ...(stages.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
              />
              <Select
                label={t('schedule.filters.team')}
                value={get('teamId')}
                disabled={!get('seasonId')}
                title={!get('seasonId') ? t('schedule.filters.selectSeasonFirst') : undefined}
                onChange={(e) => setFilter({ teamId: e.target.value })}
                options={[
                  { value: '', label: t('schedule.filters.allTeams') },
                  ...(teams.data ?? []).map((tm) => ({ value: tm.teamId, label: `${tm.shortName} — ${tm.fullName}` })),
                ]}
              />
            </>
          )}
          <Select
            label={t('schedule.filters.status')}
            value={get('status')}
            onChange={(e) => setFilter({ status: e.target.value })}
            options={[{ value: '', label: t('schedule.filters.allStatuses') }, ...MATCH_STATUSES.map((s) => ({ value: s, label: labels.matchStatus(s) }))]}
          />
          <Input
            label={t('schedule.filters.from')}
            type="date"
            value={get('from')}
            max={get('to') || undefined}
            onChange={(e) => setFilter({ from: e.target.value })}
          />
          <Input
            label={t('schedule.filters.to')}
            type="date"
            value={get('to')}
            min={get('from') || undefined}
            onChange={(e) => setFilter({ to: e.target.value })}
          />
          {hasFilters && (
            <Button variant="ghost" icon="x" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              {t('schedule.filters.clear')}
            </Button>
          )}
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          rowKey={(m) => m.id}
          serverSort={{ sort, onSort: setSort, keys: SORT_KEYS }}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowClassName={(m) => (m.status === 'Cancelled' ? 'schedule-row--cancelled' : undefined)}
          empty={
            <EmptyState
              icon="calendar"
              title={t('schedule.empty')}
              description={canCreate ? t('schedule.emptyHint') : undefined}
              action={
                canCreate ? (
                  <Button variant="primary" icon="plus" onClick={() => setDialog({ kind: 'create' })}>
                    {t('schedule.newMatch')}
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={(p) => setFilter({ page: String(p) })} />
        )}
      </Card>

      <PendingBracketTable
        enabled={!filter.status || filter.status === 'Scheduled'}
        filter={{ tournamentId: filter.tournamentId, seasonId: filter.seasonId, stageId: filter.stageId, teamId: filter.teamId, from: filter.from, to: filter.to }}
        onEdit={canSchedule || canManageBracket ? setPendingEdit : undefined}
      />

      <PendingMatchFormModal
        match={pendingEdit}
        onClose={() => setPendingEdit(null)}
        onSubmit={async (scheduledStartTime, reason, sidePriority) => {
          if (!pendingEdit) return;
          await competitionApi.setNodeSchedule(pendingEdit.nodeId, { scheduledStartTime, reason, sidePriority });
          await queryClient.invalidateQueries({ queryKey: ['matches', 'bracket-pending'] });
          toast.success(t('competition.pending.saved', { code: pendingEdit.code }));
        }}
      />

      <MatchFormModal
        open={d?.kind === 'create' || d?.kind === 'edit'}
        match={d?.kind === 'edit' ? d.match : null}
        defaults={{ tournamentId: filter.tournamentId, seasonId: filter.seasonId }}
        canSchedule={canSchedule}
        canCreateTieBreak={canCreateTieBreak}
        onClose={() => setDialog(null)}
        onSubmit={async (request, reason) => {
          const id = d?.kind === 'edit' ? d.match.id : null;
          const saved = await save.mutateAsync({ id, request, reason });
          toast.success(t(id ? 'schedule.done.updated' : 'schedule.done.created', { code: saved.code }));
        }}
      />

      <ConfirmDialog
        open={confirmMatch !== null}
        tone="danger"
        title={
          confirmMatch
            ? t(d?.kind === 'postpone' ? 'schedule.confirm.postponeTitle' : 'schedule.confirm.cancelTitle', { code: confirmMatch.code })
            : ''
        }
        message={d?.kind === 'postpone' ? t('schedule.confirm.postponeMessage') : t('schedule.confirm.cancelMessage')}
        irreversible={d?.kind === 'cancel'}
        confirmLabel={d?.kind === 'postpone' ? t('schedule.actions.postpone') : t('schedule.actions.cancel')}
        onClose={() => setDialog(null)}
        onConfirm={async (reason) => {
          if (!confirmMatch || !d) return;
          if (d.kind === 'postpone') {
            await postpone.mutateAsync({ id: confirmMatch.id, reason });
            toast.success(t('schedule.done.postponed', { code: confirmMatch.code }));
          } else {
            await cancel.mutateAsync({ id: confirmMatch.id, reason });
            toast.success(t('schedule.done.cancelled', { code: confirmMatch.code }));
          }
        }}
      />

      <ResetMatchDialog open={d?.kind === 'reset'} match={d?.kind === 'reset' ? d.match : null} onClose={() => setDialog(null)} />
    </div>
  );
}
