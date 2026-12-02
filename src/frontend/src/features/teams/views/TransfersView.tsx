import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Select, useToast } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { participantRoots, teamsApi, useTeams, useTransfers } from '../api';
import { TransferFormModal } from '../components/TransferFormModal';
import { TransfersTable } from '../components/TransfersTable';
import { TeamsSectionHeader } from './TeamsSectionHeader';

/** Global transfer list (latest 500, optional team filter) + record transfer (§13). */
export function TransfersView() {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canTransfer = hasPermission(Permissions.TransfersManage);
  const [params, setParams] = useSearchParams();
  const teamId = params.get('teamId') ?? '';
  const [creating, setCreating] = useState(false);

  const teams = useTeams({ page: 1, pageSize: 200 });
  const query = useTransfers({ teamId: teamId || undefined });
  const transfer = useInvalidatingMutation(teamsApi.recordTransfer, participantRoots);

  return (
    <div className="page">
      <TeamsSectionHeader
        actions={
          canTransfer && (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              {t('teams.transfers.create')}
            </Button>
          )
        }
      />
      <Card flush>
        <div className="toolbar">
          <Select
            label={t('teams.fields.team')}
            value={teamId}
            onChange={(e) => setParams(e.target.value ? { teamId: e.target.value } : {}, { replace: true })}
            options={[
              { value: '', label: t('teams.players.allTeams') },
              ...(teams.data?.items ?? []).map((tm) => ({ value: tm.id, label: `${tm.shortName} · ${tm.fullName}` })),
            ]}
          />
          <div className="grow" />
          <span className="subtle">{t('teams.transfers.limitHint')}</span>
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <TransfersTable rows={query.data} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} />
      </Card>
      <TransferFormModal
        open={creating}
        defaultTeamId={teamId || undefined}
        onClose={() => setCreating(false)}
        onSubmit={async (body) => {
          const r = await transfer.mutateAsync(body);
          toast.success(t('teams.transfers.recorded', { name: r.playerName }));
        }}
      />
    </div>
  );
}
