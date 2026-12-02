/**
 * DTOs of the participant endpoints (Amos.Modules.Tournaments/Application/ParticipantService.cs,
 * Api/TournamentControllers.cs: TeamsController, PlayersController). DateOnly = "YYYY-MM-DD".
 */
import type { Guid, IsoDateTime } from '@/lib/api/types';

/** "YYYY-MM-DD" (C# DateOnly). */
export type IsoDate = string;

export const TEAM_STATUSES = ['Active', 'Inactive'] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const PLAYER_POSITIONS = ['DarkSlayerLane', 'Jungle', 'MidLane', 'DragonLane', 'Support'] as const;
export type PlayerPosition = (typeof PLAYER_POSITIONS)[number];

export const PLAYER_STATUSES = ['Active', 'Inactive', 'Retired'] as const;
export type PlayerStatus = (typeof PLAYER_STATUSES)[number];

export const TRANSFER_TYPES = ['Join', 'Leave', 'Transfer', 'Loan', 'LoanEnd', 'FreeAgent'] as const;
export type TransferType = (typeof TRANSFER_TYPES)[number];

/** Types that require a new team (backend: Join/Transfer/Loan) and types that must not have one (Leave/FreeAgent). */
export const TRANSFER_NEEDS_TEAM: readonly TransferType[] = ['Join', 'Transfer', 'Loan'];
export const TRANSFER_CLEARS_TEAM: readonly TransferType[] = ['Leave', 'FreeAgent'];

export const ROSTER_MEMBER_TYPES = ['Player', 'Substitute', 'Coach', 'AssistantCoach', 'TeamManager'] as const;
export type RosterMemberType = (typeof ROSTER_MEMBER_TYPES)[number];

export interface TeamDto {
  id: Guid;
  code: string;
  fullName: string;
  shortName: string;
  logoPath: string | null;
  countryRegion: string | null;
  description: string | null;
  status: TeamStatus;
  accountUserId: Guid | null;
  accountUserName: string | null;
}

export interface TeamRequest {
  code: string;
  fullName: string;
  shortName: string;
  countryRegion: string | null;
  description: string | null;
  status: TeamStatus;
  accountUserId: Guid | null;
}

export interface TeamHistoryDto {
  seasonId: Guid;
  seasonName: string;
  tournamentId: Guid;
  tournamentName: string;
}

export interface PlayerDto {
  id: Guid;
  fullName: string;
  inGameName: string;
  avatarPath: string | null;
  dateOfBirth: IsoDate | null;
  nationality: string | null;
  primaryPosition: PlayerPosition | null;
  secondaryPosition: PlayerPosition | null;
  currentTeamId: Guid | null;
  currentTeamName: string | null;
  status: PlayerStatus;
}

export interface PlayerRequest {
  fullName: string;
  inGameName: string;
  dateOfBirth: IsoDate | null;
  nationality: string | null;
  primaryPosition: PlayerPosition | null;
  secondaryPosition: PlayerPosition | null;
  status: PlayerStatus;
}

export interface TransferDto {
  id: Guid;
  playerId: Guid;
  playerName: string;
  previousTeamId: Guid | null;
  previousTeamName: string | null;
  newTeamId: Guid | null;
  newTeamName: string | null;
  transferType: TransferType;
  joinedDate: IsoDate | null;
  leftDate: IsoDate | null;
  contractStartDate: IsoDate | null;
  contractEndDate: IsoDate | null;
  loanStartDate: IsoDate | null;
  loanEndDate: IsoDate | null;
  notes: string | null;
  createdBy: Guid | null;
  createdAt: IsoDateTime;
}

export interface TransferRequest {
  playerId: Guid;
  newTeamId: Guid | null;
  transferType: TransferType;
  joinedDate: IsoDate | null;
  leftDate: IsoDate | null;
  contractStartDate: IsoDate | null;
  contractEndDate: IsoDate | null;
  loanStartDate: IsoDate | null;
  loanEndDate: IsoDate | null;
  notes: string | null;
}

export interface UploadedLogo {
  logoPath: string;
}

export interface UploadedAvatar {
  avatarPath: string;
}
