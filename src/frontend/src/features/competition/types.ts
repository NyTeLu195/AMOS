/**
 * DTOs of the Competition module (Amos.Modules.Competition/Application/*.cs, Api/CompetitionControllers.cs).
 * JSON is camelCase, enums are strings, Guid = string, DateTime = ISO UTC.
 */
import type { MatchTeamSlot } from '@/features/matches/types';
import type { Guid, IsoDateTime } from '@/lib/api/types';

export const QUALIFICATION_STATUSES = ['Pending', 'Qualified', 'Eliminated'] as const;
export type QualificationStatus = (typeof QUALIFICATION_STATUSES)[number];
export type DecisionSource = 'Automatic' | 'Manual';

export const GROUP_DRAW_METHODS = ['Random', 'SeededSnake', 'SeededPots'] as const;
export type GroupDrawMethod = (typeof GROUP_DRAW_METHODS)[number];

export const BRACKET_FORMATS = ['SingleElimination', 'DoubleElimination'] as const;
export type BracketFormat = (typeof BRACKET_FORMATS)[number];
export type BracketSection = 'Upper' | 'Lower' | 'GrandFinal';
export type BracketNodeState = 'Pending' | 'Ready' | 'Scheduled' | 'Completed' | 'Bye' | 'Void';

export type RankingPointsMode = 'PerMatchWin' | 'PerGameWin' | 'PerScore';

/** Team reference carried by every competition DTO (no full name). */
export interface TeamRef {
  teamId: Guid;
  code: string | null;
  shortName: string | null;
  logoPath: string | null;
}

// ------------------------------------------------------------------ standings

export interface ExplanationStep {
  criterion: string;
  detail: string | null;
  /** Separated | Equal | SkippedIncompleteData | SkippedIncompleteHeadToHead | NotAvailable | Unresolved | Disqualified */
  outcome: string;
  teamsCompared: number;
}

export interface RankingExplanation {
  decidedBy: string | null;
  decidedByDetail: string | null;
  pendingTieBreak: boolean;
  steps: ExplanationStep[];
}

