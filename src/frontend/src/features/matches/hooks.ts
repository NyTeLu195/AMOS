import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiBase } from '@/lib/api/config';
import { isApiError } from '@/lib/api/errors';
import { realtime } from '@/lib/realtime/realtimeClient';
import type { RealtimeEnvelope } from '@/lib/realtime/events';
import { useMatchRoom, useResync } from '@/lib/realtime/RealtimeProvider';
import { lastServerSync, onServerClockChange, serverOffsetMs } from '@/lib/time/serverClock';
import { matchesApi } from './api';
import { toUtcMs } from './time';
import {
  MATCH_EVENT_NAMES,
  MatchEvents,
  type CurrentMatchResponse,
  type Guid,
  type HeroDto,
  type HeroInfo,
  type LiveSnapshot,
  type MatchEventName,
  type MatchEventPayloads,
  type MatchListFilter,
  type MatchRosterPlayer,
  type TimerStatus,
  type TimerView,
} from './types';

// ------------------------------------------------------------------ Query keys

export const matchKeys = {
  all: ['matches'] as const,
  lists: ['matches', 'list'] as const,
  list: (filter: MatchListFilter) => ['matches', 'list', filter] as const,
  detail: (id: Guid) => ['matches', 'detail', id] as const,
  live: (id: Guid) => ['matches', 'live', id] as const,
  current: ['matches', 'current'] as const,
  connections: (id: Guid) => ['matches', 'connections', id] as const,
  rosters: (id: Guid) => ['matches', 'rosters', id] as const,
  overrides: (id: Guid) => ['matches', 'overrides', id] as const,
  strategyRooms: (id: Guid) => ['matches', 'strategy-rooms', id] as const,
  strategyRoomPolicy: (id: Guid) => ['matches', 'strategy-rooms', id, 'policy'] as const,
  heroCatalog: ['matches', 'hero-catalog'] as const,
  resetPreview: (id: Guid) => ['matches', 'reset-preview', id] as const,
  /** Whether the server offers the test-support reset (Matches:ResetEnabled), probed once from any match. */
  resetEnabled: ['matches', 'reset-enabled'] as const,
};

/** Every query that depends on one match (live snapshot, summary, connections, overrides) + schedule lists. */
export function matchQueryRoots(matchId: Guid): QueryKey[] {
  return [matchKeys.live(matchId), matchKeys.detail(matchId), matchKeys.connections(matchId), matchKeys.overrides(matchId), matchKeys.lists, matchKeys.current];
}

/** 403/404 do not get better by retrying (not participant, not assigned, unknown id). */
function retryUnlessDenied(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && (error.status === 403 || error.status === 404 || error.status === 401)) return false;
  return failureCount < 2;
}

// ------------------------------------------------------------------ Realtime

/**
 * Subscribes to the Matches realtime events (MatchContracts.MatchEvents) while mounted.
 * With a `matchId`, only events whose payload `matchId` equals it are delivered; `null` delivers all.
 * `events` limits the subscription (default: every match event).
 */
export function useMatchEvents(
  matchId: Guid | null | undefined,
  handler: (event: MatchEventName, data: MatchEventPayloads[MatchEventName], envelope: RealtimeEnvelope) => void,
  events: readonly MatchEventName[] = MATCH_EVENT_NAMES,
  enabled = true,
): void {
  const ref = useRef(handler);
  ref.current = handler;
  const eventsKey = events.join('|');
  useEffect(() => {
    if (!enabled || matchId === undefined) return;
    const names = eventsKey.split('|') as MatchEventName[];
    const unsubscribers = names.map((name) =>
      realtime.subscribe(name, (data, envelope) => {
        const payloadMatchId = (data as { matchId?: string } | null)?.matchId;
        if (matchId !== null && payloadMatchId !== matchId) return;
        ref.current(name, data as MatchEventPayloads[MatchEventName], envelope);
      }),
    );
    return () => unsubscribers.forEach((u) => u());
  }, [matchId, eventsKey, enabled]);
}

/** Returns a stable function that runs `fn` at most once per `delayMs` window (trailing edge). */
function useDebounced(fn: () => void, delayMs: number): () => void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      fnRef.current();
    }, delayMs);
  }, [delayMs]);
}

