import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/features/auth/AuthProvider';
import { useToast } from '@/components/ui/Toast';
import { tokenManager } from '@/lib/auth/tokenManager';
import { syncServerClock } from '@/lib/time/serverClock';
import { realtime } from './realtimeClient';
import type { KnownRealtimeEvent, RealtimeConnectionState, RealtimeEnvelope, RealtimeEventMap, ResyncReason } from './events';

/**
 * Owns the realtime connection lifecycle for the signed-in session:
 * - connects after sign-in, disconnects on sign-out;
 * - on every (re)connect: resync server clock and invalidate all queries so pages refetch snapshots (§17.2, §40);
 * - handles session.forceLogout (§38.1): clears tokens locally and returns to the login page.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  const wasDisconnected = useRef(false);

  useEffect(() => {
    if (status === 'authenticated') void realtime.start();
    else if (status === 'anonymous') void realtime.stop();
  }, [status]);

  useEffect(
    () =>
      realtime.subscribe('session.forceLogout', (data) => {
        // Events are routed to the session group; still verify the target before acting.
        if (!data?.sessionId || data.sessionId === tokenManager.sessionId) {
          void realtime.stop();
          tokenManager.end('forceLogout', data?.reasonKey ?? null);
        }
      }),
    [],
  );

  useEffect(
    () =>
      realtime.onResync((reason: ResyncReason) => {
        void syncServerClock();
        if (reason === 'connected') return; // first connection: queries are already fresh
        void queryClient.invalidateQueries();
      }),
    [queryClient],
  );

  useEffect(
    () =>
      realtime.onStateChange(() => {
        const state = realtime.getState();
        if (state === 'reconnecting' || state === 'disconnected') wasDisconnected.current = true;
        if (state === 'connected' && wasDisconnected.current) {
          wasDisconnected.current = false;
          toast.info(t('connection.restored'));
        }
        if (state === 'idle') wasDisconnected.current = false;
      }),
    [toast, t],
  );

  return <>{children}</>;
}

export function useRealtimeState(): RealtimeConnectionState {
  return useSyncExternalStore(
    (cb) => realtime.onStateChange(cb),
    () => realtime.getState(),
  );
}

/** Subscribes to one realtime event for the lifetime of the component. */
export function useRealtimeEvent<E extends KnownRealtimeEvent>(
  event: E,
  handler: (data: RealtimeEventMap[E], envelope: RealtimeEnvelope<RealtimeEventMap[E]>) => void,
): void;
export function useRealtimeEvent(event: string, handler: (data: unknown, envelope: RealtimeEnvelope) => void): void;
export function useRealtimeEvent(event: string, handler: (data: unknown, envelope: RealtimeEnvelope) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => realtime.subscribe(event, (data, envelope) => ref.current(data, envelope)), [event]);
}

/** Runs `handler` whenever the client must reload its snapshot (reconnect, out-of-order event, manual). */
export function useResync(handler: (reason: ResyncReason) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => realtime.onResync((reason) => ref.current(reason)), []);
}

/**
 * Joins a match room while the component is mounted (re-joined automatically after reconnect and after
 * `realtime.matchAccessRevoked`). Returns true when the server refused the room (access lost/forbidden),
 * so the page can leave the room view gracefully; queries are refetched automatically.
 */
export function useMatchRoom(matchId: string | null | undefined): boolean {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    setLost(false);
    if (!matchId) return;
    const off = realtime.onMatchAccessLost((id) => id === matchId && setLost(true));
    void realtime.joinMatch(matchId).catch((error) => {
      console.warn('JoinMatch failed', error);
      setLost(true);
    });
    return () => {
      off();
      void realtime.leaveMatch(matchId).catch(() => undefined);
    };
  }, [matchId]);
  return lost;
}
