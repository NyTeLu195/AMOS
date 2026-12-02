import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Checkbox, Input, Select } from '@/components/ui';
import { apiBase } from '@/lib/api/config';
import { sequenceStats } from './model';
import {
  BEST_OF_VALUES,
  DRAFT_ACTIONS,
  DRAFT_SIDES,
  RANKING_POINTS_MODES,
  STANDARD_SEQUENCE,
  STATISTIC_FIELDS,
  STATISTIC_REQUIREMENTS,
  TIE_BREAKERS,
  type DecidingGameSettings,
  type DraftActionType,
  type DraftSide,
  type DraftStep,
  type RankingPointsMode,
  type RankingSettings,
  type StatisticRequirement,
} from './types';

/** Hero shown in pickers (from the Heroes catalog). */
export interface HeroOption {
  id: string;
  name: string;
  avatarUrl: string | null;
  inactive?: boolean;
}

const num = (raw: string): number => (raw.trim() === '' ? Number.NaN : Number(raw));
const shown = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(v));

export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  label,
  suffix,
  allowEmpty,
  placeholder,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  label?: string;
  suffix?: string;
  /** Empty input = null (e.g. "no limit"). */
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="ms-number">
      <Input
        type="number"
        label={label}
        value={shown(value)}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => onChange(allowEmpty && e.target.value.trim() === '' ? null : num(e.target.value))}
      />
      {suffix && <span className="ms-number__suffix">{suffix}</span>}
    </div>
  );
}

export function BestOfSelect({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <Select
      aria-label={t('tournaments.settings.fields.bestOf')}
      value={String(value)}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      options={BEST_OF_VALUES.map((b) => ({ value: String(b), label: t('tournaments.settings.values.bestOf', { value: b }) }))}
    />
  );
}

export function BoolSelect({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  const { t } = useTranslation();
  return (
    <Select
      aria-label={label}
      value={value ? 'true' : 'false'}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value === 'true')}
      options={[
        { value: 'true', label: t('tournaments.settings.values.on') },
        { value: 'false', label: t('tournaments.settings.values.off') },
      ]}
    />
  );
}

// ------------------------------------------------------------------ Draft sequence

export function SequencePreview({ steps }: { steps: DraftStep[] }) {
  const { t } = useTranslation();
  return (
    <div className="ms-seq-preview" aria-label={t('tournaments.settings.sequence.preview')}>
      {steps.map((s, i) => (
        <span
          key={i}
          className={`ms-seq-chip ms-seq-chip--${s.side.toLowerCase()} ms-seq-chip--${s.action.toLowerCase()}`}
          title={`${i + 1}. ${t('tournaments.settings.sequence.phaseN', { phase: s.phase })} · ${t(`tournaments.settings.enums.side.${s.side}`)} · ${t(`tournaments.settings.enums.action.${s.action}`)}`}
        >
          {t(`tournaments.settings.enums.actionShort.${s.action}`)}
        </span>
      ))}
    </div>
  );
}

export function sequenceSummary(t: (k: string, o?: Record<string, unknown>) => string, steps: DraftStep[]) {
  return t('tournaments.settings.sequence.summary', sequenceStats(steps));
}