/** Events that change what the schedule list shows. */
const LIST_EVENTS: readonly MatchEventName[] = [
  MatchEvents.Scheduled,
  MatchEvents.Updated,
  MatchEvents.Prepared,
  MatchEvents.Started,
  MatchEvents.GameEnded,
  MatchEvents.ResultChanged,
  MatchEvents.PendingFinalization,
  MatchEvents.Completed,
  MatchEvents.SnapshotInvalidated,
  MatchEvents.SyncApplied,
];

// ------------------------------------------------------------------ Schedule hooks

/**
 * Paged schedule list (GET /api/matches). Keeps the previous page while loading and refreshes on match
 * lifecycle events received by this client (match room / operations group) plus a slow poll, because
 * schedule events are only pushed to clients that joined the match room.
 */
export function useMatches(filter: MatchListFilter, options: { enabled?: boolean; pollMs?: number | false } = {}) {
  const queryClient = useQueryClient();
  const enabled = options.enabled ?? true;
  const invalidate = useDebounced(() => void queryClient.invalidateQueries({ queryKey: matchKeys.lists }), 300);
  useMatchEvents(null, invalidate, LIST_EVENTS, enabled);
  return useQuery({
    queryKey: matchKeys.list(filter),
    queryFn: () => matchesApi.list(filter),
    placeholderData: keepPreviousData,
    enabled,
    refetchInterval: options.pollMs ?? 30_000,
    retry: retryUnlessDenied,
  });
}

/** One match summary (GET /api/matches/{id}). */
export function useMatch(id: Guid | null | undefined) {
  return useQuery({
    queryKey: matchKeys.detail(id ?? ''),
    queryFn: () => matchesApi.get(id!),
    enabled: !!id,
    retry: retryUnlessDenied,
  });
}

// ------------------------------------------------------------------ Live match

/** Poll interval of the live snapshot while it is a replica of a venue Local Server (dataFreshness non-null). */
const REPLICA_POLL_MS = 5000;

export interface UseLiveMatchOptions {
  enabled?: boolean;
  /** Join the SignalR match room while mounted (default true). */
  joinRoom?: boolean;
  /** Debounce window for event-driven refetches (default 100 ms). */
  debounceMs?: number;
  /** Called for every event of this match, after the refetch was scheduled (toasts, sounds…). */
  onEvent?: (event: MatchEventName, data: MatchEventPayloads[MatchEventName], envelope: RealtimeEnvelope) => void;
}

export interface LiveMatchResult {
  snapshot: LiveSnapshot | undefined;
  isLoading: boolean;
  isFetching: boolean;
  error: unknown;
  /** Local time (Date.now()) when the current snapshot was received. */
  receivedAt: number;
  /** Forces a fresh snapshot from the server. */
  refetch: () => Promise<unknown>;
  /** Sequence of the last match event applied (0 = none yet). */
  lastEventSequence: number;
  /** The server refused/removed this user's match room membership (realtime.matchAccessRevoked → JoinMatch forbidden). */
  accessLost: boolean;
}

/**
 * Live match state (§17.2, §40): authoritative role-filtered snapshot (GET /api/matches/{id}/live) + match room
 * membership + every MatchEvents event of this match → debounced refetch (~100 ms). Never patches the snapshot
 * from event payloads: the server snapshot is the only source of truth (hidden draft / private selections).
 * On reconnect the RealtimeProvider invalidates all queries; out-of-order delivery triggers a resync too.
 */
