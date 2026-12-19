/**
 * Matches module DTOs mirrored from the backend (JSON camelCase, enums as strings, DateTime ISO UTC, Guid string).
 * Sources of truth:
 * - src/backend/Amos.Modules.Matches/Api/MatchControllers.cs
 * - src/backend/Amos.Modules.Matches/Application/*.cs (LiveSnapshotService, MatchOperationsService, DraftService,
 *   ConfirmationService, OverrideService, ScheduleService, MatchAccess, MatchContracts)
 * - src/backend/Amos.Modules.Matches/Domain/MatchEntities.cs
 * - src/backend/Amos.Modules.Tournaments/Settings/MatchSettings.cs
 * Dictionary keys are NOT camel-cased by the server (Guid keys, statistic field names stay PascalCase).
 */
import type { ConnectionStatus, DesktopWindowState, Guid, IsoDateTime, PagedResult } from '@/lib/api/types';
import type { ServerSortParams } from '@/components/ui/tableSort';

export type { Guid, IsoDateTime, PagedResult };

// ------------------------------------------------------------------ Enums (string unions + arrays)

export const MATCH_STATUSES = [
  'Scheduled',
  'Preparing',
  'WaitingForTeams',
  'InProgress',
  'PendingFinalization',
  'Completed',
  'Postponed',
  'Cancelled',
] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

/** Statuses of an open match (Match Room open, from Prepare). The lock is held from Ready to start (ADR-049). */
export const ACTIVE_MATCH_STATUSES: readonly MatchStatus[] = ['Preparing', 'WaitingForTeams', 'InProgress', 'PendingFinalization'];
/** Statuses of the match being run (holds the single-active lock, ADR-049). */
export const RUNNING_MATCH_STATUSES: readonly MatchStatus[] = ['WaitingForTeams', 'InProgress', 'PendingFinalization'];
/** Upcoming lists (OBS schedule, referee picker): scheduled and prepared matches. */
export const UPCOMING_MATCH_STATUSES: readonly MatchStatus[] = ['Scheduled', 'Preparing', 'WaitingForTeams'];
/** Statuses editable through scheduling (§9.3). */
export const EDITABLE_MATCH_STATUSES: readonly MatchStatus[] = ['Scheduled', 'Postponed'];

export const MATCH_RESULT_TYPES = ['Normal', 'MatchLoss', 'Forfeit', 'Walkover', 'Disqualification', 'Adjusted', 'Voided'] as const;
export type MatchResultType = (typeof MATCH_RESULT_TYPES)[number];

export const MATCH_KINDS = ['Regular', 'Friendly', 'TieBreak', 'Additional'] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

export const BEST_OF_VALUES = [1, 3, 5, 7] as const;
export type BestOf = (typeof BEST_OF_VALUES)[number];

export const GAME_STATUSES = ['AwaitingConfirmation', 'Ready', 'InProgress', 'Completed', 'NotPlayed'] as const;
export type GameStatus = (typeof GAME_STATUSES)[number];

export const GAME_RESULT_SOURCES = ['Played', 'PenaltyGameLoss', 'PenaltyMatchLoss'] as const;
export type GameResultSource = (typeof GAME_RESULT_SOURCES)[number];

