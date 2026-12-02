import {
  PLAYER_POSITIONS,
  type DraftSide,
  type DraftSlotView,
  type Guid,
  type LineupEntry,
  type LineupPlayer,
  type LiveAttempt,
  type LiveGame,
  type LiveSnapshot,
  type MatchSummaryDto,
  type TeamConfirmationView,
} from './types';

/** Pure helpers over the live snapshot / match summary (no React). */

/** The current game (highest number), or null before Prepare Match. */
export function currentGame(snapshot: LiveSnapshot | null | undefined): LiveGame | null {
  if (!snapshot) return null;
  return snapshot.games.find((g) => g.id === snapshot.currentGameId) ?? snapshot.games[snapshot.games.length - 1] ?? null;
}

/** The running attempt of the current game, or null between games. */
export function currentAttempt(snapshot: LiveSnapshot | null | undefined): LiveAttempt | null {
  const game = currentGame(snapshot);
  if (!game || !snapshot?.currentAttemptId) return null;
  return game.attempts.find((a) => a.id === snapshot.currentAttemptId) ?? null;
}

/** The latest non-cancelled attempt of a game (official one if completed). */
export function latestAttempt(game: LiveGame | null | undefined): LiveAttempt | null {
  if (!game) return null;
  if (game.officialAttemptId) {
    const official = game.attempts.find((a) => a.id === game.officialAttemptId);
    if (official) return official;
  }
  const live = game.attempts.filter((a) => a.status !== 'Cancelled');
  return live[live.length - 1] ?? game.attempts[game.attempts.length - 1] ?? null;
}

/** The attempt whose draft should be displayed for the current game (running, else latest). */
export function displayedAttempt(snapshot: LiveSnapshot | null | undefined): LiveAttempt | null {
  return currentAttempt(snapshot) ?? latestAttempt(currentGame(snapshot));
}

export function isTeamA(match: Pick<MatchSummaryDto, 'teamAId'>, teamId: Guid | null | undefined): boolean {
  return !!teamId && match.teamAId === teamId;
}

/** Short name of team A/B by id ("?" for unknown ids). */
export function teamName(match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'>, teamId: Guid | null | undefined): string {
  if (!teamId) return '—';
  if (teamId === match.teamAId) return match.teamAName;
  if (teamId === match.teamBId) return match.teamBName;
  return '?';
}

export function teamLogo(match: Pick<MatchSummaryDto, 'teamAId' | 'teamALogo' | 'teamBId' | 'teamBLogo'>, teamId: Guid | null | undefined): string | null {
  if (teamId === match.teamAId) return match.teamALogo;
  if (teamId === match.teamBId) return match.teamBLogo;
  return null;
}

export function opponentOf(match: Pick<MatchSummaryDto, 'teamAId' | 'teamBId'>, teamId: Guid): Guid {
  return teamId === match.teamAId ? match.teamBId : match.teamAId;
}

/** Side of a team in a game / attempt (null when the team is not playing it). */
export function sideOf(sides: { blueTeamId: Guid; redTeamId: Guid } | null | undefined, teamId: Guid | null | undefined): DraftSide | null {
  if (!sides || !teamId) return null;
  if (sides.blueTeamId === teamId) return 'Blue';
  if (sides.redTeamId === teamId) return 'Red';
  return null;
}

/** Team id playing a side. */
export function teamOnSide(sides: { blueTeamId: Guid; redTeamId: Guid }, side: DraftSide): Guid {
  return side === 'Blue' ? sides.blueTeamId : sides.redTeamId;
}

/** Sorts lineup rows by lane order (DSL, Jungle, Mid, Dragon, Support). */
export function sortLineup<T extends { position: string }>(lineup: readonly T[]): T[] {
  return [...lineup].sort((a, b) => PLAYER_POSITIONS.indexOf(a.position as never) - PLAYER_POSITIONS.indexOf(b.position as never));
}

/**
 * Substitutions between two lineups: incoming player id → the player it replaced. A new player replaces the outgoing
 * player of the same position first (the usual case), otherwise the remaining outgoing players in lane order; players
 * who only moved to another position are not substitutions.
 */
export function lineupSubstitutions(
  previous: readonly { position: string; playerId: Guid }[],
  next: readonly { position: string; playerId: Guid }[],
): Record<Guid, Guid> {
  const ins = sortLineup(next.filter((n) => !previous.some((p) => p.playerId === n.playerId)));
  const outs = sortLineup(previous.filter((p) => !next.some((n) => n.playerId === p.playerId)));
  const result: Record<Guid, Guid> = {};
  const rest = [...ins];
  for (const i of ins) {
    const out = outs.find((o) => o.position === i.position);
    if (!out) continue;
    result[i.playerId] = out.playerId;
    outs.splice(outs.indexOf(out), 1);
    rest.splice(rest.indexOf(i), 1);
  }
  rest.forEach((i, k) => {
    if (outs[k]) result[i.playerId] = outs[k].playerId;
  });
  return result;
}

/**
 * Lineup shown for a team on live screens: the running attempt's lineup while a game is played, else the planned
 * lineup of the current game.
 */
