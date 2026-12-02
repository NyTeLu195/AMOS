import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingState, Tabs } from '@/components/ui';
import type { MatchSummaryDto } from '@/features/matches';
import { useStages } from '@/features/tournaments/api';
import type { StageDto } from '@/features/tournaments/types';
import { useSeasonTeamIndex } from '../engine/shared';
import type { TeamRef } from '../types';
import { useOverviewRealtime, useSeasonMatches, useStageBestOf } from './hooks';
import type { TeamLogos } from './MatchCard';
import { UNASSIGNED_STAGE, commonBestOf, currentStageId, isLive, stageKind } from './model';
import { BracketStagePanel, GroupsStagePanel, RoundsStagePanel, SwissStagePanel, type StagePanelProps } from './StagePanels';
import '../competition.css';
import './overview.css';

/**
 * Read-only competition overview of a season (organizers, referees, OBS): one tab per stage in stage order,
 * each drawn in its format (Swiss rounds by record, groups with standings, elimination bracket, or rounds) with
 * the schedule mapped onto it and live results (realtime events + 30 s refresh while visible).
 * The selected stage is controlled by the parent (URL); without one, the current stage is shown.
 */
export function SeasonOverview({
  seasonId,
  stageId,
  onStageChange,
}: {
  seasonId: string;
  stageId: string | undefined;
  onStageChange: (stageId: string) => void;
}) {
  const { t } = useTranslation();
  const stagesQuery = useStages(seasonId);
  const matchesQuery = useSeasonMatches(seasonId);
  const teams = useSeasonTeamIndex(seasonId);
  useOverviewRealtime(seasonId);

  const stages = useMemo(() => [...(stagesQuery.data ?? [])].sort((a, b) => a.order - b.order), [stagesQuery.data]);
  const { byStage, unassigned } = useMemo(() => {
    const ids = new Set(stages.map((s) => s.id));
    const map = new Map<string, MatchSummaryDto[]>();
    const rest: MatchSummaryDto[] = [];
    for (const m of matchesQuery.data ?? []) {
      if (m.stageId && ids.has(m.stageId)) {
        const list = map.get(m.stageId) ?? [];
        list.push(m);
        map.set(m.stageId, list);
      } else rest.push(m);
    }
    return { byStage: map, unassigned: rest };
  }, [stages, matchesQuery.data]);

  const logos: TeamLogos = useMemo(() => ({ logo: (id: string) => teams.byId.get(id)?.logoPath }), [teams.byId]);
  const teamRef = useCallback(
    (id: string, name: string, logo: string | null): TeamRef => {
      const team = teams.byId.get(id);
      return team
        ? { teamId: id, code: team.code, shortName: team.shortName, logoPath: team.logoPath ?? logo }
        : { teamId: id, code: null, shortName: name || null, logoPath: logo };
    },
    [teams.byId],
  );

  if (stagesQuery.isLoading || matchesQuery.isLoading) return <LoadingState />;
  if (stagesQuery.error) return <ErrorState error={stagesQuery.error} onRetry={() => void stagesQuery.refetch()} />;
  if (matchesQuery.error && !matchesQuery.data) return <ErrorState error={matchesQuery.error} onRetry={() => void matchesQuery.refetch()} />;
  if (stages.length === 0 && unassigned.length === 0) {
    return <EmptyState icon="trophy" title={t('competition.overview.emptyTitle')} description={t('competition.overview.emptyDescription')} />;
  }

  const ids = [...stages.map((s) => s.id), ...(unassigned.length > 0 ? [UNASSIGNED_STAGE] : [])];
  // Without a selection: the current stage, or the stage-less matches when no stage has any match yet.
  const fallback = byStage.size === 0 && unassigned.length > 0 ? UNASSIGNED_STAGE : (currentStageId(stages, byStage) ?? UNASSIGNED_STAGE);
  const selected = stageId && ids.includes(stageId) ? stageId : fallback;
  const stage = stages.find((s) => s.id === selected);
  const tabLabel = (name: string, list: MatchSummaryDto[]) => (
    <span className="ov-tab">
      {name}
      {list.some(isLive) && <span className="ov-live-dot" title={t('competition.overview.live')} />}
    </span>
  );

  return (
    <div className="ov stack">
      <Tabs
        items={[
          ...stages.map((s) => ({ id: s.id, label: tabLabel(s.name, byStage.get(s.id) ?? []) })),
          ...(unassigned.length > 0 ? [{ id: UNASSIGNED_STAGE, label: tabLabel(t('competition.overview.unassigned'), unassigned) }] : []),
        ]}
        value={selected}
        onChange={onStageChange}
      />
      {stage ? (
        <StagePanel
          key={stage.id}
          seasonId={seasonId}
          stage={stage}
          matches={byStage.get(stage.id) ?? []}
          logos={logos}
          teamRef={teamRef}
        />
      ) : (
        <UnassignedPanel seasonId={seasonId} matches={unassigned} logos={logos} teamRef={teamRef} />
      )}
    </div>
  );
}