export function useLiveMatch(matchId: Guid | null | undefined, options: UseLiveMatchOptions = {}): LiveMatchResult {
  const { enabled = true, joinRoom = true, debounceMs = 100, onEvent } = options;
  const active = enabled && !!matchId;
  const queryClient = useQueryClient();
  const accessLost = useMatchRoom(active && joinRoom ? matchId : null);

  const query = useQuery({
    queryKey: matchKeys.live(matchId ?? ''),
    queryFn: ({ signal }) => matchesApi.live(matchId!, signal),
    enabled: active,
    staleTime: 0,
    retry: retryUnlessDenied,
    // §41.3: replicated data (Cloud) can become stale without any event → poll while a freshness block is present.
    refetchInterval: (q) => (q.state.data?.dataFreshness ? REPLICA_POLL_MS : false),
  });

  const [lastEventSequence, setLastEventSequence] = useState(0);
  const touched = useRef<Set<MatchEventName>>(new Set());
  const flush = useDebounced(() => {
    if (!matchId) return;
    const events = touched.current;
    touched.current = new Set();
    void queryClient.invalidateQueries({ queryKey: matchKeys.live(matchId) });
    if (events.has(MatchEvents.ConnectionChanged)) void queryClient.invalidateQueries({ queryKey: matchKeys.connections(matchId) });
    if (events.has(MatchEvents.OverrideRequested) || events.has(MatchEvents.OverrideResolved))
      void queryClient.invalidateQueries({ queryKey: matchKeys.overrides(matchId) });
    if ([...events].some((e) => LIST_EVENTS.includes(e))) {
      void queryClient.invalidateQueries({ queryKey: matchKeys.detail(matchId) });
      void queryClient.invalidateQueries({ queryKey: matchKeys.lists });
    }
    if (events.has(MatchEvents.Completed) || events.has(MatchEvents.Prepared)) void queryClient.invalidateQueries({ queryKey: matchKeys.current });
  }, debounceMs);

  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  useMatchEvents(
    active ? matchId : undefined,
    (event, data, envelope) => {
      touched.current.add(event);
      setLastEventSequence(envelope.sequence);
      flush();
      onEventRef.current?.(event, data, envelope);
    },
    MATCH_EVENT_NAMES,
    active,
  );

  useResync((reason) => {
    if (active && reason !== 'connected') void query.refetch();
  });

  return {
    snapshot: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    receivedAt: query.dataUpdatedAt,
    refetch: query.refetch,
    lastEventSequence,
    accessLost,
  };
}

/**
 * The active match the caller should land on (GET /api/matches/current, §17.1). Refreshes when a match is
 * prepared (pushed to team accounts directly) or completed.
 */
export function useCurrentMatch(options: { enabled?: boolean } = {}) {
  return useCurrentMatchQuery(options, selectCurrent);
}

/**
 * The match being played (holds the single-active lock; since ADR-049 taken at Start, so other matches can be
 * prepared meanwhile). Same request as useCurrentMatch.
 */
export function useLiveMatchId(options: { enabled?: boolean } = {}) {
  return useCurrentMatchQuery(options, selectLive);
}

const selectCurrent = (r: CurrentMatchResponse) => r.matchId;
const selectLive = (r: CurrentMatchResponse) => r.liveMatchId ?? null;

function useCurrentMatchQuery(options: { enabled?: boolean }, select: (r: CurrentMatchResponse) => Guid | null) {
  const enabled = options.enabled ?? true;
  const queryClient = useQueryClient();
  const invalidate = useDebounced(() => void queryClient.invalidateQueries({ queryKey: matchKeys.current }), 200);
  useMatchEvents(null, invalidate, [MatchEvents.Prepared, MatchEvents.Started, MatchEvents.Completed, MatchEvents.Updated], enabled);
  return useQuery({
    queryKey: matchKeys.current,
    queryFn: matchesApi.current,
    enabled,
    refetchInterval: 30_000,
    select,
  });
}

/**
 * Team connection status for the Referee (GET /api/matches/{id}/connections). Joined/left events are pushed
 * (match.connectionChanged); session online/offline is not, so it also polls.
 */
export function useConnections(matchId: Guid | null | undefined, options: { enabled?: boolean; pollMs?: number } = {}) {
  const enabled = (options.enabled ?? true) && !!matchId;
  const queryClient = useQueryClient();
  const invalidate = useDebounced(() => {
    if (matchId) void queryClient.invalidateQueries({ queryKey: matchKeys.connections(matchId) });
  }, 200);
  useMatchEvents(enabled ? matchId : undefined, invalidate, [MatchEvents.ConnectionChanged], enabled);
  return useQuery({
    queryKey: matchKeys.connections(matchId ?? ''),
    queryFn: () => matchesApi.connections(matchId!),
    enabled,
    refetchInterval: options.pollMs ?? 10_000,
    retry: retryUnlessDenied,
  });
}

