import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Checkbox, Select } from '@/components/ui';
import { ApiError, isApiError } from '@/lib/api/errors';
import { useStageCompetitionSettings } from '../api';
import { swissPairBestOf, useBestOfOptions } from '../format';
import { teamLabel, useCompetitionLabels } from '../labels';
import type { SwissApplyRequest, SwissPreviewDto, TeamRef } from '../types';

interface EditablePair {
  a: string;
  b: string;
  /** Best Of of the pair: '' = stage/season Best Of. */
  bestOf: string;
  /** The Best Of was chosen by hand (it is no longer re-suggested when the teams change). */
  bestOfTouched?: boolean;
  /** Flags of the suggested pair; cleared once the pair is edited. */
  isRematch?: boolean;
  isFloat?: boolean;
}

/** What the editor would apply (without group / round / reason, which the caller adds). */
export interface SwissPairsDraft {
  valid: boolean;
  count: number;
  body: Pick<SwissApplyRequest, 'pairings' | 'byeTeamId' | 'allowRematches'>;
}

const boString = (n: number | null | undefined) => (n == null ? '' : String(n));

/**
 * Editable Swiss pairs of a preview (§8): every suggested pair, its Best Of and the bye stay editable before Apply.
 * Rematches require explicit consent. Remount it (key) for a new preview.
 */
