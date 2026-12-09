import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Checkbox, Input, Select } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { useHeroCatalog, useHeroLookup } from '../api';
import {
  BestOfSelect,
  BoolSelect,
  DecidingGameEditor,
  decidingSummary,
  DraftSequenceEditor,
  HeroMultiPicker,
  NumberField,
  RankingEditor,
  rankingSummary,
  SequencePreview,
  sequenceSummary,
  StatisticsEditor,
  statisticsSummary,
  type HeroOption,
} from './editors';
import { DeadlineEditor, deadlineSummary } from './deadlineEditor';
import { RemindersEditor, remindersSummary } from './remindersEditor';
import { applyOverride, isOverridden, validateSettings, type SettingField, type SettingsErrors } from './model';
import { DEADLINE_OFF, DEFAULT_EVENT_TIME_ZONE, DRAFT_VALIDATION_MODES, REMINDERS_DEFAULT, TECHNICAL_DEFAULT, type DraftValidationMode, type MatchSettings, type SettingsOverride } from './types';

export interface MatchSettingsEditorProps {
  /**
   * Override at the edited level (Season / Stage / Match): a partial {@link SettingsOverride}; absent or null
   * members inherit. In `mode="full"` it must be a complete {@link MatchSettings} (System Default).
   */
  value: SettingsOverride;
  /**
   * Resolved settings the edited level inherits from — e.g. System Default for a season,
   * `GET /api/seasons/{id}/effective-settings` for a stage, `…?stageId=` for a match. Shown in the
   * "Inherited" column and copied into the override when a field is switched to "Override".
   * Falls back to the Technical Proposal defaults while loading.
   */
  effective: MatchSettings | null | undefined;
  /** Receives the next override (unchanged members kept; switched-off fields removed). */
  onChange: (next: SettingsOverride) => void;
  /** Display only (no toggles, inputs disabled). */
  readOnly?: boolean;
  /** "override" (default): inherit/override per field. "full": edit every value (System Default). */
  mode?: 'override' | 'full';
  /** Validation errors to show; computed from `applyOverride(effective, value)` when omitted. */
  errors?: SettingsErrors;
  /** Hero catalog for hero pickers; loaded from GET /api/heroes (Heroes.View) when omitted. */
  heroes?: HeroOption[];
}

const SUB_KEYS = ['unlimitedSubstitutions', 'maxSubstitutionsPerGame', 'maxSubstitutionsPerMatch'] as const;

/**
 * Reusable editor for match configuration (§10) at Season / Stage / Match level and for the System Default.
 * Each row shows the inherited value, an "Override" switch and the editor for the overriding value.
 */
