import {
  PLAYER_POSITIONS,
  currentAttempt,
  currentGame,
  type DraftSlotView,
  type Guid,
  type HeroDto,
  type LineupEntry,
  type MatchRosterPlayer,
  type LiveAttempt,
  type LiveGame,
  type LiveSnapshot,
  type PlayerPosition,
} from '@/features/matches';

/**
 * Pure Referee-workspace rules (no React): command gates derived from the live snapshot, hero status in the
 * draft editor, lineup validation mirroring the backend (LineupRules / DraftRules in MatchRules.cs).
 */

// ------------------------------------------------------------------ Gates

/** A command is allowed, or disabled with a translation key under `referee.reasons`. */
export type Gate = { ok: true } | { ok: false; reason: string; params?: Record<string, unknown> };

const OK: Gate = { ok: true };
const no = (reason: string, params?: Record<string, unknown>): Gate => ({ ok: false, reason, params });

export interface Capabilities {
  operate: boolean;
  forceStart: boolean;
  controlTimer: boolean;
  override: boolean;
  remake: boolean;
}

export interface CommandGates {
  prepare: Gate;
  editPreparation: Gate;
  confirmSelection: Gate;
  unlockSelection: Gate;
  readyToStart: Gate;
  start: Gate;
  forceStart: Gate;
  editDraft: Gate;
  saveDraft: Gate;
  endGame: Gate;
  hiddenTimer: Gate;
  nextGame: Gate;
  confirmationTimer: Gate;
  assist: Gate;
  createOverride: Gate;
  remake: Gate;
  sideDecision: Gate;
  endMatch: Gate;
}

export interface GateContext {
  snapshot: LiveSnapshot;
  caps: Capabilities;
  /** The match being played system-wide (holds the single-active lock, GET /api/matches/current); undefined while loading. */
  liveMatchId: Guid | null | undefined;
  /** Both teams joined the match room (connections). */
  bothJoined: boolean;
}

