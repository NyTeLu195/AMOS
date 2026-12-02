import {
  HttpError,
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
  type RetryContext,
} from '@microsoft/signalr';
import { apiBase, hubPath } from '@/lib/api/config';
import { tokenManager } from '@/lib/auth/tokenManager';
import type {
  KnownRealtimeEvent,
  RealtimeConnectionState,
  RealtimeEnvelope,
  RealtimeEventMap,
  ResyncReason,
} from './events';

type Handler = (data: unknown, envelope: RealtimeEnvelope) => void;
type EnvelopeHandler = (envelope: RealtimeEnvelope) => void;

const RETRY_DELAYS_MS = [0, 1_000, 2_000, 5_000, 10_000];
const MAX_RETRY_DELAY_MS = 15_000;
const PING_INTERVAL_MS = 30_000;
const RECENT_SEQUENCE_WINDOW = 500;

function backoff(attempt: number): number {
  const base = RETRY_DELAYS_MS[attempt] ?? MAX_RETRY_DELAY_MS;
  // Jitter avoids every station of a venue reconnecting in the same instant after a server restart.
  return base === 0 ? 0 : Math.round(base * (0.8 + Math.random() * 0.4));
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpError && error.statusCode === 401;
}

/**
 * One SignalR connection per signed-in session (hub /hubs/amos). Responsibilities:
 * - automatic reconnect forever (with backoff) while the session exists, exposing UI state;
 * - typed event bus over the server's single "event" method;
 * - sequence tracking (drops duplicates, flags out-of-order delivery);
 * - re-joining match groups after reconnect (a new connection id loses group membership);
 * - emitting a resync signal on every (re)connect so pages refetch their snapshot from the API.
 */
export class RealtimeClient {
  private connection: HubConnection | null = null;
  private state: RealtimeConnectionState = 'idle';
  private stopping = false;
  private everConnected = false;
  private attempt = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastSequence = 0;
  private readonly recentSequences: number[] = [];
  private readonly joinedMatches = new Set<string>();
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly envelopeHandlers = new Set<EnvelopeHandler>();
  private readonly resyncListeners = new Set<(reason: ResyncReason) => void>();
  private readonly stateListeners = new Set<() => void>();
  private lastEventAt: number | null = null;
  private readonly accessLostListeners = new Set<(matchId: string) => void>();

  constructor() {
    // The server removed this user's connections from match groups (e.g. roles/assignment changed):
    // re-join; a forbidden result means the room is no longer accessible.
    this.subscribe('realtime.matchAccessRevoked', () => void this.rejoinMatches());
    window.addEventListener('online', () => {
      if (this.state === 'disconnected' && !this.stopping) this.restartNow();
    });
  }

  getState(): RealtimeConnectionState {
    return this.state;
  }

  getLastSequence(): number {
    return this.lastSequence;
  }

  getLastEventAt(): number | null {
    return this.lastEventAt;
  }

  onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onResync(listener: (reason: ResyncReason) => void): () => void {
    this.resyncListeners.add(listener);
    return () => this.resyncListeners.delete(listener);
  }

