import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ConfirmDialog, ErrorAlert, Input, LoadingState, Modal, Select, TextArea, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { disciplineApi, disciplineKeys, useCatalog, useInvalidatingMutation, useMatchList, useViolations } from './api';
import { DisqualificationImpact } from './components/DisqualificationImpact';
import { PenaltyParamsEditor } from './components/PenaltyParamsEditor';
import { scopeFromContext, ScopeFields, useCompleteScope, type ScopeValue } from './components/ScopeFields';
import { useDisciplineLabels } from './labels';
import { allowedTargets, buildParameters, EMPTY_PARAMS, PENALTY_RULES, paramValuesFrom, validateParams, type ParamValues } from './penaltyRules';
import {
  PENALTY_SCOPES,
  PENALTY_TYPES,
  type DisciplineContext,
  type PenaltyDto,
  type PenaltyScope,
  type PenaltyTargetType,
  type PenaltyType,
} from './types';
import { fromLocalInput, toLocalInput, useNameLookup } from './utils';

export interface CreatePenaltyDialogProps {
  open: boolean;
  onClose: () => void;
  /**
   * Prefilled scope, e.g. `{ matchId, gameId, teamId }` from the Referee workspace. `violationId` links the penalty
   * to a recorded violation. Missing season / tournament are resolved from the match.
   */
  context?: DisciplineContext & { violationId?: string };
  /** Keep tournament / season / match fixed to the context. Default: true when `context.matchId` is given. */
  lockScope?: boolean;
  initialType?: PenaltyType;
  /** Called with the created penalty (status Active when issued directly, Requested for a Penalty Request). */
  onCreated?: (penalty: PenaltyDto) => void;
}

/**
 * Issues a penalty (§31). Referee Lead / Admin (Penalties.Manage) issue directly; a Referee issues a Warning directly
 * (Penalties.Warn) and creates a Penalty Request for every other type (Penalties.Request).
 */
