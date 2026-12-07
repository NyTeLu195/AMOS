import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useStages } from '../api';
import { StageFormModal } from '../components/forms';
import { useTournamentLabels } from '../labels';
import type { StageDto, StageRequest } from '../types';

export function StagesTab({ tournamentId, seasonId }: { tournamentId: string; seasonId: string }) {
  const { t } = useTranslation();
  const labels = useTournamentLabels();
  const toast = useToast();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.TournamentsManage);
  const [creating, setCreating] = useState(false);

  const stages = useStages(seasonId);
  const create = useInvalidatingMutation((body: StageRequest) => tournamentsApi.createStage(seasonId, body), [tournamentKeys.stages(seasonId)]);
  const link = (s: StageDto) => `/tournaments/${tournamentId}/seasons/${seasonId}/stages/${s.id}`;

  const columns: Column<StageDto>[] = [
    { key: 'order', header: t('tournaments.fields.order'), width: 70, render: (s) => <span className="mono">{s.order}</span> },
    {
      key: 'name',
      header: t('tournaments.fields.name'),
      render: (s) => (
        <span className="row">
          <Link to={link(s)} className="strong">
            {s.name}
          </Link>
          {s.isDefault && <Badge>{t('tournaments.stages.default')}</Badge>}
        </span>
      ),
    },
    { key: 'type', header: t('tournaments.fields.stageType'), sortValue: (s) => labels.stageType(s.type), render: (s) => labels.stageType(s.type) },
    {
      key: 'config',
      header: t('tournaments.seasons.columns.config'),
      sortValue: (s) => (s.settings ? Object.values(s.settings).filter((x) => x !== null && x !== undefined).length : 0),
      render: (s) => {
        const n = s.settings ? Object.values(s.settings).filter((x) => x !== null && x !== undefined).length : 0;
        return n > 0 ? <Badge tone="primary">{t('tournaments.seasons.overrides', { count: n })}</Badge> : <span className="muted">{t('tournaments.stages.inheritsSeason')}</span>;
      },
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (s) => (
        <Button size="sm" variant="ghost" icon="chevronRight" onClick={() => navigate(link(s))}>
          {t('tournaments.stages.open')}
        </Button>
      ),
    },
  ];

  const nextOrder = (stages.data?.reduce((m, s) => Math.max(m, s.order), 0) ?? 0) + 1;

  return (
    <Card
      flush
      title={t('tournaments.season.tabs.stages')}
      subtitle={t('tournaments.stages.subtitle')}
      actions={
        canManage && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {t('tournaments.stages.create')}
          </Button>
        )
      }
    >
      <DataTable
        columns={columns}
        rows={stages.data}
        rowKey={(s) => s.id}
        loading={stages.isLoading}
        error={stages.error}
        onRetry={() => void stages.refetch()}
        empty={<EmptyState icon="flag" title={t('tournaments.stages.empty')} description={t('tournaments.stages.emptyHint')} />}
      />
      <StageFormModal
        open={creating}
        stage={null}
        nextOrder={nextOrder}
        onClose={() => setCreating(false)}
        onSubmit={async (body) => {
          const s = await create.mutateAsync(body);
          toast.success(t('tournaments.stages.created', { name: s.name }));
        }}
      />
    </Card>
  );
}
