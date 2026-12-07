import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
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
import { disciplineApi, disciplineKeys, useIncidents, useInvalidatingMutation, useMatchLive } from '../api';
import { CreateIncidentDialog } from '../CreateIncidentDialog';
import { EvidenceField, EvidenceList } from '../components/EvidenceField';
import { INCIDENT_STATUS_TONE, SEVERITY_TONE, tone, useDisciplineLabels } from '../labels';
import { INCIDENT_STATUSES, INCIDENT_TRANSITIONS, SEVERITIES, type IncidentDto, type IncidentStatus, type Severity } from '../types';
import { formatDuration, useDateFormat, type NameLookup } from '../utils';
import type { PageFilter } from '../DisciplinePage';

/** Incidents (§30): list, create, edit, status transitions, evidence. */
export function IncidentsTab({ filter, names }: { filter: PageFilter; names: NameLookup }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const date = useDateFormat();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.IncidentsManage);
  const [status, setStatus] = useState('');
  const query = useIncidents({ seasonId: filter.seasonId, matchId: filter.matchId || undefined, status: status || undefined }, !!filter.seasonId);
  const [creating, setCreating] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editing, setEditing] = useState<IncidentDto | null>(null);
  const [transition, setTransition] = useState<{ incident: IncidentDto; to: IncidentStatus } | null>(null);
  const detail = query.data?.find((i) => i.id === detailId) ?? null;

  const columns: Column<IncidentDto>[] = [
    {
      key: 'startedAt',
      header: t('discipline.incidents.columns.startedAt'),
      render: (i) => (
        <>
          <span className="nowrap">{date(i.startedAt)}</span>
          <div className="table__cell-sub">
            {i.resolvedAt ? t('discipline.incidents.duration', { duration: formatDuration(i.durationSeconds) }) : t('discipline.incidents.ongoing')}
          </div>
        </>
      ),
    },
    {
      key: 'type',
      header: t('discipline.incidents.columns.type'),
      sortValue: (i) => labels.incidentType(i.incidentType),
      render: (i) => (
        <>
          {labels.incidentType(i.incidentType)}
          <div className="table__cell-sub discipline-clamp">{i.description}</div>
        </>
      ),
    },
    { key: 'severity', header: t('discipline.fields.severity'), render: (i) => <Badge tone={tone(SEVERITY_TONE, i.severity)}>{labels.severity(i.severity)}</Badge>, sortValue: (i) => SEVERITIES.indexOf(i.severity) },
    {
      key: 'match',
      header: t('discipline.incidents.columns.context'),
      sortValue: (i) => names.match(i.matchId),
      render: (i) => (
        <>
          <span className="mono">{names.match(i.matchId) || '—'}</span>
          <div className="table__cell-sub">{[names.team(i.relatedTeamId), names.player(i.relatedPlayerId)].filter(Boolean).join(' · ')}</div>
        </>
      ),
    },
    { key: 'evidence', header: t('discipline.evidence.label'), render: (i) => (i.evidence.length ? i.evidence.length : '—'), sortValue: (i) => i.evidence.length || null },
    {
      key: 'status',
      header: t('common.status'),
      sortValue: (i) => INCIDENT_STATUSES.indexOf(i.status),
      render: (i) => <Badge tone={tone(INCIDENT_STATUS_TONE, i.status)}>{labels.incidentStatus(i.status)}</Badge>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (i) => (
        <div className="row">
          <Button size="sm" variant="ghost" icon="eye" onClick={() => setDetailId(i.id)}>
            {t('common.details')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Card
      flush
      title={t('discipline.tabs.incidents')}
      actions={
        canManage && (
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)} disabled={!filter.seasonId}>
            {t('discipline.incidents.create')}
          </Button>
        )
      }
    >
      <div className="toolbar">
        <Select
          label={t('common.status')}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[{ value: '', label: t('discipline.filters.allStatuses') }, ...INCIDENT_STATUSES.map((s) => ({ value: s, label: labels.incidentStatus(s) }))]}
        />
      </div>
      <DataTable
        columns={columns}
        rows={filter.seasonId ? query.data : []}
        rowKey={(i) => i.id}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        empty={<EmptyState title={filter.seasonId ? t('discipline.incidents.empty') : t('discipline.filters.selectSeason')} />}
      />

      <CreateIncidentDialog
        open={creating}
        onClose={() => setCreating(false)}
        lockScope={false}
        context={{ tournamentId: filter.tournamentId, seasonId: filter.seasonId, matchId: filter.matchId || undefined }}
        onCreated={(i) => setDetailId(i.id)}
      />
      <IncidentDetailModal
        incident={detail}
        names={names}
        canManage={canManage}
        onClose={() => setDetailId(null)}
        onEdit={(i) => setEditing(i)}
        onTransition={(incident, to) => setTransition({ incident, to })}
      />
      <EditIncidentDialog incident={editing} onClose={() => setEditing(null)} />
      <IncidentStatusDialog value={transition} onClose={() => setTransition(null)} />
    </Card>
  );
}

