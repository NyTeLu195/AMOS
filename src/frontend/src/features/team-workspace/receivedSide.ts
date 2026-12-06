import { currentGame, matchesApi, useMatchCommand, type Guid, type LiveGame, type LiveSnapshot } from '@/features/matches';
import { notificationsApi, useInvalidateNotifications, useNotifications, type NotificationDto } from '@/features/notifications';

/**
 * Side choices (changed or kept from the previous game) the opponent must acknowledge (ADR-044 keys, plus the older one
 * still stored).
 */
export const SIDE_NOTICE_KEYS: ReadonlySet<string> = new Set(['notifications.sides.changed', 'notifications.sides.chosen', 'notifications.confirmation.sideChanged']);

/** The team receiving the side in the current game (the opponent chooses it), Game 2+ (ADR-053). */
export interface ReceivedSide {
  game: LiveGame;
  /** The opponent has confirmed its side (or the referee did for it): the side is known. */
  chosen: boolean;
  /** This team has a camp signature for the game (from Confirm, "Ký nhận màu" or the referee desk). */
  signed: boolean;
  /** The game has not started: the signature can still be given. */
  open: boolean;
  /** The match settings require the camp signature. */
  required: boolean;
}

/**
 * Null when this team chooses the side itself or nobody chooses it in the current game. The chooser signs its choice
 * with Confirm; the receiver signs once the side is chosen: in the Confirm form when it is known already, otherwise in
 * a separate step ("Ký nhận màu", in the opponent notice or from the confirmation bar).
 */
export function receivedSide(snapshot: LiveSnapshot, teamId: Guid): ReceivedSide | null {
  const game = currentGame(snapshot);
  const cw = snapshot.confirmation;
  if (!game || !cw || cw.gameId !== game.id) return null;
  const own = cw.teams.find((x) => x.teamId === teamId);
  const opponent = cw.teams.find((x) => x.teamId !== teamId);
  if (!own || !opponent || own.canChooseSide || !opponent.canChooseSide) return null;
  return {
    game,
    chosen: opponent.status === 'Confirmed',
    signed: (snapshot.campSignatures ?? []).some((s) => s.gameId === game.id && s.teamId === teamId),
    open: game.status === 'Ready' || game.status === 'AwaitingConfirmation',
    required: !!snapshot.settings?.campSignatureRequired,
  };
}

/** Pending side notices of a game of the match this account still has to acknowledge. */
export function pendingSideNotices(items: readonly NotificationDto[] | undefined, matchId: Guid, gameNumber?: number): NotificationDto[] {
  return (items ?? []).filter((n) => {
    if (n.matchId !== matchId || !SIDE_NOTICE_KEYS.has(n.messageKey) || !n.requiresAcknowledgement || n.acknowledgedAt) return false;
    if (gameNumber === undefined) return true;
    const p = (n.parameters ?? {}) as Record<string, unknown>;
    return p.gameNumber === undefined || p.gameNumber === gameNumber;
  });
}

/**
 * "Ký nhận màu": stores the signature (when drawn) then acknowledges the side notices of that game, so the opponent
 * notice does not ask again. The signature is saved first: if the acknowledgement fails, the notice stays without
 * asking to sign again.
 */
export function useSignReceivedSide(matchId: Guid) {
  const notifications = useNotifications({ page: 1, pageSize: 50 });
  const invalidate = useInvalidateNotifications();
  return useMatchCommand(matchId, async (args: { gameId: Guid; gameNumber: number; signature: string | null; acknowledge?: boolean }) => {
    if (args.signature) await matchesApi.signReceivedSide(args.gameId, args.signature);
    if (args.acknowledge === false) return;
    try {
      for (const n of pendingSideNotices(notifications.data?.items, matchId, args.gameNumber)) await notificationsApi.acknowledge(n.id);
    } finally {
      await invalidate();
    }
  });
}