export function CreatePenaltyDialog({ open, onClose, context, lockScope, initialType, onCreated }: CreatePenaltyDialogProps) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.PenaltiesManage);
  const canWarn = hasPermission(Permissions.PenaltiesWarn);
  const canRequest = hasPermission(Permissions.PenaltiesRequest);
  const canSeeViolations = hasPermission(Permissions.ViolationsRecord);

  const defaultType: PenaltyType = initialType ?? 'Warning';
  const [scope, setScope] = useState<ScopeValue>(() => scopeFromContext(context));
  const [type, setType] = useState<PenaltyType>(defaultType);
  const [targetType, setTargetType] = useState<PenaltyTargetType>(context?.playerId && !context.teamId ? 'Player' : 'Team');
  const [params, setParams] = useState<ParamValues>(EMPTY_PARAMS);
  const [scopeName, setScopeName] = useState<PenaltyScope>(PENALTY_RULES[defaultType].defaultScope);
  const [violationId, setViolationId] = useState(context?.violationId ?? '');
  const [reason, setReason] = useState('');
  const [effectiveAt, setEffectiveAt] = useState('');
  const [expiredAt, setExpiredAt] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState(false);

  const completion = useCompleteScope(scope, setScope, open);
  const catalog = useCatalog(open ? scope.tournamentId || undefined : undefined);
  const violations = useViolations({ seasonId: scope.seasonId || undefined }, open && canSeeViolations && !!scope.seasonId);
  const matches = useMatchList({ seasonId: scope.seasonId || undefined }, open);
  const names = useNameLookup(scope.seasonId || undefined);
  const create = useInvalidatingMutation(disciplineApi.createPenalty, [disciplineKeys.penaltiesRoot, disciplineKeys.violationsRoot]);

  const rule = PENALTY_RULES[type];
  const match = matches.data?.find((m) => m.id === scope.matchId);
  const disabledTypes = useMemo(() => new Set((catalog.data ?? []).filter((c) => !c.isEnabled).map((c) => c.penaltyType)), [catalog.data]);
  const availableTypes = PENALTY_TYPES.filter((p) => canManage || canRequest || (canWarn && p === 'Warning'));
  const direct = canManage || (type === 'Warning' && canWarn);

  const applyTypeDefaults = (next: PenaltyType) => {
    const entry = catalog.data?.find((c) => c.penaltyType === next);
    setParams(paramValuesFrom(entry?.defaultParameters, EMPTY_PARAMS));
    setScopeName(PENALTY_RULES[next].defaultScope);
    const targets = allowedTargets(next);
    if (!targets.includes(targetType)) setTargetType(targets[0]);
    if (entry?.defaultDurationDays) {
      const start = effectiveAt ? new Date(effectiveAt) : new Date();
      setExpiredAt(toLocalInput(new Date(start.getTime() + entry.defaultDurationDays * 86_400_000).toISOString()));
    } else {
      setExpiredAt('');
    }
  };

  useEffect(() => {
    if (!open) return;
    setScope(scopeFromContext(context));
    setType(defaultType);
    setTargetType(context?.playerId && !context.teamId ? 'Player' : 'Team');
    setParams(EMPTY_PARAMS);
    setScopeName(PENALTY_RULES[defaultType].defaultScope);
    setViolationId(context?.violationId ?? '');
    setReason('');
    setEffectiveAt('');
    setExpiredAt('');
    setSubmitted(false);
    setError(null);
    setConfirming(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Catalog defaults arrive after the tournament is known.
  useEffect(() => {
    if (open && catalog.data) applyTypeDefaults(type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, catalog.data]);

  const paramErrors = validateParams(type, params);
  const targetId = targetType === 'Team' ? scope.teamId : scope.playerId;
  const effectiveIso = fromLocalInput(effectiveAt);
  const expiredIso = fromLocalInput(expiredAt);
  const errors = {
    seasonId: !scope.seasonId ? t('validation.required') : undefined,
    matchId: rule.match === 'required' && !scope.matchId ? t('validation.required') : undefined,
    gameId: rule.game === 'required' && !scope.gameId ? t('validation.required') : undefined,
    teamId: targetType === 'Team' && !scope.teamId ? t('validation.required') : undefined,
    playerId: targetType === 'Player' && !scope.playerId ? t('validation.required') : undefined,
    type: disabledTypes.has(type) ? t('discipline.penalties.typeDisabled') : undefined,
    reason: !reason.trim() ? t('validation.required') : undefined,
    expiredAt:
      expiredIso && new Date(expiredIso).getTime() <= new Date(effectiveIso ?? Date.now()).getTime()
        ? t('discipline.penalties.expiryAfterEffective')
        : undefined,
  };
  const invalid = Object.values(errors).some(Boolean) || Object.keys(paramErrors).length > 0;

  const send = async () => {
    setError(null);
    try {
      const penalty = await create.mutateAsync({
        seasonId: scope.seasonId,
        violationId: violationId || null,
        penaltyType: type,
        targetType,
        targetId,
        scope: scopeName,
        parameters: buildParameters(type, params, { matchId: scope.matchId, gameId: scope.gameId }),
        reason: reason.trim(),
        effectiveAt: effectiveIso,
        expiredAt: expiredIso,
      });
      toast.success(penalty.status === 'Requested' ? t('discipline.penalties.requested') : t('discipline.penalties.issued'));
      onCreated?.(penalty);
      onClose();
    } catch (err) {
      setError(err);
      throw err;
    }
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted(true);
    if (invalid || create.isPending) return;
    // Result-affecting decisions issued directly change official results: confirm first (impact shown in the form).
    if (direct && rule.resultAffecting) {
      setConfirming(true);
      return;
    }
    void send().catch(() => undefined);
  };

  const violationOptions = (violations.data ?? [])
    .filter((v) => !scope.matchId || !v.matchId || v.matchId === scope.matchId)
    .map((v) => ({
      value: v.id,
      label: `${v.violationType} · ${names.team(v.teamId) || names.player(v.playerId) || '—'} · ${labels.violationStatus(v.status)}`,
    }));
  if (violationId && !violationOptions.some((o) => o.value === violationId)) {
    violationOptions.unshift({ value: violationId, label: violationId.slice(0, 8) });
  }

  return (
    <>
      <Modal
        open={open && !confirming}
        size="lg"
        title={canManage ? t('discipline.penalties.createTitle') : t('discipline.penalties.requestTitle')}
        onClose={onClose}
        busy={create.isPending}
        footer={
          <>
            <Button onClick={onClose} disabled={create.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant={direct && rule.resultAffecting ? 'danger' : 'primary'} type="submit" form="penalty-create-form" loading={create.isPending}>
              {direct ? t('discipline.penalties.issue') : t('discipline.penalties.submitRequest')}
            </Button>
          </>
        }
      >
        {completion.resolving ? (
          <LoadingState />
        ) : (
          <form id="penalty-create-form" className="form" onSubmit={submit} noValidate>
            {direct ? (
              <Alert tone="info">{canManage ? t('discipline.penalties.directInfo') : t('discipline.penalties.warningDirectInfo')}</Alert>
            ) : (
              <Alert tone="warning">{t('discipline.penalties.requestInfo')}</Alert>
            )}
            <div className="form-row">
              <Select
                label={t('discipline.penalties.fields.type')}
                value={type}
                error={submitted ? errors.type : undefined}
                hint={labels.penaltyTypeHint(type) || undefined}
                onChange={(e) => {
                  const next = e.target.value as PenaltyType;
                  setType(next);
                  applyTypeDefaults(next);
                }}
                options={availableTypes.map((p) => ({
                  value: p,
                  label: disabledTypes.has(p) ? `${labels.penaltyType(p)} (${t('discipline.catalog.disabled')})` : labels.penaltyType(p),
                  disabled: disabledTypes.has(p),
                }))}
              />
              <Select
                label={t('discipline.penalties.fields.targetType')}
                value={targetType}
                disabled={allowedTargets(type).length === 1}
                onChange={(e) => setTargetType(e.target.value as PenaltyTargetType)}
                options={allowedTargets(type).map((v) => ({ value: v, label: labels.targetType(v) }))}
              />
            </div>
            <ScopeFields
              value={scope}
              onChange={setScope}
              lockScope={lockScope ?? !!context?.matchId}
              show={{ match: rule.match !== 'none', game: rule.game !== 'none', team: targetType === 'Team', player: targetType === 'Player' }}
              required={{ match: rule.match === 'required', game: rule.game === 'required', team: targetType === 'Team', player: targetType === 'Player' }}
              errors={submitted ? errors : {}}
              labels={{ team: t('discipline.penalties.fields.targetTeam'), player: t('discipline.penalties.fields.targetPlayer') }}
            />
            {rule.match === 'none' && scope.matchId && <span className="field__hint">{t('discipline.penalties.matchIgnored')}</span>}
            <PenaltyParamsEditor
              type={type}
              values={params}
              onChange={setParams}
              errors={submitted ? paramErrors : {}}
              seasonId={scope.seasonId || undefined}
              bestOf={match?.bestOf}
            />
            {type === 'Disqualification' &&
              (canManage ? (
                <DisqualificationImpact seasonId={scope.seasonId || undefined} teamId={scope.teamId || undefined} policy={params.disqualificationPolicy} names={names} />
              ) : (
                <Alert tone="info">{t('discipline.impact.reviewerOnly')}</Alert>
              ))}
            {rule.resultAffecting && type !== 'Disqualification' && <Alert tone="warning">{t('discipline.penalties.resultAffectingInfo')}</Alert>}
            <div className="form-row">
              <Select
                label={t('discipline.penalties.fields.scope')}
                value={scopeName}
                onChange={(e) => setScopeName(e.target.value as PenaltyScope)}
                options={PENALTY_SCOPES.map((s) => ({ value: s, label: labels.scope(s) }))}
              />
              {canSeeViolations && (
                <Select
                  label={t('discipline.penalties.fields.violation')}
                  optional
                  value={violationId}
                  disabled={!scope.seasonId}
                  onChange={(e) => setViolationId(e.target.value)}
                  options={[{ value: '', label: t('discipline.scope.none') }, ...violationOptions]}
                />
              )}
            </div>
            <div className="form-row">
              <Input
                type="datetime-local"
                label={t('discipline.penalties.fields.effectiveAt')}
                optional
                hint={t('discipline.penalties.fields.effectiveAtHint')}
                value={effectiveAt}
                onChange={(e) => setEffectiveAt(e.target.value)}
              />
              <Input
                type="datetime-local"
                label={t('discipline.penalties.fields.expiredAt')}
                optional
                hint={rule.timed ? t('discipline.penalties.fields.expiredAtHint') : undefined}
                value={expiredAt}
                onChange={(e) => setExpiredAt(e.target.value)}
                error={submitted ? errors.expiredAt : undefined}
              />
            </div>
            <TextArea
              label={t('fields.reason')}
              value={reason}
              maxLength={1000}
              rows={3}
              onChange={(e) => setReason(e.target.value)}
              error={submitted ? errors.reason : undefined}
            />
            <ErrorAlert error={error ?? completion.error} />
          </form>
        )}
      </Modal>
      <ConfirmDialog
        open={confirming}
        title={t('discipline.penalties.confirmTitle', { type: labels.penaltyType(type) })}
        message={t('discipline.penalties.confirmMessage', {
          type: labels.penaltyType(type),
          target: targetType === 'Team' ? names.team(targetId) : names.player(targetId),
        })}
        warning={type === 'Disqualification' ? t('discipline.impact.confirmWarning') : t('discipline.penalties.resultAffectingInfo')}
        requireReason={false}
        confirmLabel={t('discipline.penalties.issue')}
        onConfirm={send}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
