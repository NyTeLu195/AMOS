/**
 * Approval workflow DTOs (§28): ChangeRequestsController in Amos.Modules.Matches/Api/MatchControllers.cs and the payload
 * records in Amos.Modules.Matches/Application/ChangeRequestService.cs (+ PenaltyEdit handler in the Discipline module).
 */
import type { Guid, IsoDateTime } from '@/lib/api/types';
import type { PenaltyParameters } from '@/features/discipline/types';

export const CHANGE_REQUEST_TYPES = [
  'DraftEdit',
  'SideEdit',
  'LineupEdit',
  'GameResultEdit',
  'MatchResultEdit',
  'ResultCancellation',
  'RemakeCompletedGame',
  'PenaltyEdit',
] as const;
export type ChangeRequestType = (typeof CHANGE_REQUEST_TYPES)[number];

export const CHANGE_REQUEST_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Applied', 'ApplyFailed'] as const;
export type ChangeRequestStatus = (typeof CHANGE_REQUEST_STATUSES)[number];

export const PLAYER_POSITIONS = ['DarkSlayerLane', 'Jungle', 'MidLane', 'DragonLane', 'Support'] as const;
export type PlayerPosition = (typeof PLAYER_POSITIONS)[number];

export const REMAKE_TYPES = ['SameDraft', 'NewDraft', 'Full'] as const;
export type RemakeType = (typeof REMAKE_TYPES)[number];

export type DraftSide = 'Blue' | 'Red';

/** Impact summary attached by the server for match-related requests (ChangePayload.Impact). */
export interface ChangeImpact {
  affectsScore: boolean;
  affectsStandings: boolean;
  affectsBracket: boolean;
  matchStatus: string;
  /** Translation key suffix, e.g. "changeRequest.impact.completedMatch". */
  warning?: string | null;
}

export interface ChangeRequestDto {
  id: Guid;
  requestType: ChangeRequestType;
  relatedEntityType: string;
  relatedEntityId: Guid;
  tournamentId: Guid | null;
  matchId: Guid | null;
  gameId: Guid | null;
  originalData: unknown;
  proposedData: unknown;
  reason: string;
  evidencePath: string | null;
  requestedBy: Guid;
  requestedAt: IsoDateTime;
  reviewedBy: Guid | null;
  reviewedAt: IsoDateTime | null;
  reviewNotes: string | null;
  status: ChangeRequestStatus;
  applyError: string | null;
  impact: ChangeImpact | null;
  isDirectEdit: boolean;
}

export interface CreateChangeRequest {
  requestType: ChangeRequestType;
  relatedEntityId: Guid;
  proposedData: ProposedData;
  reason: string;
  evidencePath: string | null;
}

// ------------------------------------------------------------------ Payload records (one per type)

export interface DraftEditSlot {
  actionOrder: number;
  heroId: Guid | null;
  playerId: Guid | null;
}
export interface DraftEditPayload {
  slots: DraftEditSlot[];
}
export interface SideEditPayload {
  blueTeamId: Guid;
  redTeamId: Guid;
}
export interface LineupEntry {
  position: PlayerPosition;
  playerId: Guid;
}
export interface LineupEditPayload {
  teamId: Guid;
  lineup: LineupEntry[];
}
export interface GameResultEditPayload {
  winnerTeamId: Guid;
}
export interface MatchResultEditPayload {
  teamAScore: number;
  teamBScore: number;
}
export interface ResultCancellationPayload {
  scope: 'Match' | 'Game';
}
export interface RemakeCompletedPayload {
  type: RemakeType;
  teamASide: DraftSide | null;
  teamALineup: LineupEntry[] | null;
  teamBLineup: LineupEntry[] | null;
}
/** PenaltyEditRequest; its reason is replaced by the change request reason when applied. */
export interface PenaltyEditPayload {
  parameters: PenaltyParameters;
  expiredAt: IsoDateTime | null;
  reason: string;
}

export type ProposedData =
  | DraftEditPayload
  | SideEditPayload
  | LineupEditPayload
  | GameResultEditPayload
  | MatchResultEditPayload
  | ResultCancellationPayload
  | RemakeCompletedPayload
  | PenaltyEditPayload;

// ------------------------------------------------------------------ Heroes lookup

export interface HeroLite {
  id: Guid;
  code: string;
  defaultName: string;
  localizedNames: { languageCode: string; name: string }[];
  status: string;
}