export function MatchSettingsEditor({ value, effective, onChange, readOnly, mode = 'override', errors, heroes }: MatchSettingsEditorProps) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const full = mode === 'full';
  const base = effective ?? TECHNICAL_DEFAULT;
  const merged = useMemo(() => (full ? ({ ...TECHNICAL_DEFAULT, ...value } as MatchSettings) : applyOverride(base, value)), [full, base, value]);
  const errs = errors ?? validateSettings(merged);

  const catalog = useHeroCatalog(!heroes && hasPermission(Permissions.HeroesView));
  const lookup = useHeroLookup(catalog.data);
  const heroOptions = useMemo<HeroOption[] | undefined>(
    () =>
      heroes ??
      (catalog.data
        ? catalog.data
            .map((h) => ({ id: h.id, name: lookup.get(h.id)?.name ?? h.defaultName, avatarUrl: h.avatarUrl, inactive: h.status !== 'Active' }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : undefined),
    [heroes, catalog.data, lookup],
  );

  const patch = (p: SettingsOverride) => onChange({ ...value, ...p });
  const on = (f: SettingField) => full || isOverridden(value, f);

  const toggle = (f: SettingField, enabled: boolean) => {
    const next: SettingsOverride = { ...value };
    if (f === 'substitutions') {
      for (const k of SUB_KEYS) delete next[k];
      if (enabled) {
        next.unlimitedSubstitutions = true;
        next.maxSubstitutionsPerGame = base.maxSubstitutionsPerGame;
        next.maxSubstitutionsPerMatch = base.maxSubstitutionsPerMatch;
      }
    } else if (!enabled) {
      delete next[f];
    } else if (f === 'teamWebMatchAccess') {
      next.teamWebMatchAccess = base.teamWebMatchAccess ?? true;
    } else if (f === 'lineupDeadline' || f === 'itemDeadline') {
      next[f] = structuredClone(base[f] ?? DEADLINE_OFF);
    } else if (f === 'reminders') {
      next.reminders = structuredClone(base.reminders ?? REMINDERS_DEFAULT);
    } else if (f === 'eventTimeZone') {
      next.eventTimeZone = base.eventTimeZone ?? DEFAULT_EVENT_TIME_ZONE;
    } else if (f === 'disabledHeroIds') {
      next.disabledHeroIds = [];
    } else if (f === 'availableHeroIds') {
      // null would mean "inherit": start from the inherited pool, or every hero when everything is inherited.
      next.availableHeroIds = base.availableHeroIds ? [...base.availableHeroIds] : (heroOptions ?? []).filter((h) => !h.inactive).map((h) => h.id);
    } else {
      // Deep copy so editing never mutates the inherited object.
      (next as Record<string, unknown>)[f] = structuredClone(base[f]);
    }
    onChange(next);
  };

  const seconds = (v: number) => t('tournaments.settings.values.seconds', { value: v });
  const onOff = (v: boolean) => (v ? t('tournaments.settings.values.on') : t('tournaments.settings.values.off'));
  const heroCount = (ids: string[] | null) => (ids === null ? t('tournaments.settings.values.allHeroes') : t('tournaments.settings.values.heroCount', { count: ids.length }));
  const subs = (g: number | null, m: number | null) =>
    g === null && m === null
      ? t('tournaments.settings.values.unlimited')
      : t('tournaments.settings.values.subLimits', {
          perGame: g ?? t('tournaments.settings.values.noLimit'),
          perMatch: m ?? t('tournaments.settings.values.noLimit'),
        });

  const row = (f: SettingField, inherited: ReactNode, editor: ReactNode, opts?: { wide?: boolean }) => {
    const overridden = on(f);
    const error = errs[f];
    return (
      <div className={`ms-row${overridden && !full ? ' ms-row--overridden' : ''}${opts?.wide ? ' ms-row--wide' : ''}`} key={f}>
        <div className="ms-row__label">
          <div className="ms-row__title">
            {t(`tournaments.settings.fields.${f}`)}
            {overridden && !full && (
              <Badge tone="primary">{t('tournaments.settings.overridden')}</Badge>
            )}
          </div>
          <div className="ms-row__hint">{t(`tournaments.settings.hints.${f}`)}</div>
        </div>
        {!full && (
          <div className="ms-row__inherited">
            <span className="ms-row__caption">{t('tournaments.settings.inherited')}</span>
            {inherited}
          </div>
        )}
        <div className="ms-row__value">
          {!full && !readOnly && (
            <Checkbox label={t('tournaments.settings.override')} checked={overridden} onChange={(e) => toggle(f, e.target.checked)} />
          )}
          {overridden ? (
            <div className="ms-row__editor">{editor}</div>
          ) : (
            <span className="muted">{t('tournaments.settings.inherits')}</span>
          )}
          {overridden && error && (
            <div className="field__error" role="alert">
              {t(`tournaments.settings.validation.${error.key}`, error.params)}
            </div>
          )}
        </div>
      </div>
    );
  };

  const disabled = readOnly;
  const limited = merged.maxSubstitutionsPerGame !== null || merged.maxSubstitutionsPerMatch !== null;
  const setSubs = (g: number | null, m: number | null) =>
    full ? patch({ maxSubstitutionsPerGame: g, maxSubstitutionsPerMatch: m }) : patch({ unlimitedSubstitutions: true, maxSubstitutionsPerGame: g, maxSubstitutionsPerMatch: m });

  return (
    <div className={`ms-editor${full ? ' ms-editor--full' : ''}`}>
      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.format')}</h3>
        {row('bestOf', t('tournaments.settings.values.bestOf', { value: base.bestOf }), <BestOfSelect value={merged.bestOf} disabled={disabled} onChange={(v) => patch({ bestOf: v })} />)}
        {row(
          'confirmationTimeLimitSeconds',
          seconds(base.confirmationTimeLimitSeconds),
          <NumberField
            value={merged.confirmationTimeLimitSeconds}
            min={10}
            max={3600}
            suffix={t('tournaments.settings.values.secondsUnit')}
            disabled={disabled}
            onChange={(v) => patch({ confirmationTimeLimitSeconds: v ?? Number.NaN })}
          />,
        )}
        {row(
          'overrideConfirmationTimeLimitSeconds',
          seconds(base.overrideConfirmationTimeLimitSeconds),
          <NumberField
            value={merged.overrideConfirmationTimeLimitSeconds}
            min={10}
            max={3600}
            suffix={t('tournaments.settings.values.secondsUnit')}
            disabled={disabled}
            onChange={(v) => patch({ overrideConfirmationTimeLimitSeconds: v ?? Number.NaN })}
          />,
        )}
        {row(
          'teamConfirmationPassword',
          onOff(base.teamConfirmationPassword),
          <BoolSelect
            label={t('tournaments.settings.fields.teamConfirmationPassword')}
            value={merged.teamConfirmationPassword}
            disabled={disabled}
            onChange={(v) => patch({ teamConfirmationPassword: v })}
          />,
        )}
        {row(
          'campSignatureRequired',
          onOff(base.campSignatureRequired),
          <BoolSelect
            label={t('tournaments.settings.fields.campSignatureRequired')}
            value={merged.campSignatureRequired}
            disabled={disabled}
            onChange={(v) => patch({ campSignatureRequired: v })}
          />,
        )}
        {row(
          'overridePasswordConfirmation',
          onOff(base.overridePasswordConfirmation),
          <BoolSelect
            label={t('tournaments.settings.fields.overridePasswordConfirmation')}
            value={merged.overridePasswordConfirmation}
            disabled={disabled}
            onChange={(v) => patch({ overridePasswordConfirmation: v })}
          />,
        )}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.draft')}</h3>
        {row(
          'globalBanPickEnabled',
          onOff(base.globalBanPickEnabled),
          <BoolSelect label={t('tournaments.settings.fields.globalBanPickEnabled')} value={merged.globalBanPickEnabled} disabled={disabled} onChange={(v) => patch({ globalBanPickEnabled: v })} />,
        )}
        {row(
          'draftValidationMode',
          t(`tournaments.settings.enums.validationMode.${base.draftValidationMode}`),
          <Select
            aria-label={t('tournaments.settings.fields.draftValidationMode')}
            value={merged.draftValidationMode}
            disabled={disabled}
            onChange={(e) => patch({ draftValidationMode: e.target.value as DraftValidationMode })}
            options={DRAFT_VALIDATION_MODES.map((m) => ({ value: m, label: t(`tournaments.settings.enums.validationMode.${m}`) }))}
          />,
        )}
        {row(
          'draftSequence',
          <div className="stack-xs">
            <span>{sequenceSummary(t, base.draftSequence)}</span>
            <SequencePreview steps={base.draftSequence} />
          </div>,
          <DraftSequenceEditor value={merged.draftSequence} disabled={disabled} onChange={(v) => patch({ draftSequence: v })} />,
          { wide: true },
        )}
        {row(
          'hiddenDraftDurationSeconds',
          seconds(base.hiddenDraftDurationSeconds),
          <NumberField
            value={merged.hiddenDraftDurationSeconds}
            min={5}
            max={3600}
            suffix={t('tournaments.settings.values.secondsUnit')}
            disabled={disabled}
            onChange={(v) => patch({ hiddenDraftDurationSeconds: v ?? Number.NaN })}
          />,
        )}
        {row(
          'decidingGame',
          decidingSummary(t, base.decidingGame),
          <DecidingGameEditor
            value={merged.decidingGame}
            bestOf={merged.bestOf}
            heroes={heroOptions}
            disabled={disabled}
            onChange={(v) => patch({ decidingGame: v })}
          />,
          { wide: true },
        )}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.heroes')}</h3>
        {row(
          'availableHeroIds',
          heroCount(base.availableHeroIds),
          <div className="stack-sm">
            {/* In an override, null means "inherit", so "every hero" only exists in full mode (System Default). */}
            {full && (
              <Checkbox
                label={t('tournaments.settings.values.allHeroes')}
                checked={merged.availableHeroIds === null}
                disabled={disabled}
                onChange={(e) => patch({ availableHeroIds: e.target.checked ? null : [] })}
              />
            )}
            {merged.availableHeroIds !== null && (
              <HeroMultiPicker selected={merged.availableHeroIds} heroes={heroOptions} disabled={disabled} onChange={(v) => patch({ availableHeroIds: v })} />
            )}
          </div>,
          { wide: true },
        )}
        {row(
          'disabledHeroIds',
          heroCount(base.disabledHeroIds),
          <HeroMultiPicker
            selected={full ? merged.disabledHeroIds : value.disabledHeroIds ?? []}
            locked={full ? undefined : base.disabledHeroIds}
            heroes={heroOptions}
            disabled={disabled}
            onChange={(v) => patch({ disabledHeroIds: v })}
          />,
          { wide: true },
        )}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.substitutions')}</h3>
        {row(
          'substitutions',
          subs(base.maxSubstitutionsPerGame, base.maxSubstitutionsPerMatch),
          <div className="stack-sm">
            <Select
              aria-label={t('tournaments.settings.fields.substitutions')}
              value={limited ? 'limited' : 'unlimited'}
              disabled={disabled}
              onChange={(e) => (e.target.value === 'limited' ? setSubs(1, null) : setSubs(null, null))}
              options={[
                { value: 'unlimited', label: t('tournaments.settings.values.unlimited') },
                { value: 'limited', label: t('tournaments.settings.values.limited') },
              ]}
            />
            {limited && (
              <div className="form-row">
                <NumberField
                  label={t('tournaments.settings.values.perGame')}
                  value={merged.maxSubstitutionsPerGame}
                  min={0}
                  allowEmpty
                  placeholder={t('tournaments.settings.values.noLimit')}
                  disabled={disabled}
                  onChange={(v) => setSubs(v, merged.maxSubstitutionsPerMatch)}
                />
                <NumberField
                  label={t('tournaments.settings.values.perMatch')}
                  value={merged.maxSubstitutionsPerMatch}
                  min={0}
                  allowEmpty
                  placeholder={t('tournaments.settings.values.noLimit')}
                  disabled={disabled}
                  onChange={(v) => setSubs(merged.maxSubstitutionsPerGame, v)}
                />
              </div>
            )}
          </div>,
        )}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.statistics')}</h3>
        {row(
          'gameStatistics',
          statisticsSummary(t, base.gameStatistics),
          <StatisticsEditor value={merged.gameStatistics} disabled={disabled} onChange={(v) => patch({ gameStatistics: v })} />,
          { wide: true },
        )}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.ranking')}</h3>
        {row('ranking', rankingSummary(t, base.ranking), <RankingEditor value={merged.ranking} disabled={disabled} onChange={(v) => patch({ ranking: v })} />, {
          wide: true,
        })}
      </section>

      <section className="ms-section">
        <h3 className="ms-section__title">{t('tournaments.settings.sections.teamPortal')}</h3>
        {row(
          'teamWebMatchAccess',
          onOff(base.teamWebMatchAccess ?? true),
          <BoolSelect
            label={t('tournaments.settings.fields.teamWebMatchAccess')}
            value={merged.teamWebMatchAccess ?? true}
            disabled={disabled}
            onChange={(v) => patch({ teamWebMatchAccess: v })}
          />,
        )}
        {row(
          'lineupDeadline',
          deadlineSummary(t, base.lineupDeadline),
          <DeadlineEditor
            label={t('tournaments.settings.fields.lineupDeadline')}
            value={merged.lineupDeadline}
            disabled={disabled}
            onChange={(v) => patch({ lineupDeadline: v })}
          />,
        )}
        {row(
          'itemDeadline',
          deadlineSummary(t, base.itemDeadline),
          <DeadlineEditor
            label={t('tournaments.settings.fields.itemDeadline')}
            value={merged.itemDeadline}
            disabled={disabled}
            onChange={(v) => patch({ itemDeadline: v })}
          />,
        )}
        {row(
          'eventTimeZone',
          base.eventTimeZone ?? DEFAULT_EVENT_TIME_ZONE,
          <Input
            aria-label={t('tournaments.settings.fields.eventTimeZone')}
            value={merged.eventTimeZone ?? ''}
            placeholder={DEFAULT_EVENT_TIME_ZONE}
            disabled={disabled}
            onChange={(e) => patch({ eventTimeZone: e.target.value })}
          />,
        )}
        {row('reminders', remindersSummary(t, base.reminders), <RemindersEditor value={merged.reminders} disabled={disabled} onChange={(v) => patch({ reminders: v })} />)}
      </section>
    </div>
  );
}

/** Read-only summary of resolved settings (effective preview, match snapshot). */
export function MatchSettingsSummary({ settings, heroNames }: { settings: MatchSettings; heroNames?: Map<string, { name: string }> }) {
  const { t } = useTranslation();
  const seconds = (v: number) => t('tournaments.settings.values.seconds', { value: v });
  const onOff = (v: boolean) => (v ? t('tournaments.settings.values.on') : t('tournaments.settings.values.off'));
  const heroes = (ids: string[] | null) => {
    if (ids === null) return t('tournaments.settings.values.allHeroes');
    if (ids.length === 0) return t('common.none');
    const names = heroNames ? ids.map((id) => heroNames.get(id)?.name ?? id.slice(0, 8)) : null;
    return names ? `${names.slice(0, 12).join(', ')}${names.length > 12 ? ` (+${names.length - 12})` : ''}` : t('tournaments.settings.values.heroCount', { count: ids.length });
  };
  const items: [string, ReactNode][] = [
    ['bestOf', t('tournaments.settings.values.bestOf', { value: settings.bestOf })],
    ['confirmationTimeLimitSeconds', seconds(settings.confirmationTimeLimitSeconds)],
    ['overrideConfirmationTimeLimitSeconds', seconds(settings.overrideConfirmationTimeLimitSeconds)],
    ['teamConfirmationPassword', onOff(settings.teamConfirmationPassword)],
    ['campSignatureRequired', onOff(settings.campSignatureRequired)],
    ['overridePasswordConfirmation', onOff(settings.overridePasswordConfirmation)],
    ['globalBanPickEnabled', onOff(settings.globalBanPickEnabled)],
    ['draftValidationMode', t(`tournaments.settings.enums.validationMode.${settings.draftValidationMode}`)],
    [
      'draftSequence',
      <div className="stack-xs" key="seq">
        <span>{sequenceSummary(t, settings.draftSequence)}</span>
        <SequencePreview steps={settings.draftSequence} />
      </div>,
    ],
    ['hiddenDraftDurationSeconds', seconds(settings.hiddenDraftDurationSeconds)],
    ['decidingGame', decidingSummary(t, settings.decidingGame)],
    ['availableHeroIds', heroes(settings.availableHeroIds)],
    ['disabledHeroIds', heroes(settings.disabledHeroIds)],
    [
      'substitutions',
      settings.maxSubstitutionsPerGame === null && settings.maxSubstitutionsPerMatch === null
        ? t('tournaments.settings.values.unlimited')
        : t('tournaments.settings.values.subLimits', {
            perGame: settings.maxSubstitutionsPerGame ?? t('tournaments.settings.values.noLimit'),
            perMatch: settings.maxSubstitutionsPerMatch ?? t('tournaments.settings.values.noLimit'),
          }),
    ],
    ['gameStatistics', statisticsSummary(t, settings.gameStatistics)],
    ['ranking', rankingSummary(t, settings.ranking)],
    ['teamWebMatchAccess', onOff(settings.teamWebMatchAccess ?? true)],
    ['lineupDeadline', deadlineSummary(t, settings.lineupDeadline)],
    ['itemDeadline', deadlineSummary(t, settings.itemDeadline)],
    ['eventTimeZone', settings.eventTimeZone ?? DEFAULT_EVENT_TIME_ZONE],
    ['reminders', remindersSummary(t, settings.reminders)],
  ];
  return (
    <dl className="kv ms-summary">
      {items.map(([k, v]) => (
        <div key={k} className="ms-summary__item">
          <dt>{t(`tournaments.settings.fields.${k}`)}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export { applyOverride, hasErrors, normalizeOverride, validateOverride, validateSettings, type SettingsErrors } from './model';
export type { HeroOption } from './editors';
export type { MatchSettings, SettingsOverride } from './types';
