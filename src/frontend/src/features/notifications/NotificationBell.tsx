import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, ErrorState, LoadingState, Popover, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { useAcknowledge, useMarkRead, useNotifications, useUnreadCount } from './api';
import { NotificationItem } from './NotificationItem';
import type { NotificationDto } from './types';
import './notifications.css';

const PANEL_SIZE = 20;
/** Route of the full notification history page (NotificationsPage). */
export const NOTIFICATIONS_PATH = '/notifications';

/**
 * Top-bar bell (§37): unread badge from the API, popover with the latest notifications. Opening the popover
 * marks the shown unread notifications as read; notifications that require acknowledgement keep their
 * "acknowledgement required" state until acknowledged (Notifications.Acknowledge).
 */
export function NotificationBell() {
  const { t } = useTranslation();
  const unread = useUnreadCount();
  const count = unread.data ?? 0;

  return (
    <Popover
      width={400}
      trigger={({ toggle, open }) => (
        <span className="bell">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon="bell"
            label={count > 0 ? t('notificationCenter.bellLabelUnread', { count }) : t('topbar.notifications')}
            aria-expanded={open}
            aria-haspopup="dialog"
            onClick={toggle}
          />
          {count > 0 && (
            <span className="bell__badge" aria-hidden="true">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </span>
      )}
    >
      {(close) => <BellPanel onNavigate={close} />}
    </Popover>
  );
}

function BellPanel({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const { hasPermission } = useAuth();
  const canAcknowledge = hasPermission(Permissions.NotificationsAcknowledge);
  const query = useNotifications({ page: 1, pageSize: PANEL_SIZE });
  const markRead = useMarkRead();
  const acknowledge = useAcknowledge();
  const [ackId, setAckId] = useState<string | null>(null);
  // Ids that were unread when the panel opened stay highlighted while it is open.
  const [freshIds, setFreshIds] = useState<ReadonlySet<string>>(() => new Set());
  const markedOnce = useRef(false);

  useEffect(() => {
    if (markedOnce.current || !query.data || query.isPlaceholderData) return;
    markedOnce.current = true;
    const unreadIds = query.data.items.filter((n) => !n.readAt).map((n) => n.id);
    if (unreadIds.length === 0) return;
    setFreshIds(new Set(unreadIds));
    markRead.mutate(unreadIds);
  }, [query.data, query.isPlaceholderData, markRead]);

  const onAcknowledge = async (n: NotificationDto) => {
    setAckId(n.id);
    try {
      await acknowledge.mutateAsync(n.id);
      toast.success(t('notificationCenter.acknowledgedToast'));
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setAckId(null);
    }
  };

  const items = query.data?.items;
  return (
    <div className="ntf-panel" role="dialog" aria-label={t('notifications.title')}>
      <div className="menu__header row-between">
        <strong>{t('notifications.title')}</strong>
        <Link className="btn btn--ghost btn--sm" to={NOTIFICATIONS_PATH} onClick={onNavigate}>
          {t('notificationCenter.viewAll')}
        </Link>
      </div>
      {query.error && !items ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !items ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState icon="bell" title={t('notifications.empty')} description={t('notifications.emptyHint')} />
      ) : (
        <div className="ntf-panel__list">
          {items.map((n) => (
            <NotificationItem
              key={n.id}
              notification={n}
              highlight={freshIds.has(n.id)}
              canAcknowledge={canAcknowledge}
              acknowledging={ackId === n.id}
              onAcknowledge={(x) => void onAcknowledge(x)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
