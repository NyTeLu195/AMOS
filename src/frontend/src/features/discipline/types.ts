/**
 * DTOs of the Discipline module (Amos.Modules.Discipline: DisciplineServices.cs, PenaltyService.cs, DisciplineEntities.cs)
 * and the lookups it needs from Tournaments / Matches. JSON is camelCase, enums are strings.
 */
import type { Guid, IsoDateTime } from '@/lib/api/types';

// ------------------------------------------------------------------ Enums

export const INCIDENT_TYPES = [
  'TechnicalIssue',
  'NetworkIssue',
  'DeviceIssue',
  'GameClientIssue',
  'ServerIssue',
  'PlayerHealthIssue',
  'GamePause',
  'RuleViolation',
  'Other',
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const INCIDENT_STATUSES = ['Open', 'Investigating', 'InProgress', 'Resolved', 'Closed', 'Cancelled'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

/** Mirrors IncidentService.Transitions. */
export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  Open: ['Investigating', 'InProgress', 'Resolved', 'Cancelled'],
  Investigating: ['InProgress', 'Resolved', 'Cancelled'],
  InProgress: ['Resolved', 'Cancelled'],
  Resolved: ['Closed', 'InProgress'],
  Closed: [],
  Cancelled: [],
};

export const VIOLATION_STATUSES = ['Open', 'UnderReview', 'PenaltyIssued', 'Dismissed', 'Closed'] as const;
export type ViolationStatus = (typeof VIOLATION_STATUSES)[number];

export const PENALTY_TYPES = [
  'Warning',
  'FormalWarning',
  'Fine',
  'BanSlotDeduction',
  'SideSelectionLoss',
  'SubstitutionRestriction',
  'GameLoss',
  'MatchLoss',
  'Forfeit',
  'Walkover',
  'PlayerSuspension',
  'TeamSuspension',
  'RankingPointDeduction',
  'PrizeDeduction',
  'Disqualification',
] as const;
export type PenaltyType = (typeof PENALTY_TYPES)[number];

export const PENALTY_TARGET_TYPES = ['Team', 'Player'] as const;
export type PenaltyTargetType = (typeof PENALTY_TARGET_TYPES)[number];

export const PENALTY_STATUSES = ['Requested', 'Active', 'Rejected', 'Revoked', 'Expired'] as const;
export type PenaltyStatus = (typeof PENALTY_STATUSES)[number];

export const PENALTY_SCOPES = ['Game', 'Match', 'Stage', 'Season', 'Tournament'] as const;
export type PenaltyScope = (typeof PENALTY_SCOPES)[number];

export const DISQUALIFICATION_POLICIES = [
  'KeepPlayedForfeitRemaining',
  'VoidPlayedCancelRemaining',
  'ForfeitAll',
  'DecideIndividually',
] as const;
export type DisqualificationPolicy = (typeof DISQUALIFICATION_POLICIES)[number];

// ------------------------------------------------------------------ Incidents

export interface IncidentDto {
  id: Guid;
  tournamentId: Guid;
  seasonId: Guid;
  matchId: Guid | null;
  gameId: Guid | null;
  attemptId: Guid | null;
  relatedTeamId: Guid | null;
  relatedPlayerId: Guid | null;
  incidentType: IncidentType;
  severity: Severity;
  description: string;
  startedAt: IsoDateTime;
  resolvedAt: IsoDateTime | null;
  durationSeconds: number | null;
  evidence: string[];
  reportedBy: Guid;
  resolvedBy: Guid | null;
  resolutionNotes: string | null;
  status: IncidentStatus;
  createdAt: IsoDateTime;
}

export interface IncidentRequest {
  seasonId: Guid;
  matchId: Guid | null;
  gameId: Guid | null;
  attemptId: Guid | null;
  relatedTeamId: Guid | null;
  relatedPlayerId: Guid | null;
  incidentType: IncidentType;
  severity: Severity;
  description: string;
  startedAt: IsoDateTime | null;
  evidence: string[] | null;
}

export interface IncidentUpdateRequest {
  severity: Severity;
  description: string;
  evidence: string[] | null;
}

export interface IncidentStatusRequest {
  status: IncidentStatus;
  resolutionNotes: string | null;
}

// ------------------------------------------------------------------ Violations

export interface ViolationDto {
  id: Guid;
  tournamentId: Guid;
  seasonId: Guid;
  stageId: Guid | null;
  matchId: Guid | null;
  gameId: Guid | null;
  teamId: Guid | null;
  playerId: Guid | null;
  violationType: string;
  ruleReference: string | null;
  description: string;
  severity: Severity;
  evidence: string[];
  reportedBy: Guid;
  reportedAt: IsoDateTime;
  status: ViolationStatus;
}

export interface ViolationRequest {
  seasonId: Guid;
  stageId: Guid | null;
  matchId: Guid | null;
  gameId: Guid | null;
  teamId: Guid | null;
  playerId: Guid | null;
  violationType: string;
  ruleReference: string | null;
  description: string;
  severity: Severity;
  evidence: string[] | null;
}

// ------------------------------------------------------------------ Penalties

/** PenaltyParameters: unused fields stay null. */
export interface PenaltyParameters {
  matchId?: Guid | null;
  gameId?: Guid | null;
  gameNumber?: number | null;
  banSlots?: number | null;
  maxSubstitutions?: number | null;
  points?: number | null;
  stageId?: Guid | null;
  amount?: number | null;
  currency?: string | null;
  countGlobalBanPick?: boolean | null;
  countStatistics?: boolean | null;
  disqualificationPolicy?: DisqualificationPolicy | null;
}

export interface PenaltyDto {
  id: Guid;
  tournamentId: Guid;
  seasonId: Guid;
  violationId: Guid | null;
  penaltyType: PenaltyType;
  targetType: PenaltyTargetType;
  targetId: Guid;
  scope: string;
  parameters: PenaltyParameters;
  reason: string;
  effectiveAt: IsoDateTime;
  expiredAt: IsoDateTime | null;
  requestedBy: Guid;
  requestedAt: IsoDateTime;
  issuedBy: Guid | null;
  approvedBy: Guid | null;
  decidedAt: IsoDateTime | null;
  reviewNotes: string | null;
  status: PenaltyStatus;
  revokedBy: Guid | null;
  revokedAt: IsoDateTime | null;
  revokedReason: string | null;
  resultEffectApplied: boolean;
  inForce: boolean;
}

export interface PenaltyRequest {
  seasonId: Guid;
  violationId: Guid | null;
  penaltyType: PenaltyType;
  targetType: PenaltyTargetType;
  targetId: Guid;
  scope: string;
  parameters: PenaltyParameters | null;
  reason: string;
  effectiveAt: IsoDateTime | null;
  expiredAt: IsoDateTime | null;
}

export interface PenaltyDecisionRequest {
  notes: string | null;
  parameters: PenaltyParameters | null;
}

export interface PenaltyEditRequest {
  parameters: PenaltyParameters;
  expiredAt: IsoDateTime | null;
  reason: string;
}

export interface DisqualificationImpactMatch {
  matchId: Guid;
  status: string;
  stageId: Guid | null;
  /** None | Keep | Forfeit | Void | Cancel */
  effect: string;
}

export interface DisqualificationImpactDto {
  teamId: Guid;
  matches: DisqualificationImpactMatch[];
  policy: DisqualificationPolicy;
}

export interface CatalogEntryDto {
  penaltyType: PenaltyType;
  isEnabled: boolean;
  defaultParameters: PenaltyParameters | null;
  defaultDurationDays: number | null;
}

export interface CatalogEntryRequest {
  penaltyType: PenaltyType;
  isEnabled: boolean;
  defaultParameters: PenaltyParameters | null;
  defaultDurationDays: number | null;
  reason: string;
}

export interface EvidenceUploadResult {
  path: string;
  contentType: string;
  size: number;
}

// ------------------------------------------------------------------ Lookups (Tournaments / Matches)

export interface TournamentLite {
  id: Guid;
  code: string;
  name: string;
  shortName: string | null;
  status: string;
}

export interface SeasonLite {
  id: Guid;
  tournamentId: Guid;
  code: string;
  name: string;
  status: string;
}

export interface StageLite {
  id: Guid;
  seasonId: Guid;
  name: string;
  type: string;
  order: number;
}

export interface SeasonTeamLite {
  teamId: Guid;
  code: string;
  fullName: string;
  shortName: string;
  logoPath: string | null;
  seed: number | null;
}

export interface RosterEntryLite {
  id: Guid;
  seasonId: Guid;
  teamId: Guid;
  playerId: Guid;
  inGameName: string;
  fullName: string;
  memberType: string | null;
  isEligible: boolean;
  primaryPosition: string | null;
  removedAt: IsoDateTime | null;
  isSuspended: boolean;
}

export interface MatchLite {
  id: Guid;
  code: string;
  tournamentId: Guid;
  seasonId: Guid;
  stageId: Guid | null;
  teamAId: Guid;
  teamAName: string;
  teamBId: Guid;
  teamBName: string;
  bestOf: number;
  scheduledStartTime: IsoDateTime | null;
  teamAScore: number;
  teamBScore: number;
  actualTeamAScore: number;
  actualTeamBScore: number;
  winnerTeamId: Guid | null;
  status: string;
  resultType: string;
}

export interface LineupSlotLite {
  position: string;
  playerId: Guid;
  playerName: string;
}

export interface DraftSlotLite {
  actionOrder: number;
  phase: number;
  side: 'Blue' | 'Red';
  teamId: Guid;
  actionType: 'Ban' | 'Pick';
  heroId: Guid | null;
  playerId: Guid | null;
  status: string;
}

export interface AttemptLite {
  id: Guid;
  attemptNumber: number;
  status: string;
  blueTeamId: Guid;
  redTeamId: Guid;
  startedAt: IsoDateTime | null;
  endedAt: IsoDateTime | null;
  actualWinnerTeamId: Guid | null;
  draftStatus: string;
  remake: string | null;
  lineups: Record<Guid, LineupSlotLite[]>;
  draft: DraftSlotLite[] | null;
}

export interface GameLite {
  id: Guid;
  gameNumber: number;
  status: string;
  blueTeamId: Guid;
  redTeamId: Guid;
  officialWinnerTeamId: Guid | null;
  officialResultSource: string | null;
  officialAttemptId: Guid | null;
  attempts: AttemptLite[];
}

/** Subset of GET /api/matches/{id}/live used for game / attempt selection. */
export interface MatchLiveLite {
  match: MatchLite;
  games: GameLite[];
  currentGameId: Guid | null;
  currentAttemptId: Guid | null;
}

export interface StaffLite {
  id: Guid;
  userName: string;
  displayName: string;
  roles: string[];
}

/** Prefilled context passed by other workspaces (e.g. the Referee workspace for the current match). */
export interface DisciplineContext {
  tournamentId?: Guid;
  seasonId?: Guid;
  matchId?: Guid;
  gameId?: Guid;
  teamId?: Guid;
  playerId?: Guid;
}
