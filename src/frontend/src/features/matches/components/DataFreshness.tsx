import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Icon } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import { serverNow } from '@/lib/time/serverClock';
import type { DataFreshness } from '../types';

export interface DataFreshnessBannerProps {
  freshness: DataFreshness | null | undefined;
  /** Larger text for production monitors (OBS). */
  prominent?: boolean;
}

/**
 * §41.3 Remote OBS / Cloud viewers: the live snapshot is a replica of a venue Local Server. Stale → prominent warning
 * ("not realtime"); otherwise a small neutral "synchronized from …" indicator. Renders nothing for authoritative data.
 */
export function DataFreshnessBanner({ freshness, prominent }: DataFreshnessBannerProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [now, setNow] = useState(() => serverNow());
  const active = !!freshness;
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(serverNow()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  if (!freshness) return null;
  const node = freshness.nodeName ?? t('matches.freshness.unknownNode');

  if (freshness.stale) {
    const message = freshness.lastSyncedAt
      ? t('matches.freshness.stale', { time: fmt.dateTime(freshness.lastSyncedAt), relative: fmt.relative(freshness.lastSyncedAt, now) })
      : t('matches.freshness.staleNever');
    return (
      <div className={`data-freshness data-freshness--stale${prominent ? ' data-freshness--prominent' : ''}`}>
        <Alert tone="danger" detail={t('matches.freshness.staleDetail', { node, seconds: freshness.staleAfterSeconds })}>
          <strong>{message}</strong>
        </Alert>
      </div>
    );
  }

  return (
    <div className="data-freshness data-freshness--ok" role="status" title={freshness.lastSyncedAt ? fmt.dateTime(freshness.lastSyncedAt) : undefined}>
      <Icon name="cloud" size={14} />
      <span>
        {t('matches.freshness.synced', {
          node,
          relative: freshness.lastSyncedAt ? fmt.relative(freshness.lastSyncedAt, now) : t('common.never'),
        })}
      </span>
    </div>
  );
}
