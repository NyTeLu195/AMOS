/**
 * DTOs of the tournament structure endpoints (Amos.Modules.Tournaments/Application/StructureService.cs,
 * ParticipantService.cs rosters, TournamentDirectory.cs hero availability, Api/TournamentControllers.cs).
 */
import type { IsoDate, RosterMemberType } from '@/features/teams/types';
import type { Guid, IsoDateTime } from '@/lib/api/types';
import type { SettingsOverride } from './settings/types';

export const TOURNAMENT_STATUSES = ['Draft', 'Active', 'Completed', 'Archived'] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export const SEASON_STATUSES = ['Planned', 'Active', 'Completed', 'Cancelled'] as const;
export type SeasonStatus = (typeof SEASON_STATUSES)[number];

export const MANAGEMENT_MODES = ['Manual', 'Hybrid', 'Automatic'] as const;
export type ManagementMode = (typeof MANAGEMENT_MODES)[number];

export const STAGE_TYPES = [
  'Default',
  'RoundRobin',
  'DoubleRoundRobin',
  'GroupStage',
  'Swiss',
  'SingleElimination',
  'DoubleElimination',
  'Playoffs',
  'UpperBracket',
  'LowerBracket',
  'GrandFinal',
] as const;
export type StageType = (typeof STAGE_TYPES)[number];

export interface TournamentDto {
  id: Guid;
  code: string;
  name: string;
  shortName: string | null;
  logoPath: string | null;
  description: string | null;
  status: TournamentStatus;
  createdAt: IsoDateTime;
  /** Header image of the printed match reports (ADR-048); null = tournament logo. */
  reportLogoPath: string | null;
  /** Event title on the reports; null = name. */
  reportTitle: string | null;
  /** Notice under the Replacement Report; null = default text. */
  replacementNote: string | null;
}

/** PUT /api/tournaments/{id}/report-settings (blank = default). */
export interface ReportSettingsRequest {
  reportTitle: string | null;
  replacementNote: string | null;
}

export interface TournamentRequest {
  code: string;
  name: string;
  shortName: string | null;
  description: string | null;
  status: TournamentStatus;
}

export interface SeasonDto {
  id: Guid;
  tournamentId: Guid;
  code: string;
  name: string;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  status: SeasonStatus;
  managementMode: ManagementMode;
  settings: SettingsOverride | null;
}

export interface SeasonRequest {
  code: string;
  name: string;
  startDate: IsoDate | null;
  endDate: IsoDate | null;
  status: SeasonStatus;
  managementMode: ManagementMode;
}

export interface SeasonTeamDto {
  teamId: Guid;
  code: string;
  fullName: string;
  shortName: string;
  logoPath: string | null;
  seed: number | null;
}

export interface StageDto {
  id: Guid;
  seasonId: Guid;
  name: string;
  type: StageType;
  order: number;
  isDefault: boolean;
  settings: SettingsOverride | null;
}

export interface StageRequest {
  name: string;
  type: StageType;
  order: number;
}

export interface GroupDto {
  id: Guid;
  stageId: Guid;
  name: string;
  order: number;
  /** Ordered by group seed. */
  teamIds: Guid[];
}

export interface GroupRequest {
  name: string;
  order: number;
}

export interface RefereeDto {
  userId: Guid;
  userName: string;
  displayName: string;
  assignedAt: IsoDateTime;
}

export interface TournamentHeroDto {
  heroId: Guid;
  code: string;
  defaultName: string;
  /** Global hero status (Heroes module). */
  isActive: boolean;
  /** Enabled for this tournament. */
  isEnabled: boolean;
  disabledReason: string | null;
  disabledAt: IsoDateTime | null;
}

export interface RosterEntryDto {
  id: Guid;
  seasonId: Guid;
  teamId: Guid;
  playerId: Guid;
  inGameName: string;
  fullName: string;
  memberType: RosterMemberType | null;
  isEligible: boolean;
  eligibilityNote: string | null;
  primaryPosition: string | null;
  addedAt: IsoDateTime;
  removedAt: IsoDateTime | null;
  removedReason: string | null;
  /** Active Player Suspension penalty (Discipline). */
  isSuspended: boolean;
}

export interface RosterAddRequest {
  teamId: Guid;
  playerId: Guid;
  memberType: RosterMemberType | null;
}

export interface RosterUpdateRequest {
  memberType: RosterMemberType | null;
  isEligible: boolean;
  eligibilityNote: string | null;
  reason: string;
}

/** Subset of the Heroes module HeroDto (GET /api/heroes) used for pickers and avatars. */
export interface HeroCatalogItem {
  id: Guid;
  code: string;
  defaultName: string;
  localizedNames: { languageCode: string; name: string }[];
  status: string;
  avatarUrl: string | null;
}

/** A season with its tournament, for cross-tournament views (player rosters). */
export interface PlayerRosterRow extends RosterEntryDto {
  seasonName: string;
  tournamentId: Guid;
  tournamentName: string;
  teamShortName: string | null;
}
