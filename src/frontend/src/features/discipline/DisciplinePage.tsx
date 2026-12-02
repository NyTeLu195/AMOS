import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, ErrorState, PageHeader, Select, Tabs, type TabItem } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { useDisciplineRealtime, useMatchList, useSeasons, useTournaments } from './api';
import { CatalogTab } from './tabs/CatalogTab';
import { IncidentsTab } from './tabs/IncidentsTab';
import { PenaltiesTab } from './tabs/PenaltiesTab';
import { ViolationsTab } from './tabs/ViolationsTab';
import { matchLabel, useNameLookup } from './utils';
import './discipline.css';

/** Tournament / season / match scope shared by every tab (kept in the URL query). */
export interface PageFilter {
  tournamentId: string;
  seasonId: string;
  matchId: string;
}

type TabId = 'incidents' | 'violations' | 'penalties' | 'catalog';

/** Incidents, violations, penalties and the penalty catalog (§30–§31). */
export default function DisciplinePage() {
  const tabs = useVisibleTabs();
  if (tabs.length === 0) return <Navigate to="/" replace />;
  return (
    <Routes>
      <Route index element={<Navigate to={tabs[0]} replace />} />
      <Route path=":tab" element={<DisciplineContent tabs={tabs} />} />
      <Route path="*" element={<Navigate to={tabs[0]} replace />} />
    </Routes>
  );
}

function useVisibleTabs(): TabId[] {
  const { hasPermission } = useAuth();
  const tabs: TabId[] = [];
  if (hasPermission(Permissions.IncidentsManage)) tabs.push('incidents');
  if (hasPermission(Permissions.ViolationsRecord)) tabs.push('violations');
  if ([Permissions.PenaltiesWarn, Permissions.PenaltiesRequest, Permissions.PenaltiesManage].some((p) => hasPermission(p))) tabs.push('penalties', 'catalog');
  return tabs;
}

function DisciplineContent({ tabs }: { tabs: TabId[] }) {
  const { t } = useTranslation();
  const { tab } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  useDisciplineRealtime();

  const filter: PageFilter = {
    tournamentId: params.get('tournament') ?? '',
    seasonId: params.get('season') ?? '',
    matchId: params.get('match') ?? '',
  };
  const setFilter = (next: PageFilter) => {
    const p = new URLSearchParams();
    if (next.tournamentId) p.set('tournament', next.tournamentId);
    if (next.seasonId) p.set('season', next.seasonId);
    if (next.matchId) p.set('match', next.matchId);
    setParams(p, { replace: true });
  };

  const tournaments = useTournaments();
  const seasons = useSeasons(filter.tournamentId || undefined);
  const matches = useMatchList({ seasonId: filter.seasonId || undefined });
  const names = useNameLookup(filter.seasonId || undefined, filter.tournamentId || undefined);

  // Default scope: first tournament, then its active (or first) season.
  useEffect(() => {
    if (!filter.tournamentId && tournaments.data && tournaments.data.length > 0) {
      const active = tournaments.data.find((x) => x.status === 'Active') ?? tournaments.data[0];
      setFilter({ tournamentId: active.id, seasonId: '', matchId: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournaments.data, filter.tournamentId]);
  useEffect(() => {
    if (filter.tournamentId && !filter.seasonId && seasons.data && seasons.data.length > 0) {
      const active = seasons.data.find((x) => x.status === 'Active') ?? seasons.data[0];
      setFilter({ ...filter, seasonId: active.id, matchId: '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasons.data, filter.tournamentId, filter.seasonId]);

  if (!tab || !tabs.includes(tab as TabId)) return <Navigate to={`../${tabs[0]}${location.search}`} replace />;

  const items: TabItem[] = tabs.map((id) => ({ id, label: t(`discipline.tabs.${id}`) }));

  return (
    <div className="page discipline">
      <PageHeader title={t('discipline.title')} subtitle={t('discipline.subtitle')} />
      {tournaments.error ? (
        <ErrorState error={tournaments.error} onRetry={() => void tournaments.refetch()} />
      ) : (
        <div className="card discipline-filter">
          <div className="toolbar">
            <Select
              label={t('discipline.scope.tournament')}
              value={filter.tournamentId}
              onChange={(e) => setFilter({ tournamentId: e.target.value, seasonId: '', matchId: '' })}
              options={[
                { value: '', label: t('discipline.scope.choose') },
                ...(tournaments.data ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` })),
              ]}
            />
            <Select
              label={t('discipline.scope.season')}
              value={filter.seasonId}
              disabled={!filter.tournamentId}
              onChange={(e) => setFilter({ ...filter, seasonId: e.target.value, matchId: '' })}
              options={[
                { value: '', label: t('discipline.scope.choose') },
                ...(seasons.data ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` })),
              ]}
            />
            {tab !== 'catalog' && (
              <Select
                label={t('discipline.scope.match')}
                value={filter.matchId}
                disabled={!filter.seasonId}
                onChange={(e) => setFilter({ ...filter, matchId: e.target.value })}
                options={[{ value: '', label: t('discipline.filters.allMatches') }, ...(matches.data ?? []).map((m) => ({ value: m.id, label: matchLabel(m) }))]}
              />
            )}
          </div>
        </div>
      )}
      {tournaments.data && tournaments.data.length === 0 && <Alert tone="info">{t('discipline.filters.noTournaments')}</Alert>}
      <Tabs items={items} value={tab} onChange={(id) => navigate(`../${id}${location.search}`)} />
      {tab === 'incidents' && <IncidentsTab filter={filter} names={names} />}
      {tab === 'violations' && <ViolationsTab filter={filter} names={names} />}
      {tab === 'penalties' && <PenaltiesTab filter={filter} names={names} />}
      {tab === 'catalog' && <CatalogTab filter={filter} />}
    </div>
  );
}