function StagePanel(props: Omit<StagePanelProps, 'defaultBestOf'>) {
  const effective = useStageBestOf(props.seasonId, props.stage.id);
  const defaultBestOf = effective ?? commonBestOf(props.matches);
  const p: StagePanelProps = { ...props, defaultBestOf };
  switch (stageKind(props.stage.type)) {
    case 'swiss':
      return <SwissStagePanel {...p} />;
    case 'groups':
      return <GroupsStagePanel {...p} />;
    case 'bracket':
      return <BracketStagePanel {...p} />;
    default:
      return <RoundsStagePanel {...p} />;
  }
}

function UnassignedPanel({ seasonId, matches, logos, teamRef }: { seasonId: string; matches: MatchSummaryDto[]; logos: TeamLogos; teamRef: StagePanelProps['teamRef'] }) {
  const effective = useStageBestOf(seasonId, undefined);
  const { t } = useTranslation();
  const stage: StageDto = { id: UNASSIGNED_STAGE, seasonId, name: t('competition.overview.unassigned'), type: 'Default', order: 0, isDefault: false, settings: null };
  return <RoundsStagePanel seasonId={seasonId} stage={stage} matches={matches} defaultBestOf={effective ?? commonBestOf(matches)} logos={logos} teamRef={teamRef} />;
}

/**
 * Overview of a single stage (stage page): the stage drawn in its format – Swiss rounds by record with W-L and
 * advance / eliminate status, groups with standings, the elimination bracket, or rounds – with live results.
 */
export function StageOverview({ seasonId, stageId }: { seasonId: string; stageId: string }) {
  const stagesQuery = useStages(seasonId);
  const matchesQuery = useSeasonMatches(seasonId);
  const teams = useSeasonTeamIndex(seasonId);
  useOverviewRealtime(seasonId);

  const matches = useMemo(() => (matchesQuery.data ?? []).filter((m) => m.stageId === stageId), [matchesQuery.data, stageId]);
  const logos: TeamLogos = useMemo(() => ({ logo: (id: string) => teams.byId.get(id)?.logoPath }), [teams.byId]);
  const teamRef = useCallback(
    (id: string, name: string, logo: string | null): TeamRef => {
      const team = teams.byId.get(id);
      return team
        ? { teamId: id, code: team.code, shortName: team.shortName, logoPath: team.logoPath ?? logo }
        : { teamId: id, code: null, shortName: name || null, logoPath: logo };
    },
    [teams.byId],
  );

  const stage = stagesQuery.data?.find((s) => s.id === stageId);
  if (stagesQuery.isLoading || matchesQuery.isLoading) return <LoadingState />;
  if (stagesQuery.error) return <ErrorState error={stagesQuery.error} onRetry={() => void stagesQuery.refetch()} />;
  if (matchesQuery.error && !matchesQuery.data) return <ErrorState error={matchesQuery.error} onRetry={() => void matchesQuery.refetch()} />;
  if (!stage) return null;
  return (
    <div className="ov stack">
      <StagePanel seasonId={seasonId} stage={stage} matches={matches} logos={logos} teamRef={teamRef} />
    </div>
  );
}