  /** Subscribe to one event. Returns an unsubscribe function. */
  subscribe<E extends KnownRealtimeEvent>(
    event: E,
    handler: (data: RealtimeEventMap[E], envelope: RealtimeEnvelope<RealtimeEventMap[E]>) => void,
  ): () => void;
  subscribe(event: string, handler: (data: unknown, envelope: RealtimeEnvelope) => void): () => void;
  subscribe(event: string, handler: Handler): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => {
      set!.delete(handler);
      if (set!.size === 0) this.handlers.delete(event);
    };
  }

  /** Receives every envelope (diagnostics, notification center). */
  subscribeAll(handler: EnvelopeHandler): () => void {
    this.envelopeHandlers.add(handler);
    return () => this.envelopeHandlers.delete(handler);
  }

  /** Called when a joined match room can no longer be joined (access revoked). */
  onMatchAccessLost(listener: (matchId: string) => void): () => void {
    this.accessLostListeners.add(listener);
    return () => this.accessLostListeners.delete(listener);
  }

  /** Ask every consumer to refetch its snapshot. */
  requestResync(reason: ResyncReason = 'manual'): void {
    this.emitResync(reason);
  }

  async start(): Promise<void> {
    this.stopping = false;
    if (!this.connection) this.connection = this.build();
    if (this.connection.state !== HubConnectionState.Disconnected) return;
    await this.tryStart();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.clearRestart();
    this.stopPing();
    this.joinedMatches.clear();
    this.everConnected = false;
    this.lastSequence = 0;
    this.recentSequences.length = 0;
    const connection = this.connection;
    this.connection = null;
    this.setState('idle');
    if (connection) {
      try {
        await connection.stop();
      } catch {
        /* already stopped */
      }
    }
  }

  /**
   * Joins a match room (server decides which groups: staff or own team, §17).
   * Remembered so it is re-joined automatically after reconnect.
   */
  async joinMatch(matchId: string): Promise<string[]> {
    this.joinedMatches.add(matchId);
    if (this.connection?.state !== HubConnectionState.Connected) return [];
    try {
      return await this.connection.invoke<string[]>('JoinMatch', matchId);
    } catch (error) {
      this.joinedMatches.delete(matchId);
      throw error;
    }
  }

  async leaveMatch(matchId: string): Promise<void> {
    this.joinedMatches.delete(matchId);
    if (this.connection?.state !== HubConnectionState.Connected) return;
    await this.connection.invoke('LeaveMatch', matchId);
  }

  private build(): HubConnection {
    const connection = new HubConnectionBuilder()
      .withUrl(`${apiBase}${hubPath}`, {
        accessTokenFactory: async () => (await tokenManager.getAccessToken()) ?? '',
      })
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: (ctx: RetryContext) => {
          if (this.stopping || !tokenManager.hasSession) return null;
          // A revoked session makes negotiate fail with 401: let the token manager find out and end it.
          if (isUnauthorized(ctx.retryReason)) void tokenManager.refresh();
          return backoff(ctx.previousRetryCount);
        },
      })
      .configureLogging(import.meta.env.DEV ? LogLevel.Information : LogLevel.Warning)
      .build();

    connection.on('event', (envelope: RealtimeEnvelope) => this.dispatch(envelope));
    connection.onreconnecting(() => {
      this.stopPing();
      this.setState('reconnecting');
    });
    connection.onreconnected(() => {
      void this.afterConnected();
    });
    connection.onclose(() => {
      this.stopPing();
      if (this.stopping || this.connection !== connection) return;
      this.setState('disconnected');
      this.scheduleRestart();
    });
    return connection;
  }

  private async tryStart(): Promise<void> {
    const connection = this.connection;
    if (!connection || this.stopping) return;
    this.setState(this.everConnected ? 'reconnecting' : 'connecting');
    try {
      await connection.start();
      if (this.connection !== connection || this.stopping) return;
      await this.afterConnected();
    } catch (error) {
      if (this.stopping || this.connection !== connection) return;
      if (isUnauthorized(error)) {
        const outcome = await tokenManager.refresh();
        if (outcome === 'ended') return;
      }
      this.setState('disconnected');
      this.scheduleRestart();
    }
  }

  private async afterConnected(): Promise<void> {
    const reconnected = this.everConnected;
    this.everConnected = true;
    this.attempt = 0;
    // Sequences restart from a fresh baseline on every connection: the snapshot refetch covers any gap.
    this.lastSequence = 0;
    this.recentSequences.length = 0;
    this.setState('connected');
    this.startPing();
    await this.rejoinMatches(false);
    this.emitResync(reconnected ? 'reconnected' : 'connected');
  }

  private async rejoinMatches(resync = true): Promise<void> {
    if (this.connection?.state !== HubConnectionState.Connected) return;
    let lost = false;
    for (const matchId of [...this.joinedMatches]) {
      try {
        await this.connection.invoke('JoinMatch', matchId);
      } catch (error) {
        console.warn('Re-joining match room failed', matchId, error);
        this.joinedMatches.delete(matchId);
        lost = true;
        this.accessLostListeners.forEach((l) => this.safeCall(() => l(matchId)));
      }
    }
    // Pages refetch: an inaccessible match now answers 403 / disappears from /api/matches/current.
    if (resync || lost) this.emitResync('manual');
  }

  private scheduleRestart(): void {
    this.clearRestart();
    if (this.stopping || !tokenManager.hasSession) return;
    const delay = Math.max(1_000, backoff(this.attempt++));
    this.restartTimer = setTimeout(() => void this.tryStart(), delay);
  }

  private restartNow(): void {
    this.clearRestart();
    void this.tryStart();
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.connection?.state === HubConnectionState.Connected) {
        this.connection.invoke('Ping').catch(() => undefined);
      }
    }, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private dispatch(envelope: RealtimeEnvelope): void {
    if (!envelope || typeof envelope.event !== 'string') return;
    const seq = typeof envelope.sequence === 'number' ? envelope.sequence : null;
    if (seq !== null) {
      if (this.recentSequences.includes(seq)) return; // duplicate delivery
      this.recentSequences.push(seq);
      if (this.recentSequences.length > RECENT_SEQUENCE_WINDOW) this.recentSequences.shift();
      if (seq < this.lastSequence) {
        // Older than something already applied: deliver anyway but make consumers reload the truth.
        this.emitResync('outOfOrder');
      } else {
        this.lastSequence = seq;
      }
    }
    this.lastEventAt = Date.now();

    this.handlers.get(envelope.event)?.forEach((h) => this.safeCall(() => h(envelope.data, envelope)));
    this.envelopeHandlers.forEach((h) => this.safeCall(() => h(envelope)));
  }

  private emitResync(reason: ResyncReason): void {
    this.resyncListeners.forEach((l) => this.safeCall(() => l(reason)));
  }

  private setState(state: RealtimeConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    this.stateListeners.forEach((l) => this.safeCall(l));
  }

  private safeCall(fn: () => void): void {
    try {
      fn();
    } catch (error) {
      console.error('Realtime handler failed', error);
    }
  }
}

export const realtime = new RealtimeClient();
