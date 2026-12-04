import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button, ConnectionIndicator, EmptyState, ErrorState, LoadingState, PageHeader, Tabs } from '@/components/ui';
import { UPCOMING_MATCH_STATUSES, useCurrentMatch, type MatchStatus } from '@/features/matches';
import { useRealtimeState } from '@/lib/realtime/RealtimeProvider';
import { ObsLiveView } from './components/ObsLiveView';
import { ObsMatchList } from './components/ObsMatchList';
import { ObsNotificationsPanel } from './components/ObsNotificationsPanel';
import './obs.css';

type ObsTab = 'live' | 'history' | 'schedule';
/** Upcoming = scheduled + prepared (a match can be prepared while another is run, ADR-049). */
const UPCOMING: MatchStatus[] = [...UPCOMING_MATCH_STATUSES];
const TABS: ObsTab[] = ['live', 'history', 'schedule'];

/**
 * OBS workspace (§36, §37, §45.3): read-only, high-contrast live view for production monitors. Current match by
 * default (`/api/matches/current`), `?matchId=` to pin another one, history (Completed) and schedule (Scheduled)
 * lists, notification panel with Acknowledge, stale-data banner, presentation (fullscreen) mode.
 */
export default function ObsWorkspacePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const realtime = useRealtimeState();
  const stale = realtime === 'reconnecting' || realtime === 'disconnected';
  const tabParam = params.get('tab') as ObsTab | null;
  const tab: ObsTab = tabParam && TABS.includes(tabParam) ? tabParam : 'live';
  const pinned = params.get('matchId');
  const current = useCurrentMatch();
  const matchId = pinned ?? current.data ?? null;
  const following = !pinned;

  // ---------------------------------------------------------------- presentation / fullscreen
  const containerRef = useRef<HTMLDivElement>(null);
  const [presentation, setPresentation] = useState(false);
  const fullscreenActive = useRef(false);

  const exitPresentation = useCallback(() => {
    setPresentation(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);

  const enterPresentation = () => {
    setPresentation(true);
    const el = containerRef.current;
    if (el?.requestFullscreen) {
      el.requestFullscreen()
        .then(() => {
          fullscreenActive.current = true;
        })
        .catch(() => undefined); // not allowed (e.g. iframe): CSS-only presentation still hides the chrome
    }
  };

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && fullscreenActive.current) {
        fullscreenActive.current = false;
        setPresentation(false); // Esc left fullscreen → leave presentation too
      }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!presentation) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) setPresentation(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [presentation]);

  // ---------------------------------------------------------------- navigation helpers
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const selectMatch = (id: string) => update({ matchId: id, tab: null });
  const followCurrent = () => update({ matchId: null, tab: null });

  const liveContent = () => {
    if (!pinned && current.isLoading) return <LoadingState />;
    if (!pinned && current.error) return <ErrorState error={current.error} onRetry={() => void current.refetch()} />;
    if (!matchId) {
      return (
        <EmptyState
          icon="broadcast"
          title={t('obs.noMatch.title')}
          description={t('obs.noMatch.description')}
          action={
            <div className="row">
              <Button onClick={() => update({ tab: 'schedule' })}>{t('obs.tabs.schedule')}</Button>
              <Button onClick={() => update({ tab: 'history' })}>{t('obs.tabs.history')}</Button>
            </div>
          }
        />
      );
    }
    return <ObsLiveView key={matchId} matchId={matchId} />;
  };

  return (
    <div ref={containerRef} className={`page obs${presentation ? ' obs--presentation' : ''}`}>
      {!presentation && (
        <PageHeader
          title={t('obs.title')}
          subtitle={t('obs.subtitle')}
          actions={
            <>
              <ConnectionIndicator />
              <Button variant="primary" icon="monitor" onClick={enterPresentation}>
                {t('obs.presentation.enter')}
              </Button>
            </>
          }
        />
      )}

      {stale && (
        <div className="obs-stale" role="alert">
          <strong>{t('obs.stale.title')}</strong> {t('obs.stale.description')}
        </div>
      )}

      {presentation ? (
        <div className="obs-presentation__bar">
          <span className="obs-presentation__label">{t('obs.presentation.active')}</span>
          <ConnectionIndicator />
          <Button size="sm" variant="ghost" icon="x" onClick={exitPresentation}>
            {t('obs.presentation.exit')}
          </Button>
        </div>
      ) : (
        <div className="row-between">
          <Tabs
            items={[
              { id: 'live', label: t('obs.tabs.live') },
              { id: 'history', label: t('obs.tabs.history') },
              { id: 'schedule', label: t('obs.tabs.schedule') },
            ]}
            value={tab}
            onChange={(id) => update({ tab: id === 'live' ? null : id })}
          />
          {tab === 'live' && (
            <div className="row">
              {following ? (
                <span className="subtle">{t('obs.followingCurrent')}</span>
              ) : (
                <>
                  <span className="subtle">{t('obs.pinned')}</span>
                  <Button size="sm" icon="broadcast" onClick={followCurrent}>
                    {t('obs.followCurrent')}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {!presentation && pinned && tab === 'live' && current.data && current.data !== pinned && (
        <Alert tone="info">{t('obs.otherActive')}</Alert>
      )}

      {tab === 'live' || presentation ? (
        <div className={`obs-layout${presentation ? ' obs-layout--presentation' : ''}`}>
          <div className="obs-layout__main">{liveContent()}</div>
          <aside className="obs-layout__side">
            <ObsNotificationsPanel matchId={matchId} />
          </aside>
        </div>
      ) : (
        <ObsMatchList key={tab} status={tab === 'history' ? 'Completed' : UPCOMING} onSelect={selectMatch} selectedId={pinned} />
      )}

    </div>
  );
}
