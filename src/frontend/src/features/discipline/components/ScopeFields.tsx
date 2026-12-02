import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Select, type SelectOption } from '@/components/ui';
import { useMatch, useMatchList, useMatchLive, useRoster, useSeason, useSeasons, useSeasonTeams, useStages, useTournaments } from '../api';
import type { DisciplineContext } from '../types';
import { matchLabel } from '../utils';

export interface ScopeValue {
  tournamentId: string;
  seasonId: string;
  stageId: string;
  matchId: string;
  gameId: string;
  attemptId: string;
  teamId: string;
  playerId: string;
}

export const EMPTY_SCOPE: ScopeValue = {
  tournamentId: '',
  seasonId: '',
  stageId: '',
  matchId: '',
  gameId: '',
  attemptId: '',
  teamId: '',
  playerId: '',
};

export function scopeFromContext(ctx: DisciplineContext | undefined): ScopeValue {
  return {
    ...EMPTY_SCOPE,
    tournamentId: ctx?.tournamentId ?? '',
    seasonId: ctx?.seasonId ?? '',
    matchId: ctx?.matchId ?? '',
    gameId: ctx?.gameId ?? '',
    teamId: ctx?.teamId ?? '',
    playerId: ctx?.playerId ?? '',
  };
}

/**
 * Completes a partially prefilled scope: a match id gives its season and tournament, a season id gives its tournament.
 * Lets the Referee workspace open the dialogs with only `{ matchId }`.
 */
