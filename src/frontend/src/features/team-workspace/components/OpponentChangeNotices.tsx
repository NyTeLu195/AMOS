import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon, useToast } from '@/components/ui';
import { teamName, type MatchSummaryDto } from '@/features/matches';
import { SubstitutionLine, useAcknowledge, useNotifications, type NotificationDto } from '@/features/notifications';
import { useErrorText } from '@/i18n/helpers';

/**
 * Side choices (changed or kept from the previous game) and lineup changes the opponent must acknowledge (ADR-044 keys,
 * plus the older ones still stored).
 */
const SIDE_KEYS: ReadonlySet<string> = new Set(['notifications.sides.changed', 'notifications.sides.chosen', 'notifications.confirmation.sideChanged']);
const LINEUP_KEYS: ReadonlySet<string> = new Set(['notifications.lineup.substituted', 'notifications.confirmation.substitution']);

interface LineupChange {
  position: string;
  playerOut?: string | null;
  playerIn?: string | null;
}

/**
 * The opponent changed its side or lineup between games: this team must confirm it received the information
 * ("Đã nhận thông tin"). The referee follows the acknowledgement state (Notifications.Monitor). Kept fresh by the global
 * NotificationsListener (`notification.created` / `notification.acknowledged`).
 */
export function OpponentChangeNotices({ match }: { match: MatchSummaryDto }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const query = useNotifications({ page: 1, pageSize: 50 });
  const acknowledge = useAcknowledge();
  const [ackId, setAckId] = useState<string | null>(null);

  const pending = useMemo(
    () =>
      (query.data?.items ?? [])
        .filter(
          (n) =>
            n.matchId === match.id &&
            (SIDE_KEYS.has(n.messageKey) || LINEUP_KEYS.has(n.messageKey)) &&
            n.requiresAcknowledgement &&
            !n.acknowledgedAt,
        )
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [query.data, match.id],
  );
  if (pending.length === 0) return null;

  const onAcknowledge = (n: NotificationDto) => {
    setAckId(n.id);
    acknowledge.mutate(n.id, {
      onSuccess: () => toast.success(t('teamWorkspace.notices.acknowledged')),
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setAckId(null),
    });
  };

  return (
    <section className="tw-notices" aria-live="assertive">
      {pending.map((n) => {
        const p = (n.parameters ?? {}) as Record<string, unknown>;
        const changedTeamId = typeof p.teamId === 'string' ? p.teamId : null;
        const team = (typeof p.teamName === 'string' && p.teamName) || (changedTeamId ? teamName(match, changedTeamId) : t('teamWorkspace.notices.opponent'));
        const game = p.gameNumber ?? '?';
        let title: string;
        let details: ReactNode[] = [];
        if (SIDE_KEYS.has(n.messageKey)) {
          const side = typeof p.side === 'string' ? p.side : changedTeamId && p.blueTeamId === changedTeamId ? 'Blue' : 'Red';
          const ownSide = side === 'Blue' ? 'Red' : 'Blue';
          const kept = n.messageKey === 'notifications.sides.chosen';
          title = t(kept ? 'teamWorkspace.notices.sideKeptTitle' : 'teamWorkspace.notices.sideTitle', { team, game });
          details = [
            t('teamWorkspace.notices.sideDetail', { team, side: t(`matches.side.${side}`), ownSide: t(`matches.side.${ownSide}`) }),
          ];
        } else {
          title = t('teamWorkspace.notices.lineupTitle', { team, game });
          const changes = Array.isArray(p.changes) ? (p.changes as LineupChange[]) : [];
          details = changes.map((c, i) => <SubstitutionLine key={i} position={c.position} playerIn={c.playerIn} playerOut={c.playerOut} />);
          if (details.length === 0) details = [t('teamWorkspace.notices.lineupGeneric')];
        }
        return (
          <div key={n.id} className="tw-notice" role="alert">
            <Icon name="alert" className="tw-notice__icon" />
            <div className="tw-notice__body">
              <div className="tw-notice__title">{title}</div>
              <ul className="tw-notice__details">
                {details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
              <div className="tw-notice__hint">{t('teamWorkspace.notices.hint')}</div>
            </div>
            <Button variant="primary" icon="check" loading={ackId === n.id} disabled={!!ackId && ackId !== n.id} onClick={() => onAcknowledge(n)}>
              {t('teamWorkspace.notices.acknowledge')}
            </Button>
          </div>
        );
      })}
    </section>
  );
}
