import { useTranslation } from 'react-i18next';
import { Input, Select } from '@/components/ui';
import { DEADLINE_MODES, type DeadlineMode } from '@/features/prematch/types';
import { NumberField } from './editors';
import { DEADLINE_OFF, type SubmissionDeadline } from './types';

type T = (k: string, o?: Record<string, unknown>) => string;

/** "1 h 30 min" style duration for minutes before the start. */
export function minutesLabel(t: T, minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t('tournaments.settings.values.minutes', { count: m });
  if (m === 0) return t('tournaments.settings.values.hours', { count: h });
  return t('tournaments.settings.values.hoursMinutes', { h, m });
}

/** One-line description of a submission deadline rule (ADR-055). */
export function deadlineSummary(t: T, d: SubmissionDeadline | null | undefined) {
  const rule = d ?? DEADLINE_OFF;
  switch (rule.mode) {
    case 'FixedTime':
      return (rule.daysBefore ?? 0) > 0
        ? t('tournaments.settings.values.deadlineFixedDays', { time: rule.time ?? '', count: rule.daysBefore })
        : t('tournaments.settings.values.deadlineFixed', { time: rule.time ?? '' });
    case 'BeforeStart':
      return t('tournaments.settings.values.deadlineBeforeStart', { duration: minutesLabel(t, rule.minutesBefore ?? 0) });
    case 'Unlimited':
      return t('tournaments.settings.values.deadlineUnlimited');
    default:
      return t('tournaments.settings.values.off');
  }
}

/** Mode + time / days before / minutes before. */
export function DeadlineEditor({
  value,
  onChange,
  disabled,
  label,
}: {
  value: SubmissionDeadline | null | undefined;
  onChange: (v: SubmissionDeadline) => void;
  disabled?: boolean;
  label: string;
}) {
  const { t } = useTranslation();
  const rule = value ?? DEADLINE_OFF;
  const setMode = (mode: DeadlineMode) => {
    if (mode === 'FixedTime') onChange({ mode, time: rule.time ?? '18:00', daysBefore: rule.daysBefore ?? 0, minutesBefore: 0 });
    else if (mode === 'BeforeStart') onChange({ mode, time: null, daysBefore: 0, minutesBefore: rule.minutesBefore || 120 });
    else onChange({ mode, time: null, daysBefore: 0, minutesBefore: 0 });
  };
  return (
    <div className="stack-sm">
      <Select
        aria-label={label}
        value={rule.mode}
        disabled={disabled}
        onChange={(e) => setMode(e.target.value as DeadlineMode)}
        options={DEADLINE_MODES.map((m) => ({ value: m, label: t(`tournaments.settings.enums.deadlineMode.${m}`) }))}
      />
      {rule.mode === 'FixedTime' && (
        <div className="form-row">
          <Input
            type="time"
            label={t('tournaments.settings.values.deadlineTime')}
            value={rule.time ?? ''}
            disabled={disabled}
            onChange={(e) => onChange({ ...rule, time: e.target.value.slice(0, 5) })}
          />
          <NumberField
            label={t('tournaments.settings.values.daysBefore')}
            value={rule.daysBefore ?? 0}
            min={0}
            max={30}
            disabled={disabled}
            onChange={(v) => onChange({ ...rule, daysBefore: v ?? Number.NaN })}
          />
        </div>
      )}
      {rule.mode === 'BeforeStart' && (
        <NumberField
          label={t('tournaments.settings.values.minutesBefore')}
          value={rule.minutesBefore ?? 0}
          min={0}
          max={43200}
          suffix={t('tournaments.settings.values.minutesUnit')}
          disabled={disabled}
          onChange={(v) => onChange({ ...rule, minutesBefore: v ?? Number.NaN })}
        />
      )}
      {rule.mode !== 'Disabled' && <span className="subtle">{deadlineSummary(t, rule)}</span>}
    </div>
  );
}
