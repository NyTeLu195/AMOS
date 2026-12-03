import { useEffect, useMemo } from 'react';
import { currentGame, type Guid, type LiveSnapshot } from '@/features/matches';
import { useNotifications } from '@/features/notifications';
import { setAttention, type AttentionReason } from '@/lib/desktop/host';

/**
 * What the team must do now, from the data (not from which popup is open, since popups can be closed):
 * confirm the lineup / side of the next game, answer a referee override proposal, acknowledge a mandatory notice.
 */
export function useTeamAttention(snapshot: LiveSnapshot, teamId: Guid, canAct: boolean): AttentionReason[] {
  const notifications = useNotifications({ page: 1, pageSize: 50 });
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const cw = snapshot.confirmation;
  const own = cw?.teams.find((x) => x.teamId === teamId) ?? null;

  const confirmation =
    canAct && !!cw && !!game && cw.gameId === game.id && cw.status === 'Open' && match.status === 'InProgress' && own?.status === 'Pending';
  const override = canAct && snapshot.pendingOverrides.some((o) => o.canRespond);
  const notice = (notifications.data?.items ?? []).some((n) => n.matchId === match.id && n.requiresAcknowledgement && !n.acknowledgedAt);

  return useMemo(() => {
    const reasons: AttentionReason[] = [];
    if (confirmation) reasons.push('confirmation');
    if (override) reasons.push('override');
    if (notice) reasons.push('notice');
    return reasons;
  }, [confirmation, override, notice]);
}

/** Strategy-room app (ADR-047): full screen on top while the team must act; released as soon as it is done. */
export function useDesktopAttention(reasons: readonly AttentionReason[]): void {
  const key = reasons.join(',');
  useEffect(() => {
    setAttention(reasons.length > 0, reasons);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => setAttention(false), []);
}
