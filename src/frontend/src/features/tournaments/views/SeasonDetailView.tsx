import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ErrorState, LoadingState, PageHeader, Tabs, useToast } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { SeasonOverview } from '@/features/competition/overview/SeasonOverview';
import { useDateFormat } from '@/features/teams/components/shared';
import { SeasonVenuesPanel } from '@/features/venues/SeasonVenuesPanel';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useEffectiveSettings, useRoster, useSeason, useSeasonTeams, useStages, useSystemDefault, useTournament } from '../api';
import { SeasonFormModal } from '../components/forms';
import { tournamentStatusTone, useTournamentLabels } from '../labels';
import type { SeasonRequest } from '../types';
import { RosterTab } from './RosterTab';
import { SeasonTeamsTab } from './SeasonTeamsTab';
import { SeasonTransfersTab } from './SeasonTransfersTab';
import { SettingsLevelPanel } from './SettingsLevelPanel';
import { StagesTab } from './StagesTab';

const TABS = ['competition', 'overview', 'settings', 'stages', 'venues', 'teams', 'roster', 'transfers'] as const;
type Tab = (typeof TABS)[number];

export function SeasonDetailView() {
  const { tournamentId = '', seasonId = '' } = useParams();
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const date = useDateFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  // The competition overview reads standings / brackets (Standings.View).
  const tabs = TABS.filter((id) => id !== 'competition' || hasPermission(Permissions.StandingsView));
  const firstTab = tabs[0];
  const [params, setParams] = useSearchParams();
  const tab = (tabs as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : firstTab;
  const [editing, setEditing] = useState(false);

  const tournament = useTournament(tournamentId);
  const season = useSeason(seasonId);
  const teams = useSeasonTeams(seasonId);
  const stages = useStages(seasonId);
  const roster = useRoster(seasonId, undefined, false);
  const systemDefault = useSystemDefault(tab === 'settings');
  const effective = useEffectiveSettings(seasonId, undefined, tab === 'settings');

  const update = useInvalidatingMutation((body: SeasonRequest) => tournamentsApi.updateSeason(seasonId, body), [tournamentKeys.all]);
  const saveSettings = useInvalidatingMutation(
    ({ settings, reason }: { settings: Parameters<typeof tournamentsApi.updateSeasonSettings>[1]; reason: string }) =>
      tournamentsApi.updateSeasonSettings(seasonId, settings, reason),
    [tournamentKeys.season(seasonId), tournamentKeys.seasons(tournamentId), ['tournaments', 'effective', seasonId]],
  );

  if (season.isLoading) return <LoadingState />;
  if (season.error || !season.data) return <ErrorState error={season.error} onRetry={() => void season.refetch()} />;
  const s = season.data;
  const overrideCount = s.settings ? Object.values(s.settings).filter((x) => x !== null && x !== undefined).length : 0;

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/tournaments">{t('nav.tournaments')}</Link>
        <span aria-hidden="true">/</span>
        <Link to={`/tournaments/${tournamentId}?tab=seasons`}>{tournament.data?.name ?? '…'}</Link>
        <span aria-hidden="true">/</span>
        <span>{s.name}</span>
      </div>
      <PageHeader
        title={s.name}
        subtitle={
          <span className="row">
            <span className="mono">{s.code}</span>
            <Badge tone={tournamentStatusTone(s.status)} dot>
              {labels.seasonStatus(s.status)}
            </Badge>
            <Badge tone="info">{labels.managementMode(s.managementMode)}</Badge>
          </span>
        }
        actions={
          canManage && (
            <Button icon="edit" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
          )
        }
      />
      <Tabs
        items={tabs.map((id) => ({ id, label: id === 'venues' ? t('venues.season.tab') : t(`tournaments.season.tabs.${id}`) }))}
        value={tab}
        onChange={(id) => setParams(id === firstTab ? {} : { tab: id }, { replace: true })}
      />

      {tab === 'competition' && (
        <SeasonOverview
          seasonId={seasonId}
          stageId={params.get('stage') ?? undefined}
          onStageChange={(id) =>
            setParams(
              (p) => {
                const next = new URLSearchParams(p);
                next.set('stage', id);
                return next;
              },
              { replace: true },
            )
          }
        />
      )}

      {tab === 'overview' && (
        <>
          <div className="stat-tiles">
            <button type="button" className="stat-tile" onClick={() => setParams({ tab: 'teams' }, { replace: true })}>
              <span className="stat-tile__value">{teams.data?.length ?? '…'}</span>
              <span className="stat-tile__label">{t('tournaments.season.tabs.teams')}</span>
            </button>
            <button type="button" className="stat-tile" onClick={() => setParams({ tab: 'roster' }, { replace: true })}>
              <span className="stat-tile__value">{roster.data?.length ?? '…'}</span>
              <span className="stat-tile__label">{t('tournaments.season.rosterMembers')}</span>
            </button>
            <button type="button" className="stat-tile" onClick={() => setParams({ tab: 'stages' }, { replace: true })}>
              <span className="stat-tile__value">{stages.data?.length ?? '…'}</span>
              <span className="stat-tile__label">{t('tournaments.season.tabs.stages')}</span>
            </button>
            <button type="button" className="stat-tile" onClick={() => setParams({ tab: 'settings' }, { replace: true })}>
              <span className="stat-tile__value">{overrideCount}</span>
              <span className="stat-tile__label">{t('tournaments.season.overriddenSettings')}</span>
            </button>
          </div>
          <Card title={t('tournaments.season.info')}>
            <dl className="kv">
              <dt>{t('tournaments.fields.code')}</dt>
              <dd className="mono">{s.code}</dd>
              <dt>{t('tournaments.fields.name')}</dt>
              <dd>{s.name}</dd>
              <dt>{t('tournaments.fields.startDate')}</dt>
              <dd>{date(s.startDate)}</dd>
              <dt>{t('tournaments.fields.endDate')}</dt>
              <dd>{date(s.endDate)}</dd>
              <dt>{t('fields.status')}</dt>
              <dd>{labels.seasonStatus(s.status)}</dd>
              <dt>{t('tournaments.fields.managementMode')}</dt>
              <dd>
                <div>{labels.managementMode(s.managementMode)}</div>
                <div className="subtle">{labels.managementModeHint(s.managementMode)}</div>
              </dd>
            </dl>
          </Card>
        </>
      )}

      {tab === 'settings' && (
        <SettingsLevelPanel
          level="season"
          saved={s.settings}
          inherited={systemDefault}
          effective={effective}
          canEdit={canManage}
          onSave={(settings, reason) => saveSettings.mutateAsync({ settings, reason })}
        />
      )}
      {tab === 'stages' && <StagesTab tournamentId={tournamentId} seasonId={seasonId} />}
      {tab === 'venues' && <SeasonVenuesPanel seasonId={seasonId} canEdit={canManage} />}
      {tab === 'teams' && <SeasonTeamsTab seasonId={seasonId} />}
      {tab === 'roster' && <RosterTab seasonId={seasonId} />}
      {tab === 'transfers' && <SeasonTransfersTab seasonId={seasonId} />}

      <SeasonFormModal
        open={editing}
        season={s}
        onClose={() => setEditing(false)}
        onSubmit={async (body) => {
          await update.mutateAsync(body);
          toast.success(t('tournaments.seasons.updated', { name: body.name }));
        }}
      />
    </div>
  );
}
