/**
 * Pre-match team submissions (ADR-055): Game 1 lineup, item requests and venues.
 * Mirrors PreMatchSupport.cs / TeamPortalService.cs / ItemReviewService.cs (Matches) and VenueService.cs (Tournaments).
 */
import type { Guid, IsoDateTime } from '@/lib/api/types';
import type { LineupEntry, MatchStatus } from '@/features/matches/types';

export type DeadlineMode = 'Disabled' | 'Unlimited' | 'FixedTime' | 'BeforeStart';
export const DEADLINE_MODES: DeadlineMode[] = ['Disabled', 'Unlimited', 'FixedTime', 'BeforeStart'];

/** SubmissionDeadline (Tournaments/Settings): Time "HH:mm" of the match day (or DaysBefore days earlier), or MinutesBefore the start. */
export interface SubmissionDeadline {
  mode: DeadlineMode;
  time?: string | null;
  daysBefore?: number;
  minutesBefore?: number;
}

/** Whether a submission is open now; `closed` says why it is not. */
export interface SubmissionWindow {
  mode: DeadlineMode;
  enabled: boolean;
  deadline: IsoDateTime | null;
  open: boolean;
  closed: 'disabled' | 'deadline' | 'match' | null;
}

export interface AreaRef {
  id: Guid;
  name: string;
  /** English name for international teams; show through useLocalName(). */
  nameEn: string | null;
  note: string | null;
  isActive: boolean;
}

export interface VenueRef {
  id: Guid;
  code: string;
  name: string;
  nameEn: string | null;
  address: string | null;
  note: string | null;
  areas: AreaRef[];
}

export interface LineupStatus {
  submitted: boolean;
  submittedAt: IsoDateTime | null;
  submittedBy: string | null;
}

export interface ItemCounts {
  draft: number;
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
}

export interface PreMatchCard {
  id: Guid;
  code: string;
  status: MatchStatus;
  scheduledStartTime: IsoDateTime | null;
  bestOf: number;
  stageName: string | null;
  groupName: string | null;
  round: number | null;
  teamAId: Guid;
  teamAName: string;
  teamALogo: string | null;
  teamBId: Guid;
  teamBName: string;
  teamBLogo: string | null;
  teamAScore: number;
  teamBScore: number;
  winnerTeamId: Guid | null;
  venue: VenueRef | null;
  lineupWindow: SubmissionWindow;
  itemWindow: SubmissionWindow;
  /** Team view: the team's own lineup status; staff view: null. */
  lineup: LineupStatus | null;
  /** Team view: the team's own items (drafts included); staff view: every team's submitted items. */
  items: ItemCounts | null;
}

export interface FieldChange {
  field: string;
  old: string | null;
  new: string | null;
}

export type PreMatchAction =
  | 'Created'
  | 'Copied'
  | 'Updated'
  | 'Submitted'
  | 'Resubmitted'
  | 'Approved'
  | 'PartiallyApproved'
  | 'Rejected'
  | 'Unapproved'
  | 'Cancelled'
  | 'LineupSubmitted'
  | 'LineupUpdated'
  | 'LineupAdjusted';

export interface HistoryEntry {
  action: PreMatchAction;
  at: IsoDateTime;
  actorName: string;
  actorRole: string | null;
  changes: FieldChange[] | null;
  reason: string | null;
}

export type ItemStatus = 'Draft' | 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';
export const ITEM_STATUSES: ItemStatus[] = ['Draft', 'Pending', 'Approved', 'Rejected', 'Cancelled'];

export interface ItemDto {
  id: Guid;
  matchId: Guid;
  teamId: Guid;
  name: string;
  quantity: number;
  note: string | null;
  status: ItemStatus;
  /** File paths ("items/ab/<sha>.jpg"), shown through GET /api/item-images?path=. */
  images: string[];
  /** Requested areas. */
  areas: AreaRef[];
  /** Approved areas (subset of `areas`); null unless approved. */
  approvedAreaIds: Guid[] | null;
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: IsoDateTime | null;
  submittedAt: IsoDateTime | null;
  createdByName: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  copiedFromItemId: Guid | null;
  history: HistoryEntry[];
}