/** Match rosters grouped by team id + player id → in-game name. */
export interface MatchRosters {
  byTeam: Record<Guid, MatchRosterPlayer[]>;
  names: Record<Guid, string>;
}

const EMPTY_ROSTERS: MatchRosters = { byTeam: {}, names: {} };

/**
 * Active season rosters of the match teams with eligibility / suspension (GET /api/matches/{id}/rosters) for lineup
 * and substitution pickers. A Team account gets only its own roster; staff and OBS get both. Not pushed by match
 * events: cached 30 s and refetched on mount / window focus and when the snapshot is invalidated (e.g. a penalty).
 */
export function useMatchRosters(matchId: Guid | null | undefined, options: { enabled?: boolean } = {}) {
  const enabled = (options.enabled ?? true) && !!matchId;
  const queryClient = useQueryClient();
  const invalidate = useDebounced(() => {
    if (matchId) void queryClient.invalidateQueries({ queryKey: matchKeys.rosters(matchId) });
  }, 300);
  useMatchEvents(enabled ? matchId : undefined, invalidate, [MatchEvents.SnapshotInvalidated, MatchEvents.Prepared], enabled);
  const query = useQuery({
    queryKey: matchKeys.rosters(matchId ?? ''),
    queryFn: () => matchesApi.rosters(matchId!),
    enabled,
    staleTime: 30_000,
    retry: retryUnlessDenied,
  });
  const rosters = useMemo<MatchRosters>(() => {
    if (!query.data) return EMPTY_ROSTERS;
    const byTeam: Record<Guid, MatchRosterPlayer[]> = {};
    const names: Record<Guid, string> = {};
    for (const team of query.data) {
      byTeam[team.teamId] = team.players;
      for (const p of team.players) names[p.playerId] = p.inGameName;
    }
    return { byTeam, names };
  }, [query.data]);
  return { ...query, ...rosters };
}

/** Override history of a match (GET /api/matches/{id}/overrides), newest first. */
export function useMatchOverrides(matchId: Guid | null | undefined, options: { enabled?: boolean } = {}) {
  const enabled = (options.enabled ?? true) && !!matchId;
  const queryClient = useQueryClient();
  const invalidate = useDebounced(() => {
    if (matchId) void queryClient.invalidateQueries({ queryKey: matchKeys.overrides(matchId) });
  }, 200);
  useMatchEvents(enabled ? matchId : undefined, invalidate, [MatchEvents.OverrideRequested, MatchEvents.OverrideResolved], enabled);
  return useQuery({
    queryKey: matchKeys.overrides(matchId ?? ''),
    queryFn: () => matchesApi.listOverrides(matchId!),
    enabled,
    retry: retryUnlessDenied,
  });
}

/**
 * Mutation for a match command: on success AND on failure (409/422 means the state moved on) it invalidates
 * every query of the match so the UI shows the latest server state. Use with `useErrorText` for messages.
 */
export function useMatchCommand<TArgs, TResult>(matchId: Guid | null | undefined, fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: async () => {
      if (!matchId) {
        await queryClient.invalidateQueries({ queryKey: matchKeys.all });
        return;
      }
      await Promise.all(matchQueryRoots(matchId).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}

// ------------------------------------------------------------------ Match reset (test support)

/**
 * GET /api/matches/{id}/reset-preview (Matches.Reset). Cheap; callers enable it only for users holding the permission.
 * `enabled === false` in the result means the server has the feature switched off: hide the action.
 */
export function useMatchResetPreview(matchId: Guid | null | undefined, options: { enabled?: boolean; refetchOnMount?: boolean | 'always' } = {}) {
  return useQuery({
    queryKey: matchKeys.resetPreview(matchId ?? ''),
    queryFn: () => matchesApi.resetPreview(matchId!),
    enabled: !!matchId && (options.enabled ?? true),
    refetchOnMount: options.refetchOnMount ?? true,
    retry: retryUnlessDenied,
  });
}

/**
 * Whether the reset feature is switched on server-side, probed with the preview of `probeMatchId` (any match the
 * caller can see) and cached for the session: the flag is configuration, not per match. Undefined while unknown.
 */
export function useMatchResetEnabled(probeMatchId: Guid | null | undefined, allowed: boolean): boolean {
  const query = useQuery({
    queryKey: matchKeys.resetEnabled,
    queryFn: async () => (await matchesApi.resetPreview(probeMatchId!)).enabled,
    enabled: allowed && !!probeMatchId,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
    retry: retryUnlessDenied,
  });
  return allowed && query.data === true;
}

/**
 * POST /api/matches/{id}/reset. On success the match is Scheduled again: every match query (live snapshot, summary,
 * schedule lists, season overview, current match, previews) and the competition data (standings, brackets) are
 * invalidated. Failures (blocked / mismatch) refresh the preview so the dialog shows the current issues.
 */
export function useResetMatch(matchId: Guid) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { reason: string; confirmationCode: string }) => matchesApi.reset(matchId, body),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: matchKeys.all }),
        // competitionKeys.all (standings, publications, brackets) — literal to avoid a matches → competition import.
        queryClient.invalidateQueries({ queryKey: ['competition'] }),
      ]);
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: matchKeys.resetPreview(matchId) }),
  });
}

