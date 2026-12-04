import { useEffect, useMemo } from 'react';
import { currentGame, toUtcMs, type Guid, type LiveSnapshot, type TimerView } from '@/features/matches';
import { useNotifications } from '@/features/notifications';
import { setAttention, type AttentionContext, type AttentionReason, type AttentionTiming } from '@/lib/desktop/host';
import { serverOffsetMs } from '@/lib/time/serverClock';

export interface TeamAttention {
  reasons: AttentionReason[];
  /** Server time (ms) the oldest pending task started, and the earliest time limit; null when unknown. */
  since: number | null;
  deadline: number | null;
  /** Match / game / team (names the app's screen recordings). */
  context: AttentionContext;
}

/** Start / time limit of a server timer (server clock, ms). */
function timerSpan(timer: TimerView | null | undefined): { start: number | null; end: number | null } {
  if (!timer) return { start: null, end: null };
  return { start: toUtcMs(timer.startedAt) ?? null, end: timer.status === 'Running' ? (toUtcMs(timer.expiresAt) ?? null) : null };
}

/**
 * What the team must do now, from the data (not from which popup is open, since popups can be closed):
 * confirm the lineup / side of the next game, answer a referee override proposal, acknowledge a mandatory notice.
 */
export function useTeamAttention(snapshot: LiveSnapshot, teamId: Guid, canAct: boolean): TeamAttention {
  const notifications = useNotifications({ page: 1, pageSize: 50 });
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const cw = snapshot.confirmation;
  const own = cw?.teams.find((x) => x.teamId === teamId) ?? null;

  const confirmation =
    canAct && !!cw && !!game && cw.gameId === game.id && cw.status === 'Open' && match.status === 'InProgress' && own?.status === 'Pending';
  const overrides = canAct ? snapshot.pendingOverrides.filter((o) => o.canRespond) : [];
  const notices = (notifications.data?.items ?? []).filter((n) => n.matchId === match.id && n.requiresAcknowledgement && !n.acknowledgedAt);

  const spans = [
    ...(confirmation ? [timerSpan(cw?.timer)] : []),
    ...overrides.map((o) => timerSpan(o.timer)),
    ...notices.map((n) => ({ start: toUtcMs(n.createdAt) ?? null, end: null })),
  ];
  const starts = spans.map((x) => x.start).filter((x): x is number => x !== null);
  const ends = spans.map((x) => x.end).filter((x): x is number => x !== null);
  const since = starts.length > 0 ? Math.min(...starts) : null;
  const deadline = ends.length > 0 ? Math.min(...ends) : null;
  const override = overrides.length > 0;
  const notice = notices.length > 0;
  const matchCode = match.code;
  const gameNumber = game?.gameNumber ?? null;
  const team = teamId === match.teamAId ? match.teamAName : teamId === match.teamBId ? match.teamBName : null;

  return useMemo(() => {
    const reasons: AttentionReason[] = [];
    if (confirmation) reasons.push('confirmation');
    if (override) reasons.push('override');
    if (notice) reasons.push('notice');
    return { reasons, since, deadline, context: { matchCode, gameNumber, team } };
  }, [confirmation, override, notice, since, deadline, matchCode, gameNumber, team]);
}

/** Server time (ms) → this machine's clock, which the app compares with. */
const toLocal = (serverMs: number | null): number | null => (serverMs === null ? null : Math.round(serverMs - serverOffsetMs()));

/**
 * Strategy-room app (ADR-047): the window comes up and reminds the team while it must act, then locks per the server
 * policy; released as soon as it is done.
 */
export function useDesktopAttention({ reasons, since, deadline, context }: TeamAttention): void {
  const key = `${reasons.join(',')}|${since ?? ''}|${deadline ?? ''}|${JSON.stringify(context)}`;
  useEffect(() => {
    const timing: AttentionTiming = { since: toLocal(since), deadline: toLocal(deadline) };
    setAttention(reasons.length > 0, reasons, timing, context);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => setAttention(false), []);
}
