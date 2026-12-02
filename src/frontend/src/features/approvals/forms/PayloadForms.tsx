import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Input, Select, type SelectOption } from '@/components/ui';
import { usePenalties, useRoster } from '@/features/discipline/api';
import { PenaltyParamsEditor, useParamsSummary } from '@/features/discipline/components/PenaltyParamsEditor';
import { useDisciplineLabels } from '@/features/discipline/labels';
import { buildParameters, EMPTY_PARAMS, PENALTY_RULES, paramValuesFrom, validateParams, type ParamValues } from '@/features/discipline/penaltyRules';
import type { AttemptLite, GameLite, LineupSlotLite, MatchLite, PenaltyType, RosterEntryLite } from '@/features/discipline/types';
import { fromLocalInput, toLocalInput, useDateFormat } from '@/features/discipline/utils';
import { useHeroNames } from '../api';
import { PLAYER_POSITIONS, REMAKE_TYPES, type DraftSide, type LineupEntry, type PlayerPosition, type ProposedData, type RemakeType } from '../types';

/** What a payload sub-form reports: the target entity and the proposed data, or why it cannot be submitted yet. */
export type PayloadResult = { entityId: string; payload: ProposedData } | { error: string };

interface FormProps {
  match: MatchLite;
  onResult: (r: PayloadResult) => void;
  /** Show validation messages (after the first submit). */
  submitted: boolean;
}