// ------------------------------------------------------------------ Server countdown

export interface ServerCountdown {
  /** Remaining milliseconds (0 when finished). */
  remainingMs: number;
  /** Whole seconds to display (rounded up while running). */
  remainingSeconds: number;
  durationSeconds: number;
  status: TimerStatus | null;
  isRunning: boolean;
  isPaused: boolean;
  /** Expired or Ended on the server. */
  isFinished: boolean;
  /** Running on the server but already at 0 locally: the server will close it within ~1 s. */
  isElapsed: boolean;
  /** remaining / duration in [0, 1]. */
  fraction: number;
}

const firstSeen = new WeakMap<object, number>();

function receiveTimeOf(timer: TimerView, receivedAt?: number): number {
  if (receivedAt) return receivedAt;
  let seen = firstSeen.get(timer);
  if (seen === undefined) {
    seen = Date.now();
    firstSeen.set(timer, seen);
  }
  return seen;
}

/** Max disagreement tolerated between the synced server clock and the snapshot's own serverTime. */
const OFFSET_TOLERANCE_MS = 5_000;

/**
 * Pure computation of a timer's remaining time (ADR-012). Running timers count down to `expiresAt` using the
 * server clock offset (GET /api/system/time, NTP-style); the snapshot's `serverTime` vs local receive time is
 * the fallback and the sanity check (local clock changed since the last sync). Paused timers return the frozen
 * `remainingSeconds`; Expired / Ended return 0.
 */
export function computeRemainingMs(timer: TimerView | null | undefined, receivedAt?: number, now: number = Date.now()): number {
  if (!timer) return 0;
  if (timer.status === 'Expired' || timer.status === 'Ended') return 0;
  const frozen = Math.max(0, timer.remainingSeconds * 1000);
  if (timer.status === 'Paused') return frozen;

  const received = receiveTimeOf(timer, receivedAt);
  const serverAtReceive = toUtcMs(timer.serverTime);
  const snapshotOffset = serverAtReceive === null ? null : serverAtReceive - received;
  const synced = lastServerSync() > 0;
  let offset = synced ? serverOffsetMs() : (snapshotOffset ?? 0);
  // With an exact receive time the snapshot offset is trustworthy: it wins when the synced offset is stale
  // (local clock changed since the last sync). Without it (first-seen time) it is only a fallback.
  if (synced && receivedAt && snapshotOffset !== null && Math.abs(offset - snapshotOffset) > OFFSET_TOLERANCE_MS) offset = snapshotOffset;

  const expiresAt = toUtcMs(timer.expiresAt);
  if (expiresAt === null) return Math.max(0, frozen - (now - received));
  return Math.max(0, expiresAt - (now + offset));
}

/**
 * Ticking countdown for a server timer (re-renders every `tickMs`, default 250 ms, only while Running).
 * Pass `receivedAt` (e.g. `useLiveMatch().receivedAt`) for the most accurate fallback; optional.
 */
