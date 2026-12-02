import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, useToast } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { participantRoots, teamsApi, useTransfers } from '@/features/teams/api';
import { TransferFormModal } from '@/features/teams/components/TransferFormModal';
import { TransfersTable } from '@/features/teams/components/TransfersTable';
import { Permissions } from '@/lib/auth/permissions';
import { useSeasonTeams } from '../api';

/** Transfers involving the season's teams (latest 500 transfers, filtered locally). */
export function SeasonTransfersTab({ seasonId }: { seasonId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canTransfer = hasPermission(Permissions.TransfersManage);
  const [creating, setCreating] = useState(false);

  const teams = useSeasonTeams(seasonId);
  const transfers = useTransfers({});
  const record = useInvalidatingMutation(teamsApi.recordTransfer, participantRoots);

  const rows = useMemo(() => {
    if (!transfers.data || !teams.data) return undefined;
    const ids = new Set(teams.data.map((x) => x.teamId));
    return transfers.data.filter((x) => (x.previousTeamId && ids.has(x.previousTeamId)) || (x.newTeamId && ids.has(x.newTeamId)));
  }, [transfers.data, teams.data]);

  return (
    <Card
      flush
      title={t('tournaments.season.tabs.transfers')}
      subtitle={t('tournaments.transfers.subtitle')}
      actions={
        canTransfer && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {t('teams.transfers.create')}
          </Button>
        )
      }
    >
      <div className="card-pad">
        <Alert tone="info">{t('teams.transfers.rosterNotice')}</Alert>
      </div>
      <TransfersTable rows={rows} loading={transfers.isLoading || teams.isLoading} error={transfers.error ?? teams.error} onRetry={() => void transfers.refetch()} />
      <TransferFormModal
        open={creating}
        onClose={() => setCreating(false)}
        onSubmit={async (body) => {
          const r = await record.mutateAsync(body);
          toast.success(t('teams.transfers.recorded', { name: r.playerName }));
        }}
      />
    </Card>
  );
}