/** Every Referee command with its allowed / disabled reason for the current snapshot (§19). */
export function computeGates({ snapshot, caps, liveMatchId, bothJoined }: GateContext): CommandGates {
  const m = snapshot.match;
  const game = currentGame(snapshot);
  const attempt = currentAttempt(snapshot);
  const window = snapshot.confirmation && snapshot.confirmation.gameId === game?.id ? snapshot.confirmation : null;
  const windowOpen = window?.status === 'Open';
  const pendingOverride = snapshot.pendingOverrides.some((o) => o.gameId === game?.id);

  const needs = (cap: boolean, gate: () => Gate): Gate => (cap ? gate() : no('noPermission'));

  const prepare = needs(caps.operate, () => {
    // Another match may be played meanwhile: Prepare (and Game 1 signing) is allowed, Start waits (ADR-049).
    return m.status !== 'Scheduled' ? no('notScheduled') : OK;
  });

  const signaturesMissing = (): boolean =>
    !!snapshot.settings?.campSignatureRequired && !!game && (snapshot.campSignatures ?? []).filter((s) => s.gameId === game.id).length < 2;
  const selectionConfirmed = !!snapshot.selectionConfirmedAt;

  // Prepared, not locked yet: the Game 1 side and lineups can still be changed (ADR-054).
  const editPreparation = needs(caps.operate, () => {
    if (m.status !== 'Preparing') return no('notPrepared');
    if (selectionConfirmed) return no('selectionConfirmed');
    return OK;
  });

  // Prepared: lock the Game 1 selection right after the teams signed, even while another match is played (ADR-051).
  const confirmSelection = needs(caps.operate, () => {
    if (m.status !== 'Preparing') return no('notPrepared');
    if (selectionConfirmed) return no('selectionConfirmed');
    if (signaturesMissing()) return no('signaturesMissing');
    return OK;
  });
  const unlockSelection = needs(caps.operate, () => {
    if (m.status !== 'Preparing') return no('notPrepared');
    if (!selectionConfirmed) return no('selectionNotConfirmed');
    return OK;
  });

  // Prepared → Waiting for teams: this match becomes the one being run, once the other has ended; Game 1 camp
  // selection signed on the desk when the settings require it (ADR-049). Confirms the selection when not done yet.
  const readyToStart = needs(caps.operate, () => {
    if (m.status !== 'Preparing') return no('notPrepared');
    if (liveMatchId && liveMatchId !== m.id) return no('anotherActive');
    if (signaturesMissing()) return no('signaturesMissing');
    return OK;
  });

  const startBase = (): Gate => {
    if (m.status !== 'WaitingForTeams') return no('notWaitingForTeams');
    if (liveMatchId && liveMatchId !== m.id) return no('anotherActive');
    return OK;
  };
  const start = needs(caps.operate, () => {
    const g = startBase();
    if (!g.ok) return g;
    return bothJoined ? OK : no('teamsNotJoined');
  });
  const forceStart = needs(caps.forceStart, startBase);

  const inProgress = m.status === 'InProgress';
  const attemptGate = (): Gate => {
    if (!inProgress) return no('matchNotInProgress');
    if (!attempt) return no('noRunningGame');
    return OK;
  };

  const editDraft = needs(caps.operate, () => {
    const g = attemptGate();
    if (!g.ok) return g;
    if (attempt!.draftStatus === 'Saved') return no('draftSaved');
    return OK;
  });

  const saveDraft = needs(caps.operate, () => {
    const g = editDraft;
    if (!g.ok) return g;
    const missing = attempt!.draft.filter((s) => s.actionType === 'Pick' && s.status !== 'Entered').length;
    return missing > 0 ? no('picksMissing', { count: missing }) : OK;
  });

  const endGame = needs(caps.operate, () => {
    const g = attemptGate();
    if (!g.ok) return g;
    if (attempt!.draftStatus !== 'Saved') return no('draftNotSaved');
    return OK;
  });

  const hiddenTimer = needs(caps.controlTimer, () => {
    const g = attemptGate();
    if (!g.ok) return g;
    if (!attempt!.isHiddenDraft || !attempt!.hiddenDraftTimer) return no('noHiddenDraft');
    if (attempt!.hiddenDraftRevealed) return no('hiddenRevealed');
    return OK;
  });

  const betweenGames = (): Gate => {
    if (!inProgress) return no('matchNotInProgress');
    if (!game || (game.status !== 'AwaitingConfirmation' && game.status !== 'Ready')) return no('gameNotBetween');
    return OK;
  };

  const nextGame = needs(caps.operate, () => {
    const g = betweenGames();
    if (!g.ok) return g;
    if (windowOpen) return no('confirmationOpen');
    if (pendingOverride) return no('overridePending');
    return OK;
  });

  const confirmationTimer = needs(caps.controlTimer, () => {
    if (!inProgress) return no('matchNotInProgress');
    if (!windowOpen) return no('confirmationClosed');
    return OK;
  });

  const assist = needs(caps.override, () => {
    if (!inProgress) return no('matchNotInProgress');
    if (!windowOpen) return no('confirmationClosed');
    return OK;
  });

  const createOverride = needs(caps.override, () => {
    const g = betweenGames();
    if (!g.ok) return g;
    if (pendingOverride) return no('overridePending');
    return OK;
  });

  const remake = needs(caps.remake, () => {
    if (!inProgress) return no('matchNotInProgress');
    if (game?.status === 'Completed') return no('gameCompletedUseChangeRequest');
    if (!attempt) return no('noRunningGame');
    return OK;
  });

  const sideDecision = needs(caps.operate, betweenGames);

  const endMatch = needs(caps.operate, () => (m.status === 'PendingFinalization' ? OK : no('notPendingFinalization')));

  return {
    prepare,
    editPreparation,
    confirmSelection,
    unlockSelection,
    readyToStart,
    start,
    forceStart,
    editDraft,
    saveDraft,
    endGame,
    hiddenTimer,
    nextGame,
    confirmationTimer,
    assist,
    createOverride,
    remake,
    sideDecision,
    endMatch,
  };
}

/** The game before the current one (for the penalty side decision prompt). */
export function previousGame(snapshot: LiveSnapshot): LiveGame | null {
  const game = currentGame(snapshot);
  if (!game) return null;
  return snapshot.games.find((g) => g.gameNumber === game.gameNumber - 1) ?? null;
}

// ------------------------------------------------------------------ Hero status (draft editor)

/** Hero from GET /api/heroes with the fields the editor filters on (classes are not in the shared type). */
export interface HeroClassRef {
  id: Guid;
  code: string;
  name: string;
}
export type HeroFull = HeroDto & { classes?: HeroClassRef[] };

export type HeroState =
  | 'available'
  | 'current'
  | 'inactive'
  | 'disabled'
  | 'notAvailable'
  | 'banned'
  | 'picked'
  | 'pickedByOpponent'
  | 'globalUsed';