function IncidentDetailModal({
  incident,
  names,
  canManage,
  onClose,
  onEdit,
  onTransition,
}: {
  incident: IncidentDto | null;
  names: NameLookup;
  canManage: boolean;
  onClose: () => void;
  onEdit: (i: IncidentDto) => void;
  onTransition: (i: IncidentDto, to: IncidentStatus) => void;
}) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const date = useDateFormat();
  const live = useMatchLive(incident?.gameId ? incident.matchId : undefined);
  if (!incident) return null;
  const game = live.data?.games.find((g) => g.id === incident.gameId);
  const attempt = game?.attempts.find((a) => a.id === incident.attemptId);
  const next = INCIDENT_TRANSITIONS[incident.status] ?? [];
  const editable = incident.status !== 'Closed' && incident.status !== 'Cancelled';

  return (
    <Modal
      open
      size="lg"
      title={`${labels.incidentType(incident.incidentType)} · ${labels.incidentStatus(incident.status)}`}
      onClose={onClose}
      footer={
        <>
          {canManage && editable && (
            <Button icon="edit" onClick={() => onEdit(incident)}>
              {t('common.edit')}
            </Button>
          )}
          {canManage &&
            next.map((to) => (
              <Button key={to} variant={to === 'Cancelled' ? 'danger-ghost' : to === 'Resolved' ? 'primary' : 'secondary'} onClick={() => onTransition(incident, to)}>
                {t(`discipline.incidents.transitions.${to}`)}
              </Button>
            ))}
          <Button onClick={onClose}>{t('common.close')}</Button>
        </>
      }
    >
      <div className="stack">
        <dl className="kv">
          <dt>{t('discipline.fields.severity')}</dt>
          <dd>
            <Badge tone={tone(SEVERITY_TONE, incident.severity)}>{labels.severity(incident.severity)}</Badge>
          </dd>
          <dt>{t('common.status')}</dt>
          <dd>
            <Badge tone={tone(INCIDENT_STATUS_TONE, incident.status)}>{labels.incidentStatus(incident.status)}</Badge>
          </dd>
          <dt>{t('discipline.scope.match')}</dt>
          <dd className="mono">{names.match(incident.matchId) || '—'}</dd>
          <dt>{t('discipline.scope.game')}</dt>
          <dd>
            {game ? t('discipline.scope.gameLabel', { number: game.gameNumber }) : incident.gameId ? '…' : '—'}
            {attempt && ` · ${t('discipline.scope.attemptLabel', { number: attempt.attemptNumber })}`}
          </dd>
          <dt>{t('discipline.incidents.fields.relatedTeam')}</dt>
          <dd>{names.team(incident.relatedTeamId) || '—'}</dd>
          <dt>{t('discipline.incidents.fields.relatedPlayer')}</dt>
          <dd>{names.player(incident.relatedPlayerId) || '—'}</dd>
          <dt>{t('discipline.incidents.fields.startedAt')}</dt>
          <dd>{date(incident.startedAt)}</dd>
          <dt>{t('discipline.incidents.fields.resolvedAt')}</dt>
          <dd>{incident.resolvedAt ? date(incident.resolvedAt) : t('discipline.incidents.ongoing')}</dd>
          <dt>{t('discipline.incidents.fields.duration')}</dt>
          <dd>{incident.resolvedAt ? formatDuration(incident.durationSeconds) : '—'}</dd>
          <dt>{t('discipline.fields.reportedBy')}</dt>
          <dd>{names.user(incident.reportedBy)}</dd>
          <dt>{t('discipline.incidents.fields.resolvedBy')}</dt>
          <dd>{names.user(incident.resolvedBy) || '—'}</dd>
          <dt>{t('discipline.fields.description')}</dt>
          <dd className="discipline-pre">{incident.description}</dd>
          <dt>{t('discipline.incidents.fields.resolutionNotes')}</dt>
          <dd className="discipline-pre">{incident.resolutionNotes || '—'}</dd>
          <dt>{t('discipline.evidence.label')}</dt>
          <dd>
            <EvidenceList paths={incident.evidence} />
          </dd>
        </dl>
        <span className="field__hint">{t('discipline.incidents.recordingOnly')}</span>
      </div>
    </Modal>
  );
}

