/**
 * Realtime event catalog. The server pushes hub method "event" with a {@link RealtimeEnvelope}
 * (Amos.BuildingBlocks/Realtime/Outbox.cs). Add new events to {@link RealtimeEventMap} as modules land;
 * unknown events are still delivered to wildcard subscribers.
 */

export interface RealtimeEnvelope<TData = unknown> {
  event: string;
  /** Outbox id: monotonically increasing across the whole server (gaps are normal per client). */
  sequence: number;
  occurredAt: string;
  data: TData;
}

export const RealtimeEvents = {
  sessionForceLogout: 'session.forceLogout',
  sessionRevoked: 'session.revoked',
  syncApplied: 'sync.applied',
  desktopCommand: 'desktop.command',
} as const;

export interface ForceLogoutPayload {
  sessionId: string;
  /** session.revoked | session.matchCompleted | session.loggedOut | session.passwordChanged | session.deviceRevoked */
  reasonKey: string;
}

export interface RealtimeEventMap {
  'session.forceLogout': ForceLogoutPayload;
  'session.revoked': { sessionId: string; reasonKey?: string };
  'realtime.matchAccessRevoked': { userId: string };
  /** Cloud: replicated changes of a match arrived from a venue Local Server (match OBS/referee groups + operations). */
  'sync.applied': { matchId: string };
  /** Referee desk command to the strategy-room app (session group of the team signed in on the machine). */
  'desktop.command': { commandId: string; action: 'release' | 'hide' };
}

export type KnownRealtimeEvent = keyof RealtimeEventMap;

export type RealtimeConnectionState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

/** Why consumers should refetch their snapshots (§40: never rely on receiving every event). */
export type ResyncReason = 'connected' | 'reconnected' | 'outOfOrder' | 'manual';
