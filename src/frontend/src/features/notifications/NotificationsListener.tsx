import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import { notificationKeys, notificationsApi } from './api';
import { formatNotificationMessage, severityToastTone } from './messages';
import { playCriticalBeep } from './sound';
import {
  NotificationRealtimeEvents,
  type NotificationAcknowledgedEvent,
  type NotificationCreatedEvent,
} from './types';

const TOAST_MS: Record<string, number> = { Info: 5000, Important: 8000, Critical: 15000 };

/**
 * Mount once inside the authenticated layout (renders nothing):
 * - `notification.created` → toast (tone by severity, Acknowledge button when required), beep for Critical,
 *   explicit delivery confirmation (POST /delivered), invalidate notification queries;
 * - `notification.acknowledged` → invalidate (bell, history, Referee acknowledgement monitor);
 * - on sign-in, confirms delivery of notifications that arrived while this account was offline.
 */
export function NotificationsListener() {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const { me, hasPermission } = useAuth();
  const canAcknowledge = hasPermission(Permissions.NotificationsAcknowledge);
  const seen = useRef(new Set<string>());

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all });

  // Delivery confirmation for notifications created while no device of this account was connected.
  const userId = me?.id;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void notificationsApi
      .list({ unreadOnly: true, page: 1, pageSize: 200 })
      .then((page) => {
        const ids = page.items.filter((n) => !n.deliveredAt).map((n) => n.id);
        if (!cancelled && ids.length > 0) return notificationsApi.markDelivered(ids);
      })
      .catch((error) => console.warn('Notification delivery confirmation failed', error));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useRealtimeEvent(NotificationRealtimeEvents.created, (raw) => {
    const n = raw as NotificationCreatedEvent;
    if (!n?.id || seen.current.has(n.id)) return;
    seen.current.add(n.id);
    if (seen.current.size > 500) seen.current = new Set(Array.from(seen.current).slice(-200));

    void notificationsApi
      .markDelivered([n.id])
      .catch((error) => console.warn('Notification delivery confirmation failed', error))
      .finally(invalidate);

    if (n.severity === 'Critical') playCriticalBeep();
    const message = formatNotificationMessage(t, n.messageKey, n.parameters);
    const needsAck = n.requiresAcknowledgement && canAcknowledge;
    toast.show(
      needsAck ? (
        <div className="ntf-toast">
          <span>{message}</span>
          <Button
            size="sm"
            variant="primary"
            icon="check"
            onClick={(e) => {
              const button = e.currentTarget;
              button.disabled = true;
              notificationsApi
                .acknowledge(n.id)
                .then(() => toast.success(t('notificationCenter.acknowledgedToast')))
                .catch((error) => {
                  button.disabled = false;
                  toast.error(errorText(error));
                })
                .finally(invalidate);
            }}
          >
            {t('notificationCenter.acknowledge')}
          </Button>
        </div>
      ) : (
        message
      ),
      severityToastTone(n.severity),
      TOAST_MS[n.severity] ?? 5000,
    );
  });

  useRealtimeEvent(NotificationRealtimeEvents.acknowledged, (raw) => {
    const e = raw as NotificationAcknowledgedEvent;
    if (e?.notificationId) invalidate();
  });

  return null;
}
