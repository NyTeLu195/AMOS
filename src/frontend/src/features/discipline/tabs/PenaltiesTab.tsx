import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateTimePicker,
  EmptyState,
  ErrorAlert,
  Modal,
  Select,
  TextArea,
  useToast,
  type Column,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { disciplineApi, disciplineKeys, useInvalidatingMutation, useMatchList, usePenalties } from '../api';
import { DisqualificationImpact } from '../components/DisqualificationImpact';
import { PenaltyParamsEditor, useParamsSummary } from '../components/PenaltyParamsEditor';
import { CreatePenaltyDialog } from '../CreatePenaltyDialog';
import { PENALTY_STATUS_TONE, tone, useDisciplineLabels } from '../labels';
import { buildParameters, EMPTY_PARAMS, PENALTY_RULES, paramValuesFrom, validateParams, type ParamValues } from '../penaltyRules';
import { PENALTY_STATUSES, type PenaltyDto, type PenaltyType } from '../types';
import { fromLocalInput, toLocalInput, useDateFormat, type NameLookup } from '../utils';
import type { PageFilter } from '../DisciplinePage';

/** Penalties (§31): list, issue / request, approve / reject requests, edit, revoke. */
export function PenaltiesTab({ filter, names }: { filter: PageFilter; names: NameLookup }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const date = useDateFormat();
  const summary = useParamsSummary();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.PenaltiesManage);
  const canCreate = canManage || hasPermission(Permissions.PenaltiesRequest) || hasPermission(Permissions.PenaltiesWarn);
  const canList = canManage || hasPermission(Permissions.PenaltiesRequest);
  const [status, setStatus] = useState('');
  const query = usePenalties({ seasonId: filter.seasonId, matchId: filter.matchId || undefined, status: status || undefined }, canList && !!filter.seasonId);
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [decision, setDecision] = useState<{ penalty: PenaltyDto; approve: boolean } | null>(null);
  const [editing, setEditing] = useState<PenaltyDto | null>(null);
  const [revoking, setRevoking] = useState<PenaltyDto | null>(null);
  const detail = query.data?.find((p) => p.id === detailId) ?? null;
  const revoke = useInvalidatingMutation(({ id, reason }: { id: string; reason: string }) => disciplineApi.revokePenalty(id, reason), [
    disciplineKeys.penaltiesRoot,
  ]);

  const target = (p: PenaltyDto) => (p.targetType === 'Team' ? names.team(p.targetId) : names.player(p.targetId));

  const columns: Column<PenaltyDto>[] = [
    {
      key: 'requestedAt',
      header: t('discipline.penalties.columns.requestedAt'),
      render: (p) => (
        <>
          <span className="nowrap">{date(p.requestedAt)}</span>
          <div className="table__cell-sub">{names.user(p.requestedBy)}</div>
        </>
      ),
    },
    {
      key: 'type',
      header: t('discipline.penalties.fields.type'),
      sortValue: (p) => labels.penaltyType(p.penaltyType),
      render: (p) => (
        <>
          {labels.penaltyType(p.penaltyType)}
          <div className="table__cell-sub">{summary(p.penaltyType, p.parameters, names) || labels.scope(p.scope)}</div>
        </>
      ),
    },
    {
      key: 'target',
      header: t('discipline.penalties.columns.target'),
      sortValue: (p) => target(p),
      render: (p) => (
        <>
          {target(p)}
          <div className="table__cell-sub">{labels.targetType(p.targetType)}</div>
        </>
      ),
    },
    {
      key: 'validity',
      header: t('discipline.penalties.columns.validity'),
      sortValue: (p) => p.effectiveAt,
      render: (p) => (
        <>
          <span className="nowrap">{date(p.effectiveAt)}</span>
          <div className="table__cell-sub">{p.expiredAt ? t('discipline.penalties.until', { date: date(p.expiredAt) }) : t('discipline.penalties.noExpiry')}</div>
        </>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      sortValue: (p) => labels.penaltyStatus(p.status),
      render: (p) => (
        <div className="row">
          <Badge tone={tone(PENALTY_STATUS_TONE, p.status)}>{labels.penaltyStatus(p.status)}</Badge>
          {p.inForce && <Badge tone="danger" dot>{t('discipline.penalties.inForce')}</Badge>}
          {p.resultEffectApplied && <Badge tone="warning">{t('discipline.penalties.resultEffect')}</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (p) => (
        <div className="row">
          <Button size="sm" variant="ghost" icon="eye" onClick={() => setDetailId(p.id)}>
            {t('common.details')}
          </Button>
          {canManage && p.status === 'Requested' && (
            <>
              <Button size="sm" variant="ghost" icon="check" onClick={() => setDecision({ penalty: p, approve: true })}>
                {t('discipline.penalties.approve')}
              </Button>
              <Button size="sm" variant="danger-ghost" icon="x" onClick={() => setDecision({ penalty: p, approve: false })}>
                {t('discipline.penalties.reject')}
              </Button>
            </>
          )}
          {canManage && p.status === 'Active' && (
            <>
              {!PENALTY_RULES[p.penaltyType]?.resultAffecting && (
                <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(p)}>
                  {t('common.edit')}
                </Button>
              )}
              <Button size="sm" variant="danger-ghost" icon="ban" onClick={() => setRevoking(p)}>
                {t('discipline.penalties.revoke')}
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <Card
      flush
      title={t('discipline.tabs.penalties')}
      actions={
        canCreate && (
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)} disabled={!filter.seasonId}>
            {canManage ? t('discipline.penalties.create') : t('discipline.penalties.createRequest')}
          </Button>
        )
      }
    >
      {canList ? (
        <>
          <div className="toolbar">
            <Select
              label={t('common.status')}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[{ value: '', label: t('discipline.filters.allStatuses') }, ...PENALTY_STATUSES.map((s) => ({ value: s, label: labels.penaltyStatus(s) }))]}
            />
          </div>
          <DataTable
            columns={columns}
            rows={filter.seasonId ? query.data : []}
            rowKey={(p) => p.id}
            loading={query.isLoading}
            error={query.error}
            onRetry={() => void query.refetch()}
            rowClassName={(p) => (p.status === 'Requested' ? 'table__row--highlight' : undefined)}
            empty={<EmptyState title={filter.seasonId ? t('discipline.penalties.empty') : t('discipline.filters.selectSeason')} />}
          />
        </>
      ) : (
        <div className="card__body">
          <Alert tone="info">{t('discipline.penalties.warnOnly')}</Alert>
        </div>
      )}

      <CreatePenaltyDialog
        open={creating}
        onClose={() => setCreating(false)}
        lockScope={false}
        context={{ tournamentId: filter.tournamentId, seasonId: filter.seasonId, matchId: filter.matchId || undefined }}
        onCreated={(p) => setDetailId(p.id)}
      />
      <PenaltyDetailModal
        penalty={detail}
        names={names}
        canManage={canManage}
        onClose={() => setDetailId(null)}
        onDecide={(penalty, approve) => setDecision({ penalty, approve })}
        onEdit={setEditing}
        onRevoke={setRevoking}
      />
      <PenaltyDecisionDialog value={decision} names={names} onClose={() => setDecision(null)} />
      <EditPenaltyDialog penalty={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!revoking}
        title={t('discipline.penalties.revokeTitle')}
        message={revoking ? t('discipline.penalties.revokeMessage', { type: labels.penaltyType(revoking.penaltyType), target: target(revoking) }) : undefined}
        warning={revoking?.resultEffectApplied ? t('discipline.penalties.revokeResultWarning') : undefined}
        confirmLabel={t('discipline.penalties.revoke')}
        onConfirm={async (reason) => {
          await revoke.mutateAsync({ id: revoking!.id, reason });
          toast.success(t('discipline.penalties.revoked'));
        }}
        onClose={() => setRevoking(null)}
      />
    </Card>
  );
}

function PenaltyDetailModal({
  penalty,
  names,
  canManage,
  onClose,
  onDecide,
  onEdit,
  onRevoke,
}: {
  penalty: PenaltyDto | null;
  names: NameLookup;
  canManage: boolean;
  onClose: () => void;
  onDecide: (p: PenaltyDto, approve: boolean) => void;
  onEdit: (p: PenaltyDto) => void;
  onRevoke: (p: PenaltyDto) => void;
}) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const date = useDateFormat();
  const summary = useParamsSummary();
  if (!penalty) return null;
  const p = penalty;
  const resultAffecting = PENALTY_RULES[p.penaltyType]?.resultAffecting;

  return (
    <Modal
      open
      size="lg"
      title={`${labels.penaltyType(p.penaltyType)} · ${labels.penaltyStatus(p.status)}`}
      onClose={onClose}
      footer={
        <>
          {canManage && p.status === 'Requested' && (
            <>
              <Button variant="danger-ghost" icon="x" onClick={() => onDecide(p, false)}>
                {t('discipline.penalties.reject')}
              </Button>
              <Button variant="primary" icon="check" onClick={() => onDecide(p, true)}>
                {t('discipline.penalties.approve')}
              </Button>
            </>
          )}
          {canManage && p.status === 'Active' && !resultAffecting && (
            <Button icon="edit" onClick={() => onEdit(p)}>
              {t('common.edit')}
            </Button>
          )}
          {canManage && p.status === 'Active' && (
            <Button variant="danger" icon="ban" onClick={() => onRevoke(p)}>
              {t('discipline.penalties.revoke')}
            </Button>
          )}
          <Button onClick={onClose}>{t('common.close')}</Button>
        </>
      }
    >
      <div className="stack">
        {canManage && p.status === 'Active' && resultAffecting && <Alert tone="info">{t('discipline.penalties.editNotAllowed')}</Alert>}
        <dl className="kv">
          <dt>{t('common.status')}</dt>
          <dd className="row">
            <Badge tone={tone(PENALTY_STATUS_TONE, p.status)}>{labels.penaltyStatus(p.status)}</Badge>
            {p.inForce && (
              <Badge tone="danger" dot>
                {t('discipline.penalties.inForce')}
              </Badge>
            )}
            {p.resultEffectApplied && <Badge tone="warning">{t('discipline.penalties.resultEffect')}</Badge>}
          </dd>
          <dt>{t('discipline.penalties.columns.target')}</dt>
          <dd>
            {p.targetType === 'Team' ? names.team(p.targetId) : names.player(p.targetId)} ({labels.targetType(p.targetType)})
          </dd>
          <dt>{t('discipline.penalties.fields.scope')}</dt>
          <dd>{labels.scope(p.scope)}</dd>
          <dt>{t('discipline.penalties.fields.parameters')}</dt>
          <dd>{summary(p.penaltyType, p.parameters, names) || '—'}</dd>
          <dt>{t('fields.reason')}</dt>
          <dd className="discipline-pre">{p.reason}</dd>
          <dt>{t('discipline.penalties.fields.effectiveAt')}</dt>
          <dd>{date(p.effectiveAt)}</dd>
          <dt>{t('discipline.penalties.fields.expiredAt')}</dt>
          <dd>{p.expiredAt ? date(p.expiredAt) : t('discipline.penalties.noExpiry')}</dd>
          <dt>{t('discipline.penalties.fields.requestedBy')}</dt>
          <dd>
            {names.user(p.requestedBy)} · {date(p.requestedAt)}
          </dd>
          <dt>{t('discipline.penalties.fields.issuedBy')}</dt>
          <dd>{names.user(p.issuedBy) || '—'}</dd>
          <dt>{t('discipline.penalties.fields.approvedBy')}</dt>
          <dd>{p.approvedBy ? `${names.user(p.approvedBy)} · ${date(p.decidedAt)}` : '—'}</dd>
          <dt>{t('discipline.penalties.fields.reviewNotes')}</dt>
          <dd className="discipline-pre">{p.reviewNotes || '—'}</dd>
          {p.status === 'Revoked' && (
            <>
              <dt>{t('discipline.penalties.fields.revoked')}</dt>
              <dd>
                {names.user(p.revokedBy)} · {date(p.revokedAt)}
              </dd>
              <dt>{t('discipline.penalties.fields.revokedReason')}</dt>
              <dd className="discipline-pre">{p.revokedReason}</dd>
            </>
          )}
          <dt>{t('discipline.penalties.fields.violation')}</dt>
          <dd className="mono">{p.violationId ? p.violationId.slice(0, 8) : '—'}</dd>
        </dl>
      </div>
    </Modal>
  );
}

function PenaltyDecisionDialog({
  value,
  names,
  onClose,
}: {
  value: { penalty: PenaltyDto; approve: boolean } | null;
  names: NameLookup;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [adjust, setAdjust] = useState(false);
  const [params, setParams] = useState<ParamValues>(EMPTY_PARAMS);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const penalty = value?.penalty;
  const approve = value?.approve ?? true;
  const matches = useMatchList({ seasonId: penalty?.seasonId }, !!penalty);
  const decide = useInvalidatingMutation(
    ({ id, approve, notes, parameters }: { id: string; approve: boolean; notes: string | null; parameters: PenaltyDto['parameters'] | null }) =>
      approve ? disciplineApi.approvePenalty(id, { notes, parameters }) : disciplineApi.rejectPenalty(id, { notes, parameters: null }),
    [disciplineKeys.penaltiesRoot, disciplineKeys.violationsRoot],
  );

  useEffect(() => {
    if (!value) return;
    setNotes('');
    setAdjust(false);
    setParams(paramValuesFrom(value.penalty.parameters));
    setSubmitted(false);
    setError(null);
  }, [value]);

  if (!penalty) return null;
  const type = penalty.penaltyType as PenaltyType;
  const rule = PENALTY_RULES[type];
  const paramErrors = adjust ? validateParams(type, params) : {};
  const policy = adjust ? params.disqualificationPolicy : penalty.parameters.disqualificationPolicy;
  const notesMissing = !approve && !notes.trim();
  const bestOf = matches.data?.find((m) => m.id === penalty.parameters.matchId)?.bestOf;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (notesMissing || Object.keys(paramErrors).length > 0 || decide.isPending) return;
    setError(null);
    try {
      await decide.mutateAsync({
        id: penalty.id,
        approve,
        notes: notes.trim() || null,
        parameters: adjust ? buildParameters(type, params, penalty.parameters) : null,
      });
      toast.success(approve ? t('discipline.penalties.approved') : t('discipline.penalties.rejected'));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open
      size={approve && (rule?.params.length || type === 'Disqualification') ? 'lg' : 'md'}
      title={approve ? t('discipline.penalties.approveTitle') : t('discipline.penalties.rejectTitle')}
      onClose={onClose}
      busy={decide.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={decide.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={approve ? (rule?.resultAffecting ? 'danger' : 'primary') : 'danger'}
            type="submit"
            form="penalty-decision-form"
            loading={decide.isPending}
          >
            {approve ? t('discipline.penalties.approve') : t('discipline.penalties.reject')}
          </Button>
        </>
      }
    >
      <form id="penalty-decision-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <dl className="kv">
          <dt>{t('discipline.penalties.fields.type')}</dt>
          <dd>{labels.penaltyType(type)}</dd>
          <dt>{t('discipline.penalties.columns.target')}</dt>
          <dd>{penalty.targetType === 'Team' ? names.team(penalty.targetId) : names.player(penalty.targetId)}</dd>
          <dt>{t('fields.reason')}</dt>
          <dd className="discipline-pre">{penalty.reason}</dd>
          <dt>{t('discipline.penalties.fields.requestedBy')}</dt>
          <dd>{names.user(penalty.requestedBy)}</dd>
        </dl>
        {approve && rule && rule.params.length > 0 && (
          <>
            <Checkbox label={t('discipline.penalties.adjustParameters')} checked={adjust} onChange={(e) => setAdjust(e.target.checked)} />
            <PenaltyParamsEditor
              type={type}
              values={params}
              onChange={setParams}
              disabled={!adjust}
              errors={submitted ? paramErrors : {}}
              seasonId={penalty.seasonId}
              bestOf={bestOf}
            />
          </>
        )}
        {approve && type === 'Disqualification' && (
          <DisqualificationImpact seasonId={penalty.seasonId} teamId={penalty.targetId} policy={policy} names={names} />
        )}
        {approve && rule?.resultAffecting && type !== 'Disqualification' && <Alert tone="warning">{t('discipline.penalties.resultAffectingInfo')}</Alert>}
        <TextArea
          label={t('discipline.penalties.fields.reviewNotes')}
          optional={approve}
          hint={approve ? undefined : t('discipline.penalties.rejectNotesHint')}
          value={notes}
          maxLength={2000}
          rows={3}
          onChange={(e) => setNotes(e.target.value)}
          error={submitted && notesMissing ? t('validation.required') : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

function EditPenaltyDialog({ penalty, onClose }: { penalty: PenaltyDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [params, setParams] = useState<ParamValues>(EMPTY_PARAMS);
  const [expiredAt, setExpiredAt] = useState('');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const matches = useMatchList({ seasonId: penalty?.seasonId }, !!penalty);
  const edit = useInvalidatingMutation(
    ({ id, ...body }: { id: string; parameters: PenaltyDto['parameters']; expiredAt: string | null; reason: string }) => disciplineApi.editPenalty(id, body),
    [disciplineKeys.penaltiesRoot],
  );

  useEffect(() => {
    if (!penalty) return;
    setParams(paramValuesFrom(penalty.parameters));
    setExpiredAt(toLocalInput(penalty.expiredAt));
    setReason('');
    setSubmitted(false);
    setError(null);
  }, [penalty]);

  if (!penalty) return null;
  const type = penalty.penaltyType as PenaltyType;
  const paramErrors = validateParams(type, params);
  const reasonMissing = !reason.trim();
  const bestOf = matches.data?.find((m) => m.id === penalty.parameters.matchId)?.bestOf;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (reasonMissing || Object.keys(paramErrors).length > 0 || edit.isPending) return;
    setError(null);
    try {
      await edit.mutateAsync({
        id: penalty.id,
        parameters: buildParameters(type, params, penalty.parameters),
        expiredAt: fromLocalInput(expiredAt),
        reason: reason.trim(),
      });
      toast.success(t('discipline.penalties.edited'));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open
      title={t('discipline.penalties.editTitle', { type: labels.penaltyType(type) })}
      onClose={onClose}
      busy={edit.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={edit.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="penalty-edit-form" loading={edit.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="penalty-edit-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <PenaltyParamsEditor type={type} values={params} onChange={setParams} errors={submitted ? paramErrors : {}} seasonId={penalty.seasonId} bestOf={bestOf} />
        <DateTimePicker
          label={t('discipline.penalties.fields.expiredAt')}
          optional
          hint={t('discipline.penalties.fields.expiredAtEditHint')}
          value={expiredAt}
          onChange={setExpiredAt}
        />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          rows={3}
          onChange={(e) => setReason(e.target.value)}
          error={submitted && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
