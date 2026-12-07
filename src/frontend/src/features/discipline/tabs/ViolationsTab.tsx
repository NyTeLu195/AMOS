import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, DataTable, EmptyState, ErrorAlert, Modal, Select, TextArea, useToast, type Column } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { disciplineApi, disciplineKeys, useInvalidatingMutation, useViolations } from '../api';
import { EvidenceList } from '../components/EvidenceField';
import { CreatePenaltyDialog } from '../CreatePenaltyDialog';
import { SEVERITY_TONE, tone, useDisciplineLabels, VIOLATION_STATUS_TONE } from '../labels';
import { RecordViolationDialog } from '../RecordViolationDialog';
import { SEVERITIES, VIOLATION_STATUSES, type ViolationDto, type ViolationStatus } from '../types';
import { useDateFormat, type NameLookup } from '../utils';
import type { PageFilter } from '../DisciplinePage';

/** Violation records (§31.1): record, list, status (Lead/Admin), issue a penalty for a violation. */
export function ViolationsTab({ filter, names }: { filter: PageFilter; names: NameLookup }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const date = useDateFormat();
  const { hasPermission } = useAuth();
  const canRecord = hasPermission(Permissions.ViolationsRecord);
  const canManagePenalties = hasPermission(Permissions.PenaltiesManage);
  const canPenalize = canManagePenalties || hasPermission(Permissions.PenaltiesRequest) || hasPermission(Permissions.PenaltiesWarn);
  const [status, setStatus] = useState('');
  const query = useViolations({ seasonId: filter.seasonId, matchId: filter.matchId || undefined }, !!filter.seasonId);
  const rows = query.data?.filter((v) => !status || v.status === status);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<ViolationDto | null>(null);
  const [penalize, setPenalize] = useState<ViolationDto | null>(null);
  const [changing, setChanging] = useState<ViolationDto | null>(null);

  const columns: Column<ViolationDto>[] = [
    { key: 'reportedAt', header: t('discipline.violations.columns.reportedAt'), render: (v) => <span className="nowrap">{date(v.reportedAt)}</span> },
    {
      key: 'type',
      header: t('discipline.violations.columns.type'),
      sortValue: (v) => v.violationType,
      render: (v) => (
        <>
          {v.violationType}
          {v.ruleReference && <div className="table__cell-sub">{t('discipline.violations.rule', { rule: v.ruleReference })}</div>}
        </>
      ),
    },
    {
      key: 'target',
      header: t('discipline.violations.columns.target'),
      sortValue: (v) => names.team(v.teamId),
      render: (v) => (
        <>
          {names.team(v.teamId) || '—'}
          {v.playerId && <div className="table__cell-sub">{names.player(v.playerId)}</div>}
        </>
      ),
    },
    { key: 'match', header: t('discipline.scope.match'), sortValue: (v) => names.match(v.matchId), render: (v) => <span className="mono">{names.match(v.matchId) || '—'}</span> },
    { key: 'severity', header: t('discipline.fields.severity'), sortValue: (v) => SEVERITIES.indexOf(v.severity), render: (v) => <Badge tone={tone(SEVERITY_TONE, v.severity)}>{labels.severity(v.severity)}</Badge> },
    { key: 'status', header: t('common.status'), sortValue: (v) => labels.violationStatus(v.status), render: (v) => <Badge tone={tone(VIOLATION_STATUS_TONE, v.status)}>{labels.violationStatus(v.status)}</Badge> },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (v) => (
        <div className="row">
          <Button size="sm" variant="ghost" icon="eye" onClick={() => setDetail(v)}>
            {t('common.details')}
          </Button>
          {canPenalize && v.status !== 'Dismissed' && v.status !== 'Closed' && (
            <Button size="sm" variant="ghost" icon="gavel" onClick={() => setPenalize(v)}>
              {t('discipline.violations.issuePenalty')}
            </Button>
          )}
          {canManagePenalties && (
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setChanging(v)}>
              {t('discipline.violations.changeStatus')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <Card
      flush
      title={t('discipline.tabs.violations')}
      actions={
        canRecord && (
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)} disabled={!filter.seasonId}>
            {t('discipline.violations.create')}
          </Button>
        )
      }
    >
      <div className="toolbar">
        <Select
          label={t('common.status')}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[{ value: '', label: t('discipline.filters.allStatuses') }, ...VIOLATION_STATUSES.map((s) => ({ value: s, label: labels.violationStatus(s) }))]}
        />
      </div>
      <DataTable
        columns={columns}
        rows={filter.seasonId ? rows : []}
        rowKey={(v) => v.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={<EmptyState title={filter.seasonId ? t('discipline.violations.empty') : t('discipline.filters.selectSeason')} />}
      />

      <RecordViolationDialog
        open={creating}
        onClose={() => setCreating(false)}
        lockScope={false}
        context={{ tournamentId: filter.tournamentId, seasonId: filter.seasonId, matchId: filter.matchId || undefined }}
      />
      <CreatePenaltyDialog
        open={!!penalize}
        onClose={() => setPenalize(null)}
        lockScope={false}
        context={
          penalize
            ? {
                tournamentId: penalize.tournamentId,
                seasonId: penalize.seasonId,
                matchId: penalize.matchId ?? undefined,
                gameId: penalize.gameId ?? undefined,
                teamId: penalize.teamId ?? undefined,
                playerId: penalize.playerId ?? undefined,
                violationId: penalize.id,
              }
            : undefined
        }
      />
      <Modal
        open={!!detail}
        size="lg"
        title={detail?.violationType ?? ''}
        onClose={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>{t('common.close')}</Button>}
      >
        {detail && (
          <dl className="kv">
            <dt>{t('common.status')}</dt>
            <dd>
              <Badge tone={tone(VIOLATION_STATUS_TONE, detail.status)}>{labels.violationStatus(detail.status)}</Badge>
            </dd>
            <dt>{t('discipline.fields.severity')}</dt>
            <dd>{labels.severity(detail.severity)}</dd>
            <dt>{t('discipline.violations.fields.ruleReference')}</dt>
            <dd>{detail.ruleReference || '—'}</dd>
            <dt>{t('discipline.scope.match')}</dt>
            <dd className="mono">{names.match(detail.matchId) || '—'}</dd>
            <dt>{t('discipline.scope.team')}</dt>
            <dd>{names.team(detail.teamId) || '—'}</dd>
            <dt>{t('discipline.scope.player')}</dt>
            <dd>{names.player(detail.playerId) || '—'}</dd>
            <dt>{t('discipline.fields.reportedBy')}</dt>
            <dd>
              {names.user(detail.reportedBy)} · {date(detail.reportedAt)}
            </dd>
            <dt>{t('discipline.fields.description')}</dt>
            <dd className="discipline-pre">{detail.description}</dd>
            <dt>{t('discipline.evidence.label')}</dt>
            <dd>
              <EvidenceList paths={detail.evidence} />
            </dd>
          </dl>
        )}
      </Modal>
      <ViolationStatusDialog violation={changing} onClose={() => setChanging(null)} />
    </Card>
  );
}

function ViolationStatusDialog({ violation, onClose }: { violation: ViolationDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [status, setStatus] = useState<ViolationStatus>('UnderReview');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const change = useInvalidatingMutation(
    ({ id, status, reason }: { id: string; status: ViolationStatus; reason: string }) => disciplineApi.changeViolationStatus(id, status, reason),
    [disciplineKeys.violationsRoot],
  );

  useEffect(() => {
    if (!violation) return;
    setStatus(violation.status);
    setReason('');
    setSubmitted(false);
    setError(null);
  }, [violation]);

  const errors = {
    status: violation && status === violation.status ? t('discipline.violations.sameStatus') : undefined,
    reason: !reason.trim() ? t('ui.confirmDialog.reasonRequired') : undefined,
  };
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (!violation || errors.status || errors.reason || change.isPending) return;
    setError(null);
    try {
      await change.mutateAsync({ id: violation.id, status, reason: reason.trim() });
      toast.success(t('discipline.violations.statusChanged', { status: labels.violationStatus(status) }));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={!!violation}
      title={t('discipline.violations.statusTitle')}
      onClose={onClose}
      busy={change.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={change.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="violation-status-form" loading={change.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="violation-status-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <Select
          label={t('common.status')}
          value={status}
          onChange={(e) => setStatus(e.target.value as ViolationStatus)}
          error={submitted ? errors.status : undefined}
          options={VIOLATION_STATUSES.map((s) => ({ value: s, label: labels.violationStatus(s) }))}
        />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          rows={3}
          onChange={(e) => setReason(e.target.value)}
          error={submitted ? errors.reason : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
