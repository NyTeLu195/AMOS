import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Select } from '@/components/ui';
import { useGroups, useSeasons, useStages, useTournaments } from '@/features/tournaments/api';
import { useTournamentLabels } from '@/features/tournaments/labels';
import type { GroupDto, SeasonDto, StageDto, TournamentDto } from '@/features/tournaments/types';

export interface ScopeParams {
  tournamentId: string | undefined;
  seasonId: string | undefined;
  stageId: string | undefined;
  groupId: string | undefined;
}

const KEYS = ['tournament', 'season', 'stage', 'group'] as const;
type Key = (typeof KEYS)[number];

/** Tournament → Season → Stage → Group selection kept in the URL (?tournament=&season=&stage=&group=). */
export function useScopeParams() {
  const [params, setParams] = useSearchParams();
  const value: ScopeParams = {
    tournamentId: params.get('tournament') ?? undefined,
    seasonId: params.get('season') ?? undefined,
    stageId: params.get('stage') ?? undefined,
    groupId: params.get('group') ?? undefined,
  };
  const set = useCallback(
    (key: Key, id: string | undefined) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const idx = KEYS.indexOf(key);
          // Changing a parent clears every child selection.
          KEYS.slice(idx).forEach((k) => next.delete(k));
          if (id) next.set(key, id);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { ...value, set };
}

export interface ScopeData {
  tournaments: TournamentDto[] | undefined;
  tournamentsLoading: boolean;
  seasons: SeasonDto[] | undefined;
  stages: StageDto[];
  groups: GroupDto[];
  tournament: TournamentDto | undefined;
  season: SeasonDto | undefined;
  stage: StageDto | undefined;
  group: GroupDto | undefined;
}

/** Loads the lists behind the scope selection (React Query de-duplicates with the selector). */
export function useScopeData(scope: ScopeParams): ScopeData {
  const tournaments = useTournaments();
  const seasons = useSeasons(scope.tournamentId);
  const stages = useStages(scope.seasonId);
  const groups = useGroups(scope.stageId);
  const sortedStages = useMemo(() => [...(stages.data ?? [])].sort((a, b) => a.order - b.order), [stages.data]);
  const sortedGroups = useMemo(() => [...(groups.data ?? [])].sort((a, b) => a.order - b.order), [groups.data]);
  return {
    tournaments: tournaments.data,
    tournamentsLoading: tournaments.isLoading,
    seasons: seasons.data,
    stages: sortedStages,
    groups: sortedGroups,
    tournament: tournaments.data?.find((x) => x.id === scope.tournamentId),
    season: seasons.data?.find((x) => x.id === scope.seasonId),
    stage: sortedStages.find((x) => x.id === scope.stageId),
    group: sortedGroups.find((x) => x.id === scope.groupId),
  };
}

/**
 * Cascading selectors. `allowSeasonScope`: stage may stay empty (whole season standings).
 * `showGroups`: group selector (empty = whole stage). `seasonOnly`: tournament + season only (the page picks the stage).
 */
export function ScopeSelector({
  scope,
  allowSeasonScope,
  showGroups,
  seasonOnly,
}: {
  scope: ReturnType<typeof useScopeParams>;
  allowSeasonScope?: boolean;
  showGroups?: boolean;
  seasonOnly?: boolean;
}) {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const data = useScopeData(scope);
  const sortedStages = data.stages;
  const sortedGroups = data.groups;

  // Single option → select it automatically (tournament / season only).
  const { tournamentId, seasonId, set } = scope;
  useEffect(() => {
    if (!tournamentId && data.tournaments?.length === 1) set('tournament', data.tournaments[0].id);
  }, [tournamentId, set, data.tournaments]);
  useEffect(() => {
    if (tournamentId && !seasonId && data.seasons?.length === 1) set('season', data.seasons[0].id);
  }, [tournamentId, seasonId, set, data.seasons]);

  const choose = t('competition.scope.choose');
  return (
    <div className="toolbar comp-scope">
      <Select
        label={t('competition.scope.tournament')}
        value={scope.tournamentId ?? ''}
        onChange={(e) => scope.set('tournament', e.target.value || undefined)}
        disabled={data.tournamentsLoading}
        options={[{ value: '', label: data.tournamentsLoading ? t('common.loading') : choose }, ...(data.tournaments ?? []).map((x) => ({ value: x.id, label: x.name }))]}
      />
      <Select
        label={t('competition.scope.season')}
        value={scope.seasonId ?? ''}
        onChange={(e) => scope.set('season', e.target.value || undefined)}
        disabled={!scope.tournamentId}
        options={[{ value: '', label: choose }, ...(data.seasons ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))]}
      />
      {!seasonOnly && (
        <Select
          label={t('competition.scope.stage')}
          value={scope.stageId ?? ''}
          onChange={(e) => scope.set('stage', e.target.value || undefined)}
          disabled={!scope.seasonId}
          options={[
            { value: '', label: allowSeasonScope ? t('competition.scope.wholeSeason') : choose },
            ...sortedStages.map((x) => ({ value: x.id, label: `${x.name} · ${labels.stageType(x.type)}` })),
          ]}
        />
      )}
      {showGroups && !seasonOnly && (
        <Select
          label={t('competition.scope.group')}
          value={scope.groupId ?? ''}
          onChange={(e) => scope.set('group', e.target.value || undefined)}
          disabled={!scope.stageId || sortedGroups.length === 0}
          options={[{ value: '', label: t('competition.scope.wholeStage') }, ...sortedGroups.map((x) => ({ value: x.id, label: x.name }))]}
        />
      )}
    </div>
  );
}