/** Error code the backend reports for each blocked state (shown as the reason). */
export const HERO_STATE_CODE: Partial<Record<HeroState, string>> = {
  inactive: 'DRAFT_HERO_INACTIVE',
  disabled: 'DRAFT_HERO_DISABLED',
  notAvailable: 'DRAFT_HERO_NOT_AVAILABLE',
  banned: 'DRAFT_HERO_ALREADY_BANNED',
  picked: 'DRAFT_HERO_ALREADY_PICKED',
  pickedByOpponent: 'DRAFT_HERO_PICKED_BY_OPPONENT',
  globalUsed: 'DRAFT_HERO_GLOBAL_BAN_PICK_USED',
};

export interface HeroRules {
  activeIds: ReadonlySet<Guid>;
  disabledIds: ReadonlySet<Guid>;
  /** null = whole active pool. */
  availableIds: ReadonlySet<Guid> | null;
  /** Heroes the slot's team already used in counted previous games (Global Ban/Pick applies). */
  globalUsedByTeam: Record<Guid, ReadonlySet<Guid>>;
  globalApplies: boolean;
  allowMirrorPick: boolean;
}

/** Draft rules of an attempt (same inputs as DraftService.ValidateHeroAsync). */
export function heroRules(snapshot: LiveSnapshot, game: LiveGame | null, attempt: LiveAttempt | null, heroes: readonly HeroDto[]): HeroRules {
  const gbp = snapshot.globalBanPick;
  const deciding = snapshot.settings?.decidingGame;
  // Deciding-game rules only apply when the series Best Of reaches decidingGame.minimumBestOf (MatchSettings.DecidingGameRulesApply).
  const decidingApplies = !deciding?.minimumBestOf || (snapshot.settings?.bestOf ?? 0) >= deciding.minimumBestOf;
  const pool = game?.isDecidingGame && decidingApplies && deciding?.availableHeroIds ? deciding.availableHeroIds : gbp.availableHeroIds;
  const globalApplies = gbp.enabled && !(attempt?.ignoreGlobalBanPick ?? false);
  const globalUsedByTeam: Record<Guid, ReadonlySet<Guid>> = {};
  for (const [teamId, ids] of Object.entries(gbp.previouslyUsed)) globalUsedByTeam[teamId] = new Set(ids);
  return {
    activeIds: new Set(heroes.filter((h) => h.status === 'Active').map((h) => h.id)),
    disabledIds: new Set(gbp.disabledHeroIds),
    availableIds: pool ? new Set(pool) : null,
    globalUsedByTeam,
    globalApplies,
    allowMirrorPick: attempt?.allowMirrorPick ?? false,
  };
}

/**
 * All rule states of a hero for a target slot (mirrors DraftRules.Validate). Without a slot, only the
 * slot-independent states and "already in the draft" are reported. First element = the most relevant.
 */
export function heroStates(heroId: Guid, slot: DraftSlotView | null, draft: readonly DraftSlotView[], rules: HeroRules): HeroState[] {
  const states: HeroState[] = [];
  if (slot && slot.heroId === heroId && slot.status === 'Entered') states.push('current');
  if (!rules.activeIds.has(heroId)) states.push('inactive');
  if (rules.disabledIds.has(heroId)) states.push('disabled');
  if (rules.availableIds && !rules.availableIds.has(heroId)) states.push('notAvailable');
  const others = draft.filter((s) => s.actionOrder !== slot?.actionOrder && s.heroId === heroId && s.status === 'Entered');
  if (others.some((s) => s.actionType === 'Ban')) states.push('banned');
  const picks = others.filter((s) => s.actionType === 'Pick');
  if (!slot) {
    if (picks.length > 0) states.push('picked');
  } else if (slot.actionType === 'Ban') {
    if (picks.length > 0) states.push('picked');
  } else {
    if (picks.some((s) => s.teamId === slot.teamId)) states.push('picked');
    if (!rules.allowMirrorPick && picks.some((s) => s.teamId !== slot.teamId)) states.push('pickedByOpponent');
    if (rules.globalApplies && rules.globalUsedByTeam[slot.teamId]?.has(heroId)) states.push('globalUsed');
  }
  if (states.length === 0) states.push('available');
  return states;
}

/** Violations of a hero state list (everything except available / current). */
export function heroViolations(states: readonly HeroState[]): HeroState[] {
  return states.filter((s) => s !== 'available' && s !== 'current');
}

/** Next Empty slot after `order` in action order (wrapping to the first Empty one). */
export function nextEmptyOrder(draft: readonly DraftSlotView[], afterOrder: number | null): number | null {
  const sorted = [...draft].sort((a, b) => a.actionOrder - b.actionOrder).filter((s) => s.status === 'Empty');
  if (sorted.length === 0) return null;
  if (afterOrder === null) return sorted[0].actionOrder;
  return (sorted.find((s) => s.actionOrder > afterOrder) ?? sorted[0]).actionOrder;
}