export function SwissPairsEditor({
  stageId,
  result,
  onChange,
  showFinishedNote = true,
}: {
  stageId: string;
  result: SwissPreviewDto;
  onChange: (draft: SwissPairsDraft) => void;
  showFinishedNote?: boolean;
}) {
  const { t } = useTranslation();
  const labels = useCompetitionLabels();
  const settings = useStageCompetitionSettings(stageId).data;
  const bestOfOptions = useBestOfOptions(t('competition.engine.swiss.bestOfDefault'));
  const [pairs, setPairs] = useState<EditablePair[]>(() =>
    result.pairs.map((p) => ({ a: p.teamA.teamId, b: p.teamB.teamId, bestOf: boString(p.bestOf), isRematch: p.isRematch, isFloat: p.isFloat })),
  );
  const [bye, setBye] = useState(result.bye?.teamId ?? '');
  const [allowRematches, setAllowRematches] = useState(result.pairs.some((p) => p.isRematch));

  const allTeams: TeamRef[] = useMemo(() => result.standings.map((s) => s.team), [result]);
  const byId = useMemo(() => new Map(allTeams.map((x) => [x.teamId, x])), [allTeams]);
  const records = useMemo(
    () => new Map(result.standings.map((s) => [s.team.teamId, { wins: s.matchWins, losses: s.matchLosses ?? 0 }])),
    [result],
  );
  // Teams that can be paired: active, not paired yet in this round (and in the requested pool, if any).
  const teams: TeamRef[] = useMemo(() => {
    const candidates = result.candidates ? new Set(result.candidates) : null;
    return result.standings
      .filter((s) => (candidates ? candidates.has(s.team.teamId) : (s.status ?? 'Active') === 'Active'))
      .map((s) => s.team);
  }, [result]);
  const finishedCount = result.standings.filter((s) => (s.status ?? 'Active') !== 'Active').length;
  const suggestBestOf = (a: string, b: string) =>
    boString(
      swissPairBestOf(records.get(a), records.get(b), settings?.swissWinsToAdvance, settings?.swissLossesToEliminate, settings?.swissDecisiveBestOf),
    );

  const used = [...pairs.flatMap((p) => [p.a, p.b]), bye].filter(Boolean);
  const duplicates = new Set(used.filter((id, i) => used.indexOf(id) !== i));
  const unpaired = teams.filter((x) => !used.includes(x.teamId));
  const samePair = pairs.some((p) => p.a && p.a === p.b);
  const incomplete = pairs.some((p) => !p.a || !p.b);
  const valid = pairs.length > 0 && duplicates.size === 0 && !samePair && !incomplete;

  useEffect(() => {
    onChange({
      valid,
      count: pairs.length,
      body: {
        pairings: pairs.map((p) => ({ teamAId: p.a, teamBId: p.b, bestOf: p.bestOf ? Number(p.bestOf) : null })),
        byeTeamId: bye || null,
        allowRematches,
      },
    });
  }, [pairs, bye, allowRematches, valid]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (i: number, side: 'a' | 'b', id: string) =>
    setPairs((ps) =>
      ps.map((p, j) => {
        if (j !== i) return p;
        const next = { a: p.a, b: p.b, [side]: id };
        // Flags of the suggestion are dropped; the Best Of is re-suggested unless it was chosen by hand.
        return { ...next, bestOf: p.bestOfTouched ? p.bestOf : suggestBestOf(next.a, next.b), bestOfTouched: p.bestOfTouched };
      }),
    );
  const editBestOf = (i: number, bestOf: string) => setPairs((ps) => ps.map((p, j) => (j === i ? { ...p, bestOf, bestOfTouched: true } : p)));
  const options = [{ value: '', label: t('competition.scope.choose') }, ...teams.map((x) => ({ value: x.teamId, label: teamLabel(x) }))];

  return (
    <div className="stack-sm">
      {result.warnings.map((w) => (
        <Alert key={w} tone="warning">
          {labels.warning(w)}
        </Alert>
      ))}
      {pairs.map((p, i) => (
        <div key={i} className="comp-pair-edit">
          <span className="subtle">{i + 1}.</span>
          <Select aria-label={t('competition.tieBreak.teamA')} value={p.a} onChange={(e) => edit(i, 'a', e.target.value)} options={options} />
          <span className="subtle">{t('competition.engine.vs')}</span>
          <Select aria-label={t('competition.tieBreak.teamB')} value={p.b} onChange={(e) => edit(i, 'b', e.target.value)} options={options} />
          <div className="comp-pair-bo">
            <Select
              aria-label={t('competition.engine.swiss.bestOf')}
              title={t('competition.engine.swiss.bestOf')}
              value={p.bestOf}
              onChange={(e) => editBestOf(i, e.target.value)}
              options={bestOfOptions}
            />
          </div>
          {p.isRematch && <Badge tone="warning">{t('competition.engine.swiss.rematch')}</Badge>}
          {p.isFloat && <Badge tone="info">{t('competition.engine.swiss.float')}</Badge>}
          <Button size="sm" variant="ghost" iconOnly icon="x" label={t('competition.engine.swiss.removePair')} onClick={() => setPairs((ps) => ps.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div className="row">
        <Button size="sm" variant="ghost" icon="plus" onClick={() => setPairs((ps) => [...ps, { a: '', b: '', bestOf: '' }])}>
          {t('competition.engine.swiss.addPair')}
        </Button>
      </div>
      <Select
        label={t('competition.engine.bye')}
        value={bye}
        onChange={(e) => setBye(e.target.value)}
        options={[{ value: '', label: t('common.none') }, ...teams.map((x) => ({ value: x.teamId, label: teamLabel(x) }))]}
      />
      {showFinishedNote && finishedCount > 0 && <p className="subtle">{t('competition.engine.swiss.finishedNotPaired', { count: finishedCount })}</p>}
      {unpaired.length > 0 && <Alert tone="warning">{t('competition.engine.swiss.unpaired', { teams: unpaired.map(teamLabel).join(', ') })}</Alert>}
      {duplicates.size > 0 && (
        <Alert tone="danger">{t('competition.engine.swiss.duplicate', { teams: [...duplicates].map((id) => teamLabel(byId.get(id))).join(', ') })}</Alert>
      )}
      {samePair && <Alert tone="danger">{t('errors.COMPETITION_PAIRING_TEAMS_MUST_DIFFER')}</Alert>}
      <Checkbox label={t('competition.engine.swiss.allowRematches')} checked={allowRematches} onChange={(e) => setAllowRematches(e.target.checked)} />
    </div>
  );
}

/** Errors whose parameters.teams are team ids (finished / already paired): show the team names instead. */
export function withSwissTeamNames(e: unknown, result: SwissPreviewDto | null): unknown {
  if (isApiError(e) && (e.code === 'SWISS_TEAM_FINISHED' || e.code === 'SWISS_TEAM_ALREADY_PAIRED') && Array.isArray(e.params.teams)) {
    const byId = new Map((result?.standings ?? []).map((s) => [s.team.teamId, s.team]));
    const names = (e.params.teams as string[]).map((id) => (byId.has(id) ? teamLabel(byId.get(id)) : id.slice(0, 8)));
    return new ApiError(e.status, e.code, { ...e.params, teams: names.join(', ') }, e.fieldErrors, e.correlationId);
  }
  return e;
}
