import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, Input, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { disciplineApi, disciplineKeys, useInvalidatingMutation } from './api';
import { EvidenceField } from './components/EvidenceField';
import { scopeFromContext, ScopeFields, useCompleteScope, type ScopeValue } from './components/ScopeFields';
import { useDisciplineLabels } from './labels';
import { INCIDENT_TYPES, SEVERITIES, type DisciplineContext, type IncidentDto, type IncidentType, type Severity } from './types';
import { fromLocalInput } from './utils';

export interface CreateIncidentDialogProps {
  open: boolean;
  onClose: () => void;
  /** Prefilled scope, e.g. `{ matchId, gameId }` from the Referee workspace. Missing season/tournament are resolved from the match. */
  context?: DisciplineContext;
  /** Keep tournament / season / match fixed to the context. Default: true when `context.matchId` is given. */
  lockScope?: boolean;
  /** Initial incident type (e.g. 'GamePause'). */
  initialType?: IncidentType;
  onCreated?: (incident: IncidentDto) => void;
}

/** Records an incident before, during or after a match (§30). Requires Incidents.Manage. */
export function CreateIncidentDialog({ open, onClose, context, lockScope, initialType, onCreated }: CreateIncidentDialogProps) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [scope, setScope] = useState<ScopeValue>(() => scopeFromContext(context));
  const [type, setType] = useState<IncidentType>(initialType ?? 'TechnicalIssue');
  const [severity, setSeverity] = useState<Severity>('Medium');
  const [description, setDescription] = useState('');
  const [startedAt, setStartedAt] = useState('');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const completion = useCompleteScope(scope, setScope, open);
  const create = useInvalidatingMutation(disciplineApi.createIncident, [disciplineKeys.incidentsRoot]);

  useEffect(() => {
    if (!open) return;
    setScope(scopeFromContext(context));
    setType(initialType ?? 'TechnicalIssue');
    setSeverity('Medium');
    setDescription('');
    setStartedAt('');
    setEvidence([]);
    setSubmitted(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const errors = {
    seasonId: !scope.seasonId ? t('validation.required') : undefined,
    description: !description.trim() ? t('validation.required') : undefined,
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || create.isPending) return;
    setError(null);
    try {
      const incident = await create.mutateAsync({
        seasonId: scope.seasonId,
        matchId: scope.matchId || null,
        gameId: scope.gameId || null,
        attemptId: scope.attemptId || null,
        relatedTeamId: scope.teamId || null,
        relatedPlayerId: scope.playerId || null,
        incidentType: type,
        severity,
        description: description.trim(),
        startedAt: fromLocalInput(startedAt),
        evidence,
      });
      toast.success(t('discipline.incidents.created'));
      onCreated?.(incident);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const locked = lockScope ?? !!context?.matchId;

  return (
    <Modal
      open={open}
      size="lg"
      title={t('discipline.incidents.createTitle')}
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="incident-create-form" loading={create.isPending}>
            {t('discipline.incidents.create')}
          </Button>
        </>
      }
    >
      {completion.resolving ? (
        <LoadingState />
      ) : (
        <form id="incident-create-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
          <ScopeFields
            value={scope}
            onChange={setScope}
            lockScope={locked}
            show={{ game: true, attempt: true, team: true, player: true }}
            errors={submitted ? { seasonId: errors.seasonId } : {}}
            labels={{ team: t('discipline.incidents.fields.relatedTeam'), player: t('discipline.incidents.fields.relatedPlayer') }}
          />
          <div className="form-row">
            <Select
              label={t('discipline.incidents.fields.type')}
              value={type}
              onChange={(e) => setType(e.target.value as IncidentType)}
              options={INCIDENT_TYPES.map((v) => ({ value: v, label: labels.incidentType(v) }))}
            />
            <Select
              label={t('discipline.fields.severity')}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Severity)}
              options={SEVERITIES.map((v) => ({ value: v, label: labels.severity(v) }))}
            />
          </div>
          <Input
            type="datetime-local"
            label={t('discipline.incidents.fields.startedAt')}
            optional
            hint={t('discipline.incidents.fields.startedAtHint')}
            value={startedAt}
            onChange={(e) => setStartedAt(e.target.value)}
          />
          <TextArea
            label={t('discipline.fields.description')}
            value={description}
            maxLength={4000}
            rows={4}
            onChange={(e) => setDescription(e.target.value)}
            error={submitted ? errors.description : undefined}
          />
          <EvidenceField value={evidence} onChange={setEvidence} disabled={create.isPending} />
          <ErrorAlert error={error ?? completion.error} />
        </form>
      )}
    </Modal>
  );
}
