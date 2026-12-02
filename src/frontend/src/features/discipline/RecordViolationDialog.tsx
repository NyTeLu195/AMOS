import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, Input, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { disciplineApi, disciplineKeys, useInvalidatingMutation } from './api';
import { EvidenceField } from './components/EvidenceField';
import { scopeFromContext, ScopeFields, useCompleteScope, type ScopeValue } from './components/ScopeFields';
import { useDisciplineLabels } from './labels';
import { SEVERITIES, type DisciplineContext, type Severity, type ViolationDto } from './types';

export interface RecordViolationDialogProps {
  open: boolean;
  onClose: () => void;
  /** Prefilled scope, e.g. `{ matchId, gameId, teamId }` from the Referee workspace. */
  context?: DisciplineContext;
  /** Keep tournament / season / match fixed to the context. Default: true when `context.matchId` is given. */
  lockScope?: boolean;
  onCreated?: (violation: ViolationDto) => void;
}

/** Records a rule violation (§31.1). Requires Violations.Record. A penalty can then be issued for it. */
export function RecordViolationDialog({ open, onClose, context, lockScope, onCreated }: RecordViolationDialogProps) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const [scope, setScope] = useState<ScopeValue>(() => scopeFromContext(context));
  const [violationType, setViolationType] = useState('');
  const [ruleReference, setRuleReference] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<Severity>('Medium');
  const [evidence, setEvidence] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const completion = useCompleteScope(scope, setScope, open);
  const create = useInvalidatingMutation(disciplineApi.createViolation, [disciplineKeys.violationsRoot]);

  useEffect(() => {
    if (!open) return;
    setScope(scopeFromContext(context));
    setViolationType('');
    setRuleReference('');
    setDescription('');
    setSeverity('Medium');
    setEvidence([]);
    setSubmitted(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const errors = {
    seasonId: !scope.seasonId ? t('validation.required') : undefined,
    violationType: !violationType.trim() ? t('validation.required') : undefined,
    description: !description.trim() ? t('validation.required') : undefined,
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || create.isPending) return;
    setError(null);
    try {
      const violation = await create.mutateAsync({
        seasonId: scope.seasonId,
        stageId: scope.stageId || null,
        matchId: scope.matchId || null,
        gameId: scope.gameId || null,
        teamId: scope.teamId || null,
        playerId: scope.playerId || null,
        violationType: violationType.trim(),
        ruleReference: ruleReference.trim() || null,
        description: description.trim(),
        severity,
        evidence,
      });
      toast.success(t('discipline.violations.created'));
      onCreated?.(violation);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const suggestions = t('discipline.violations.typeSuggestions', { returnObjects: true }) as unknown;

  return (
    <Modal
      open={open}
      size="lg"
      title={t('discipline.violations.createTitle')}
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="violation-create-form" loading={create.isPending}>
            {t('discipline.violations.create')}
          </Button>
        </>
      }
    >
      {completion.resolving ? (
        <LoadingState />
      ) : (
        <form id="violation-create-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
          <ScopeFields
            value={scope}
            onChange={setScope}
            lockScope={lockScope ?? !!context?.matchId}
            show={{ stage: true, game: true, team: true, player: true }}
            errors={submitted ? { seasonId: errors.seasonId } : {}}
          />
          <div className="form-row">
            <Input
              label={t('discipline.violations.fields.violationType')}
              hint={t('discipline.violations.fields.violationTypeHint')}
              value={violationType}
              maxLength={128}
              list="violation-type-suggestions"
              onChange={(e) => setViolationType(e.target.value)}
              error={submitted ? errors.violationType : undefined}
            />
            <Input
              label={t('discipline.violations.fields.ruleReference')}
              optional
              value={ruleReference}
              maxLength={256}
              onChange={(e) => setRuleReference(e.target.value)}
            />
          </div>
          <datalist id="violation-type-suggestions">
            {typeof suggestions === 'object' && suggestions !== null &&
              Object.values(suggestions as Record<string, string>).map((s) => <option key={s} value={s} />)}
          </datalist>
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
            error={submitted ? errors.description : undefined}
          />
          <EvidenceField value={evidence} onChange={setEvidence} disabled={create.isPending} />
          <ErrorAlert error={error ?? completion.error} />
        </form>
      )}
    </Modal>
  );
}
