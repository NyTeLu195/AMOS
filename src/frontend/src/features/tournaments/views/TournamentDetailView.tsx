import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, LoadingState, PageHeader, Tabs, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { asUtc, EntityImage, ImageUploadButton, useDateFormat } from '@/features/teams/components/shared';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useSeasons, useTournament } from '../api';
import { SeasonFormModal, TournamentFormModal } from '../components/forms';
import { tournamentStatusTone, useTournamentLabels } from '../labels';
import type { SeasonDto, TournamentRequest } from '../types';
import { HeroesTab } from './HeroesTab';
import { RefereesTab } from './RefereesTab';
import { ReportSettingsCard } from './ReportSettingsCard';

const TABS = ['overview', 'seasons', 'referees', 'heroes'] as const;
type Tab = (typeof TABS)[number];

export function TournamentDetailView() {
  const { tournamentId = '' } = useParams();
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const fmt = useFormat();
  const date = useDateFormat();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const [editing, setEditing] = useState(false);
  const [creatingSeason, setCreatingSeason] = useState(false);

  const tournament = useTournament(tournamentId);
  const seasons = useSeasons(tournamentId);
  const update = useInvalidatingMutation((body: TournamentRequest) => tournamentsApi.update(tournamentId, body), [tournamentKeys.all]);
  const upload = useInvalidatingMutation((file: File) => tournamentsApi.uploadLogo(tournamentId, file), [tournamentKeys.all]);
  const createSeason = useInvalidatingMutation(
    (body: Parameters<typeof tournamentsApi.createSeason>[1]) => tournamentsApi.createSeason(tournamentId, body),
    [tournamentKeys.seasons(tournamentId), tournamentKeys.playerRosters('')],
  );

  if (tournament.isLoading) return <LoadingState />;
  if (tournament.error || !tournament.data) return <ErrorState error={tournament.error} onRetry={() => void tournament.refetch()} />;
  const tr = tournament.data;

  const seasonColumns: Column<SeasonDto>[] = [
    {
      key: 'name',
      header: t('tournaments.seasons.columns.season'),
      render: (s) => (
        <>
          <Link to={`/tournaments/${tournamentId}/seasons/${s.id}`} className="strong">
            {s.name}
          </Link>
          <div className="table__cell-sub mono">{s.code}</div>
        </>
      ),
    },
    {
      key: 'dates',
      header: t('tournaments.seasons.columns.dates'),
      className: 'nowrap',
      sortValue: (s) => s.startDate,
      render: (s) => `${date(s.startDate)} → ${date(s.endDate)}`,
    },
    { key: 'mode', header: t('tournaments.fields.managementMode'), sortValue: (s) => labels.managementMode(s.managementMode), render: (s) => <Badge tone="info">{labels.managementMode(s.managementMode)}</Badge> },
    {
      key: 'status',
      header: t('fields.status'),
      sortValue: (s) => labels.seasonStatus(s.status),
      render: (s) => (
        <Badge tone={tournamentStatusTone(s.status)} dot>
          {labels.seasonStatus(s.status)}
        </Badge>
      ),
    },
    {
      key: 'config',
      header: t('tournaments.seasons.columns.config'),
      sortValue: (s) => (s.settings ? Object.values(s.settings).filter((x) => x !== null && x !== undefined).length : 0),
      render: (s) => {
        const n = s.settings ? Object.values(s.settings).filter((x) => x !== null && x !== undefined).length : 0;
        return n > 0 ? <Badge tone="primary">{t('tournaments.seasons.overrides', { count: n })}</Badge> : <span className="muted">{t('tournaments.seasons.inheritsDefault')}</span>;
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (s) => (
        <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate(`/tournaments/${tournamentId}/seasons/${s.id}`)}>
          {t('common.details')}
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to="/tournaments">{t('nav.tournaments')}</Link>
        <span aria-hidden="true">/</span>
        <span>{tr.name}</span>
      </div>
      <PageHeader
        title={tr.name}
        subtitle={
          <span className="row">
            <span className="mono">{tr.code}</span>
            <Badge tone={tournamentStatusTone(tr.status)} dot>
              {labels.tournamentStatus(tr.status)}
            </Badge>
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
        items={TABS.map((id) => ({ id, label: t(`tournaments.detail.tabs.${id}`) }))}
        value={tab}
        onChange={(id) => setParams(id === 'overview' ? {} : { tab: id }, { replace: true })}
      />

      {tab === 'overview' && (
        <div className="grid-2">
          <Card
            title={t('tournaments.detail.info')}
            actions={canManage && <ImageUploadButton label={t('tournaments.detail.uploadLogo')} onUpload={(f) => upload.mutateAsync(f)} />}
          >
            <div className="profile">
              <EntityImage path={tr.logoPath} alt={tr.name} size={96} icon="trophy" />
              <dl className="kv">
                <dt>{t('tournaments.fields.code')}</dt>
                <dd className="mono">{tr.code}</dd>
                <dt>{t('tournaments.fields.name')}</dt>
                <dd>{tr.name}</dd>
                <dt>{t('tournaments.fields.shortName')}</dt>
                <dd>{tr.shortName ?? <span className="muted">—</span>}</dd>
                <dt>{t('fields.status')}</dt>
                <dd>{labels.tournamentStatus(tr.status)}</dd>
                <dt>{t('tournaments.list.columns.createdAt')}</dt>
                <dd>{fmt.dateTime(asUtc(tr.createdAt))}</dd>
                <dt>{t('tournaments.fields.description')}</dt>
                <dd className="pre-wrap">{tr.description ?? <span className="muted">—</span>}</dd>
              </dl>
            </div>
          </Card>
          <Card title={t('tournaments.detail.tabs.seasons')} subtitle={t('tournaments.detail.seasonCount', { count: seasons.data?.length ?? 0 })}>
            <div className="stack-sm">
              {(seasons.data ?? []).slice(0, 6).map((s) => (
                <div key={s.id} className="row-between">
                  <Link to={`/tournaments/${tournamentId}/seasons/${s.id}`}>{s.name}</Link>
                  <Badge tone={tournamentStatusTone(s.status)}>{labels.seasonStatus(s.status)}</Badge>
                </div>
              ))}
              {seasons.data?.length === 0 && <span className="muted">{t('tournaments.seasons.empty')}</span>}
              <div>
                <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => setParams({ tab: 'seasons' }, { replace: true })}>
                  {t('tournaments.detail.allSeasons')}
                </Button>
              </div>
            </div>
          </Card>
          <ReportSettingsCard tournament={tr} canManage={canManage} />
        </div>
      )}

      {tab === 'seasons' && (
        <Card
          flush
          title={t('tournaments.detail.tabs.seasons')}
          actions={
            canManage && (
              <Button size="sm" variant="primary" icon="plus" onClick={() => setCreatingSeason(true)}>
                {t('tournaments.seasons.create')}
              </Button>
            )
          }
        >
          <DataTable
            columns={seasonColumns}
            rows={seasons.data}
            rowKey={(s) => s.id}
            loading={seasons.isLoading}
            error={seasons.error}
            onRetry={() => void seasons.refetch()}
            empty={<EmptyState icon="calendar" title={t('tournaments.seasons.empty')} />}
          />
        </Card>
      )}

      {tab === 'referees' && <RefereesTab tournamentId={tournamentId} />}
      {tab === 'heroes' && <HeroesTab tournamentId={tournamentId} />}

      <TournamentFormModal
        open={editing}
        tournament={tr}
        onClose={() => setEditing(false)}
        onSubmit={async (body) => {
          await update.mutateAsync(body);
          toast.success(t('tournaments.list.updated', { name: body.name }));
        }}
      />
      <SeasonFormModal
        open={creatingSeason}
        season={null}
        onClose={() => setCreatingSeason(false)}
        onSubmit={async (body) => {
          const s = await createSeason.mutateAsync(body);
          toast.success(t('tournaments.seasons.created', { name: s.name }));
          navigate(`/tournaments/${tournamentId}/seasons/${s.id}`);
        }}
      />
    </div>
  );
}
