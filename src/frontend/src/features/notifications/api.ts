import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { PagedResult } from '@/lib/api/types';
import type { AcknowledgementStatusDto, NotificationDto } from './types';

/** Typed client + React Query hooks for /api/notifications (Amos.Modules.Notifications/Notifications.cs). */

export interface NotificationListParams {
  unreadOnly?: boolean;
  page: number;
  pageSize: number;
}

export interface AcknowledgementParams {
  matchId?: string | null;
  /** 1–200, default 50 (most recent notifications that require acknowledgement). */
  take?: number;
}

export const notificationKeys = {
  all: ['notifications'] as const,
  listRoot: ['notifications', 'list'] as const,
  list: (p: NotificationListParams) => ['notifications', 'list', p] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
  acknowledgementsRoot: ['notifications', 'acknowledgements'] as const,
  acknowledgements: (p: AcknowledgementParams) => ['notifications', 'acknowledgements', p.matchId ?? null, p.take ?? 50] as const,
};

export const notificationsApi = {
  /** Current user's notifications, newest first. `unreadOnly` = not read OR (requires ack AND not acknowledged). */
  list: (p: NotificationListParams) =>
    api.get<PagedResult<NotificationDto>>('/api/notifications', { unreadOnly: p.unreadOnly || undefined, page: p.page, pageSize: p.pageSize }),
  /** Count of notifications with ReadAt = null. */
  unreadCount: () => api.get<{ count: number }>('/api/notifications/unread-count'),
  /** Explicit client delivery confirmation (§37.2). Idempotent; unknown ids are ignored. */
  markDelivered: (ids: string[]) => api.post('/api/notifications/delivered', { ids }),
  markRead: (id: string) => api.post(`/api/notifications/${id}/read`),
  /** Notifications.Acknowledge. 400 NOTIFICATION_ACK_NOT_REQUIRED when the notification does not need it; idempotent. */
  acknowledge: (id: string) => api.post(`/api/notifications/${id}/acknowledge`),
  /** Notifications.Monitor: acknowledgement state per recipient account (Referee view, §37.1). */
  acknowledgements: (p: AcknowledgementParams) =>
    api.get<AcknowledgementStatusDto[]>('/api/notifications/acknowledgements', { matchId: p.matchId ?? undefined, take: p.take }),
};

// ------------------------------------------------------------------ Query hooks

export function useNotifications(p: NotificationListParams, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: notificationKeys.list(p),
    queryFn: () => notificationsApi.list(p),
    placeholderData: keepPreviousData,
    enabled: options?.enabled ?? true,
  });
}

/** Unread badge. Realtime events invalidate it; the slow poll is only a safety net. */
export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: notificationKeys.unreadCount,
    queryFn: notificationsApi.unreadCount,
    select: (r) => r.count,
    enabled,
    refetchInterval: 60_000,
  });
}

/**
 * OBS acknowledgement status (requires Notifications.Monitor). Used by the Referee workspace to warn about
 * pending acknowledgements; it never blocks operations (§37.1). Kept fresh by `notification.created` /
 * `notification.acknowledged` (see NotificationsListener) plus a slow poll.
 */
export function useAcknowledgements(p: AcknowledgementParams, options?: { enabled?: boolean; refetchInterval?: number | false }) {
  return useQuery({
    queryKey: notificationKeys.acknowledgements(p),
    queryFn: () => notificationsApi.acknowledgements(p),
    enabled: options?.enabled ?? true,
    refetchInterval: options?.refetchInterval ?? 30_000,
    placeholderData: keepPreviousData,
  });
}

/** Invalidates every notification query (list, badge, acknowledgement monitors). */
export function useInvalidateNotifications() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: notificationKeys.all });
}

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(ids.map((id) => notificationsApi.markRead(id)));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useAcknowledge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => notificationsApi.acknowledge(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

export function useMarkDelivered() {
  return useMutation({ mutationFn: (ids: string[]) => notificationsApi.markDelivered(ids) });
}
