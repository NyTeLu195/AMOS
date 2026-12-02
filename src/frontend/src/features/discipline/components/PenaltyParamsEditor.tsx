import { useTranslation } from 'react-i18next';
import { Checkbox, Input, Select } from '@/components/ui';
import { useStages } from '../api';
import { useDisciplineLabels } from '../labels';
import { PENALTY_RULES, type ParamKey, type ParamValues } from '../penaltyRules';
import { DISQUALIFICATION_POLICIES, type DisqualificationPolicy, type PenaltyParameters, type PenaltyType } from '../types';

export interface PenaltyParamsEditorProps {
  type: PenaltyType;
  values: ParamValues;
  onChange: (v: ParamValues) => void;
  /** Invalid fields (from validateParams), shown after the first submit. */
  errors?: Partial<Record<ParamKey, 'required' | 'range'>>;
  /** Season for the stage picker (Ranking Point Deduction). */
  seasonId?: string;
  /** Best-of of the selected match: limits the game number. */
  bestOf?: number;
  disabled?: boolean;
  /** Catalog defaults: hide fields that reference a specific stage / game. */
  defaultsOnly?: boolean;
}

/** Parameter inputs that adapt to the penalty type (PenaltyParameters, §31.3). */
export function PenaltyParamsEditor({ type, values, onChange, errors = {}, seasonId, bestOf, disabled, defaultsOnly }: PenaltyParamsEditorProps) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const rule = PENALTY_RULES[type];
  const has = (k: ParamKey) => rule.params.includes(k) && !(defaultsOnly && (k === 'stageId' || k === 'gameNumber'));
  const stages = useStages(has('stageId') ? seasonId : undefined);
  const set = <K extends keyof ParamValues>(k: K, v: ParamValues[K]) => onChange({ ...values, [k]: v });
  const msg = (k: ParamKey, range?: string) =>
    errors[k] === 'required' ? t('validation.required') : errors[k] === 'range' ? (range ?? t('discipline.params.invalid')) : undefined;

  if (!rule.params.some((k) => has(k))) {
    return <p className="subtle">{t('discipline.params.none')}</p>;
  }

  return (
    <div className="stack-sm">
      <div className="form-row">
        {has('banSlots') && (
          <Input
            type="number"
            min={1}
            max={10}
            label={t('discipline.params.banSlots')}
            hint={t('discipline.params.banSlotsHint')}
            value={values.banSlots}
            disabled={disabled}
            onChange={(e) => set('banSlots', e.target.value)}
            error={msg('banSlots', t('discipline.params.rangeBetween', { min: 1, max: 10 }))}
          />
        )}
        {has('gameNumber') && (
          <Input
            type="number"
            min={1}
            max={bestOf}
            label={t('discipline.params.gameNumber')}
            optional
            hint={t('discipline.params.gameNumberHint')}
            value={values.gameNumber}
            disabled={disabled}
            onChange={(e) => set('gameNumber', e.target.value)}
            error={msg('gameNumber')}
          />
        )}
        {has('maxSubstitutions') && (
          <Input
            type="number"
            min={0}
            max={50}
            label={t('discipline.params.maxSubstitutions')}
            hint={t('discipline.params.maxSubstitutionsHint')}
            value={values.maxSubstitutions}
            disabled={disabled}
            onChange={(e) => set('maxSubstitutions', e.target.value)}
            error={msg('maxSubstitutions', t('discipline.params.rangeBetween', { min: 0, max: 50 }))}
          />
        )}
        {has('points') && (
          <Input
            type="number"
            min={0}
            step="0.5"
            label={t('discipline.params.points')}
            hint={t('discipline.params.pointsHint')}
            value={values.points}
            disabled={disabled}
            onChange={(e) => set('points', e.target.value)}
            error={msg('points', t('discipline.params.positive'))}
          />
        )}
        {has('stageId') && (
          <Select
            label={t('discipline.params.stage')}
            optional
            hint={t('discipline.params.stageHint')}
            value={values.stageId}
            disabled={disabled || !seasonId}
            onChange={(e) => set('stageId', e.target.value)}
            options={[{ value: '', label: t('discipline.params.allStages') }, ...(stages.data ?? []).map((s) => ({ value: s.id, label: s.name }))]}
          />
        )}
        {has('amount') && (
          <Input
            type="number"
            min={0}
            step="any"
            label={t('discipline.params.amount')}
            hint={t('discipline.params.amountHint')}
            value={values.amount}
            disabled={disabled}
            onChange={(e) => set('amount', e.target.value)}
            error={msg('amount', t('discipline.params.positive'))}
          />
        )}
        {has('currency') && (
          <Input
            label={t('discipline.params.currency')}
            optional
            maxLength={8}
            placeholder="VND"
            value={values.currency}
            disabled={disabled}
            onChange={(e) => set('currency', e.target.value.toUpperCase())}
          />
        )}
        {has('disqualificationPolicy') && (
          <Select
            label={t('discipline.params.disqualificationPolicy')}
            value={values.disqualificationPolicy}
            disabled={disabled}
            onChange={(e) => set('disqualificationPolicy', e.target.value as DisqualificationPolicy)}
            error={msg('disqualificationPolicy')}
            options={[
              { value: '', label: t('discipline.scope.choose') },
              ...DISQUALIFICATION_POLICIES.map((p) => ({ value: p, label: labels.policy(p) })),
            ]}
          />
        )}
      </div>
      {(has('countGlobalBanPick') || has('countStatistics')) && (
        <div className="stack-sm">
          <span className="field__hint">{t('discipline.params.gameLossHint')}</span>
          {has('countGlobalBanPick') && (
            <Checkbox
              label={t('discipline.params.countGlobalBanPick')}
              checked={values.countGlobalBanPick}
              disabled={disabled}
              onChange={(e) => set('countGlobalBanPick', e.target.checked)}
            />
          )}
          {has('countStatistics') && (
            <Checkbox
              label={t('discipline.params.countStatistics')}
              checked={values.countStatistics}
              disabled={disabled}
              onChange={(e) => set('countStatistics', e.target.checked)}
            />
          )}
        </div>
      )}
      {has('disqualificationPolicy') && values.disqualificationPolicy && (
        <span className="field__hint">{t(`discipline.policyHints.${values.disqualificationPolicy}`)}</span>
      )}
    </div>
  );
}

/** One-line summary of the parameters of a penalty (for tables and details). */
export function useParamsSummary() {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  return (type: string, p: PenaltyParameters | null | undefined, names?: { match: (id: string) => string }) => {
    if (!p) return '';
    const parts: string[] = [];
    if (p.matchId && names) parts.push(names.match(p.matchId));
    if (p.gameNumber) parts.push(t('discipline.scope.gameLabel', { number: p.gameNumber }));
    if (p.banSlots !== null && p.banSlots !== undefined) parts.push(t('discipline.params.summary.banSlots', { n: p.banSlots }));
    if (p.maxSubstitutions !== null && p.maxSubstitutions !== undefined && type === 'SubstitutionRestriction')
      parts.push(t('discipline.params.summary.maxSubstitutions', { n: p.maxSubstitutions }));
    if (p.points) parts.push(t('discipline.params.summary.points', { points: p.points }));
    if (p.amount) parts.push(`${p.amount}${p.currency ? ` ${p.currency}` : ''}`);
    if (p.disqualificationPolicy) parts.push(labels.policy(p.disqualificationPolicy));
    if (type === 'GameLoss') {
      parts.push(p.countGlobalBanPick ? t('discipline.params.summary.countsBanPick') : t('discipline.params.summary.noBanPick'));
    }
    return parts.join(' · ');
  };
}