export interface RosterPlayer {
  playerId: Guid;
  inGameName: string;
  fullName: string;
  isEligible: boolean;
  isSuspended: boolean;
  memberType: string | null;
  primaryPosition: string | null;
}

export interface TeamPortalOverview {
  teamId: Guid;
  teamName: string;
  teamLogo: string | null;
  /** The match the team is in now (prepared / played), if any. */
  currentMatchId: Guid | null;
  /** Whether this client may open the match room (false on the web when only Team Desktop is allowed). */
  roomAllowed: boolean;
  upcoming: PreMatchCard[];
  past: PreMatchCard[];
}

export interface TeamPortalMatch {
  match: PreMatchCard;
  teamId: Guid;
  roster: RosterPlayer[];
  submittedLineup: LineupEntry[] | null;
  /** Lineup the referee set at Prepare (Game 1), once prepared. */
  preparedLineup: LineupEntry[] | null;
  lineupHistory: HistoryEntry[];
  items: ItemDto[];
}

export interface ItemRequestBody {
  name: string;
  quantity: number;
  note: string | null;
  images: string[];
  areaIds: Guid[];
  /** true = save and send for review (Draft / Rejected → Pending). */
  submit: boolean;
}

export interface CopySource {
  matchId: Guid;
  code: string;
  scheduledStartTime: IsoDateTime | null;
  opponentName: string;
  venueName: string | null;
  venueNameEn: string | null;
  items: ItemDto[];
}

export interface CopyItemsResult {
  copied: number;
  /** Names skipped because the match already has an item of that name. */
  skipped: string[];
  /** Areas that do not exist at this match's venue (matched by name) and were left out. */
  droppedAreas: { item: string; areas: string[] }[];
}

export interface ReviewMatch {
  match: PreMatchCard;
  pending: number;
}

export interface MatchItems {
  match: PreMatchCard;
  items: ItemDto[];
  canReview: boolean;
}

export interface SubmittedLineup {
  teamId: Guid;
  lineup: LineupEntry[];
  submittedAt: IsoDateTime;
  submittedBy: string;
}

export interface SubmittedLineups {
  /** Whether the teams submit a Game 1 lineup for this match (setting "Game 1 lineup submission"). */
  enabled: boolean;
  lineups: SubmittedLineup[];
}

// ------------------------------------------------------------------ Venues (Tournaments)

export interface VenueArea {
  id: Guid;
  venueId: Guid;
  name: string;
  /** English name shown to teams using another UI language than Vietnamese; null = name. */
  nameEn: string | null;
  note: string | null;
  order: number;
  isActive: boolean;
}

export interface Venue {
  id: Guid;
  code: string;
  name: string;
  /** English name shown to teams using another UI language than Vietnamese; null = name. */
  nameEn: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
  areas: VenueArea[];
}

export interface VenueAreaRequest {
  name: string;
  nameEn?: string | null;
  note: string | null;
  order: number | null;
  isActive: boolean;
}

export interface VenueRequest {
  code: string;
  name: string;
  nameEn?: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
  /** Only on create: initial areas. */
  areas?: VenueAreaRequest[] | null;
}

export interface RoundVenue {
  round: number;
  venueId: Guid;
}

export interface StageVenues {
  stageId: Guid;
  stageName: string;
  venueId: Guid | null;
  rounds: RoundVenue[];
}

export interface SeasonVenues {
  seasonId: Guid;
  venueId: Guid | null;
  stages: StageVenues[];
}

export interface SeasonVenuesRequest {
  venueId: Guid | null;
  stages: { stageId: Guid; venueId: Guid | null; rounds: RoundVenue[] | null }[];
}

/** Realtime event pushed to the team account, the operations group and the match referees. */
export const PREMATCH_CHANGED = 'prematch.changed';
export interface PreMatchChangedPayload {
  matchId: Guid;
  teamId: Guid;
  kind: 'lineup' | 'items';
}
