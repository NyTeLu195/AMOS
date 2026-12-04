/**
 * Pure helpers of the season competition overview: stage kinds, rounds, Swiss records and bracket round keys.
 * The backend stays authoritative (standings, bracket); these only arrange what it returns.
 */
import { RUNNING_MATCH_STATUSES, toUtcMs, type MatchStatus, type MatchSummaryDto } from '@/features/matches';
import type { StageDto } from '@/features/tournaments/types';
import { BRACKET_STAGE_TYPES } from '../format';

export type StageKind = 'swiss' | 'groups' | 'bracket' | 'rounds';

/** Pseudo stage id of the season matches without a (known) stage. */
export const UNASSIGNED_STAGE = 'unassigned';

/** How a stage is drawn: Swiss board, groups (standings + rounds), elimination bracket, or plain rounds. */
export function stageKind(type: string | undefined): StageKind {
  if (type === 'Swiss') return 'swiss';
  if (type === 'RoundRobin' || type === 'DoubleRoundRobin' || type === 'GroupStage') return 'groups';
  if (type && BRACKET_STAGE_TYPES.includes(type)) return 'bracket';
  return 'rounds';
}

/** Matches that are not played any more (finished one way or another). */
const CLOSED_STATUSES: readonly MatchStatus[] = ['Completed', 'Cancelled'];

export const isLive = (m: MatchSummaryDto) => RUNNING_MATCH_STATUSES.includes(m.status);
export const isClosed = (m: MatchSummaryDto) => CLOSED_STATUSES.includes(m.status);

/** A completed match with a winner that counts for records (voided results are ignored). */
export function decided(m: MatchSummaryDto): boolean {
  return m.status === 'Completed' && !!m.winnerTeamId && m.resultType !== 'Voided';
}

/** Score is meaningful once the match started (or was decided by a result type such as a walkover). */
export function hasScore(m: MatchSummaryDto): boolean {
  return m.status !== 'Scheduled' && m.status !== 'Postponed' && m.status !== 'Cancelled';
}

/** Schedule order inside a round: match order, then scheduled time, then code. */
export function compareMatches(a: MatchSummaryDto, b: MatchSummaryDto): number {
  const o = (a.matchOrder ?? Number.MAX_SAFE_INTEGER) - (b.matchOrder ?? Number.MAX_SAFE_INTEGER);
  if (o !== 0) return o;
  const ta = toUtcMs(a.scheduledStartTime) ?? Number.MAX_SAFE_INTEGER;
  const tb = toUtcMs(b.scheduledStartTime) ?? Number.MAX_SAFE_INTEGER;
  return ta - tb || a.code.localeCompare(b.code);
}

export interface RoundBucket {
  /** null = matches without a round number. */
  round: number | null;
  matches: MatchSummaryDto[];
}

/** Matches grouped by round (ascending; matches without a round last), each round in schedule order. */
export function groupByRound(matches: readonly MatchSummaryDto[]): RoundBucket[] {
  const map = new Map<number | null, MatchSummaryDto[]>();
  for (const m of matches) {
    const list = map.get(m.round) ?? [];
    list.push(m);
    map.set(m.round, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER))
    .map(([round, list]) => ({ round, matches: [...list].sort(compareMatches) }));
}

export interface StageProgress {
  total: number;
  completed: number;
  live: number;
}

export function stageProgress(matches: readonly MatchSummaryDto[]): StageProgress {
  return {
    total: matches.filter((m) => m.status !== 'Cancelled').length,
    completed: matches.filter((m) => m.status === 'Completed').length,
    live: matches.filter(isLive).length,
  };
}

/**
 * Stage shown first: the one with a live match, else the first with matches still to play, else the last one
 * that has matches, else the first stage.
 */
export function currentStageId(stages: readonly StageDto[], byStage: ReadonlyMap<string, MatchSummaryDto[]>): string | undefined {
  const of = (s: StageDto) => byStage.get(s.id) ?? [];
  return (
    stages.find((s) => of(s).some(isLive))?.id ??
    stages.find((s) => of(s).some((m) => !isClosed(m)))?.id ??
    [...stages].reverse().find((s) => of(s).length > 0)?.id ??
    stages[0]?.id
  );
}

/** Most frequent Best Of among the matches (fallback default when the effective settings are not readable). */
export function commonBestOf(matches: readonly MatchSummaryDto[]): number | null {
  const counts = new Map<number, number>();
  matches.forEach((m) => counts.set(m.bestOf, (counts.get(m.bestOf) ?? 0) + 1));
  let best: number | null = null;
  let max = 0;
  counts.forEach((n, bo) => {
    if (n > max) {
      max = n;
      best = bo;
    }
  });
  return best;
}

// ------------------------------------------------------------------ Swiss

export interface WinLoss {
  wins: number;
  losses: number;
}

export const recordKey = (r: WinLoss) => `${r.wins}-${r.losses}`;

/** Better record first: more wins, then fewer losses. */
export const compareRecords = (a: WinLoss, b: WinLoss) => b.wins - a.wins || a.losses - b.losses;

