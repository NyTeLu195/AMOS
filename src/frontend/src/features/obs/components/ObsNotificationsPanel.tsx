import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Checkbox, ErrorState, LoadingState, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useAcknowledge, useNotifications, type NotificationDto } from '@/features/notifications';
import { NotificationItem } from '@/features/notifications/NotificationItem';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';

/**
 * What OBS needs to act on (ADR-044): match start / end, side selection, substitutions. The server only sends these
 * categories to OBS accounts; older notifications of other categories are hidden unless still awaiting acknowledgement.
 */
const OBS_CATEGORIES: ReadonlySet<string> = new Set(['MatchStart', 'MatchCompletion', 'SideSelection', 'Substitution']);

/**
 * OBS notification panel (§37): items that require acknowledgement first (Acknowledge button), then recent ones.
 * Kept fresh by the global NotificationsListener (`notification.created` / `notification.acknowledged`).
 */
export function ObsNotificationsPanel({ matchId }: { matchId: string | null }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const { hasPermission } = useAuth();
  const canAcknowledge = hasPermission(Permissions.NotificationsAcknowledge);
  const [onlyMatch, setOnlyMatch] = useState(true);
  const query = useNotifications({ page: 1, pageSize: 100 });
  const acknowledge = useAcknowledge();
  const [ackId, setAckId] = useState<string | null>(null);

  const items = useMemo(() => {
    const all = query.data?.items ?? [];
    const needsAck = (n: NotificationDto) => n.requiresAcknowledgement && !n.acknowledgedAt;
    const relevant = all.filter((n) => OBS_CATEGORIES.has(n.category) || needsAck(n));
    const scoped = onlyMatch && matchId ? relevant.filter((n) => n.matchId === matchId) : relevant;
    return [...scoped.filter(needsAck), ...scoped.filter((n) => !needsAck(n))].slice(0, 50);
  }, [query.data, onlyMatch, matchId]);
  const pending = items.filter((n) => n.requiresAcknowledgement && !n.acknowledgedAt).length;

  const onAcknowledge = (n: NotificationDto) => {
    setAckId(n.id);
    acknowledge.mutate(n.id, {
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setAckId(null),
    });
  };

  return (
    <section className="obs-panel obs-ntf">
      <div className="obs-panel__title row-between">
        <span>
          {t('obs.notifications.title')} {pending > 0 && <Badge tone="danger" dot>{t('obs.notifications.pending', { n: pending })}</Badge>}
        </span>
        {matchId && <Checkbox label={t('obs.notifications.onlyMatch')} checked={onlyMatch} onChange={(e) => setOnlyMatch(e.target.checked)} />}
      </div>
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <div className="subtle">{t('obs.notifications.empty')}</div>
      ) : (
        <div className="obs-ntf__list">
          {items.map((n) => (
            <NotificationItem
              key={n.id}
              notification={n}
              canAcknowledge={canAcknowledge}
              acknowledging={ackId === n.id}
              onAcknowledge={onAcknowledge}
              showCategory
            />
          ))}
        </div>
      )}
    </section>
  );
}
