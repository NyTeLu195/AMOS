import {
  PLAYER_POSITIONS,
  type DraftSide,
  type Guid,
  type LineupEntry,
  type LiveGame,
  type LiveSnapshot,
  type MatchRosterPlayer,
  type PlayerPosition,
} from '@/features/matches';

/** Pure helpers for the Team confirmation editor (side + substitutions, §24.1, §25). No React. */

export interface KnownPlayer {
  playerId: Guid;
  name: string;
  /** From the match roster (GET /api/matches/{id}/rosters); null while the roster is not loaded. */
  eligible: boolean | null;
  suspended: boolean | null;
  /** false = seen in an earlier lineup of this match but no longer in the team's active roster; null = roster unknown. */
  inRoster: boolean | null;
}

/** Working lineup: one player per position (null = not chosen yet). */
export type LineupDraft = Record<PlayerPosition, Guid | null>;

export function emptyDraft(): LineupDraft {
  return Object.fromEntries(PLAYER_POSITIONS.map((p) => [p, null])) as LineupDraft;
}

export function toDraft(entries: readonly LineupEntry[] | null | undefined): LineupDraft {
  const draft = emptyDraft();
  for (const e of entries ?? []) draft[e.position] = e.playerId;
  return draft;
}

export function toEntries(draft: LineupDraft): LineupEntry[] {
  return PLAYER_POSITIONS.filter((p) => !!draft[p]).map((p) => ({ position: p, playerId: draft[p]! }));
}

export function sameLineup(a: readonly LineupEntry[], b: readonly LineupEntry[]): boolean {
  return a.length === b.length && a.every((x) => b.some((y) => y.position === x.position && y.playerId === x.playerId));
}

/** Official planned lineup of the team for a game (the inherited lineup before any substitution). */
export function plannedLineup(game: LiveGame | null | undefined, teamId: Guid): LineupEntry[] {
  return (game?.plannedLineups[teamId] ?? []).map((r) => ({ position: r.position, playerId: r.playerId }));
}

/**
 * Baseline for counting substitutions: the official attempt lineup of the previous played game
 * (MatchAccess.PreviousPlayedGameAsync), else the current planned lineup.
 */
export function substitutionBaseline(snapshot: LiveSnapshot, game: LiveGame, teamId: Guid): LineupEntry[] {
  const previous = [...snapshot.games]
    .filter((g) => g.gameNumber < game.gameNumber && g.officialAttemptId)
    .sort((a, b) => b.gameNumber - a.gameNumber)[0];
  const attempt = previous?.attempts.find((a) => a.id === previous.officialAttemptId);
  const rows = attempt?.lineups[teamId];
  if (rows && rows.length > 0) return rows.map((r) => ({ position: r.position, playerId: r.playerId }));
  return plannedLineup(game, teamId);
}

/** One substitution per position whose player changed (LineupRules.Substitutions). */
export function countSubstitutions(baseline: readonly LineupEntry[], next: readonly LineupEntry[]): number {
  const prev = new Map(baseline.map((l) => [l.position, l.playerId]));
  return next.filter((n) => prev.has(n.position) && prev.get(n.position) !== n.playerId).length;
}

/**
 * Substitution candidates: the team's active match roster (eligibility + suspension) plus any player seen in this
 * match's lineups (planned + attempts) who is no longer on the roster, so the current lineup always resolves.
 */
export function knownPlayers(
  snapshot: LiveSnapshot,
  teamId: Guid,
  roster?: readonly Pick<MatchRosterPlayer, 'playerId' | 'inGameName' | 'isEligible' | 'isSuspended'>[] | null,
): KnownPlayer[] {
  const map = new Map<Guid, KnownPlayer>();
  for (const r of roster ?? [])
    map.set(r.playerId, { playerId: r.playerId, name: r.inGameName, eligible: r.isEligible, suspended: r.isSuspended, inRoster: true });
  const add = (rows: { playerId: Guid; playerName: string }[] | undefined) =>
    rows?.forEach((r) => {
      if (!map.has(r.playerId))
        map.set(r.playerId, { playerId: r.playerId, name: r.playerName, eligible: null, suspended: null, inRoster: roster ? false : null });
    });
  for (const g of snapshot.games) {
    add(g.plannedLineups[teamId]);
    for (const a of g.attempts) add(a.lineups[teamId]);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Players selectable at a position (LineupRules.ValidateNoSwap): a player who stays in the lineup keeps the position
 * of the inherited lineup; players outside the inherited lineup (bench / returning) may take any position.
 */
export function optionsForPosition(position: PlayerPosition, inherited: readonly LineupEntry[], players: readonly KnownPlayer[]): KnownPlayer[] {
  const inheritedPos = new Map(inherited.map((l) => [l.playerId, l.position]));
  return players.filter((p) => {
    const pos = inheritedPos.get(p.playerId);
    return pos === undefined || pos === position;
  });
}

export type LineupProblem = 'incomplete' | 'duplicate' | 'swap';

/** Client-side pre-check mirroring the backend (the server stays authoritative). */
export function lineupProblem(draft: LineupDraft, inherited: readonly LineupEntry[]): LineupProblem | null {
  const ids = PLAYER_POSITIONS.map((p) => draft[p]);
  if (ids.some((id) => !id)) return 'incomplete';
  if (new Set(ids).size !== ids.length) return 'duplicate';
  const inheritedPos = new Map(inherited.map((l) => [l.playerId, l.position]));
  if (PLAYER_POSITIONS.some((p) => inheritedPos.has(draft[p]!) && inheritedPos.get(draft[p]!) !== p)) return 'swap';
  return null;
}

/** Side of `teamId` in the planned sides of a game. */
export function plannedSide(game: Pick<LiveGame, 'blueTeamId' | 'redTeamId'> | null | undefined, teamId: Guid): DraftSide | null {
  if (!game) return null;
  if (game.blueTeamId === teamId) return 'Blue';
  if (game.redTeamId === teamId) return 'Red';
  return null;
}
