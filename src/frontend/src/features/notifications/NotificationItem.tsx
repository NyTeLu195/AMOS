import { useTranslation } from 'react-i18next';
import { Badge, Button, Icon } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { useNotificationText } from './messages';
import { NotificationText } from './NotificationText';
import type { NotificationDto } from './types';

/** DB timestamps are UTC but serialized without a zone designator. */
function asUtc(iso: string | null): string | null {
  if (!iso) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

/** One notification line: severity icon, translated message, time/category, acknowledgement state/action. */
export function NotificationItem({
  notification: n,
  canAcknowledge,
  acknowledging,
  onAcknowledge,
  highlight,
  showCategory,
}: {
  notification: NotificationDto;
  canAcknowledge: boolean;
  acknowledging?: boolean;
  onAcknowledge?: (n: NotificationDto) => void;
  /** Visually mark as new (was unread when the list was opened). */
  highlight?: boolean;
  showCategory?: boolean;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const labels = useNotificationText();
  const severity = n.severity.toLowerCase();
  const needsAck = n.requiresAcknowledgement && !n.acknowledgedAt;

  return (
    <div className={`ntf-item ntf-item--${severity}${highlight || !n.readAt ? ' ntf-item--unread' : ''}`}>
      <span className="ntf-item__icon" aria-hidden="true">
        <Icon name={n.severity === 'Info' ? 'info' : 'alert'} />
      </span>
      <div className="ntf-item__body">
        <div className="ntf-item__text">
          <span className="sr-only">{labels.severity(n.severity)}: </span>
          <NotificationText messageKey={n.messageKey} parameters={n.parameters} matchId={n.matchId} />
        </div>
        <div className="ntf-item__meta">
          <span>{fmt.dateTime(asUtc(n.createdAt))}</span>
          {showCategory && <span>· {labels.category(n.category)}</span>}
          {n.severity !== 'Info' && (
            <Badge tone={n.severity === 'Critical' ? 'danger' : 'warning'}>{labels.severity(n.severity)}</Badge>
          )}
          {n.requiresAcknowledgement &&
            (n.acknowledgedAt ? (
              <Badge tone="success" title={fmt.dateTime(asUtc(n.acknowledgedAt))}>
                {t('notificationCenter.acknowledged')}
              </Badge>
            ) : (
              <Badge tone="danger" dot>
                {t('notificationCenter.ackRequired')}
              </Badge>
            ))}
        </div>
      </div>
      {needsAck && canAcknowledge && onAcknowledge && (
        <div className="ntf-item__actions">
          <Button size="sm" variant="primary" icon="check" loading={acknowledging} onClick={() => onAcknowledge(n)}>
            {t('notificationCenter.acknowledge')}
          </Button>
        </div>
      )}
    </div>
  );
}
