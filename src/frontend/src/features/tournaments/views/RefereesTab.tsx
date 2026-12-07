import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorAlert, Modal, useToast, type Column } from '@/components/ui';
import { useInvalidatingMutation } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { asUtc, UserPicker } from '@/features/teams/components/shared';
import { useFormat, useLabels } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { tournamentKeys, tournamentsApi, useReferees } from '../api';
import type { RefereeDto } from '../types';

/** Referee assignment (§39.3): a Referee only sees the tournaments assigned to them. */
export function RefereesTab({ tournamentId }: { tournamentId: string }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const core = useLabels();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canAssign = hasPermission(Permissions.RefereesAssign);
  const [assigning, setAssigning] = useState(false);
  const [removing, setRemoving] = useState<RefereeDto | null>(null);

  const query = useReferees(tournamentId);
  const roots = [tournamentKeys.referees(tournamentId)];
  const assign = useInvalidatingMutation((userId: string) => tournamentsApi.assignReferee(tournamentId, userId), roots);
  const unassign = useInvalidatingMutation(({ userId, reason }: { userId: string; reason: string }) => tournamentsApi.unassignReferee(tournamentId, userId, reason), roots);

  const columns: Column<RefereeDto>[] = [
    { key: 'name', header: t('fields.displayName'), sortValue: (r) => r.displayName, render: (r) => <span className="strong">{r.displayName}</span> },
    { key: 'user', header: t('fields.userName'), sortValue: (r) => r.userName, render: (r) => <span className="mono">{r.userName}</span> },
    { key: 'at', header: t('tournaments.referees.assignedAt'), className: 'nowrap', sortValue: (r) => r.assignedAt, render: (r) => fmt.dateTime(asUtc(r.assignedAt)) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (r) =>
        canAssign && (
          <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setRemoving(r)}>
            {t('tournaments.referees.unassign')}
          </Button>
        ),
    },
  ];

  return (
    <Card
      flush
      title={t('tournaments.detail.tabs.referees')}
      subtitle={t('tournaments.referees.subtitle', { role: core.role('Referee') })}
      actions={
        canAssign && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setAssigning(true)}>
            {t('tournaments.referees.assign')}
          </Button>
        )
      }
    >
      <DataTable
        columns={columns}
        rows={query.data}
        rowKey={(r) => r.userId}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={<EmptyState icon="whistle" title={t('tournaments.referees.empty')} />}
      />
      <AssignRefereeModal
        open={assigning}
        excludeIds={query.data?.map((r) => r.userId) ?? []}
        onClose={() => setAssigning(false)}
        onSubmit={async (userId) => {
          await assign.mutateAsync(userId);
          toast.success(t('tournaments.referees.assigned'));
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={t('tournaments.referees.unassignTitle', { name: removing?.displayName })}
        message={t('tournaments.referees.unassignMessage')}
        confirmLabel={t('tournaments.referees.unassign')}
        onClose={() => setRemoving(null)}
        onConfirm={async (reason) => {
          if (!removing) return;
          await unassign.mutateAsync({ userId: removing.userId, reason });
          toast.success(t('tournaments.referees.unassigned', { name: removing.displayName }));
        }}
      />
    </Card>
  );
}

function AssignRefereeModal({
  open,
  excludeIds,
  onClose,
  onSubmit,
}: {
  open: boolean;
  excludeIds: string[];
  onClose: () => void;
  onSubmit: (userId: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const core = useLabels();
  const [userId, setUserId] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setUserId('');
      setSubmitted(false);
      setError(null);
    }
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!userId || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(userId);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('tournaments.referees.assignTitle')}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="assign-referee-form" loading={pending}>
            {t('tournaments.referees.assign')}
          </Button>
        </>
      }
    >
      <form id="assign-referee-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <UserPicker
          role="Referee"
          label={core.role('Referee')}
          value={userId}
          onChange={setUserId}
          excludeIds={excludeIds}
          error={submitted && !userId ? t('validation.required') : undefined}
        />
        <Alert tone="info">{t('tournaments.referees.assignHint')}</Alert>
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