function EditIncidentDialog({ incident, onClose }: { incident: IncidentDto | null; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [severity, setSeverity] = useState<Severity>('Medium');
  const [description, setDescription] = useState('');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const update = useInvalidatingMutation(
    ({ id, ...body }: { id: string; severity: Severity; description: string; evidence: string[] }) => disciplineApi.updateIncident(id, body),
    [disciplineKeys.incidentsRoot],
  );

  useEffect(() => {
    if (!incident) return;
    setSeverity(incident.severity);
    setDescription(incident.description);
    setEvidence([...incident.evidence]);
    setSubmitted(false);
    setError(null);
  }, [incident]);

  const invalid = !description.trim();
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (!incident || invalid || update.isPending) return;
    setError(null);
    try {
      await update.mutateAsync({ id: incident.id, severity, description: description.trim(), evidence });
      toast.success(t('discipline.incidents.updated'));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={!!incident}
      title={t('discipline.incidents.editTitle')}
      onClose={onClose}
      busy={update.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={update.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="incident-edit-form" loading={update.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="incident-edit-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <Select
          label={t('discipline.fields.severity')}
          value={severity}
          onChange={(e) => setSeverity(e.target.value as Severity)}
          options={SEVERITIES.map((v) => ({ value: v, label: labels.severity(v) }))}
        />
        <TextArea
          label={t('discipline.fields.description')}
          value={description}
          maxLength={4000}
          rows={4}
          onChange={(e) => setDescription(e.target.value)}
          error={submitted && invalid ? t('validation.required') : undefined}
        />
        <EvidenceField value={evidence} onChange={setEvidence} disabled={update.isPending} />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

function IncidentStatusDialog({ value, onClose }: { value: { incident: IncidentDto; to: IncidentStatus } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const change = useInvalidatingMutation(
    ({ id, to, notes }: { id: string; to: IncidentStatus; notes: string }) =>
      disciplineApi.changeIncidentStatus(id, { status: to, resolutionNotes: notes || null }),
    [disciplineKeys.incidentsRoot],
  );

  useEffect(() => {
    if (!value) return;
    setNotes(value.to === 'Resolved' ? (value.incident.resolutionNotes ?? '') : '');
    setSubmitted(false);
    setError(null);
  }, [value]);

  const notesRequired = value?.to === 'Resolved';
  const invalid = notesRequired && !notes.trim();
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (!value || invalid || change.isPending) return;
    setError(null);
    try {
      await change.mutateAsync({ id: value.incident.id, to: value.to, notes: notes.trim() });
      toast.success(t('discipline.incidents.statusChanged', { status: labels.incidentStatus(value.to) }));
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={!!value}
      title={value ? t('discipline.incidents.statusTitle', { status: labels.incidentStatus(value.to) }) : ''}
      onClose={onClose}
      busy={change.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={change.isPending}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={value?.to === 'Cancelled' ? 'danger' : 'primary'}
            type="submit"
            form="incident-status-form"
            loading={change.isPending}
          >
            {value ? t(`discipline.incidents.transitions.${value.to}`) : ''}
          </Button>
        </>
      }
    >
      <form id="incident-status-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        {value && (
          <p>
            {t('discipline.incidents.statusMessage', {
              from: labels.incidentStatus(value.incident.status),
              to: labels.incidentStatus(value.to),
            })}
          </p>
        )}
        {value?.to === 'Closed' && <Alert tone="info">{t('discipline.incidents.closeInfo')}</Alert>}
        <TextArea
          label={notesRequired ? t('discipline.incidents.fields.resolutionNotes') : t('discipline.incidents.fields.statusNotes')}
          optional={!notesRequired}
          hint={notesRequired ? t('discipline.incidents.fields.resolutionNotesHint') : undefined}
          value={notes}
          maxLength={4000}
          rows={3}
          onChange={(e) => setNotes(e.target.value)}
          error={submitted && invalid ? t('validation.required') : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