function useReport(onResult: (r: PayloadResult) => void, result: PayloadResult) {
  const key = JSON.stringify(result);
  useEffect(() => {
    onResult(result);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

function teamOptions(match: MatchLite): SelectOption[] {
  return [
    { value: match.teamAId, label: match.teamAName },
    { value: match.teamBId, label: match.teamBName },
  ];
}

export function teamName(match: MatchLite | undefined, id: string | null | undefined): string {
  if (!id) return '';
  if (match?.teamAId === id) return match.teamAName;
  if (match?.teamBId === id) return match.teamBName;
  return id.slice(0, 8);
}

// ------------------------------------------------------------------ Lineup editor (5 positions)

type LineupState = Record<PlayerPosition, string>;

function lineupFrom(slots: LineupSlotLite[] | undefined): LineupState {
  const s = {} as LineupState;
  for (const p of PLAYER_POSITIONS) s[p] = slots?.find((x) => x.position === p)?.playerId ?? '';
  return s;
}

function lineupEntries(s: LineupState): LineupEntry[] {
  return PLAYER_POSITIONS.map((position) => ({ position, playerId: s[position] }));
}

function lineupError(t: (k: string) => string, s: LineupState): string | null {
  const ids = PLAYER_POSITIONS.map((p) => s[p]);
  if (ids.some((x) => !x)) return t('approvals.payload.lineupIncomplete');
  if (new Set(ids).size !== ids.length) return t('approvals.payload.lineupDuplicate');
  return null;
}

function LineupEditor({
  label,
  value,
  onChange,
  roster,
  current,
}: {
  label: string;
  value: LineupState;
  onChange: (v: LineupState) => void;
  roster: RosterEntryLite[];
  current?: LineupSlotLite[];
}) {
  const { t } = useTranslation();
  const options: SelectOption[] = [
    { value: '', label: t('discipline.scope.choose') },
    ...roster.map((r) => ({ value: r.playerId, label: `${r.inGameName}${r.isEligible ? '' : ` (${t('approvals.payload.ineligible')})`}${r.isSuspended ? ` (${t('approvals.payload.suspended')})` : ''}` })),
  ];
  // Players of the current lineup who left the roster stay selectable.
  for (const c of current ?? []) if (!options.some((o) => o.value === c.playerId)) options.push({ value: c.playerId, label: c.playerName });
  return (
    <fieldset className="approvals-fieldset">
      <legend>{label}</legend>
      <div className="approvals-lineup">
        {PLAYER_POSITIONS.map((p) => {
          const before = current?.find((x) => x.position === p);
          return (
            <Select
              key={p}
              label={t(`approvals.positions.${p}`)}
              value={value[p]}
              hint={before ? t('approvals.payload.currentValue', { value: before.playerName }) : undefined}
              onChange={(e) => onChange({ ...value, [p]: e.target.value })}
              options={options}
            />
          );
        })}
      </div>
    </fieldset>
  );
}

// ------------------------------------------------------------------ DraftEdit (attempt)

export function DraftEditForm({ match, attempt, onResult, submitted }: FormProps & { attempt: AttemptLite }) {
  const { t } = useTranslation();
  const heroes = useHeroNames();
  const [edits, setEdits] = useState<Record<number, { heroId: string; playerId: string }>>({});
  useEffect(() => setEdits({}), [attempt.id]);

  const slots = attempt.draft ?? [];
  const changed = slots
    .map((s) => {
      const e = edits[s.actionOrder];
      if (!e) return null;
      const heroId = e.heroId || null;
      const playerId = s.actionType === 'Pick' && heroId ? e.playerId || null : null;
      if (heroId === (s.heroId ?? null) && playerId === (s.playerId ?? null)) return null;
      return { actionOrder: s.actionOrder, heroId, playerId };
    })
    .filter((x): x is { actionOrder: number; heroId: string | null; playerId: string | null } => x !== null);

  useReport(onResult, changed.length > 0 ? { entityId: attempt.id, payload: { slots: changed } } : { error: t('approvals.payload.noChanges') });

  const heroOptions: SelectOption[] = [
    { value: '', label: t('approvals.payload.emptySlot') },
    ...(heroes.heroes ?? [])
      .map((h) => ({ value: h.id, label: heroes.name(h.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];

  if (slots.length === 0) return <Alert tone="info">{t('approvals.payload.noDraft')}</Alert>;
  return (
    <div className="stack-sm">
      <div className="table-wrap approvals-draft">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">{t('approvals.payload.side')}</th>
              <th scope="col">{t('approvals.payload.action')}</th>
              <th scope="col">{t('approvals.diff.before')}</th>
              <th scope="col">{t('approvals.diff.after')}</th>
              <th scope="col">{t('approvals.payload.player')}</th>
            </tr>
          </thead>
          <tbody>
            {slots.map((s) => {
              const e = edits[s.actionOrder] ?? { heroId: s.heroId ?? '', playerId: s.playerId ?? '' };
              const lineup = attempt.lineups[s.teamId] ?? [];
              const dirty = changed.some((c) => c.actionOrder === s.actionOrder);
              return (
                <tr key={s.actionOrder} className={dirty ? 'table__row--highlight' : undefined}>
                  <td className="mono">{s.actionOrder}</td>
                  <td>
                    {t(`approvals.sides.${s.side}`)}
                    <div className="table__cell-sub">{teamName(match, s.teamId)}</div>
                  </td>
                  <td>{t(`approvals.payload.actions.${s.actionType}`)}</td>
                  <td>
                    {heroes.name(s.heroId) || <span className="subtle">—</span>}
                    {s.playerId && <div className="table__cell-sub">{lineup.find((l) => l.playerId === s.playerId)?.playerName}</div>}
                  </td>
                  <td>
                    <select
                      className="select"
                      aria-label={t('approvals.diff.after')}
                      value={e.heroId}
                      onChange={(ev) => setEdits({ ...edits, [s.actionOrder]: { ...e, heroId: ev.target.value } })}
                    >
                      {heroOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {s.actionType === 'Pick' ? (
                      <select
                        className="select"
                        aria-label={t('approvals.payload.player')}
                        value={e.playerId}
                        disabled={!e.heroId}
                        onChange={(ev) => setEdits({ ...edits, [s.actionOrder]: { ...e, playerId: ev.target.value } })}
                      >
                        <option value="">—</option>
                        {lineup.map((l) => (
                          <option key={l.playerId} value={l.playerId}>
                            {l.playerName}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="subtle">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {submitted && changed.length === 0 && <div className="field__error">{t('approvals.payload.noChanges')}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ SideEdit (attempt)

export function SideEditForm({ match, attempt, onResult, submitted }: FormProps & { attempt: AttemptLite }) {
  const { t } = useTranslation();
  const [blue, setBlue] = useState(attempt.redTeamId);
  useEffect(() => setBlue(attempt.redTeamId), [attempt.id, attempt.redTeamId]);
  const red = blue === match.teamAId ? match.teamBId : match.teamAId;
  const unchanged = blue === attempt.blueTeamId;
  useReport(onResult, unchanged ? { error: t('approvals.payload.noChanges') } : { entityId: attempt.id, payload: { blueTeamId: blue, redTeamId: red } });

  return (
    <div className="stack-sm">
      <p className="subtle">
        {t('approvals.payload.currentSides', { blue: teamName(match, attempt.blueTeamId), red: teamName(match, attempt.redTeamId) })}
      </p>
      <div className="form-row">
        <Select label={t('approvals.payload.blueTeam')} value={blue} onChange={(e) => setBlue(e.target.value)} options={teamOptions(match)} />
        <Input label={t('approvals.payload.redTeam')} value={teamName(match, red)} readOnly disabled />
      </div>
      {submitted && unchanged && <div className="field__error">{t('approvals.payload.noChanges')}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ LineupEdit (attempt)

export function LineupEditForm({ match, attempt, onResult, submitted }: FormProps & { attempt: AttemptLite }) {
  const { t } = useTranslation();
  const roster = useRoster(match.seasonId);
  const [teamId, setTeamId] = useState(match.teamAId);
  const [lineup, setLineup] = useState<LineupState>(() => lineupFrom(attempt.lineups[match.teamAId]));
  // Reset only when the target changes (not on every snapshot refetch, which would discard the edits).
  useEffect(() => setLineup(lineupFrom(attempt.lineups[teamId])), [attempt.id, teamId]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = attempt.lineups[teamId];
  const error = lineupError(t, lineup);
  const unchanged = !!current && PLAYER_POSITIONS.every((p) => lineup[p] === (current.find((x) => x.position === p)?.playerId ?? ''));
  useReport(
    onResult,
    error ? { error } : unchanged ? { error: t('approvals.payload.noChanges') } : { entityId: attempt.id, payload: { teamId, lineup: lineupEntries(lineup) } },
  );

  const teamRoster = (roster.data ?? []).filter((r) => r.teamId === teamId && !r.removedAt);
  return (
    <div className="stack-sm">
      <Select label={t('approvals.payload.team')} value={teamId} onChange={(e) => setTeamId(e.target.value)} options={teamOptions(match)} />
      <LineupEditor label={t('approvals.payload.lineupOf', { team: teamName(match, teamId) })} value={lineup} onChange={setLineup} roster={teamRoster} current={current} />
      {submitted && (error || unchanged) && <div className="field__error">{error ?? t('approvals.payload.noChanges')}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ GameResultEdit (game)

export function GameResultEditForm({ match, game, onResult, submitted }: FormProps & { game: GameLite }) {
  const { t } = useTranslation();
  const other = game.officialWinnerTeamId === match.teamAId ? match.teamBId : match.teamAId;
  const [winner, setWinner] = useState(other);
  useEffect(() => setWinner(other), [game.id, other]);
  const eligible = game.status === 'Completed' && game.officialResultSource === 'Played';
  const unchanged = winner === game.officialWinnerTeamId;
  useReport(
    onResult,
    !eligible
      ? { error: t('approvals.payload.gameNotPlayed') }
      : unchanged
        ? { error: t('approvals.payload.noChanges') }
        : { entityId: game.id, payload: { winnerTeamId: winner } },
  );

  return (
    <div className="stack-sm">
      {!eligible && <Alert tone="warning">{t('approvals.payload.gameNotPlayed')}</Alert>}
      <p className="subtle">{t('approvals.payload.currentWinner', { team: teamName(match, game.officialWinnerTeamId) || '—' })}</p>
      <Select label={t('approvals.payload.winner')} value={winner} onChange={(e) => setWinner(e.target.value)} options={teamOptions(match)} />
      {submitted && unchanged && eligible && <div className="field__error">{t('approvals.payload.noChanges')}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ MatchResultEdit (match)

export function MatchResultEditForm({ match, onResult, submitted }: FormProps) {
  const { t } = useTranslation();
  const wins = Math.floor(match.bestOf / 2) + 1;
  const [a, setA] = useState(String(match.teamAScore));
  const [b, setB] = useState(String(match.teamBScore));
  useEffect(() => {
    setA(String(match.teamAScore));
    setB(String(match.teamBScore));
  }, [match.id, match.teamAScore, match.teamBScore]);
  const na = Number(a);
  const nb = Number(b);
  const completed = match.status === 'Completed';
  const valid = /^\d+$/.test(a) && /^\d+$/.test(b) && na !== nb && Math.max(na, nb) === wins && Math.min(na, nb) < wins;
  const unchanged = na === match.teamAScore && nb === match.teamBScore;
  const error = !completed
    ? t('approvals.payload.matchNotCompleted')
    : !valid
      ? t('approvals.payload.scoreInvalid', { wins, bestOf: match.bestOf })
      : unchanged
        ? t('approvals.payload.noChanges')
        : null;
  useReport(onResult, error ? { error } : { entityId: match.id, payload: { teamAScore: na, teamBScore: nb } });

  return (
    <div className="stack-sm">
      {!completed && <Alert tone="warning">{t('approvals.payload.matchNotCompleted')}</Alert>}
      <p className="subtle">
        {t('approvals.payload.currentScore', {
          teamA: match.teamAName,
          teamB: match.teamBName,
          a: match.teamAScore,
          b: match.teamBScore,
          actualA: match.actualTeamAScore,
          actualB: match.actualTeamBScore,
        })}
      </p>
      <div className="form-row">
        <Input type="number" min={0} max={wins} label={t('approvals.payload.scoreOf', { team: match.teamAName })} value={a} onChange={(e) => setA(e.target.value)} />
        <Input type="number" min={0} max={wins} label={t('approvals.payload.scoreOf', { team: match.teamBName })} value={b} onChange={(e) => setB(e.target.value)} />
      </div>
      <span className="field__hint">{t('approvals.payload.scoreHint', { wins, bestOf: match.bestOf })}</span>
      {submitted && error && completed && <div className="field__error">{error}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ ResultCancellation (match or game)

export function ResultCancellationForm({ match, game, onResult }: FormProps & { game?: GameLite }) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<'Match' | 'Game'>(game ? 'Game' : 'Match');
  useEffect(() => setScope(game ? 'Game' : 'Match'), [game?.id]);
  const error =
    scope === 'Match'
      ? match.status !== 'Completed'
        ? t('approvals.payload.matchNotCompleted')
        : null
      : !game
        ? t('approvals.payload.selectGame')
        : game.status !== 'Completed'
          ? t('approvals.payload.gameNotCompleted')
          : null;
  useReport(onResult, error ? { error } : { entityId: scope === 'Match' ? match.id : game!.id, payload: { scope } });

  return (
    <div className="stack-sm">
      <Select
        label={t('approvals.payload.cancelScope')}
        value={scope}
        onChange={(e) => setScope(e.target.value as 'Match' | 'Game')}
        options={[
          { value: 'Match', label: t('approvals.payload.cancelMatch') },
          { value: 'Game', label: t('approvals.payload.cancelGame') },
        ]}
      />
      <Alert tone={error ? 'warning' : 'info'}>
        {error ?? (scope === 'Match' ? t('approvals.payload.cancelMatchInfo') : t('approvals.payload.cancelGameInfo'))}
      </Alert>
    </div>
  );
}

// ------------------------------------------------------------------ RemakeCompletedGame (game)

export function RemakeCompletedForm({ match, game, onResult, submitted }: FormProps & { game: GameLite }) {
  const { t } = useTranslation();
  const roster = useRoster(match.seasonId);
  const official = game.attempts.find((a) => a.id === game.officialAttemptId) ?? game.attempts[game.attempts.length - 1];
  const [type, setType] = useState<RemakeType>('SameDraft');
  const [teamASide, setTeamASide] = useState<DraftSide>(game.blueTeamId === match.teamAId ? 'Blue' : 'Red');
  const [lineupA, setLineupA] = useState<LineupState>(() => lineupFrom(official?.lineups[match.teamAId]));
  const [lineupB, setLineupB] = useState<LineupState>(() => lineupFrom(official?.lineups[match.teamBId]));
  useEffect(() => {
    setLineupA(lineupFrom(official?.lineups[match.teamAId]));
    setLineupB(lineupFrom(official?.lineups[match.teamBId]));
    setTeamASide(game.blueTeamId === match.teamAId ? 'Blue' : 'Red');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id]);

  const eligible = game.status === 'Completed' && (match.status === 'InProgress' || match.status === 'PendingFinalization');
  const lineupErr = type === 'Full' ? (lineupError(t, lineupA) ?? lineupError(t, lineupB)) : null;
  const error = !eligible ? t('approvals.payload.remakeNotAllowed') : lineupErr;
  useReport(
    onResult,
    error
      ? { error }
      : {
          entityId: game.id,
          payload:
            type === 'Full'
              ? { type, teamASide, teamALineup: lineupEntries(lineupA), teamBLineup: lineupEntries(lineupB) }
              : { type, teamASide: null, teamALineup: null, teamBLineup: null },
        },
  );

  const rosterOf = (teamId: string) => (roster.data ?? []).filter((r) => r.teamId === teamId && !r.removedAt);
  return (
    <div className="stack-sm">
      {!eligible && <Alert tone="warning">{t('approvals.payload.remakeNotAllowed')}</Alert>}
      <Select
        label={t('approvals.payload.remakeType')}
        value={type}
        hint={t(`approvals.remakeTypeHints.${type}`)}
        onChange={(e) => setType(e.target.value as RemakeType)}
        options={REMAKE_TYPES.map((r) => ({ value: r, label: t(`approvals.remakeTypes.${r}`) }))}
      />
      {type === 'Full' && (
        <>
          <Select
            label={t('approvals.payload.teamASide', { team: match.teamAName })}
            value={teamASide}
            onChange={(e) => setTeamASide(e.target.value as DraftSide)}
            options={[
              { value: 'Blue', label: t('approvals.sides.Blue') },
              { value: 'Red', label: t('approvals.sides.Red') },
            ]}
          />
          <LineupEditor
            label={t('approvals.payload.lineupOf', { team: match.teamAName })}
            value={lineupA}
            onChange={setLineupA}
            roster={rosterOf(match.teamAId)}
            current={official?.lineups[match.teamAId]}
          />
          <LineupEditor
            label={t('approvals.payload.lineupOf', { team: match.teamBName })}
            value={lineupB}
            onChange={setLineupB}
            roster={rosterOf(match.teamBId)}
            current={official?.lineups[match.teamBId]}
          />
        </>
      )}
      <Alert tone="warning">{t('approvals.payload.remakeInfo')}</Alert>
      {submitted && lineupErr && <div className="field__error">{lineupErr}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ PenaltyEdit (penalty)

export function PenaltyEditForm({
  seasonId,
  matchId,
  initialPenaltyId,
  onResult,
  submitted,
}: {
  seasonId: string;
  matchId?: string;
  initialPenaltyId?: string;
  onResult: (r: PayloadResult) => void;
  submitted: boolean;
}) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const summary = useParamsSummary();
  const date = useDateFormat();
  const penalties = usePenalties({ seasonId, matchId, status: 'Active' }, !!seasonId);
  const editable = useMemo(() => (penalties.data ?? []).filter((p) => !PENALTY_RULES[p.penaltyType]?.resultAffecting), [penalties.data]);
  const [penaltyId, setPenaltyId] = useState(initialPenaltyId ?? '');
  const [params, setParams] = useState<ParamValues>(EMPTY_PARAMS);
  const [expiredAt, setExpiredAt] = useState('');
  const penalty = editable.find((p) => p.id === penaltyId);

  useEffect(() => {
    if (!penalty) return;
    setParams(paramValuesFrom(penalty.parameters));
    setExpiredAt(toLocalInput(penalty.expiredAt));
  }, [penalty?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const type = penalty?.penaltyType as PenaltyType | undefined;
  const paramErrors = type ? validateParams(type, params) : {};
  const payload = penalty && type ? { parameters: buildParameters(type, params, penalty.parameters), expiredAt: fromLocalInput(expiredAt), reason: '' } : null;
  const unchanged =
    !!penalty && !!payload && JSON.stringify(payload.parameters) === JSON.stringify(buildParameters(type!, paramValuesFrom(penalty.parameters), penalty.parameters)) &&
    (payload.expiredAt ?? null) === (fromLocalInput(toLocalInput(penalty.expiredAt)) ?? null);
  useReport(
    onResult,
    !penalty || !payload
      ? { error: t('approvals.payload.selectPenalty') }
      : Object.keys(paramErrors).length > 0
        ? { error: t('approvals.payload.invalidParameters') }
        : unchanged
          ? { error: t('approvals.payload.noChanges') }
          : { entityId: penalty.id, payload },
  );

  return (
    <div className="stack-sm">
      <Select
        label={t('approvals.payload.penalty')}
        value={penaltyId}
        onChange={(e) => setPenaltyId(e.target.value)}
        error={submitted && !penalty ? t('validation.required') : undefined}
        hint={editable.length === 0 && !penalties.isLoading ? t('approvals.payload.noEditablePenalties') : undefined}
        options={[
          { value: '', label: t('discipline.scope.choose') },
          ...editable.map((p) => ({
            value: p.id,
            label: `${labels.penaltyType(p.penaltyType)} · ${summary(p.penaltyType, p.parameters) || labels.scope(p.scope)} · ${date(p.effectiveAt)}`,
          })),
        ]}
      />
      {penalty && type && (
        <>
          <PenaltyParamsEditor type={type} values={params} onChange={setParams} errors={submitted ? paramErrors : {}} seasonId={seasonId} />
          <Input
            type="datetime-local"
            label={t('discipline.penalties.fields.expiredAt')}
            optional
            hint={t('discipline.penalties.fields.expiredAtEditHint')}
            value={expiredAt}
            onChange={(e) => setExpiredAt(e.target.value)}
          />
          {submitted && unchanged && <div className="field__error">{t('approvals.payload.noChanges')}</div>}
        </>
      )}
    </div>
  );
}