export function DraftSequenceEditor({ value, onChange, disabled }: { value: DraftStep[]; onChange: (v: DraftStep[]) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const stats = sequenceStats(value);
  const update = (i: number, patch: Partial<DraftStep>) => onChange(value.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => {
    const last = value[value.length - 1];
    onChange([...value, { phase: last?.phase ?? 1, side: last?.side === 'Blue' ? 'Red' : 'Blue', action: last?.action ?? 'Ban' }]);
  };

  return (
    <div className="stack-sm">
      <SequencePreview steps={value} />
      <div className="row">
        <Badge tone={stats.valid ? 'success' : 'danger'}>{sequenceSummary(t, value)}</Badge>
      </div>
      <div className="ms-seq-table-wrap">
        <table className="table ms-seq-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{t('tournaments.settings.sequence.phase')}</th>
              <th>{t('tournaments.settings.sequence.side')}</th>
              <th>{t('tournaments.settings.sequence.action')}</th>
              <th>
                <span className="sr-only">{t('common.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {value.map((s, i) => (
              <tr key={i}>
                <td className="mono">{i + 1}</td>
                <td>
                  <input
                    className="input ms-input-xs"
                    type="number"
                    min={1}
                    value={shown(s.phase)}
                    disabled={disabled}
                    aria-label={t('tournaments.settings.sequence.phase')}
                    onChange={(e) => update(i, { phase: num(e.target.value) })}
                  />
                </td>
                <td>
                  <select
                    className="select"
                    value={s.side}
                    disabled={disabled}
                    aria-label={t('tournaments.settings.sequence.side')}
                    onChange={(e) => update(i, { side: e.target.value as DraftSide })}
                  >
                    {DRAFT_SIDES.map((x) => (
                      <option key={x} value={x}>
                        {t(`tournaments.settings.enums.side.${x}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="select"
                    value={s.action}
                    disabled={disabled}
                    aria-label={t('tournaments.settings.sequence.action')}
                    onChange={(e) => update(i, { action: e.target.value as DraftActionType })}
                  >
                    {DRAFT_ACTIONS.map((x) => (
                      <option key={x} value={x}>
                        {t(`tournaments.settings.enums.action.${x}`)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="table__actions">
                  {!disabled && (
                    <div className="row">
                      <Button size="sm" variant="ghost" iconOnly icon="chevronLeft" className="ms-rot" label={t('tournaments.common.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button
                        size="sm"
                        variant="ghost"
                        iconOnly
                        icon="chevronRight"
                        className="ms-rot"
                        label={t('tournaments.common.moveDown')}
                        disabled={i === value.length - 1}
                        onClick={() => move(i, 1)}
                      />
                      <Button size="sm" variant="danger-ghost" iconOnly icon="x" label={t('tournaments.common.remove')} onClick={() => onChange(value.filter((_, j) => j !== i))} />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled && (
        <div className="row">
          <Button size="sm" icon="plus" onClick={add} disabled={value.length >= 40}>
            {t('tournaments.settings.sequence.addStep')}
          </Button>
          <Button size="sm" icon="refresh" onClick={() => onChange(STANDARD_SEQUENCE.map((s) => ({ ...s })))}>
            {t('tournaments.settings.sequence.useStandard')}
          </Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Heroes

export function HeroMultiPicker({
  selected,
  onChange,
  heroes,
  locked,
  disabled,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  heroes: HeroOption[] | undefined;
  /** Shown as selected and not removable (e.g. disabled at a higher level). */
  locked?: string[];
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (heroes ?? []).filter((h) => !s || h.name.toLowerCase().includes(s));
  }, [heroes, search]);
  const set = new Set(selected);
  const lockedSet = new Set(locked ?? []);

  if (!heroes) {
    return <div className="subtle">{t('tournaments.settings.heroes.noCatalog', { count: selected.length })}</div>;
  }

  const toggle = (id: string) => {
    if (disabled || lockedSet.has(id)) return;
    onChange(set.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  return (
    <div className="stack-sm">
      <div className="row">
        <input
          className="input ms-hero-search"
          type="search"
          value={search}
          placeholder={t('tournaments.settings.heroes.search')}
          aria-label={t('tournaments.settings.heroes.search')}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Badge tone="info">{t('tournaments.settings.heroes.selected', { count: new Set([...selected, ...(locked ?? [])]).size })}</Badge>
        {!disabled && (
          <>
            <Button size="sm" variant="ghost" onClick={() => onChange(Array.from(new Set([...selected, ...filtered.filter((h) => !lockedSet.has(h.id)).map((h) => h.id)])))}>
              {t('tournaments.settings.heroes.selectShown')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onChange([])}>
              {t('common.clear')}
            </Button>
          </>
        )}
      </div>
      <div className="ms-hero-grid" role="group">
        {filtered.map((h) => {
          const isLocked = lockedSet.has(h.id);
          const on = set.has(h.id) || isLocked;
          return (
            <button
              key={h.id}
              type="button"
              className={`ms-hero${on ? ' ms-hero--on' : ''}${isLocked ? ' ms-hero--locked' : ''}${h.inactive ? ' ms-hero--inactive' : ''}`}
              aria-pressed={on}
              disabled={disabled || isLocked}
              title={isLocked ? t('tournaments.settings.heroes.lockedInherited') : h.name}
              onClick={() => toggle(h.id)}
            >
              {h.avatarUrl ? <img src={`${apiBase}${h.avatarUrl}`} alt="" loading="lazy" /> : <span className="ms-hero__ph" />}
              <span className="ms-hero__name">{h.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Deciding game

/** Values of DecidingGameSettings.MinimumBestOf ('' = every Best Of). */
export const DECIDING_MINIMUM_BEST_OF = [3, 5, 7] as const;

export function DecidingGameEditor({
  value,
  onChange,
  heroes,
  disabled,
  bestOf,
}: {
  value: DecidingGameSettings;
  onChange: (v: DecidingGameSettings) => void;
  heroes: HeroOption[] | undefined;
  disabled?: boolean;
  /** Effective series Best Of at this level (shows whether the rules are used). */
  bestOf?: number;
}) {
  const { t } = useTranslation();
  const set = <K extends keyof DecidingGameSettings>(k: K, v: DecidingGameSettings[K]) => onChange({ ...value, [k]: v });
  const minimum = value.minimumBestOf ?? null;
  const notUsed = minimum !== null && bestOf !== undefined && Number.isFinite(bestOf) && bestOf < minimum;
  return (
    <div className="stack-sm">
      <Select
        label={t('tournaments.settings.deciding.minimumBestOf')}
        hint={t('tournaments.settings.deciding.minimumBestOfHint')}
        value={minimum === null ? '' : String(minimum)}
        disabled={disabled}
        onChange={(e) => set('minimumBestOf', e.target.value === '' ? null : Number(e.target.value))}
        options={[
          { value: '', label: t('tournaments.settings.deciding.minimumBestOfAny') },
          ...DECIDING_MINIMUM_BEST_OF.map((n) => ({ value: String(n), label: t(`tournaments.settings.deciding.minimumBestOfOptions.${n}`) })),
        ]}
      />
      {notUsed && <p className="subtle">{t('tournaments.settings.deciding.notUsedForBestOf', { bestOf, minimum })}</p>}
      <div className="check-group">
        <Checkbox
          label={t('tournaments.settings.deciding.ignoreGlobalBanPick')}
          checked={value.ignoreGlobalBanPick}
          disabled={disabled}
          onChange={(e) => set('ignoreGlobalBanPick', e.target.checked)}
        />
        <Checkbox
          label={t('tournaments.settings.deciding.allowMirrorPick')}
          checked={value.allowMirrorPick}
          disabled={disabled}
          onChange={(e) => set('allowMirrorPick', e.target.checked)}
        />
        <Checkbox label={t('tournaments.settings.deciding.hiddenDraft')} checked={value.hiddenDraft} disabled={disabled} onChange={(e) => set('hiddenDraft', e.target.checked)} />
      </div>
      <NumberField
        label={t('tournaments.settings.deciding.hiddenDuration')}
        value={value.hiddenDraftDurationSeconds}
        min={5}
        max={3600}
        suffix={t('tournaments.settings.values.secondsUnit')}
        disabled={disabled}
        onChange={(v) => set('hiddenDraftDurationSeconds', v ?? Number.NaN)}
      />
      <Checkbox
        label={t('tournaments.settings.deciding.customSequence')}
        checked={value.draftSequence !== null}
        disabled={disabled}
        onChange={(e) => set('draftSequence', e.target.checked ? STANDARD_SEQUENCE.map((s) => ({ ...s })) : null)}
      />
      {value.draftSequence && <DraftSequenceEditor value={value.draftSequence} onChange={(v) => set('draftSequence', v)} disabled={disabled} />}
      <Checkbox
        label={t('tournaments.settings.deciding.customHeroes')}
        checked={value.availableHeroIds !== null}
        disabled={disabled}
        onChange={(e) => set('availableHeroIds', e.target.checked ? [] : null)}
      />
      {value.availableHeroIds && (
        <HeroMultiPicker selected={value.availableHeroIds} onChange={(v) => set('availableHeroIds', v)} heroes={heroes} disabled={disabled} />
      )}
    </div>
  );
}

export function decidingSummary(t: (k: string, o?: Record<string, unknown>) => string, d: DecidingGameSettings) {
  const parts = [
    d.minimumBestOf != null && t(`tournaments.settings.deciding.minimumBestOfOptions.${d.minimumBestOf}`, { defaultValue: `≥ BO${d.minimumBestOf}` }),
    d.ignoreGlobalBanPick && t('tournaments.settings.deciding.ignoreGlobalBanPick'),
    d.allowMirrorPick && t('tournaments.settings.deciding.allowMirrorPick'),
    d.hiddenDraft && `${t('tournaments.settings.deciding.hiddenDraft')} (${t('tournaments.settings.values.seconds', { value: d.hiddenDraftDurationSeconds })})`,
    d.draftSequence && t('tournaments.settings.deciding.customSequence'),
    d.availableHeroIds && t('tournaments.settings.values.heroCount', { count: d.availableHeroIds.length }),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('tournaments.settings.values.standardRules');
}

// ------------------------------------------------------------------ Statistics

export function StatisticsEditor({
  value,
  onChange,
  disabled,
}: {
  value: Record<string, StatisticRequirement>;
  onChange: (v: Record<string, StatisticRequirement>) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="ms-stats">
      {STATISTIC_FIELDS.map((f) => (
        <label key={f} className="ms-stats__row">
          <span>{t(`tournaments.settings.enums.stat.${f}`)}</span>
          <select
            className="select"
            value={value[f] ?? 'Optional'}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, [f]: e.target.value as StatisticRequirement })}
          >
            {STATISTIC_REQUIREMENTS.map((r) => (
              <option key={r} value={r}>
                {t(`tournaments.settings.enums.statReq.${r}`)}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

export function statisticsSummary(t: (k: string, o?: Record<string, unknown>) => string, v: Record<string, StatisticRequirement>) {
  const count = (r: StatisticRequirement) => STATISTIC_FIELDS.filter((f) => (v[f] ?? 'Optional') === r).length;
  return t('tournaments.settings.values.statsSummary', { required: count('Required'), optional: count('Optional'), disabled: count('Disabled') });
}

// ------------------------------------------------------------------ Ranking

export function RankingEditor({ value, onChange, disabled }: { value: RankingSettings; onChange: (v: RankingSettings) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const set = <K extends keyof RankingSettings>(k: K, v: RankingSettings[K]) => onChange({ ...value, [k]: v });
  const remaining = TIE_BREAKERS.filter((x) => !value.tieBreakers.includes(x));
  const moveTb = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.tieBreakers.length) return;
    const next = [...value.tieBreakers];
    [next[i], next[j]] = [next[j], next[i]];
    set('tieBreakers', next);
  };

  return (
    <div className="stack-sm">
      <div className="form-row">
        <Select
          label={t('tournaments.settings.ranking.mode')}
          value={value.mode}
          disabled={disabled}
          onChange={(e) => set('mode', e.target.value as RankingPointsMode)}
          options={RANKING_POINTS_MODES.map((m) => ({ value: m, label: t(`tournaments.settings.enums.rankingMode.${m}`) }))}
        />
        <NumberField label={t('tournaments.settings.ranking.pointsPerMatchWin')} value={value.pointsPerMatchWin} step={0.5} disabled={disabled} onChange={(v) => set('pointsPerMatchWin', v ?? Number.NaN)} />
        <NumberField label={t('tournaments.settings.ranking.pointsPerGameWin')} value={value.pointsPerGameWin} step={0.5} disabled={disabled} onChange={(v) => set('pointsPerGameWin', v ?? Number.NaN)} />
      </div>

      <div className="ms-subtitle">{t('tournaments.settings.ranking.scoreRules')}</div>
      {value.scoreRules.length === 0 ? (
        <div className="subtle">{t('tournaments.settings.ranking.noScoreRules')}</div>
      ) : (
        <div className="ms-seq-table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('tournaments.settings.fields.bestOf')}</th>
                <th>{t('tournaments.settings.ranking.score')}</th>
                <th>{t('tournaments.settings.ranking.winnerPoints')}</th>
                <th>{t('tournaments.settings.ranking.loserPoints')}</th>
                <th>
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {value.scoreRules.map((r, i) => {
                const upd = (patch: Partial<typeof r>) => set('scoreRules', value.scoreRules.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                const wins = Math.floor(r.bestOf / 2) + 1;
                return (
                  <tr key={i}>
                    <td>
                      <select
                        className="select"
                        value={r.bestOf}
                        disabled={disabled}
                        aria-label={t('tournaments.settings.fields.bestOf')}
                        onChange={(e) => {
                          const bo = Number(e.target.value);
                          const w = Math.floor(bo / 2) + 1;
                          upd({ bestOf: bo, winnerGames: w, loserGames: Math.min(r.loserGames, w - 1) });
                        }}
                      >
                        {BEST_OF_VALUES.map((b) => (
                          <option key={b} value={b}>
                            {t('tournaments.settings.values.bestOf', { value: b })}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        className="select"
                        value={r.loserGames}
                        disabled={disabled}
                        aria-label={t('tournaments.settings.ranking.score')}
                        onChange={(e) => upd({ loserGames: Number(e.target.value), winnerGames: wins })}
                      >
                        {Array.from({ length: wins }, (_, k) => (
                          <option key={k} value={k}>
                            {wins} – {k}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="input ms-input-xs"
                        type="number"
                        step={0.5}
                        value={shown(r.winnerPoints)}
                        disabled={disabled}
                        aria-label={t('tournaments.settings.ranking.winnerPoints')}
                        onChange={(e) => upd({ winnerPoints: num(e.target.value) })}
                      />
                    </td>
                    <td>
                      <input
                        className="input ms-input-xs"
                        type="number"
                        step={0.5}
                        value={shown(r.loserPoints)}
                        disabled={disabled}
                        aria-label={t('tournaments.settings.ranking.loserPoints')}
                        onChange={(e) => upd({ loserPoints: num(e.target.value) })}
                      />
                    </td>
                    <td className="table__actions">
                      {!disabled && (
                        <Button
                          size="sm"
                          variant="danger-ghost"
                          iconOnly
                          icon="x"
                          label={t('tournaments.common.remove')}
                          onClick={() => set('scoreRules', value.scoreRules.filter((_, j) => j !== i))}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!disabled && (
        <div>
          <Button
            size="sm"
            icon="plus"
            onClick={() => set('scoreRules', [...value.scoreRules, { bestOf: 3, winnerGames: 2, loserGames: 0, winnerPoints: 3, loserPoints: 0 }])}
          >
            {t('tournaments.settings.ranking.addRule')}
          </Button>
        </div>
      )}

      <div className="ms-subtitle">{t('tournaments.settings.ranking.tieBreakers')}</div>
      <ol className="ms-tb-list">
        {value.tieBreakers.map((tb, i) => (
          <li key={tb}>
            <span className="grow">{t(`tournaments.settings.enums.tieBreaker.${tb}`, { defaultValue: tb })}</span>
            {!disabled && (
              <span className="row">
                <Button size="sm" variant="ghost" iconOnly icon="chevronLeft" className="ms-rot" label={t('tournaments.common.moveUp')} disabled={i === 0} onClick={() => moveTb(i, -1)} />
                <Button
                  size="sm"
                  variant="ghost"
                  iconOnly
                  icon="chevronRight"
                  className="ms-rot"
                  label={t('tournaments.common.moveDown')}
                  disabled={i === value.tieBreakers.length - 1}
                  onClick={() => moveTb(i, 1)}
                />
                <Button size="sm" variant="danger-ghost" iconOnly icon="x" label={t('tournaments.common.remove')} onClick={() => set('tieBreakers', value.tieBreakers.filter((x) => x !== tb))} />
              </span>
            )}
          </li>
        ))}
      </ol>
      {!disabled && remaining.length > 0 && (
        <Select
          aria-label={t('tournaments.settings.ranking.addTieBreaker')}
          value=""
          onChange={(e) => e.target.value && set('tieBreakers', [...value.tieBreakers, e.target.value])}
          options={[
            { value: '', label: t('tournaments.settings.ranking.addTieBreaker') },
            ...remaining.map((x) => ({ value: x, label: t(`tournaments.settings.enums.tieBreaker.${x}`) })),
          ]}
        />
      )}
    </div>
  );
}

export function rankingSummary(t: (k: string, o?: Record<string, unknown>) => string, r: RankingSettings) {
  const mode = t(`tournaments.settings.enums.rankingMode.${r.mode}`);
  const tbs = r.tieBreakers.map((x) => t(`tournaments.settings.enums.tieBreaker.${x}`, { defaultValue: x })).join(' › ');
  return `${mode} · ${tbs || t('tournaments.settings.values.noTieBreakers')}`;
}