/** Match wins / losses per team from the decided matches accepted by `filter`. */
export function records(matches: readonly MatchSummaryDto[], filter: (m: MatchSummaryDto) => boolean = () => true): Map<string, WinLoss> {
  const map = new Map<string, WinLoss>();
  const get = (id: string) => {
    let r = map.get(id);
    if (!r) {
      r = { wins: 0, losses: 0 };
      map.set(id, r);
    }
    return r;
  };
  for (const m of matches) {
    get(m.teamAId);
    get(m.teamBId);
    if (!decided(m) || !filter(m)) continue;
    const loser = m.winnerTeamId === m.teamAId ? m.teamBId : m.teamAId;
    get(m.winnerTeamId!).wins++;
    get(loser).losses++;
  }
  return map;
}

export interface SwissPool {
  /** Record of the teams before the round ("2-1"); null for matches without a round. */
  record: WinLoss | null;
  matches: MatchSummaryDto[];
}

export interface SwissRound {
  round: number | null;
  pools: SwissPool[];
}

/**
 * Swiss board: per round, the matches grouped by the teams' record before that round (computed from the decided
 * matches of earlier rounds). A pair of different records (float) goes to the better record's pool.
 */
export function swissRounds(matches: readonly MatchSummaryDto[]): SwissRound[] {
  return groupByRound(matches).map(({ round, matches: list }) => {
    if (round === null) return { round, pools: [{ record: null, matches: list }] };
    const before = records(matches, (m) => m.round !== null && m.round < round);
    const pools = new Map<string, SwissPool>();
    for (const m of list) {
      const a = before.get(m.teamAId) ?? { wins: 0, losses: 0 };
      const b = before.get(m.teamBId) ?? { wins: 0, losses: 0 };
      const record = compareRecords(a, b) <= 0 ? a : b;
      const key = recordKey(record);
      const pool = pools.get(key) ?? { record: { ...record }, matches: [] };
      pool.matches.push(m);
      pools.set(key, pool);
    }
    return { round, pools: [...pools.values()].sort((x, y) => compareRecords(x.record!, y.record!)) };
  });
}

/**
 * Records still in play at a round that has not been paired yet (wins + losses = round − 1, below both limits),
 * best first. Empty when the format limits are unknown.
 */
export function expectedPools(round: number, winsToAdvance: number | null | undefined, lossesToEliminate: number | null | undefined): WinLoss[] {
  if (!winsToAdvance || !lossesToEliminate) return [];
  const out: WinLoss[] = [];
  for (let wins = round - 1; wins >= 0; wins--) {
    const losses = round - 1 - wins;
    if (wins < winsToAdvance && losses < lossesToEliminate) out.push({ wins, losses });
  }
  return out;
}

/** Number of rounds a "first to W wins / L losses" Swiss needs at most (W + L − 1). */
export function swissMaxRounds(winsToAdvance: number | null | undefined, lossesToEliminate: number | null | undefined): number | null {
  return winsToAdvance && lossesToEliminate ? winsToAdvance + lossesToEliminate - 1 : null;
}

export type SwissStatus = 'Active' | 'Advanced' | 'Eliminated';

export function swissStatus(r: WinLoss, winsToAdvance: number | null | undefined, lossesToEliminate: number | null | undefined): SwissStatus | null {
  if (!winsToAdvance && !lossesToEliminate) return null;
  if (winsToAdvance && r.wins >= winsToAdvance) return 'Advanced';
  if (lossesToEliminate && r.losses >= lossesToEliminate) return 'Eliminated';
  return 'Active';
}

/**
 * Teams ready for a Swiss round but not paired in it yet, by their record before the round ("1-0" → team ids). A team
 * is ready once all its earlier rounds are decided (wins + losses = round − 1) and it has neither advanced nor been
 * eliminated. Empty when the format limits are unknown.
 */
export function swissWaiting(
  matches: readonly MatchSummaryDto[],
  round: number,
  winsToAdvance: number | null | undefined,
  lossesToEliminate: number | null | undefined,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const swiss = matches.filter((m) => m.round !== null);
  const before = records(swiss, (m) => m.round! < round);
  const paired = new Set(swiss.filter((m) => m.round === round).flatMap((m) => [m.teamAId, m.teamBId]));
  for (const [id, r] of before) {
    if (paired.has(id) || r.wins + r.losses !== round - 1 || swissStatus(r, winsToAdvance, lossesToEliminate) !== 'Active') continue;
    const key = recordKey(r);
    out.set(key, [...(out.get(key) ?? []), id]);
  }
  return out;
}

// ------------------------------------------------------------------ brackets

const SECTION_ORDER: Record<string, number> = { UB: 0, R: 0, LB: 1, GF: 2 };

/** Sort key of a bracket round key (`UB-R1`, `R2`, `LB-R1`, `GF`): upper/single rounds, lower rounds, grand final. */
export function compareRoundKeys(a: string, b: string): number {
  const parse = (k: string) => {
    if (k === 'GF') return { section: SECTION_ORDER.GF, round: 0 };
    const m = /^(?:(UB|LB)-)?R(\d+)$/.exec(k);
    if (!m) return { section: 9, round: 0 };
    return { section: SECTION_ORDER[m[1] ?? 'R'], round: Number(m[2]) };
  };
  const x = parse(a);
  const y = parse(b);
  return x.section - y.section || x.round - y.round || a.localeCompare(b);
}
