import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '@/i18n/helpers';
import { serverNow } from '@/lib/time/serverClock';

/** Server time (ticks locally, corrected by the measured offset). Operators coordinate on server time. */
export function ServerClock() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span className="server-clock mono" title={t('admin.home.serverTime')}>
      {fmt.time(now)}
    </span>
  );
}