export function useServerCountdown(
  timer: TimerView | null | undefined,
  options: { receivedAt?: number; tickMs?: number } = {},
): ServerCountdown {
  const { receivedAt, tickMs = 250 } = options;
  const [, setTick] = useState(0);
  const running = timer?.status === 'Running';

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick((n) => n + 1), tickMs);
    return () => clearInterval(id);
  }, [running, tickMs, timer]);

  useEffect(() => onServerClockChange(() => setTick((n) => n + 1)), []);

  const remainingMs = computeRemainingMs(timer, receivedAt);
  const status = timer?.status ?? null;
  const durationSeconds = timer?.durationSeconds ?? 0;
  return {
    remainingMs,
    remainingSeconds: running ? Math.ceil(remainingMs / 1000) : Math.round(remainingMs / 1000),
    durationSeconds,
    status,
    isRunning: running,
    isPaused: status === 'Paused',
    isFinished: status === 'Expired' || status === 'Ended',
    isElapsed: running && remainingMs <= 0,
    fraction: durationSeconds > 0 ? Math.min(1, Math.max(0, remainingMs / (durationSeconds * 1000))) : 0,
  };
}

// ------------------------------------------------------------------ Hero catalog

/** Public hero image URL for <img src> (anonymous, immutable). */
export function heroImageSrc(url: string | null | undefined): string | undefined {
  return url ? `${apiBase}${url}` : undefined;
}

/** Display name: UI language → English → default name. */
export function heroName(hero: Pick<HeroDto, 'defaultName' | 'localizedNames'>, language: string): string {
  return (
    hero.localizedNames.find((n) => n.languageCode === language)?.name ??
    hero.localizedNames.find((n) => n.languageCode === 'en')?.name ??
    hero.defaultName
  );
}

export interface HeroCatalog {
  heroes: HeroInfo[];
  byId: ReadonlyMap<Guid, HeroInfo>;
  /** Resolves a hero id (undefined while loading / unknown id). */
  get: (id: Guid | null | undefined) => HeroInfo | undefined;
  /** Resolves a hero id of the game server (HeroID of its exports); undefined when not linked. */
  byGameId: (gameId: number | null | undefined) => HeroInfo | undefined;
  isLoading: boolean;
  error: unknown;
}

/**
 * Hero catalog for draft display (GET /api/heroes, all statuses so historical drafts still resolve).
 * Names follow the UI language; avatars are public URLs. Cached 5 minutes.
 */
export function useHeroCatalog(options: { enabled?: boolean } = {}): HeroCatalog {
  const { i18n } = useTranslation();
  const query = useQuery({
    queryKey: matchKeys.heroCatalog,
    queryFn: matchesApi.heroes,
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
    retry: retryUnlessDenied,
  });
  const language = i18n.language;
  return useMemo(() => {
    const heroes: HeroInfo[] = (query.data ?? []).map((h) => ({
      id: h.id,
      code: h.code,
      name: heroName(h, language),
      avatarUrl: heroImageSrc(h.avatarUrl) ?? null,
      status: h.status,
      classes: h.classes ?? [],
      gameId: h.gameHeroId ?? null,
    }));
    const byId = new Map(heroes.map((h) => [h.id, h]));
    const byGame = new Map(heroes.filter((h) => h.gameId != null).map((h) => [h.gameId!, h]));
    return {
      heroes,
      byId,
      get: (id: Guid | null | undefined) => (id ? byId.get(id) : undefined),
      byGameId: (gameId: number | null | undefined) => (gameId == null ? undefined : byGame.get(gameId)),
      isLoading: query.isLoading,
      error: query.error,
    };
  }, [query.data, query.isLoading, query.error, language]);
}

/**
 * Object URL of a camp selection signature (ADR-049), loaded with the bearer token; null while loading / absent.
 * `signedAt` is part of the key so a new signature replaces the old image. The URL is revoked on change / unmount.
 */
export function useCampSignatureUrl(gameId: Guid | null | undefined, teamId: Guid | null | undefined, signedAt: string | null | undefined) {
  const enabled = !!gameId && !!teamId && !!signedAt;
  const query = useQuery({
    queryKey: ['matches', 'camp-signature', gameId, teamId, signedAt],
    queryFn: () => matchesApi.campSignature(gameId!, teamId!),
    enabled,
    staleTime: Infinity,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!query.data) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(query.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [query.data]);
  return enabled ? url : null;
}
