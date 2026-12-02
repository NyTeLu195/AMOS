/**
 * Cloud Synchronization DTOs (src/backend/Amos.Modules.Sync/Application/SyncContracts.cs). JSON camelCase, enums as
 * strings, timestamps UTC (often without a zone designator: always parse with parseServerDate / useFormat).
 */

export type Guid = string;
export type IsoDateTime = string;

export const SYNC_ROLES = ['Standalone', 'Cloud', 'Local'] as const;
export type SyncRole = (typeof SYNC_ROLES)[number];

export interface LocalSyncStatusDto {
  cloudUrl: string | null;
  online: boolean;
  /** Local changes not yet accepted by Cloud. */
  pendingCount: number;
  lastPushedSequence: number;
  cloudCursor: number;
  snapshotCompletedAt: IsoDateTime | null;
  lastPushAt: IsoDateTime | null;
  lastPullAt: IsoDateTime | null;
  lastContactAt: IsoDateTime | null;
  lastErrorAt: IsoDateTime | null;
  /** Error code (e.g. SYNC_CLOUD_UNREACHABLE) of the last failed cycle. */
  lastError: string | null;
  consecutiveFailures: number;
  nextAttemptAt: IsoDateTime | null;
  cloudReportedConflicts: number;
}

export interface SyncNodeDto {
  id: Guid;
  name: string;
  isActive: boolean;
  createdAt: IsoDateTime;
  lastSeenAt: IsoDateTime | null;
  lastPushAt: IsoDateTime | null;
  lastAppliedSequence: number;
  reportedPendingCount: number | null;
  reportedVersion: string | null;
  /** No push within Sync:StaleAfterSeconds. */
  stale: boolean;
  pendingConflicts: number;
  leaseCount: number;
}

/** Write lease of a tournament: the owner node is the only server allowed to change the tournament's data. */
export interface LeaseDto {
  tournamentId: Guid;
  tournamentName: string | null;
  ownerNodeId: Guid;
  ownerName: string | null;
  acquiredAt: IsoDateTime;
}

export interface SyncStatusDto {
  role: SyncRole;
  nodeId: Guid;
  serverTime: IsoDateTime;
  staleAfterSeconds: number;
  /** Local role only. */
  local: LocalSyncStatusDto | null;
  /** Cloud role only. */
  nodes: SyncNodeDto[];
  leases: LeaseDto[];
  pendingConflicts: number;
  sequence: number;
}

/** POST /api/sync/nodes and /rotate-key: the key is returned exactly once (Cloud stores only its hash). */
export interface NodeCredentialsDto {
  nodeId: Guid;
  name: string;
  key: string;
}

export const CONFLICT_STATUSES = ['Pending', 'AcceptedIncoming', 'KeptCurrent', 'Superseded'] as const;
export type ConflictStatus = (typeof CONFLICT_STATUSES)[number];

export const CONFLICT_REASONS = ['ConcurrentChange', 'LeaseNotHeld', 'ApplyFailed'] as const;
export type ConflictReason = (typeof CONFLICT_REASONS)[number];

export type ConflictResolution = 'AcceptIncoming' | 'KeepCurrent';

export interface SyncConflictDto {
  id: Guid;
  detectedAt: IsoDateTime;
  reason: ConflictReason | string;
  status: ConflictStatus | string;
  sourceNodeId: Guid;
  sourceNodeName: string | null;
  /** CLR type name, e.g. "Amos.Modules.Matches.Domain.Match". */
  entityType: string;
  entityKey: string;
  tournamentId: Guid | null;
  matchId: Guid | null;
  incomingOperation: string;
  /** JSON string. */
  incomingPayload: string | null;
  incomingOccurredAt: IsoDateTime;
  /** JSON string. */
  currentPayload: string | null;
  error: string | null;
  resolvedAt: IsoDateTime | null;
  resolvedByUserId: Guid | null;
  resolutionReason: string | null;
}

export const SyncRealtimeEvents = {
  /** Cloud: replicated changes of a match arrived from a Local Server. Payload { matchId }. */
  applied: 'sync.applied',
} as const;
