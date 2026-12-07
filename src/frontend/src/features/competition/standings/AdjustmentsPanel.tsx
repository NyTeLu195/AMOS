import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Checkbox, ConfirmDialog, DataTable, ErrorAlert, Input, Modal, Select, TextArea, useToast, type Column } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useSeasonTeams } from '@/features/tournaments/api';
import type { StageDto } from '@/features/tournaments/types';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { competitionApi, useAdjustments, useCompetitionMutation } from '../api';
import { TeamCell } from '../components/TeamCell';
import { signed, teamLabel } from '../labels';
import type { PointAdjustmentDto } from '../types';

/** Ranking Point Adjustments (§32, §34): separate from results and Discipline deductions; revoked, never deleted. */
export function AdjustmentsPanel({ seasonId, stages, stageId }: { seasonId: string; stages: StageDto[]; stageId: string | undefined }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canAdjust = hasPermission(Permissions.StandingsAdjustPoints);
  const query = useAdjustments(seasonId);
  const [showRevoked, setShowRevoked] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<PointAdjustmentDto | null>(null);
  const revoke = useCompetitionMutation(({ id, reason }: { id: string; reason: string }) => competitionApi.revokeAdjustment(id, reason));

  const stageName = (id: string | null) => (id ? stages.find((s) => s.id === id)?.name ?? id.slice(0, 8) : t('competition.adjustments.seasonWide'));
  const rows = (query.data ?? [])
    .filter((a) => showRevoked || !a.revokedAt)
    .filter((a) => !stageId || a.stageId === null || a.stageId === stageId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const columns: Column<PointAdjustmentDto>[] = [
    { key: 'team', header: t('competition.standings.columns.team'), render: (a) => <TeamCell team={a.team} />, sortValue: (a) => teamLabel(a.team) },
    {
      key: 'points',
      header: t('competition.adjustments.points'),
      className: 'num',
      render: (a) => <span className={a.points < 0 ? 'comp-neg' : 'comp-pos'}>{signed(a.points, fmt.number)}</span>,
    },
    { key: 'scope', header: t('competition.adjustments.scope'), render: (a) => stageName(a.stageId), sortValue: (a) => stageName(a.stageId) },
    { key: 'reason', header: t('ui.confirmDialog.reasonLabel'), render: (a) => a.reason },
    { key: 'created', header: t('competition.adjustments.createdAt'), className: 'nowrap', render: (a) => fmt.dateTime(a.createdAt), sortValue: (a) => a.createdAt },
    {
      key: 'status',
      header: t('common.status'),
      sortValue: (a) => (a.revokedAt ? t('competition.adjustments.revoked') : t('competition.adjustments.active')),
      render: (a) =>
        a.revokedAt ? (
          <span>
            <Badge tone="neutral">{t('competition.adjustments.revoked')}</Badge>
            <span className="table__cell-sub">
              {fmt.dateTime(a.revokedAt)}
              {a.revokeReason ? ` · ${a.revokeReason}` : ''}
            </span>
          </span>
        ) : (
          <Badge tone="success">{t('competition.adjustments.active')}</Badge>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (a) =>
        canAdjust && !a.revokedAt ? (
          <Button size="sm" variant="danger-ghost" onClick={() => setRevoking(a)}>
            {t('competition.adjustments.revoke')}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="stack">
      <div className="row-between">
        <Checkbox label={t('competition.adjustments.showRevoked')} checked={showRevoked} onChange={(e) => setShowRevoked(e.target.checked)} />
        {canAdjust && (
          <Button size="sm" variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {t('competition.adjustments.create')}
          </Button>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={query.data ? rows : undefined}
        rowKey={(a) => a.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={t('competition.adjustments.empty')}
        rowClassName={(a) => (a.revokedAt ? 'comp-row--out' : undefined)}
      />
      <AdjustmentFormModal open={creating} seasonId={seasonId} stages={stages} defaultStageId={stageId} onClose={() => setCreating(false)} />
      <ConfirmDialog
        open={!!revoking}
        title={t('competition.adjustments.revokeTitle')}
        message={
          revoking
            ? t('competition.adjustments.revokeMessage', {
                points: signed(revoking.points, fmt.number),
                team: revoking.team.shortName ?? revoking.team.code ?? '',
              })
            : undefined
        }
        confirmLabel={t('competition.adjustments.revoke')}
        onConfirm={async (reason) => {
          await revoke.mutateAsync({ id: revoking!.id, reason });
          toast.success(t('competition.adjustments.revokedToast'));
        }}
        onClose={() => setRevoking(null)}
      />
    </div>
  );
}

function AdjustmentFormModal({
  open,
  seasonId,
  stages,
  defaultStageId,
  onClose,
}: {
  open: boolean;
  seasonId: string;
  stages: StageDto[];
  defaultStageId: string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const teams = useSeasonTeams(open ? seasonId : undefined);
  const create = useCompetitionMutation((body: { teamId: string; stageId: string | null; points: number; reason: string }) =>
    competitionApi.createAdjustment(seasonId, body),
  );
  const [teamId, setTeamId] = useState('');
  const [stageId, setStageId] = useState('');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setTeamId('');
    setStageId(defaultStageId ?? '');
    setPoints('');
    setReason('');
    setTouched(false);
    setError(null);
  }, [open, defaultStageId]);

  const teamOptions = useMemo(
    () => [{ value: '', label: t('competition.scope.choose') }, ...(teams.data ?? []).map((x) => ({ value: x.teamId, label: `${x.shortName} · ${x.fullName}` }))],
    [teams.data, t],
  );
  const n = Number(points.replace(',', '.'));
  const pointsInvalid = points.trim() === '' || !Number.isFinite(n) || n === 0;
  const reasonMissing = reason.trim().length === 0;

  const submit = async () => {
    setTouched(true);
    if (!teamId || pointsInvalid || reasonMissing) return;
    setError(null);
    try {
      await create.mutateAsync({ teamId, stageId: stageId || null, points: n, reason: reason.trim() });
      toast.success(t('competition.adjustments.created'));
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Modal
      open={open}
      title={t('competition.adjustments.create')}
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <div className="form">
        <Select
          label={t('competition.standings.columns.team')}
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          options={teamOptions}
          error={touched && !teamId ? t('validation.required') : undefined}
        />
        <Select
          label={t('competition.adjustments.scope')}
          value={stageId}
          onChange={(e) => setStageId(e.target.value)}
          options={[{ value: '', label: t('competition.adjustments.seasonWide') }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
        />
        <Input
          label={t('competition.adjustments.points')}
          hint={t('competition.adjustments.pointsHint')}
          inputMode="decimal"
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          error={touched && pointsInvalid ? t('errors.RANKING_ADJUSTMENT_POINTS_INVALID') : undefined}
        />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          required
          onChange={(e) => setReason(e.target.value)}
          error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </div>
    </Modal>
  );
}
