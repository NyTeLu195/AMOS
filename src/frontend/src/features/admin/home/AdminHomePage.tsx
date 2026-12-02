import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NAV_ITEMS } from '@/app/navigation';
import { Card, ConnectionIndicator, Icon, PageHeader } from '@/components/ui';
import { useAuth, useMe } from '@/features/auth/AuthProvider';
import { useFormat, useLabels } from '@/i18n/helpers';
import { onServerClockChange, serverNow, serverOffsetMs } from '@/lib/time/serverClock';

/** Admin / Referee Lead workspace home: shortcuts filtered by permission + system status. */
export default function AdminHomePage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const me = useMe();
  const labels = useLabels();
  const fmt = useFormat();
  const [now, setNow] = useState(serverNow());
  const [offset, setOffset] = useState(serverOffsetMs());

  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), 1000);
    const off = onServerClockChange(() => setOffset(serverOffsetMs()));
    return () => {
      window.clearInterval(id);
      off();
    };
  }, []);

  const tiles = NAV_ITEMS.filter((i) => i.key !== 'adminHome' && can(i.requirement));

  return (
    <div className="page">
      <PageHeader
        title={t('admin.home.title')}
        subtitle={t('admin.home.subtitle', { name: me.displayName, roles: me.roles.map(labels.role).join(', ') })}
      />
      <Card title={t('admin.home.system')}>
        <dl className="kv">
          <dt>{t('admin.home.realtime')}</dt>
          <dd>
            <ConnectionIndicator />
          </dd>
          <dt>{t('admin.home.serverTime')}</dt>
          <dd>
            <span className="mono">{fmt.time(now)}</span>{' '}
            <span className="subtle">{t('admin.home.clockOffset', { seconds: (offset / 1000).toFixed(1) })}</span>
          </dd>
        </dl>
      </Card>
      <section className="stack-sm">
        <h2 className="card__title">{t('admin.home.quickLinks')}</h2>
        <div className="tiles">
          {tiles.map((item) => (
            <Link key={item.key} to={item.path} className="tile">
              <span className="tile__icon">
                <Icon name={item.icon} size={18} />
              </span>
              <span>
                <span className="tile__title">{t(`nav.${item.key}`)}</span>
                <span className="tile__description" style={{ display: 'block' }}>
                  {t(`modules.${item.key}`)}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
