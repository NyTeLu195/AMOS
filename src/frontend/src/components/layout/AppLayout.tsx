import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { ConnectionIndicator } from '@/components/ui/ConnectionIndicator';
import { Alert } from '@/components/ui/States';
import { useRealtimeState } from '@/lib/realtime/RealtimeProvider';
import { readString, StorageKeys, writeString } from '@/lib/storage';
import { FullscreenToggle } from './FullscreenToggle';
import { LanguageSwitcher } from './LanguageSwitcher';
import { NotificationBell, NotificationsListener } from '@/features/notifications';
import { MatchAutoJoin } from '@/features/team-workspace/MatchAutoJoin';
import { ServerClock } from './ServerClock';
import { Sidebar } from './Sidebar';
import { UserMenu } from './UserMenu';

const NARROW_QUERY = '(max-width: 1023px)';

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

/** Authenticated shell: permission-filtered sidebar, top bar with realtime status, language, notifications, account. */
export function AppLayout() {
  const { t } = useTranslation();
  const narrow = useIsNarrow();
  const location = useLocation();
  const realtimeState = useRealtimeState();
  const [collapsedPref, setCollapsedPref] = useState(() => readString(localStorage, StorageKeys.sidebarCollapsed) === '1');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Tablet: the sidebar is an overlay drawer, closed after navigation.
  useEffect(() => setDrawerOpen(false), [location.pathname]);

  const toggle = () => {
    if (narrow) {
      setDrawerOpen((o) => !o);
    } else {
      setCollapsedPref((c) => {
        writeString(localStorage, StorageKeys.sidebarCollapsed, c ? '0' : '1');
        return !c;
      });
    }
  };

  const stale = realtimeState === 'reconnecting' || realtimeState === 'disconnected';
  const collapsed = narrow ? false : collapsedPref;

  return (
    <div className={`shell${collapsed ? ' shell--collapsed' : ''}${narrow ? ' shell--narrow' : ''}${drawerOpen ? ' shell--drawer-open' : ''}`}>
      <Sidebar collapsed={collapsed} onNavigate={narrow ? () => setDrawerOpen(false) : undefined} />
      {narrow && drawerOpen && <div className="shell__scrim" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
      <div className="shell__main">
        <header className="topbar">
          <Button variant="ghost" size="sm" iconOnly icon="menu" label={t('nav.toggleSidebar')} onClick={toggle} />
          <div className="grow" />
          <ServerClock />
          <ConnectionIndicator compact={narrow} />
          <FullscreenToggle />
          <LanguageSwitcher compact={narrow} />
          <NotificationBell />
          <UserMenu />
        </header>
        <NotificationsListener />
        <MatchAutoJoin />
        <main className="content" id="main">
          {stale && (
            <div className="content__banner">
              <Alert tone="warning">{t('ui.states.stale')}</Alert>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