export interface StandingsWarning {
  code: string;
  matchId: Guid | null;
  teamId: Guid | null;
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

export interface StandingRowDto {
  teamId: Guid;
  team: TeamRef;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  gamesWon: number;
  gamesLost: number;
  gameDifference: number;
  basePoints: number;
  deductionPoints: number;
  adjustmentPoints: number;
  rankingPoints: number;
  towersDestroyed: number | null;
  towersLost: number | null;
  towerDifference: number | null;
  towerDataComplete: boolean;
  isDisqualified: boolean;
  calculatedRank: number;
  manualRank: number | null;
  manualRankReason: string | null;
  effectiveRank: number;
  officialRank: number | null;
  officialRankIsManual: boolean;
  rankWarning: boolean;
  isPendingTieBreak: boolean;
  tieGroup: number | null;
  qualificationStatus: QualificationStatus;
  qualificationSource: DecisionSource;
  qualificationReason: string | null;
  explanation: RankingExplanation | null;
}

export interface StandingsTableDto {
  /** Null for a live (not persisted) calculation. */
  id: Guid | null;
  isPersisted: boolean;
  tournamentId: Guid;
  seasonId: Guid;
  stageId: Guid | null;
  groupId: Guid | null;
  version: number;
  calculatedAt: IsoDateTime | null;
  isPublished: boolean;
  publishedVersion: number;
  publishedAt: IsoDateTime | null;
  towerDataComplete: boolean;
  hasPendingTieBreak: boolean;
  hasRankWarning: boolean;
  scopeCompleted: boolean;
  ranking: RankingSettings | null;
  warnings: StandingsWarning[];
  rows: StandingRowDto[];
}

export interface StandingsScope {
  seasonId: Guid;
  stageId: Guid | null;
  groupId: Guid | null;
}

export interface ManualRankItem {
  teamId: Guid;
  manualRank: number | null;
}

export interface ManualRankingRequest {
  ranks: ManualRankItem[];
  reason: string;
  preview: boolean;
  expectedVersion: number | null;
}

export interface RankImpact {
  teamId: Guid;
  calculatedRank: number;
  previousManualRank: number | null;
  newManualRank: number | null;
  previousEffectiveRank: number;
  newEffectiveRank: number;
  previousQualification: QualificationStatus;
  projectedQualification: QualificationStatus;
}

export interface RankingChangeResult {
  applied: boolean;
  table: StandingsTableDto;
  impact: RankImpact[];
  warnings: string[];
}

export interface RestoreAutomaticRankRequest {
  teamIds: Guid[] | null;
  reason: string;
  expectedVersion: number | null;
}

export interface PublishStandingsRequest {
  reason: string | null;
  allowPendingTieBreak: boolean;
  expectedVersion: number | null;
}

export interface QualificationRequest {
  items: { teamId: Guid; status: QualificationStatus }[];
  reason: string;
  expectedVersion: number | null;
}

export interface RestoreQualificationRequest {
  teamIds: Guid[] | null;
  reason: string;
}

export interface TieBreakMatchRequest {
  teamAId: Guid;
  teamBId: Guid;
  bestOf: number | null;
  reason: string;
}

export interface PublishedRow {
  teamId: Guid;
  officialRank: number;
  isManual: boolean;
  calculatedRank: number;
  rankingPoints: number;
  matchesWon: number;
  gameDifference: number;
  qualificationStatus: QualificationStatus;
}

export interface PublicationDto {
  id: Guid;
  version: number;
  publishedAt: IsoDateTime;
  publishedBy: Guid | null;
  isAutomatic: boolean;
  reason: string | null;
  rows: PublishedRow[];
}

// ------------------------------------------------------------------ adjustments & stage settings

export interface PointAdjustmentDto {
  id: Guid;
  seasonId: Guid;
  stageId: Guid | null;
  team: TeamRef;
  points: number;
  reason: string;
  createdBy: Guid | null;
  createdAt: IsoDateTime;
  revokedAt: IsoDateTime | null;
  revokedBy: Guid | null;
  revokeReason: string | null;
}

export interface PointAdjustmentRequest {
  teamId: Guid;
  stageId: Guid | null;
  points: number;
  reason: string;
}

/** Best Of per bracket round key: `UB-R1`, `LB-R1` (double elimination), `R1` (single elimination), `GF`. */
export type BracketBestOfMap = Record<string, number>;

export interface StageCompetitionSettingsDto {
  stageId: Guid;
  autoProgression: boolean;
  qualifiedCount: number | null;
  updatedAt: IsoDateTime | null;
  updatedBy: Guid | null;
  /** Swiss "first to N": teams with this many match wins advance (no longer paired). */
  swissWinsToAdvance: number | null;
  /** Swiss: teams with this many match losses are eliminated. */
  swissLossesToEliminate: number | null;
  /** Swiss: Best Of suggested for decisive pairings (one win from advancing / one loss from elimination). */
  swissDecisiveBestOf: number | null;
  /** Best Of per bracket round, applied when bracket matches are created. */
  bracketBestOf: BracketBestOfMap | null;
}

/** Every field is replaced on save (null clears it), so always send the current values. */
export interface StageCompetitionSettingsRequest {
  autoProgression: boolean;
  qualifiedCount: number | null;
  swissWinsToAdvance: number | null;
  swissLossesToEliminate: number | null;
  swissDecisiveBestOf: number | null;
  bracketBestOf: BracketBestOfMap | null;
  reason: string;
}

// ------------------------------------------------------------------ engine

export interface GroupDrawPreviewRequest {
  method: GroupDrawMethod;
  teamIds: Guid[] | null;
  randomSeed: number | null;
}

export interface GroupAssignmentDto {
  groupId: Guid;
  groupName: string;
  teams: TeamRef[];
}

export interface GroupDrawPreviewDto {
  method: GroupDrawMethod;
  randomSeed: number;
  groups: GroupAssignmentDto[];
}

export interface GroupDrawApplyRequest {
  assignments: { groupId: Guid; teamIds: Guid[] }[];
  reason: string;
}

export interface RoundRobinRequest {
  groupId: Guid | null;
  teamIds: Guid[] | null;
  legs: number | null;
  reason: string | null;
}

export interface PairingDto {
  teamA: TeamRef;
  teamB: TeamRef;
}

export interface PairingRoundDto {
  round: number;
  pairings: PairingDto[];
  bye: TeamRef | null;
}

export interface GroupScheduleDto {
  groupId: Guid | null;
  legs: number;
  teams: TeamRef[];
  rounds: PairingRoundDto[];
  matchCount: number;
}

export interface SchedulePreviewDto {
  stageId: Guid;
  schedules: GroupScheduleDto[];
}

export interface ScheduleApplyResult {
  stageId: Guid;
  matchIds: Guid[];
}

export interface SwissPreviewRequest {
  groupId: Guid | null;
  round: number | null;
  /** Only pair these teams (one record pool); omitted = every active team not paired in the round yet. */
  teamIds?: Guid[] | null;
}

export interface SwissPairDto {
  teamA: TeamRef;
  teamB: TeamRef;
  isRematch: boolean;
  isFloat: boolean;
  /** Suggested Best Of (decisive pairing); null = stage/season Best Of. */
  bestOf: number | null;
}

export const SWISS_TEAM_STATUSES = ['Active', 'Advanced', 'Eliminated'] as const;
export type SwissTeamStatus = (typeof SWISS_TEAM_STATUSES)[number];

export interface SwissTeamRecordDto {
  team: TeamRef;
  matchWins: number;
  matchLosses: number;
  gameDifference: number;
  seed: number | null;
  hadBye: boolean;
  /** Advanced / Eliminated teams are no longer paired. */
  status: SwissTeamStatus;
}

export interface SwissPreviewDto {
  stageId: Guid;
  groupId: Guid | null;
  round: number;
  standings: SwissTeamRecordDto[];
  pairs: SwissPairDto[];
  bye: TeamRef | null;
  warnings: string[];
  /** Teams that can be paired in this round (active, not paired yet, in the requested pool). */
  candidates?: Guid[] | null;
}

export interface SwissApplyRequest {
  groupId: Guid | null;
  round: number;
  /** bestOf null = stage/season Best Of. */
  pairings: { teamAId: Guid; teamBId: Guid; bestOf: number | null }[];
  byeTeamId: Guid | null;
  allowRematches: boolean;
  reason: string;
}

// ------------------------------------------------------------------ brackets

export interface BracketRequest {
  format: BracketFormat;
  seedTeamIds: Guid[] | null;
  createMatches: boolean;
  reason: string | null;
}

export interface BracketNodeDto {
  /** Null in a preview. */
  id: Guid | null;
  code: string;
  section: BracketSection;
  round: number;
  position: number;
  seedA: number | null;
  seedB: number | null;
  teamA: TeamRef | null;
  teamB: TeamRef | null;
  winnerToCode: string | null;
  winnerToSlot: 'A' | 'B' | null;
  loserToCode: string | null;
  loserToSlot: 'A' | 'B' | null;
  state: BracketNodeState;
  matchId: Guid | null;
  matchCode: string | null;
  matchStatus: string | null;
  teamAScore: number | null;
  teamBScore: number | null;
  winner: TeamRef | null;
  warning: string | null;
  /** Scheduled start of the node's match (ISO UTC, often without "Z"); null without a match or time. */
  scheduledStartTime?: IsoDateTime | null;
  /** Best Of of the node: the match's effective Best Of, or the planned one (node, then stage bracketBestOf) before a match exists. */
  bestOf?: number | null;
  /** Display name of a hand-drawn match (ADR-058); null = the code. */
  name?: string | null;
  /** Best Of set on the node itself (hand-drawn layout); null = round / stage setting. */
  nodeBestOf?: number | null;
  /** Side-selection privilege planned on the node (copied to its match). */
  sidePriorityTeam?: MatchTeamSlot | null;
  sidePriorityGames?: number | null;
}

export interface BracketWarning {
  nodeCode: string;
  code: string;
}

export interface BracketDto {
  stageId: Guid;
  format: BracketFormat | null;
  isPersisted: boolean;
  autoProgression: boolean;
  nodes: BracketNodeDto[];
  warnings: BracketWarning[];
  /** A saved hand-drawn layout that still waits for its first-round pairs (ADR-058). */
  awaitingEntries?: boolean;
}

export type BracketSlotName = 'A' | 'B';

/** One match of a hand-drawn bracket layout (ADR-058). */
export interface BracketLayoutNode {
  code: string;
  section: BracketSection;
  round: number;
  position: number;
  name: string | null;
  bestOf: number | null;
  seedA: number | null;
  seedB: number | null;
  winnerToCode: string | null;
  winnerToSlot: BracketSlotName | null;
  loserToCode: string | null;
  loserToSlot: BracketSlotName | null;
  /** Planned start (UTC ISO), copied to the match when it is created. */
  scheduledStartTime: string | null;
  /** Side-selection privilege copied to the match (null = normal rules). */
  sidePriorityTeam?: MatchTeamSlot | null;
  sidePriorityGames?: number | null;
}

export interface BracketLayoutRequest {
  format: BracketFormat;
  nodes: BracketLayoutNode[];
  reason: string | null;
}

export interface BracketEntriesRequest {
  entries: { code: string; slot: BracketSlotName; teamId: Guid | null }[];
  createMatches: boolean;
  reason: string | null;
}

/** Where an empty slot gets its team from: the winner (or loser) of another node. */
export interface BracketFeedRef {
  code: string;
  loser: boolean;
}

/** A bracket node without a match yet (one or both teams unknown), listed with the upcoming matches. */
export interface PendingBracketMatchDto {
  nodeId: Guid;
  tournamentId: Guid;
  seasonId: Guid;
  stageId: Guid;
  stageName: string;
  code: string;
  name: string | null;
  teamA: TeamRef | null;
  teamB: TeamRef | null;
  sourceA: BracketFeedRef | null;
  sourceB: BracketFeedRef | null;
  bestOf: number | null;
  scheduledStartTime: string | null;
  sidePriorityTeam?: MatchTeamSlot | null;
  sidePriorityGames?: number | null;
}

/** Side-selection privilege: team (slot) chooses the side of games 1 to games; team null = normal rules. */
export interface BracketSidePriority {
  team: MatchTeamSlot | null;
  games: number | null;
}

export interface BracketNodeScheduleRequest {
  scheduledStartTime: string | null;
  reason: string | null;
  /** Missing / null = unchanged. */
  sidePriority?: BracketSidePriority | null;
}

export interface BracketNodeTeamsRequest {
  teamAId: Guid | null;
  teamBId: Guid | null;
  reason: string;
}