export function useCompleteScope(value: ScopeValue, onChange: (v: ScopeValue) => void, active: boolean) {
  const needMatch = active && !!value.matchId && (!value.seasonId || !value.tournamentId);
  const match = useMatch(needMatch ? value.matchId : undefined);
  const needSeason = active && !!value.seasonId && !value.tournamentId && !value.matchId;
  const season = useSeason(needSeason ? value.seasonId : undefined);

  useEffect(() => {
    if (needMatch && match.data) onChange({ ...value, tournamentId: match.data.tournamentId, seasonId: match.data.seasonId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needMatch, match.data]);
  useEffect(() => {
    if (needSeason && season.data) onChange({ ...value, tournamentId: season.data.tournamentId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needSeason, season.data]);

  return { resolving: (needMatch && match.isLoading) || (needSeason && season.isLoading), error: match.error ?? season.error };
}

export interface ScopeFieldsProps {
  value: ScopeValue;
  onChange: (v: ScopeValue) => void;
  show?: { stage?: boolean; match?: boolean; game?: boolean; attempt?: boolean; team?: boolean; player?: boolean };
  /** Tournament / season / match are fixed by the caller (e.g. Referee workspace). */
  lockScope?: boolean;
  required?: { match?: boolean; game?: boolean; team?: boolean; player?: boolean };
  errors?: Partial<Record<keyof ScopeValue, string | undefined>>;
  disabled?: boolean;
  /** Restrict the team list to the teams of the selected match. */
  teamsFromMatch?: boolean;
  labels?: { team?: string; player?: string };
}

/** Cascading Tournament → Season → (Stage) → Match → Game → Attempt and Team → Player pickers. */
export function ScopeFields({ value, onChange, show = {}, lockScope, required = {}, errors = {}, disabled, teamsFromMatch, labels }: ScopeFieldsProps) {
  const { t } = useTranslation();
  const tournaments = useTournaments();
  const seasons = useSeasons(value.tournamentId || undefined);
  const stages = useStages(show.stage ? value.seasonId || undefined : undefined);
  const matches = useMatchList({ seasonId: value.seasonId || undefined }, show.match !== false);
  const live = useMatchLive(show.game && value.matchId ? value.matchId : undefined);
  const teams = useSeasonTeams(value.seasonId || undefined);
  const roster = useRoster(show.player ? value.seasonId || undefined : undefined);

  const set = (patch: Partial<ScopeValue>) => onChange({ ...value, ...patch });
  const none: SelectOption = { value: '', label: t('discipline.scope.none') };
  const choose: SelectOption = { value: '', label: t('discipline.scope.choose') };

  const match = matches.data?.find((m) => m.id === value.matchId);
  const game = live.data?.games.find((g) => g.id === value.gameId);

  const teamOptions: SelectOption[] = (() => {
    if ((teamsFromMatch || value.matchId) && match) {
      return [
        { value: match.teamAId, label: match.teamAName },
        { value: match.teamBId, label: match.teamBName },
      ];
    }
    return (teams.data ?? []).map((x) => ({ value: x.teamId, label: `${x.fullName} (${x.code})` }));
  })();

  const playerOptions: SelectOption[] = (roster.data ?? [])
    .filter((r) => !r.removedAt && (!value.teamId || r.teamId === value.teamId))
    .map((r) => ({ value: r.playerId, label: `${r.inGameName} – ${r.fullName}` }));

  const lockedFields = disabled || lockScope;

  return (
    <>
      <div className="form-row">
        <Select
          label={t('discipline.scope.tournament')}
          value={value.tournamentId}
          disabled={lockedFields}
          error={errors.tournamentId}
          onChange={(e) => set({ tournamentId: e.target.value, seasonId: '', stageId: '', matchId: '', gameId: '', attemptId: '', teamId: '', playerId: '' })}
          options={[choose, ...(tournaments.data ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))]}
        />
        <Select
          label={t('discipline.scope.season')}
          value={value.seasonId}
          disabled={lockedFields || !value.tournamentId}
          error={errors.seasonId}
          onChange={(e) => set({ seasonId: e.target.value, stageId: '', matchId: '', gameId: '', attemptId: '', teamId: '', playerId: '' })}
          options={[choose, ...(seasons.data ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` }))]}
        />
      </div>
      {(show.match !== false || show.stage) && (
        <div className="form-row">
          {show.match !== false && (
            <Select
              label={t('discipline.scope.match')}
              optional={!required.match}
              value={value.matchId}
              disabled={lockedFields || !value.seasonId}
              error={errors.matchId}
              onChange={(e) => {
                const next = matches.data?.find((m) => m.id === e.target.value);
                const keepTeam = next && (value.teamId === next.teamAId || value.teamId === next.teamBId);
                set({ matchId: e.target.value, gameId: '', attemptId: '', ...(keepTeam || !next ? {} : { teamId: '', playerId: '' }) });
              }}
              options={[required.match ? choose : none, ...(matches.data ?? []).map((m) => ({ value: m.id, label: matchLabel(m) }))]}
            />
          )}
          {show.stage && (
            <Select
              label={t('discipline.scope.stage')}
              optional
              value={value.stageId}
              disabled={disabled || !value.seasonId}
              onChange={(e) => set({ stageId: e.target.value })}
              options={[none, ...(stages.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
            />
          )}
        </div>
      )}
      {(show.game || show.attempt) && (
        <div className="form-row">
          {show.game && (
            <Select
              label={t('discipline.scope.game')}
              optional={!required.game}
              value={value.gameId}
              disabled={disabled || !value.matchId}
              error={errors.gameId}
              onChange={(e) => set({ gameId: e.target.value, attemptId: '' })}
              options={[
                required.game ? choose : none,
                ...(live.data?.games ?? []).map((g) => ({
                  value: g.id,
                  label: `${t('discipline.scope.gameLabel', { number: g.gameNumber })} · ${t(`discipline.gameStatuses.${g.status}`, { defaultValue: g.status })}`,
                })),
              ]}
            />
          )}
          {show.attempt && (
            <Select
              label={t('discipline.scope.attempt')}
              optional
              value={value.attemptId}
              disabled={disabled || !game}
              onChange={(e) => set({ attemptId: e.target.value })}
              options={[
                none,
                ...(game?.attempts ?? []).map((a) => ({ value: a.id, label: t('discipline.scope.attemptLabel', { number: a.attemptNumber }) })),
              ]}
            />
          )}
        </div>
      )}
      {(show.team || show.player) && (
        <div className="form-row">
          {show.team && (
            <Select
              label={labels?.team ?? t('discipline.scope.team')}
              optional={!required.team}
              value={value.teamId}
              disabled={disabled || !value.seasonId}
              error={errors.teamId}
              onChange={(e) => {
                const teamId = e.target.value;
                const keepPlayer = roster.data?.some((r) => r.playerId === value.playerId && r.teamId === teamId);
                set({ teamId, ...(keepPlayer ? {} : { playerId: '' }) });
              }}
              options={[required.team ? choose : none, ...teamOptions]}
            />
          )}
          {show.player && (
            <Select
              label={labels?.player ?? t('discipline.scope.player')}
              optional={!required.player}
              value={value.playerId}
              disabled={disabled || !value.seasonId}
              error={errors.playerId}
              onChange={(e) => {
                const playerId = e.target.value;
                const teamId = roster.data?.find((r) => r.playerId === playerId)?.teamId;
                set({ playerId, ...(teamId && !value.teamId ? { teamId } : {}) });
              }}
              options={[required.player ? choose : none, ...playerOptions]}
            />
          )}
        </div>
      )}
    </>
  );
}
