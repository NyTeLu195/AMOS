import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
  useToast,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { useAcknowledge, useMarkRead, useNotifications } from './api';
import { useNotificationText } from './messages';
import { NotificationItem } from './NotificationItem';
import { playCriticalBeep, useSoundEnabled } from './sound';
import { NOTIFICATION_CATEGORIES, NOTIFICATION_SEVERITIES, type NotificationDto } from './types';
import './notifications.css';

const PAGE_SIZE = 50;
type ReadFilter = 'all' | 'unread';
type AckFilter = 'all' | 'pending' | 'done';

/** Notification history (§37 "Notification History"): server paging + unread filter; severity/category/ack filter the loaded page. */
export default function NotificationsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useErrorText();
  const labels = useNotificationText();
  const { hasPermission } = useAuth();
  const canAcknowledge = hasPermission(Permissions.NotificationsAcknowledge);
  const [soundOn, setSoundOn] = useSoundEnabled();

  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [severity, setSeverity] = useState('');
  const [category, setCategory] = useState('');
  const [ackFilter, setAckFilter] = useState<AckFilter>('all');
  const [page, setPage] = useState(1);
  const [ackId, setAckId] = useState<string | null>(null);

  useEffect(() => setPage(1), [readFilter]);

  const query = useNotifications({ unreadOnly: readFilter === 'unread', page, pageSize: PAGE_SIZE });
  const markRead = useMarkRead();
  const acknowledge = useAcknowledge();

  const items = useMemo(() => {
    const list = query.data?.items;
    if (!list) return undefined;
    return list.filter(
      (n) =>
        (!severity || n.severity === severity) &&
        (!category || n.category === category) &&
        (ackFilter === 'all' ||
          (ackFilter === 'pending' && n.requiresAcknowledgement && !n.acknowledgedAt) ||
          (ackFilter === 'done' && n.requiresAcknowledgement && !!n.acknowledgedAt)),
    );
  }, [query.data, severity, category, ackFilter]);

  const unreadOnPage = query.data?.items.filter((n) => !n.readAt).map((n) => n.id) ?? [];
  const clientFiltered = !!severity || !!category || ackFilter !== 'all';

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

  const markPageRead = async () => {
    try {
      await markRead.mutateAsync(unreadOnPage);
      toast.success(t('notificationCenter.page.markedRead', { count: unreadOnPage.length }));
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={t('notifications.title')}
        subtitle={t('notificationCenter.page.subtitle')}
        actions={
          <>
            <Button icon="check" disabled={unreadOnPage.length === 0} loading={markRead.isPending} onClick={() => void markPageRead()}>
              {t('notificationCenter.page.markPageRead')}
            </Button>
            <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
              {t('common.refresh')}
            </Button>
          </>
        }
      />
      <Card flush>
        <div className="toolbar">
          <Select
            label={t('notificationCenter.page.readFilter')}
            value={readFilter}
            onChange={(e) => setReadFilter(e.target.value as ReadFilter)}
            options={[
              { value: 'all', label: t('notificationCenter.page.readAll') },
              { value: 'unread', label: t('notificationCenter.page.readUnread') },
            ]}
          />
          <Select
            label={t('notificationCenter.page.severity')}
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            options={[
              { value: '', label: t('notificationCenter.page.allSeverities') },
              ...NOTIFICATION_SEVERITIES.map((s) => ({ value: s, label: labels.severity(s) })),
            ]}
          />
          <Select
            label={t('notificationCenter.page.category')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            options={[
              { value: '', label: t('notificationCenter.page.allCategories') },
              ...NOTIFICATION_CATEGORIES.map((c) => ({ value: c, label: labels.category(c) })),
            ]}
          />
          <Select
            label={t('notificationCenter.page.ackFilter')}
            value={ackFilter}
            onChange={(e) => setAckFilter(e.target.value as AckFilter)}
            options={[
              { value: 'all', label: t('notificationCenter.page.ackAll') },
              { value: 'pending', label: t('notificationCenter.page.ackPending') },
              { value: 'done', label: t('notificationCenter.page.ackDone') },
            ]}
          />
          <div className="grow" />
          <div className="row ntf-sound">
            <Checkbox label={t('notificationCenter.page.sound')} checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />
            <Button size="sm" variant="ghost" onClick={() => playCriticalBeep(true)}>
              {t('notificationCenter.page.testSound')}
            </Button>
          </div>
        </div>
        {clientFiltered && <div className="ntf-hint subtle">{t('notificationCenter.page.pageFilterHint')}</div>}
        {query.error && !query.data ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !items ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <EmptyState
            icon="bell"
            title={clientFiltered || readFilter === 'unread' ? t('notificationCenter.page.noMatch') : t('notifications.empty')}
            description={clientFiltered || readFilter === 'unread' ? undefined : t('notifications.emptyHint')}
          />
        ) : (
          <div className="ntf-history">
            {items.map((n) => (
              <div key={n.id} className="ntf-history__row">
                <NotificationItem
                  notification={n}
                  showCategory
                  canAcknowledge={canAcknowledge}
                  acknowledging={ackId === n.id}
                  onAcknowledge={(x) => void onAcknowledge(x)}
                />
                {!n.readAt && (
                  <Button size="sm" variant="ghost" onClick={() => markRead.mutate([n.id])}>
                    {t('notificationCenter.markRead')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>
    </div>
  );
}
