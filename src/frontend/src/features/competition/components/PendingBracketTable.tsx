import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, type Column } from '@/components/ui';
import { TeamLogo, useMatchLabels } from '@/features/matches';
import { useFormat } from '@/i18n/helpers';
import { usePendingBracketMatches } from '../api';
import type { BracketFeedRef, PendingBracketMatchDto, TeamRef } from '../types';

export interface PendingBracketFilter {
  tournamentId?: string;
  seasonId?: string;
  stageId?: string;
  teamId?: string;
  /** UTC ISO bounds on the planned time (a match without time is kept). */
  from?: string;
  to?: string;
  /** Free text on code, stage and team names. */
  search?: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const sourceKey = (s: BracketFeedRef) => (s.loser ? 'competition.engine.bracket.layout.fromLoser' : 'competition.engine.bracket.layout.fromWinner');

function Side({ team, source }: { team: TeamRef | null; source: BracketFeedRef | null }) {
  const { t } = useTranslation();
  if (team) {
    const name = team.shortName ?? team.code ?? '?';
    return (
      <>
        <TeamLogo src={team.logoPath} name={name} size={22} />
        <strong>{name}</strong>
      </>
    );
  }
  return (
    <strong className="subtle" title={source ? t(sourceKey(source), { code: source.code }) : undefined}>
      {t('competition.pending.tbd')}
    </strong>
  );
}

/**
 * Bracket matches whose teams are not all known yet (ADR-058): "SGP vs TBD" with the planned time, under the upcoming
 * match lists (Referee desk, Schedule, OBS). Hidden when there is none. Opened only once the match exists; `onEdit`
 * (Schedule page) adds an edit action that changes only the planned time.
 */
export function PendingBracketTable({
  filter = {},
  enabled = true,
  onEdit,
}: {
  filter?: PendingBracketFilter;
  enabled?: boolean;
  onEdit?: (match: PendingBracketMatchDto) => void;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const query = usePendingBracketMatches(filter.tournamentId, enabled);

  const rows = useMemo(() => {
    const q = filter.search ? norm(filter.search) : '';
    return (query.data ?? []).filter((p) => {
      if (filter.seasonId && p.seasonId !== filter.seasonId) return false;
      if (filter.stageId && p.stageId !== filter.stageId) return false;
      if (filter.teamId && p.teamA?.teamId !== filter.teamId && p.teamB?.teamId !== filter.teamId) return false;
      if (p.scheduledStartTime && filter.from && p.scheduledStartTime < filter.from) return false;
      if (p.scheduledStartTime && filter.to && p.scheduledStartTime > filter.to) return false;
      return !q || norm(`${p.code} ${p.name ?? ''} ${p.stageName} ${p.teamA?.shortName ?? ''} ${p.teamB?.shortName ?? ''}`).includes(q);
    });
  }, [query.data, filter.seasonId, filter.stageId, filter.teamId, filter.from, filter.to, filter.search]);

  if (!enabled || rows.length === 0) return null;

  const sources = (p: PendingBracketMatchDto) =>
    [p.teamA ? null : p.sourceA, p.teamB ? null : p.sourceB]
      .filter((s): s is BracketFeedRef => !!s)
      .map((s) => t(sourceKey(s), { code: s.code }))
      .join(' · ');

  const columns: Column<PendingBracketMatchDto>[] = [
    {
      key: 'code',
      header: t('competition.pending.code'),
      className: 'nowrap',
      sortValue: (p) => p.code,
      render: (p) => (
        <span>
          <span className="mono">{p.code}</span>
          <span className="table__cell-sub">{p.name ? `${p.name} · ${p.stageName}` : p.stageName}</span>
        </span>
      ),
    },
    {
      key: 'teams',
      header: t('competition.pending.teams'),
      render: (p) => (
        <span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Side team={p.teamA} source={p.sourceA} />
            <span className="subtle">{t('matches.vs')}</span>
            <Side team={p.teamB} source={p.sourceB} />
          </span>
          {sources(p) && <span className="table__cell-sub">{sources(p)}</span>}
        </span>
      ),
    },
    {
      key: 'bo',
      header: t('competition.pending.format'),
      className: 'nowrap',
      sortValue: (p) => p.bestOf,
      render: (p) => (
        <span>
          {p.bestOf ? labels.bestOf(p.bestOf) : '—'}
          {p.sidePriorityTeam && p.sidePriorityGames && (
            <span className="table__cell-sub">
              {t('schedule.sidePriority.summary', {
                team:
                  (p.sidePriorityTeam === 'TeamA' ? p.teamA : p.teamB)?.shortName ??
                  t(p.sidePriorityTeam === 'TeamA' ? 'schedule.form.teamA' : 'schedule.form.teamB'),
                games:
                  p.sidePriorityGames === 1 ? t('schedule.sidePriority.gamesOne') : t('schedule.sidePriority.gamesRange', { count: p.sidePriorityGames }),
              })}
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'time',
      header: t('competition.pending.time'),
      className: 'nowrap',
      sortValue: (p) => p.scheduledStartTime,
      render: (p) => (p.scheduledStartTime ? fmt.dateTime(p.scheduledStartTime) : <span className="subtle">{t('competition.pending.noTime')}</span>),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (p) => <Badge tone="neutral">{p.teamA && p.teamB ? t('competition.pending.waitingMatch') : t('competition.pending.waiting')}</Badge>,
    },
  ];
  if (onEdit)
    columns.push({
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (p) => (
        <Button size="sm" variant="ghost" icon="edit" onClick={() => onEdit(p)}>
          {t('schedule.actions.edit')}
        </Button>
      ),
    });

  return (
    <Card title={t('competition.pending.title')} subtitle={t('competition.pending.hint')} flush>
      <DataTable columns={columns} rows={rows} rowKey={(p) => p.nodeId} />
    </Card>
  );
}
