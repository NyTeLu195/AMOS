import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Checkbox, ErrorState, LoadingState, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { useAcknowledge, useNotifications } from './api';
import { NotificationItem } from './NotificationItem';
import type { NotificationDto } from './types';
import './notifications.css';

export interface MatchNotificationsPanelProps {
  /** Current match: "This match only" filter (on by default). */
  matchId: string | null;
  /** Only these categories (OBS); items still awaiting acknowledgement are always listed. Default: all. */
  categories?: ReadonlySet<string>;
  className?: string;
}

/**
 * Notification panel of the live workspaces (OBS, teams — ADR-044): items that require acknowledgement first (with the
 * Acknowledge button), then the recent ones. Kept fresh by the global NotificationsListener
 * (`notification.created` / `notification.acknowledged`).
 */
export function MatchNotificationsPanel({ matchId, categories, className }: MatchNotificationsPanelProps) {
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
    const relevant = categories ? all.filter((n) => categories.has(n.category) || needsAck(n)) : all;
    // Notifications awaiting acknowledgement always show, even of another match (e.g. a match prepared while
    // this one is played, ADR-049).
    const scoped = onlyMatch && matchId ? relevant.filter((n) => n.matchId === matchId || needsAck(n)) : relevant;
    return [...scoped.filter(needsAck), ...scoped.filter((n) => !needsAck(n))].slice(0, 50);
  }, [query.data, onlyMatch, matchId, categories]);
  const pending = items.filter((n) => n.requiresAcknowledgement && !n.acknowledgedAt).length;

  const onAcknowledge = (n: NotificationDto) => {
    setAckId(n.id);
    acknowledge.mutate(n.id, {
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setAckId(null),
    });
  };

  return (
    <section className={`ntf-panel${className ? ` ${className}` : ''}`}>
      <div className="ntf-panel__title">
        <span>
          {t('notificationCenter.panel.title')}{' '}
          {pending > 0 && (
            <Badge tone="danger" dot>
              {t('notificationCenter.panel.pending', { n: pending })}
            </Badge>
          )}
        </span>
        {matchId && <Checkbox label={t('notificationCenter.panel.onlyMatch')} checked={onlyMatch} onChange={(e) => setOnlyMatch(e.target.checked)} />}
      </div>
      {query.isLoading ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <div className="subtle">{t('notificationCenter.panel.empty')}</div>
      ) : (
        <div className="ntf-panel__list">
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