export function liveLineupOf(snapshot: LiveSnapshot, teamId: Guid): LineupPlayer[] | null {
  const running = currentAttempt(snapshot);
  return (running ? running.lineups[teamId] : undefined) ?? currentGame(snapshot)?.plannedLineups[teamId] ?? null;
}

/** Last played game before the current one (official attempt set), or null in game 1. */
export function previousPlayedGame(snapshot: LiveSnapshot): LiveGame | null {
  const game = currentGame(snapshot);
  if (!game) return null;
  return [...snapshot.games].filter((g) => g.gameNumber < game.gameNumber && g.officialAttemptId).sort((a, b) => b.gameNumber - a.gameNumber)[0] ?? null;
}

/**
 * Substitutions against the previous played game, per team: incoming player id → name of the player replaced
 * (empty in game 1).
 */
export function substitutionsSincePreviousGame(snapshot: LiveSnapshot, names: Record<Guid, string>): Record<Guid, Record<Guid, string>> {
  const prev = previousPlayedGame(snapshot);
  const result: Record<Guid, Record<Guid, string>> = {};
  for (const teamId of [snapshot.match.teamAId, snapshot.match.teamBId]) {
    const prevRows = prev?.attempts.find((a) => a.id === prev.officialAttemptId)?.lineups[teamId];
    if (!prevRows) {
      result[teamId] = {};
      continue;
    }
    const subs = lineupSubstitutions(prevRows, liveLineupOf(snapshot, teamId) ?? []);
    result[teamId] = Object.fromEntries(
      Object.entries(subs).map(([inId, outId]) => [inId, names[outId] ?? prevRows.find((p) => p.playerId === outId)?.playerName ?? '?']),
    );
  }
  return result;
}

/**
 * Where live screens put Global Ban/Pick (ADR-044): it matters only once a team used heroes in an earlier game.
 * `bottom` in game 1 (or when the rule is off / reset for this game); `top` when nobody was substituted (the lineups
 * are unchanged); `afterLineups` otherwise, so the changes are seen before the hero lists.
 */
export function globalBanPickPlacement(snapshot: LiveSnapshot, hasSubstitution: boolean): 'top' | 'afterLineups' | 'bottom' {
  const g = snapshot.globalBanPick;
  const relevant =
    g.enabled && !g.ignoredInCurrentGame && [snapshot.match.teamAId, snapshot.match.teamBId].some((id) => (g.previouslyUsed[id] ?? []).length > 0);
  return !relevant ? 'bottom' : hasSubstitution ? 'afterLineups' : 'top';
}

/** player id → in-game name from every lineup of the snapshot (planned + attempts). */
export function playerNames(snapshot: LiveSnapshot | null | undefined): Record<Guid, string> {
  const names: Record<Guid, string> = {};
  if (!snapshot) return names;
  const add = (rows: LineupPlayer[] | undefined) => rows?.forEach((r) => (names[r.playerId] = r.playerName));
  for (const game of snapshot.games) {
    Object.values(game.plannedLineups).forEach(add);
    for (const attempt of game.attempts) Object.values(attempt.lineups).forEach(add);
  }
  return names;
}

/** Converts LineupEntry rows (ids only) to LineupPlayer rows using a name map. */
export function withPlayerNames(entries: readonly LineupEntry[], names: Record<Guid, string>): LineupPlayer[] {
  return entries.map((e) => ({ position: e.position, playerId: e.playerId, playerName: names[e.playerId] ?? '?' }));
}

/**
 * The slot whose turn it is while the draft is being edited: the first Empty slot in action order
 * (null when the draft is saved, complete or hidden).
 */
export function currentTurnOrder(attempt: LiveAttempt | null | undefined): number | null {
  if (!attempt || attempt.status !== 'InProgress' || attempt.draftStatus === 'Saved') return null;
  const next = [...attempt.draft].sort((a, b) => a.actionOrder - b.actionOrder).find((s) => s.status === 'Empty');
  return next?.actionOrder ?? null;
}

/** Slots of one side, split into bans and picks, in action order. */
export function slotsOfSide(draft: readonly DraftSlotView[], side: DraftSide): { bans: DraftSlotView[]; picks: DraftSlotView[] } {
  const own = draft.filter((s) => s.side === side).sort((a, b) => a.actionOrder - b.actionOrder);
  return { bans: own.filter((s) => s.actionType === 'Ban'), picks: own.filter((s) => s.actionType === 'Pick') };
}

/** True when the draft of this attempt is hidden from the viewer (unrevealed hidden draft, Team/OBS). */
export function isDraftHiddenForViewer(attempt: LiveAttempt | null | undefined): boolean {
  return !!attempt && attempt.draft.some((s) => s.status === 'Hidden');
}

/** Confirmation state of one team in the current window. */
export function teamConfirmation(snapshot: LiveSnapshot | null | undefined, teamId: Guid | null | undefined): TeamConfirmationView | null {
  if (!snapshot?.confirmation || !teamId) return null;
  return snapshot.confirmation.teams.find((t) => t.teamId === teamId) ?? null;
}

/** Wins needed to take the series. */
export function winsRequired(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}