/** Lower-cased, accent-free text for hero search ("Điêu Thuyền" → "dieu thuyen"). */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

// ------------------------------------------------------------------ Lineups

/** Lineup being edited: one player id (or '') per position. */
export type LineupDraft = Record<PlayerPosition, string>;

export function emptyLineup(): LineupDraft {
  return { DarkSlayerLane: '', Jungle: '', MidLane: '', DragonLane: '', Support: '' };
}

export function lineupFromEntries(entries: readonly { position: string; playerId: Guid }[] | null | undefined): LineupDraft {
  const draft = emptyLineup();
  for (const e of entries ?? []) if ((PLAYER_POSITIONS as readonly string[]).includes(e.position)) draft[e.position as PlayerPosition] = e.playerId;
  return draft;
}

export function lineupToEntries(draft: LineupDraft): LineupEntry[] {
  return PLAYER_POSITIONS.filter((p) => draft[p]).map((p) => ({ position: p, playerId: draft[p] }));
}

export function sameLineup(a: LineupDraft, b: LineupDraft): boolean {
  return PLAYER_POSITIONS.every((p) => a[p] === b[p]);
}

/** Eligible = in the active season roster (match rosters), eligible and not suspended (§16). */
export function isSelectable(entry: Pick<MatchRosterPlayer, 'isEligible' | 'isSuspended'>): boolean {
  return entry.isEligible && !entry.isSuspended;
}

/**
 * Suggested starting lineup: eligible "Player" members on their primary position first, then the remaining
 * eligible members on the free positions.
 */
export function suggestLineup(roster: readonly MatchRosterPlayer[]): LineupDraft {
  const draft = emptyLineup();
  const pool = roster.filter(isSelectable).sort((a, b) => Number(b.memberType === 'Player') - Number(a.memberType === 'Player'));
  const used = new Set<Guid>();
  for (const pos of PLAYER_POSITIONS) {
    const match = pool.find((r) => !used.has(r.playerId) && r.primaryPosition === pos);
    if (match) {
      draft[pos] = match.playerId;
      used.add(match.playerId);
    }
  }
  for (const pos of PLAYER_POSITIONS) {
    if (draft[pos]) continue;
    const next = pool.find((r) => !used.has(r.playerId));
    if (next) {
      draft[pos] = next.playerId;
      used.add(next.playerId);
    }
  }
  return draft;
}

/**
 * Client-side lineup validation with the backend error codes (LineupRules.Validate / ValidateNoSwap).
 * `previous` enables the no-position-swap rule (after the match started). Returns null when valid.
 */
export function validateLineup(draft: LineupDraft, roster: readonly MatchRosterPlayer[], previous?: LineupDraft | null): string | null {
  const ids = PLAYER_POSITIONS.map((p) => draft[p]).filter(Boolean);
  if (ids.length !== PLAYER_POSITIONS.length) return 'LINEUP_SIZE_INVALID';
  if (new Set(ids).size !== ids.length) return 'LINEUP_DUPLICATE_PLAYER';
  const byId = new Map(roster.map((r) => [r.playerId, r]));
  for (const id of ids) {
    const entry = byId.get(id);
    if (!entry) return 'LINEUP_PLAYER_NOT_IN_ROSTER';
    if (!entry.isEligible) return 'LINEUP_PLAYER_INELIGIBLE';
    if (entry.isSuspended) return 'LINEUP_PLAYER_SUSPENDED';
  }
  if (previous) {
    for (const pos of PLAYER_POSITIONS) {
      const playerId = draft[pos];
      const before = PLAYER_POSITIONS.find((p) => previous[p] === playerId);
      if (before && before !== pos) return 'LINEUP_POSITION_SWAP_NOT_ALLOWED';
    }
  }
  return null;
}

/** Number of positions whose player changed (one substitution each, §24.1). */
export function countSubstitutions(before: LineupDraft, after: LineupDraft): number {
  return PLAYER_POSITIONS.filter((p) => before[p] && after[p] && before[p] !== after[p]).length;
}

/** Shared players between the two lineups (prepare / full remake). */
export function lineupsOverlap(a: LineupDraft, b: LineupDraft): boolean {
  const left = new Set(PLAYER_POSITIONS.map((p) => a[p]).filter(Boolean));
  return PLAYER_POSITIONS.some((p) => b[p] && left.has(b[p]));
}