export const ATTEMPT_STATUSES = ['InProgress', 'Completed', 'Cancelled'] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const DRAFT_STATUSES = ['Editing', 'Saved'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const REMAKE_TYPES = ['SameDraft', 'NewDraft', 'Full'] as const;
export type RemakeType = (typeof REMAKE_TYPES)[number];

export const TIMER_STATUSES = ['Running', 'Paused', 'Expired', 'Ended'] as const;
export type TimerStatus = (typeof TIMER_STATUSES)[number];

export const TIMER_ACTIONS = ['Pause', 'Resume', 'Reset', 'Extend', 'EndEarly'] as const;
export type TimerAction = (typeof TIMER_ACTIONS)[number];

export const DRAFT_SLOT_STATUSES = ['Empty', 'Entered', 'Forfeited'] as const;
export type DraftSlotStatus = (typeof DRAFT_SLOT_STATUSES)[number];
/** In the live snapshot an unrevealed hidden-draft slot is reported as "Hidden" to Team/OBS viewers. */
export const DRAFT_SLOT_VIEW_STATUSES = [...DRAFT_SLOT_STATUSES, 'Hidden'] as const;
export type DraftSlotViewStatus = (typeof DRAFT_SLOT_VIEW_STATUSES)[number];

export const DRAFT_SIDES = ['Blue', 'Red'] as const;
export type DraftSide = (typeof DRAFT_SIDES)[number];

export const DRAFT_ACTION_TYPES = ['Ban', 'Pick'] as const;
export type DraftActionType = (typeof DRAFT_ACTION_TYPES)[number];

export const DRAFT_VALIDATION_MODES = ['Strict', 'WarningOnly'] as const;
export type DraftValidationMode = (typeof DRAFT_VALIDATION_MODES)[number];

export const STATISTIC_REQUIREMENTS = ['Disabled', 'Optional', 'Required'] as const;
export type StatisticRequirement = (typeof STATISTIC_REQUIREMENTS)[number];

/** StatisticFields.All (order as configured on the server). */
export const STATISTIC_FIELDS = [
  'TowersDestroyed',
  'Duration',
  'Kills',
  'Gold',
  'PlayerKda',
  'Mvp',
  'Objectives',
  'ResultScreenshot',
  'RefereeNotes',
] as const;
export type StatisticField = (typeof STATISTIC_FIELDS)[number];

/** PlayerPosition (Tournaments) — lane order used for lineups. */
export const PLAYER_POSITIONS = ['DarkSlayerLane', 'Jungle', 'MidLane', 'DragonLane', 'Support'] as const;
export type PlayerPosition = (typeof PLAYER_POSITIONS)[number];

export const CONFIRMATION_WINDOW_STATUSES = ['Open', 'Closed'] as const;
export type ConfirmationWindowStatus = (typeof CONFIRMATION_WINDOW_STATUSES)[number];

export const CONFIRMATION_CLOSE_REASONS = ['BothConfirmed', 'Timeout', 'EndedEarly'] as const;
export type ConfirmationCloseReason = (typeof CONFIRMATION_CLOSE_REASONS)[number];

export const TEAM_CONFIRMATION_STATUSES = ['Pending', 'Confirmed', 'TimedOut'] as const;
export type TeamConfirmationStatus = (typeof TEAM_CONFIRMATION_STATUSES)[number];

/** `Applied`: applied at once by a referee with Matches.OverrideWithoutAcceptance (no opponent acceptance). */
export const OVERRIDE_STATUSES = ['Pending', 'Accepted', 'Rejected', 'Expired', 'Cancelled', 'Applied'] as const;
export type OverrideStatus = (typeof OVERRIDE_STATUSES)[number];

export const MATCH_VIEWER_ROLES = ['Referee', 'Obs', 'Team'] as const;
export type MatchViewerRole = (typeof MATCH_VIEWER_ROLES)[number];

export const RANKING_POINTS_MODES = ['PerMatchWin', 'PerGameWin', 'PerScore'] as const;
export type RankingPointsMode = (typeof RANKING_POINTS_MODES)[number];

// ------------------------------------------------------------------ Settings (MatchSettings.cs)

/** One step of the configured Ban/Pick order. */
export interface DraftStep {
  phase: number;
  side: DraftSide;
  action: DraftActionType;
}

export interface DecidingGameSettings {
  ignoreGlobalBanPick: boolean;
  allowMirrorPick: boolean;
  hiddenDraft: boolean;
  hiddenDraftDurationSeconds: number;
  draftSequence: DraftStep[] | null;
  availableHeroIds: Guid[] | null;
  /**
   * The deciding-game rules apply only when the series Best Of is at least this value (3, 5 or 7);
   * null/absent = every Best Of.
   */
  minimumBestOf?: number | null;
}

export interface ScorePointsRule {
  bestOf: number;
  winnerGames: number;
  loserGames: number;
  winnerPoints: number;
  loserPoints: number;
}

export interface RankingSettings {
  mode: RankingPointsMode;
  pointsPerMatchWin: number;
  pointsPerGameWin: number;
  scoreRules: ScorePointsRule[];
  tieBreakers: string[];
}

/** Statistic requirements keyed by field name (PascalCase keys, not camel-cased). */
export type GameStatisticsSettings = Partial<Record<StatisticField, StatisticRequirement>>;

/** Fully resolved configuration (GET /api/seasons/{id}/effective-settings, system default). */
export interface MatchSettings {
  bestOf: number;
  confirmationTimeLimitSeconds: number;
  overrideConfirmationTimeLimitSeconds: number;
  overridePasswordConfirmation: boolean;
  /** Teams re-enter their password to Confirm side / lineup (default true). */
  teamConfirmationPassword: boolean;
  /** Both teams must sign the camp selection of every game (ADR-049, default false). */
  campSignatureRequired: boolean;
  globalBanPickEnabled: boolean;
  draftValidationMode: DraftValidationMode;
  draftSequence: DraftStep[];
  hiddenDraftDurationSeconds: number;
  decidingGame: DecidingGameSettings;
  availableHeroIds: Guid[] | null;
  disabledHeroIds: Guid[];
  maxSubstitutionsPerGame: number | null;
  maxSubstitutionsPerMatch: number | null;
  gameStatistics: GameStatisticsSettings;
  ranking: RankingSettings;
  /** Computed on the server. */
  unlimitedSubstitutions?: boolean;
  winsRequired?: number;
}

/** Partial configuration at Season / Stage / Match level. Omitted / null = inherit. */
export interface SettingsOverride {
  bestOf?: number | null;
  confirmationTimeLimitSeconds?: number | null;
  overrideConfirmationTimeLimitSeconds?: number | null;
  overridePasswordConfirmation?: boolean | null;
  teamConfirmationPassword?: boolean | null;
  campSignatureRequired?: boolean | null;
  globalBanPickEnabled?: boolean | null;
  draftValidationMode?: DraftValidationMode | null;
  draftSequence?: DraftStep[] | null;
  hiddenDraftDurationSeconds?: number | null;
  decidingGame?: DecidingGameSettings | null;
  availableHeroIds?: Guid[] | null;
  disabledHeroIds?: Guid[] | null;
  /** true clears substitution limits at this level (unlimited). */
  unlimitedSubstitutions?: boolean | null;
  maxSubstitutionsPerGame?: number | null;
  maxSubstitutionsPerMatch?: number | null;
  gameStatistics?: GameStatisticsSettings | null;
  ranking?: RankingSettings | null;
}

// ------------------------------------------------------------------ Schedule (ScheduleService.cs)

export interface MatchSummaryDto {
  id: Guid;
  code: string;
  tournamentId: Guid;
  seasonId: Guid;
  stageId: Guid | null;
  groupId: Guid | null;
  round: number | null;
  matchOrder: number | null;
  bracketPosition: string | null;
  kind: MatchKind;
  teamAId: Guid;
  /** Short name (snapshot taken at Prepare Match once prepared). */
  teamAName: string;
  /** Public logo path (/api/files/logos/...), usable directly in <img src>. */
  teamALogo: string | null;
  teamBId: Guid;
  teamBName: string;
  teamBLogo: string | null;
  /** Effective Best Of (snapshot, match override or inherited configuration). */
  bestOf: number;
  scheduledStartTime: IsoDateTime | null;
  actualStartTime: IsoDateTime | null;
  actualEndTime: IsoDateTime | null;
  /** Official score (standings/bracket). */
  teamAScore: number;
  teamBScore: number;
  /** Actual score from played games (never overwritten by penalties). */
  actualTeamAScore: number;
  actualTeamBScore: number;
  winnerTeamId: Guid | null;
  assignedRefereeId: Guid | null;
  status: MatchStatus;
  resultType: MatchResultType;
  description: string | null;
  /**
   * Match-level configuration override as stored (unset fields are null). null = everything inherited.
   * Note: the `bestOf` of the schedule request is a separate column (not returned); `bestOf` above is the effective value.
   */
  settingsOverride: SettingsOverride | null;
  /** Per-match venue override (ADR-055); null = inherited from the season/stage/round assignment. */
  venueId?: Guid | null;
  /** Venue in effect: match override ?? stage round ?? stage ?? season default. */
  effectiveVenueId?: Guid | null;
  /** Name of the effective venue. */
  venueName?: string | null;
  venueNameEn?: string | null;
  /** Side-selection privilege: this team chooses the side of games 1 to sidePriorityGames (null = normal rules). */
  sidePriorityTeam?: MatchTeamSlot | null;
  sidePriorityGames?: number | null;
}

/** One of the two teams of a match, by position. */
export type MatchTeamSlot = 'TeamA' | 'TeamB';

/** GET /api/matches query (MatchListQuery). */
export interface MatchListFilter extends ServerSortParams {
  tournamentId?: Guid;
  seasonId?: Guid;
  stageId?: Guid;
  teamId?: Guid;
  /** One status, or several (sent comma-separated). */
  status?: MatchStatus | readonly MatchStatus[];
  /** ISO UTC, compared with scheduledStartTime (>=). */
  from?: IsoDateTime;
  /** ISO UTC, compared with scheduledStartTime (<=). */
  to?: IsoDateTime;
  page?: number;
  pageSize?: number;
}

/** POST /api/matches and the `match` of PUT /api/matches/{id}. */
export interface ScheduleMatchRequest {
  seasonId: Guid;
  teamAId: Guid;
  teamBId: Guid;
  /** null = inherited from configuration. */
  bestOf: number | null;
  stageId: Guid | null;
  groupId: Guid | null;
  round: number | null;
  scheduledStartTime: IsoDateTime | null;
  matchOrder: number | null;
  /** null = generated (<SEASONCODE>-M001). Upper-cased by the server. */
  code: string | null;
  bracketPosition: string | null;
  assignedRefereeId: Guid | null;
  description: string | null;
  /** TieBreak requires Matches.CreateTieBreak, the others Matches.Schedule. */
  kind: MatchKind;
  settings: SettingsOverride | null;
  /** Per-match venue override (ADR-055); null = inherited. */
  venueId?: Guid | null;
  /** Team that chooses the side of games 1 to sidePriorityGames, whatever the results (null = normal rules). */
  sidePriorityTeam?: MatchTeamSlot | null;
  sidePriorityGames?: number | null;
}

export interface UpdateScheduleRequest {
  match: ScheduleMatchRequest;
  reason: string | null;
}

// ------------------------------------------------------------------ Operations requests

export interface LineupEntry {
  position: PlayerPosition;
  playerId: Guid;
}

export interface PrepareMatchRequest {
  teamASide: DraftSide;
  teamALineup: LineupEntry[];
  teamBLineup: LineupEntry[];
}

export interface StartMatchRequest {
  /** Force Start (Matches.ForceStart) when a team has not joined; reason then required. */
  force: boolean;
  reason: string | null;
}

export interface TeamStatisticsInput {
  teamId: Guid;
  towersDestroyed: number | null;
  kills: number | null;
  gold: number | null;
  objectives: number | null;
  // Detail of the game summary export (imported from the game's file; never typed, never required). null = none.
  deaths?: number | null;
  assists?: number | null;
  damageDealt?: number | null;
  damageTaken?: number | null;
  dragons?: number | null;
  darkSlayers?: number | null;
  ancientDragons?: number | null;
  firstTower?: boolean | null;
  /** Game time of the first tower, seconds. */
  firstTowerSeconds?: number | null;
}

export interface PlayerStatisticsInput {
  playerId: Guid;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  // Detail of the game summary export (imported from the game's file; never typed, never required). null = none.
  gold?: number | null;
  damageDealt?: number | null;
  damageTaken?: number | null;
  healing?: number | null;
  lastHits?: number | null;
  jungleKills?: number | null;
  level?: number | null;
  /** Percent. */
  killParticipation?: number | null;
  /** Game score ×100 (840 = 8.4). */
  kdaScore?: number | null;
  /** Hero id of the game server, not the AMOS hero id. */
  gameHeroId?: number | null;
}

export interface EndGameRequest {
  winnerTeamId: Guid;
  durationSeconds: number | null;
  teams: TeamStatisticsInput[] | null;
  players: PlayerStatisticsInput[] | null;
  mvpPlayerId: Guid | null;
  /** Paths returned by POST /api/matches/{id}/screenshots (several images, in order). */
  screenshotPaths: string[] | null;
  refereeNotes: string | null;
  /** Battle id of the imported game summary export. */
  importedBattleId?: string | null;
  /** The imported export row (JSON object). Omitted / null = none at End Game, keep the saved one on a correction; '' = remove. */
  importedSummaryJson?: string | null;
}

/** PUT /api/games/{id}/statistics — replaces the statistics of a completed game (result unchanged); reason audited. */
export interface UpdateGameStatisticsRequest extends Omit<EndGameRequest, 'winnerTeamId'> {
  reason: string;
}

export interface RemakeRequest {
  type: RemakeType;
  reason: string;
  /** Full remake only (required with both lineups). */
  teamASide: DraftSide | null;
  teamALineup: LineupEntry[] | null;
  teamBLineup: LineupEntry[] | null;
}

/** Panels of the team workspace the referee shows or hides (both teams). Display only. */
/** GET /api/matches/{id}/strategy-rooms — strategy-room machine (AMOS Team Desktop) and its team for this match (ADR-047). */
export interface StrategyRoomDto {
  deviceId: Guid;
  code: string;
  name: string;
  room: string | null;
  /** A team session on the machine is connected. */
  online: boolean;
  /** The app is running (polled in the last seconds), also while no team is assigned. */
  appOpen: boolean;
  lastConnectedAt: string | null;
  /** Team of this match the machine signs in as. */
  teamId: Guid | null;
  /** Assigned to another account (another match); `assignedTo` is its display name. */
  assignedElsewhere: boolean;
  assignedTo: string | null;
  assignedAt: string | null;
  /** Window of the open app: locked, reminding the team, shown, minimized or hidden (null: app closed / unknown). */
  windowState: DesktopWindowState | null;
}

export interface TeamViewRequest {
  showGlobalBanPick: boolean;
  showGames: boolean;
  /** Live Ban/Pick board. */
  showDraft: boolean;
}

/** Referee decision on side selection after a penalty Game Loss (§24, §31.5). */
export interface SideDecisionRequest {
  sideChooserTeamId: Guid | null;
  teamASide: DraftSide | null;
  reason: string;
}

export interface SetDraftSlotRequest {
  /** null clears the slot (status → Empty). */
  heroId: Guid | null;
  /** Optional hero ↔ player mapping, Pick slots only. */
  playerId: Guid | null;
}

export interface DraftSlotResult {
  actionOrder: number;
  heroId: Guid | null;
  playerId: Guid | null;
  status: DraftSlotStatus;
  /** Warning Only mode: violation codes accepted (translate with errors.<code>). */
  warnings: string[];
}

export interface TimerControlRequest {
  action: TimerAction;
  /** Reset (new duration) / Extend (extra seconds), 1..3600. */
  seconds: number | null;
  reason: string;
}

/** A team's signature on the camp (side) selection of a game (ADR-049); image at GET /api/games/{gameId}/camp-signatures/{teamId}. */
export interface CampSignatureView {
  gameId: Guid;
  teamId: Guid;
  source: 'Team' | 'Referee';
  signedAt: IsoDateTime;
}

export interface TeamSelectionRequest {
  side: DraftSide | null;
  lineup: LineupEntry[];
}

export interface TeamConfirmRequest {
  /** Required when settings.teamConfirmationPassword (default); null otherwise. */
  password: string | null;
  side: DraftSide | null;
  lineup: LineupEntry[];
  /** Camp selection signature (PNG data URL); required when settings.campSignatureRequired (ADR-049). */
  signature?: string | null;
}

export interface RefereeAssistRequest {
  teamId: Guid;
  side: DraftSide | null;
  lineup: LineupEntry[];
  reason: string;
}

export interface CreateOverrideRequest {
  gameId: Guid;
  targetTeamId: Guid;
  targetTeamSide: DraftSide | null;
  /** null keeps the current planned lineup. */
  lineup: LineupEntry[] | null;
  reason: string;
  /** Apply at once without the opponent's acceptance (needs Matches.OverrideWithoutAcceptance). */
  applyImmediately?: boolean;
}

export interface OverrideResponseRequest {
  /** Required when settings.overridePasswordConfirmation is true. */
  password: string | null;
  note: string | null;
}

export interface ReasonBody {
  reason: string;
}

// ------------------------------------------------------------------ Responses

/** Server-authoritative timer view (DraftService.TimerView). */
export interface TimerView {
  status: TimerStatus;
  durationSeconds: number;
  /** Remaining at `serverTime`, rounded to 0.1 s (0 when Expired/Ended). */
  remainingSeconds: number;
  /** Only while Running. */
  expiresAt: IsoDateTime | null;
  startedAt: IsoDateTime;
  /** Server clock when this view was produced. */
  serverTime: IsoDateTime;
}

export interface CurrentMatchResponse {
  /** The match the caller lands on: the match being played, else the prepared match due first (own match for a team). */
  matchId: Guid | null;
  /** The match being played (holds the single-active lock, taken at Start since ADR-049), if the caller may see it. */
  liveMatchId: Guid | null;
}

/** RosterMemberType (Tournaments). */
export const ROSTER_MEMBER_TYPES = ['Player', 'Substitute', 'Coach', 'AssistantCoach', 'TeamManager'] as const;
export type RosterMemberType = (typeof ROSTER_MEMBER_TYPES)[number];

/** One active season roster member of a match team (GET /api/matches/{id}/rosters). */
export interface MatchRosterPlayer {
  playerId: Guid;
  inGameName: string;
  fullName: string;
  isEligible: boolean;
  /** Active Player Suspension penalty at request time. */
  isSuspended: boolean;
  memberType: RosterMemberType | null;
  primaryPosition: PlayerPosition | null;
}

/**
 * GET /api/matches/{id}/rosters item. A Team account receives only its own team; Referee / OBS / staff receive both.
 */
export interface MatchTeamRoster {
  teamId: Guid;
  players: MatchRosterPlayer[];
}

export interface AttemptIdResponse {
  attemptId: Guid;
}

export interface ScreenshotUploadResponse {
  /** Relative private path ("evidence/..."), add to EndGameRequest.screenshotPaths. */
  path: string;
}

export interface OverrideData {
  blueTeamId: Guid;
  redTeamId: Guid;
  lineup: LineupEntry[];
}

export interface OverrideDto {
  id: Guid;
  matchId: Guid;
  gameId: Guid;
  gameNumber: number;
  targetTeamId: Guid;
  opponentTeamId: Guid;
  previous: OverrideData;
  proposed: OverrideData;
  reason: string;
  requestedBy: Guid;
  requestedAt: IsoDateTime;
  timer: TimerView;
  status: OverrideStatus;
  respondedBy: Guid | null;
  respondedAt: IsoDateTime | null;
  responseNote: string | null;
}

export interface ConnectionDevice {
  sessionId: Guid;
  deviceId: Guid | null;
  deviceName: string | null;
  status: ConnectionStatus;
  lastActivityAt: IsoDateTime;
  /** The session joined this match room. */
  inRoom: boolean;
}

/** GET /api/matches/{id}/connections and LiveSnapshot.connections (Referee only). */
export interface TeamConnection {
  teamId: Guid;
  joined: boolean;
  connected: boolean;
  reconnected: boolean;
  devices: ConnectionDevice[];
}

// ------------------------------------------------------------------ Live snapshot (GET /api/matches/{id}/live)

export interface LiveViewer {
  role: MatchViewerRole;
  /** Set when role = Team. */
  teamId: Guid | null;
}

/** Subset of the match settings snapshot exposed in the live view. */
export interface LiveSettings {
  bestOf: number;
  globalBanPickEnabled: boolean;
  draftValidationMode: DraftValidationMode;
  confirmationTimeLimitSeconds: number;
  maxSubstitutionsPerGame: number | null;
  maxSubstitutionsPerMatch: number | null;
  unlimitedSubstitutions: boolean;
  overridePasswordConfirmation: boolean;
  /** Teams re-enter their password to Confirm side / lineup (default true). */
  teamConfirmationPassword: boolean;
  /** Both teams sign the camp selection of every game (ADR-049). Missing in snapshots older than the setting. */
  campSignatureRequired?: boolean;
  decidingGame: DecidingGameSettings;
  gameStatistics: GameStatisticsSettings;
  draftSequence: DraftStep[];
}

export interface LineupPlayer {
  position: PlayerPosition;
  playerId: Guid;
  playerName: string;
}

/** Lineups keyed by team id. */
export type LineupsByTeam = Record<Guid, LineupPlayer[]>;

export interface DraftSlotView {
  actionOrder: number;
  phase: number;
  side: DraftSide;
  teamId: Guid;
  actionType: DraftActionType;
  /** null while hidden (unrevealed hidden draft for Team/OBS) or empty. */
  heroId: Guid | null;
  playerId: Guid | null;
  status: DraftSlotViewStatus;
  /** Referee only: unresolved Warning Only violation codes for this slot; null for other viewers. */
  warnings: string[] | null;
}

/** Team statistics of a completed attempt. null = not entered (never shown as 0, §23.1). */
export interface TeamGameStatisticsView {
  teamId: Guid;
  towersDestroyed: number | null;
  kills: number | null;
  gold: number | null;
  objectives: number | null;
  // Detail of the game summary export (imported from the game's file; never typed, never required). null = none.
  deaths?: number | null;
  assists?: number | null;
  damageDealt?: number | null;
  damageTaken?: number | null;
  dragons?: number | null;
  darkSlayers?: number | null;
  ancientDragons?: number | null;
  firstTower?: boolean | null;
  /** Game time of the first tower, seconds. */
  firstTowerSeconds?: number | null;
}

/** Player K/D/A of a completed attempt (only players with at least one value entered). null = not entered. */
export interface PlayerGameStatisticsView {
  playerId: Guid;
  teamId: Guid;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  // Detail of the game summary export (imported from the game's file; never typed, never required). null = none.
  gold?: number | null;
  damageDealt?: number | null;
  damageTaken?: number | null;
  healing?: number | null;
  lastHits?: number | null;
  jungleKills?: number | null;
  level?: number | null;
  /** Percent. */
  killParticipation?: number | null;
  /** Game score ×100 (840 = 8.4). */
  kdaScore?: number | null;
  /** Hero id of the game server, not the AMOS hero id. */
  gameHeroId?: number | null;
}

/** Statistics entered at End Game (LiveSnapshotService). */
export interface AttemptStatistics {
  teams: TeamGameStatisticsView[];
  players: PlayerGameStatisticsView[];
  durationSeconds: number | null;
  mvpPlayerId: Guid | null;
  /** Staff only (empty for Team / OBS): private paths, download through GET /api/discipline/evidence?path=. */
  screenshotPaths: string[];
  /** Staff only. */
  refereeNotes: string | null;
  /** Staff only: battle id of the imported game summary export. */
  importedBattleId?: string | null;
  /** Staff only: an export is saved (GET /api/games/{id}/statistics/import). */
  hasImportedSummary?: boolean;
}

export interface LiveAttempt {
  id: Guid;
  attemptNumber: number;
  status: AttemptStatus;
  blueTeamId: Guid;
  redTeamId: Guid;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime | null;
  actualWinnerTeamId: Guid | null;
  draftStatus: DraftStatus;
  draftVersion: number;
  isHiddenDraft: boolean;
  hiddenDraftRevealed: boolean;
  hiddenDraftTimer: TimerView | null;
  ignoreGlobalBanPick: boolean;
  allowMirrorPick: boolean;
  /** Remake type that created this attempt. */
  remake: RemakeType | null;
  cancelReason: string | null;
  lineups: LineupsByTeam;
  draft: DraftSlotView[];
  /** Only for Completed attempts; null otherwise. */
  statistics: AttemptStatistics | null;
}

export interface LiveGame {
  id: Guid;
  gameNumber: number;
  status: GameStatus;
  isDecidingGame: boolean;
  /** Planned sides for the next attempt. */
  blueTeamId: Guid;
  redTeamId: Guid;
  sideChooserTeamId: Guid | null;
  officialWinnerTeamId: Guid | null;
  officialResultSource: GameResultSource | null;
  officialAttemptId: Guid | null;
  countsForGlobalBanPick: boolean;
  countsForStatistics: boolean;
  /** Official planned lineups for the next attempt, keyed by team id. */
  plannedLineups: LineupsByTeam;
  /** Cancelled attempts are omitted for Team viewers. */
  attempts: LiveAttempt[];
}

export interface TeamHero {
  teamId: Guid;
  heroId: Guid;
}

export interface PreviousPick {
  heroId: Guid;
  gameNumber: number;
  position: PlayerPosition | null;
  playerName: string | null;
}

export interface GlobalBanPickView {
  enabled: boolean;
  ignoredInCurrentGame: boolean;
  /** Heroes picked in counted previous games, keyed by team id. */
  previouslyUsed: Record<Guid, Guid[]>;
  /**
   * The same picks by game (game order, then draft order) with the lane of the player who picked the hero
   * (null when the pick was entered without its player). Missing in snapshots from older servers.
   */
  previousPicks?: Record<Guid, PreviousPick[]>;
  disabledHeroIds: Guid[];
  /** null = every active hero is available. */
  availableHeroIds: Guid[] | null;
  /** null while the current draft is hidden from this viewer. */
  currentBanned: TeamHero[] | null;
  currentPicked: TeamHero[] | null;
}

export interface TeamConfirmationView {
  teamId: Guid;
  canChooseSide: boolean;
  status: TeamConfirmationStatus;
  confirmedAt: IsoDateTime | null;
  refereeAssisted: boolean;
  confirmedSide: DraftSide | null;
  confirmedLineup: LineupEntry[] | null;
  /** Own team only: unconfirmed working selection. */
  pendingSide: DraftSide | null;
  pendingLineup: LineupEntry[] | null;
}

export interface ConfirmationView {
  id: Guid;
  gameId: Guid;
  status: ConfirmationWindowStatus;
  closeReason: ConfirmationCloseReason | null;
  timer: TimerView;
  teams: TeamConfirmationView[];
}

export interface PendingOverrideView {
  id: Guid;
  gameId: Guid;
  targetTeamId: Guid;
  opponentTeamId: Guid;
  proposed: OverrideData;
  previous: OverrideData;
  reason: string;
  timer: TimerView;
  /** True for the target team account (the team whose side / lineup changes), which must Accept/Reject. */
  canRespond: boolean;
}

/**
 * §41.3: on Cloud, data of a tournament operated by a venue Local Server is a replica. `stale` = the venue server has
 * not synchronized for longer than `staleAfterSeconds`, so what is shown is not realtime.
 */
export interface DataFreshness {
  source: 'Cloud';
  nodeName: string | null;
  lastSyncedAt: IsoDateTime | null;
  stale: boolean;
  staleAfterSeconds: number;
}

/** Authoritative, role-filtered live snapshot. Refetch on load, after reconnect and after every match event. */
export interface LiveSnapshot {
  serverTime: IsoDateTime;
  /** null = data is authoritative on this server (Local Server, Standalone, or a Cloud tournament not checked out). */
  dataFreshness: DataFreshness | null;
  /** Snapshot = settings frozen at preparation; Planned = match not prepared yet, current effective configuration. */
  settingsSource?: 'Planned' | 'Snapshot';
  viewer: LiveViewer;
  match: MatchSummaryDto;
  /** null before Prepare Match (no configuration snapshot yet). */
  settings: LiveSettings | null;
  forceStarted: boolean;
  /** Game 1 selection locked on the referee desk (ADR-051); null / missing = not confirmed yet. */
  selectionConfirmedAt?: IsoDateTime | null;
  /** Panels the referee shows on the team workspace (missing on older servers = both shown). */
  teamView?: TeamViewRequest;
  games: LiveGame[];
  /** Last game (highest number). */
  currentGameId: Guid | null;
  /** Running attempt of the current game. */
  currentAttemptId: Guid | null;
  globalBanPick: GlobalBanPickView;
  /** Latest ban screen check per team for the latest game (ADR-057); null / missing for teams and without the permission. */
  banScreenChecks?: BanCheckView[] | null;
  /** Confirmation window of the current game, if any. */
  confirmation: ConfirmationView | null;
  pendingOverrides: PendingOverrideView[];
  /** Counted substitutions per team id. */
  substitutions: Record<Guid, number>;
  /** Who signed the camp selection of which game (ADR-049). */
  campSignatures?: CampSignatureView[];
  /** Referee only. */
  connections: TeamConnection[] | null;
}

// ------------------------------------------------------------------ Realtime (MatchContracts.MatchEvents)

export const MatchEvents = {
  Scheduled: 'match.scheduled',
  Updated: 'match.updated',
  Prepared: 'match.prepared',
  Started: 'match.started',
  GameStarted: 'game.started',
  GameEnded: 'game.ended',
  DraftUpdated: 'draft.updated',
  DraftSaved: 'draft.saved',
  HiddenDraftTimer: 'draft.hiddenTimer',
  HiddenDraftRevealed: 'draft.hiddenRevealed',
  ConfirmationOpened: 'confirmation.opened',
  ConfirmationSelection: 'confirmation.selectionSaved',
  ConfirmationTeamConfirmed: 'confirmation.teamConfirmed',
  ConfirmationTimer: 'confirmation.timer',
  ConfirmationClosed: 'confirmation.closed',
  OverrideRequested: 'override.requested',
  OverrideResolved: 'override.resolved',
  Remade: 'game.remade',
  ResultChanged: 'match.resultChanged',
  PendingFinalization: 'match.pendingFinalization',
  Completed: 'match.completed',
  ConnectionChanged: 'match.connectionChanged',
  SnapshotInvalidated: 'match.snapshotInvalidated',
  /** Cloud: replicated changes of this match arrived from a venue Local Server (Sync module). */
  SyncApplied: 'sync.applied',
} as const;
export type MatchEventName = (typeof MatchEvents)[keyof typeof MatchEvents];
export const MATCH_EVENT_NAMES: readonly MatchEventName[] = Object.values(MatchEvents);

/** Payload slot inside draft events (DraftService.SetSlotAsync). */
export interface DraftEventSlot {
  actionOrder: number;
  heroId: Guid | null;
  playerId: Guid | null;
  status: DraftSlotStatus;
  teamId: Guid;
  actionType: DraftActionType;
}

/** Public slot shape in draft.saved / draft.hiddenRevealed (DraftService.PublicSlots). */
export interface PublicDraftSlot {
  actionOrder: number;
  phase: number;
  side: DraftSide;
  teamId: Guid;
  actionType: DraftActionType;
  heroId: Guid | null;
  playerId: Guid | null;
  status: DraftSlotStatus;
}

/** Realtime payloads per event. Every payload carries `matchId` (OverrideDto too). */
export interface MatchEventPayloads {
  'match.scheduled': { matchId: Guid };
  'match.updated': { matchId: Guid };
  'match.prepared': { matchId: Guid; status: MatchStatus };
  'match.started': { matchId: Guid; gameId: Guid; attemptId: Guid };
  'game.started': {
    matchId: Guid;
    gameId: Guid;
    gameNumber: number;
    attemptId: Guid;
    attemptNumber: number;
    isHiddenDraft: boolean;
    hiddenDraftExpiresAt: IsoDateTime | null;
  };
  'game.ended': { matchId: Guid; gameId: Guid; gameNumber: number; winnerTeamId: Guid; teamAScore: number; teamBScore: number };
  'draft.updated': { matchId: Guid; attemptId: Guid; draftVersion: number; saved: false; slot: DraftEventSlot; warnings: string[] };
  'draft.saved': { matchId: Guid; attemptId: Guid; saved: true; draft: PublicDraftSlot[] };
  'draft.hiddenTimer': { matchId: Guid; attemptId: Guid; timer: TimerView };
  'draft.hiddenRevealed': { matchId: Guid; attemptId: Guid; draft: PublicDraftSlot[] };
  'confirmation.opened': {
    matchId: Guid;
    gameId: Guid;
    gameNumber: number;
    windowId: Guid;
    expiresAt: IsoDateTime | null;
    sideChooserTeamId: Guid | null;
  };
  'confirmation.selectionSaved': { matchId: Guid; windowId: Guid; side: DraftSide | null; lineup: LineupEntry[] };
  'confirmation.teamConfirmed': {
    matchId: Guid;
    windowId: Guid;
    gameId: Guid;
    teamId: Guid;
    side: DraftSide | null;
    lineup: LineupEntry[];
    blueTeamId: Guid;
    redTeamId: Guid;
    assisted: boolean;
    confirmedAt: IsoDateTime;
  };
  'confirmation.timer': { matchId: Guid; windowId: Guid; timer: TimerView; action: TimerAction };
  'confirmation.closed': { matchId: Guid; windowId: Guid; gameId: Guid; reason: ConfirmationCloseReason; timedOutTeams?: Guid[] };
  'override.requested': OverrideDto;
  'override.resolved': OverrideDto;
  'game.remade': { matchId: Guid; gameId: Guid; attemptId: Guid; type: RemakeType };
  'match.resultChanged': { matchId: Guid } & Record<string, unknown>;
  'match.pendingFinalization': { matchId: Guid; winnerTeamId: Guid | null };
  'match.completed': { matchId: Guid; winnerTeamId: Guid | null; teamAScore: number; teamBScore: number };
  'match.connectionChanged': { matchId: Guid; teamId: Guid | null; sessionId: Guid; joined: boolean };
  'match.snapshotInvalidated': { matchId: Guid; reason?: string };
  'sync.applied': { matchId: Guid };
}

// ------------------------------------------------------------------ Heroes (subset of HeroDto, Amos.Modules.Heroes)

export const HERO_STATUSES = ['Active', 'Inactive'] as const;
export type HeroStatus = (typeof HERO_STATUSES)[number];

export interface HeroLocalizedName {
  languageCode: string;
  name: string;
  valueSource: 'Synced' | 'Manual';
}

export interface HeroPosition {
  position: PlayerPosition;
  isPrimary: boolean;
  valueSource: 'Synced' | 'Manual';
}

/** GET /api/heroes item (fields used by the match UI). */
export interface HeroDto {
  id: Guid;
  code: string;
  defaultName: string;
  localizedNames: HeroLocalizedName[];
  positions: HeroPosition[];
  status: HeroStatus;
  inactiveReason: string | null;
  avatarAssetId: Guid | null;
  /** Public image URL (/api/hero-assets/{id}). */
  avatarUrl: string | null;
  splashArtAssetId: Guid | null;
  splashArtUrl: string | null;
  /** Hero classes (Fighter, Support…) for filters. */
  classes?: HeroClassInfo[];
  /** Hero id of the game server (game exports); null = not linked. */
  gameHeroId?: number | null;
}

export interface HeroClassInfo {
  id: Guid;
  code?: string;
  name: string;
}

/** Hero resolved for the current UI language. */
export interface HeroInfo {
  id: Guid;
  code: string;
  name: string;
  avatarUrl: string | null;
  status: HeroStatus;
  classes?: HeroClassInfo[];
  /** Hero id of the game server; null = not linked. */
  gameId?: number | null;
}

// ------------------------------------------------------------------ Match reset (test support, ADR-040)

/** Issue codes reported by GET /api/matches/{id}/reset-preview (MatchErrors.Reset*). */
export const MatchResetIssueCodes = {
  HasDiscipline: 'MATCH_RESET_HAS_DISCIPLINE',
  BracketProgressed: 'MATCH_RESET_BRACKET_PROGRESSED',
  LaterSwissRound: 'MATCH_RESET_LATER_SWISS_ROUND',
} as const;

/** A reason that prevents (blocking) or should be acknowledged before (warning) a reset. */
export interface MatchResetIssue {
  code: string;
  blocking: boolean;
  /** HAS_DISCIPLINE: incidents / violations / penalties; BRACKET_PROGRESSED: nodes (codes); LATER_SWISS_ROUND: round. */
  parameters?: Record<string, unknown> | null;
}

/** Operational rows a reset would delete. */
export interface MatchResetCounts {
  games: number;
  attempts: number;
  draftSlots: number;
  confirmations: number;
  overrides: number;
  substitutions: number;
  changeRequests: number;
  statistics: number;
}

export interface MatchResetPreview {
  /** Server configuration Matches:ResetEnabled; false → the action is not offered at all. */
  enabled: boolean;
  /** enabled and no blocking issue. */
  canReset: boolean;
  status: MatchStatus;
  code: string;
  counts: MatchResetCounts;
  issues: MatchResetIssue[];
}

export interface ResetMatchRequest {
  reason: string;
  /** Must equal the match code (case-insensitive). */
  confirmationCode: string;
}

// ------------------------------------------------------------------ ban screen check (ADR-057)

/** How sure the server is about a tile: Certain (matches an in-game sample), Likely (closest website avatar), Unsure. */
export type BanCheckConfidence = 'Certain' | 'Likely' | 'Unsure';

export interface BanCheckTile {
  imageIndex: number;
  index: number;
  /** PNG preview of the tile as found on the screenshot. */
  cropDataUrl: string;
  /** Suggested hero (best candidate). */
  heroId: Guid | null;
  confidence: BanCheckConfidence;
  /** Closest heroes, best first. */
  candidates: { heroId: Guid; distance: number }[];
}

export interface BanCheckScan {
  checkId: Guid;
  gameId: Guid;
  gameNumber: number;
  teamId: Guid;
  globalBanPickApplied: boolean;
  /** Heroes that must be banned for the team in this game. */
  expectedHeroIds: Guid[];
  tiles: BanCheckTile[];
}

export interface ConfirmBanCheckRequest {
  /** Hero of every tile; null = not a hero. */
  tiles: { index: number; heroId: Guid | null }[];
  /** Heroes on the screenshots that were not found as a tile. */
  addedHeroIds: Guid[];
}

/** A tile of a saved check: hero as confirmed (null = not a hero) and as recognised. */
export interface BanCheckSavedTile {
  imageIndex: number;
  index: number;
  cropDataUrl: string | null;
  heroId: Guid | null;
  suggestedHeroId: Guid | null;
  confidence: BanCheckConfidence;
}

/** GET /api/matches/{id}/ban-checks/{checkId}: a saved check as it was reviewed (no tiles for checks saved before they were kept). */
export interface BanCheckDetail {
  check: BanCheckView;
  tiles: BanCheckSavedTile[];
  addedHeroIds: Guid[];
}

export interface BanCheckView {
  id: Guid;
  gameId: Guid;
  gameNumber: number;
  teamId: Guid;
  globalBanPickApplied: boolean;
  isCorrect: boolean;
  expectedHeroIds: Guid[];
  foundHeroIds: Guid[];
  missingHeroIds: Guid[];
  extraHeroIds: Guid[];
  screenshotCount: number;
  checkedAt: IsoDateTime;
  checkedByName: string | null;
  /** The expected list changed since the check (e.g. a result was corrected): check again. */
  outdated: boolean;
}
