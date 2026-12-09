import { useTranslation } from 'react-i18next';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import { minutesLabel } from './deadlineEditor';
import { REMINDERS_DEFAULT, REMINDERS_MAX_COUNT, type SubmissionReminders } from './types';

type T = (k: string, o?: Record<string, unknown>) => string;
type Unit = 'minutes' | 'hours' | 'days';
const UNIT_MINUTES: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };

/** Largest unit the value is a whole number of (1440 → 1 day, 90 → 90 min). */
function splitMinutes(minutes: number): { amount: number; unit: Unit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: minutes / 60, unit: 'hours' };
  return { amount: minutes, unit: 'minutes' };
}

/** "1 day", "3 h", "90 min". */
export function reminderTimeLabel(t: T, minutes: number) {
  const { amount, unit } = splitMinutes(minutes);
  return unit === 'days' ? t('tournaments.settings.values.days', { count: amount }) : minutesLabel(t, minutes);
}

/** One-line description: "Lineup, items · 1 day, 1 h before the deadline". */
export function remindersSummary(t: T, r: SubmissionReminders | null | undefined) {
  const rule = r ?? REMINDERS_DEFAULT;
  const kinds = [rule.lineup && t('tournaments.settings.values.remindLineup'), rule.items && t('tournaments.settings.values.remindItems')].filter(Boolean);
  if (kinds.length === 0 || rule.minutesBefore.length === 0) return t('tournaments.settings.values.off');
  const times = [...rule.minutesBefore].sort((a, b) => b - a).map((m) => reminderTimeLabel(t, m));
  return t('tournaments.settings.values.remindersSummary', { kinds: kinds.join(', '), times: times.join(', ') });
}

/** What to remind (lineup / items) and when (up to 6 times before the deadline). */
export function RemindersEditor({
  value,
  onChange,
  disabled,
}: {
  value: SubmissionReminders | null | undefined;
  onChange: (v: SubmissionReminders) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const rule = value ?? REMINDERS_DEFAULT;
  const times = rule.minutesBefore;
  const setTime = (i: number, minutes: number) => onChange({ ...rule, minutesBefore: times.map((m, j) => (j === i ? minutes : m)) });
  const add = () => {
    // Next free whole hour below the smallest time (or 3 h), so a new row never duplicates one.
    let next = 180;
    while (times.includes(next) && next > 60) next -= 60;
    if (times.includes(next)) next = Math.max(...times, 0) + 1440;
    onChange({ ...rule, minutesBefore: [...times, next] });
  };

  return (
    <div className="stack-sm">
      <div className="form-row">
        <Checkbox label={t('tournaments.settings.values.remindLineup')} checked={rule.lineup} disabled={disabled} onChange={(e) => onChange({ ...rule, lineup: e.target.checked })} />
        <Checkbox label={t('tournaments.settings.values.remindItems')} checked={rule.items} disabled={disabled} onChange={(e) => onChange({ ...rule, items: e.target.checked })} />
      </div>
      {(rule.lineup || rule.items) && (
        <>
          <span className="ms-row__caption">{t('tournaments.settings.values.remindWhen')}</span>
          {times.map((minutes, i) => {
            const { amount, unit } = splitMinutes(minutes);
            return (
              <div className="ms-reminder-row" key={i}>
                <Input
                  type="number"
                  aria-label={t('tournaments.settings.values.remindAmount')}
                  value={Number.isFinite(amount) ? String(amount) : ''}
                  min={1}
                  disabled={disabled}
                  onChange={(e) => setTime(i, (e.target.value === '' ? Number.NaN : Number(e.target.value)) * UNIT_MINUTES[unit])}
                />
                <Select
                  aria-label={t('tournaments.settings.values.remindUnit')}
                  value={unit}
                  disabled={disabled}
                  onChange={(e) => setTime(i, amount * UNIT_MINUTES[e.target.value as Unit])}
                  options={(['minutes', 'hours', 'days'] as const).map((u) => ({ value: u, label: t(`tournaments.settings.values.unit.${u}`) }))}
                />
                {!disabled && (
                  <Button
                    size="sm"
                    variant="danger-ghost"
                    iconOnly
                    icon="x"
                    label={t('tournaments.common.remove')}
                    onClick={() => onChange({ ...rule, minutesBefore: times.filter((_, j) => j !== i) })}
                  />
                )}
              </div>
            );
          })}
          {!disabled && (
            <div>
              <Button size="sm" icon="plus" onClick={add} disabled={times.length >= REMINDERS_MAX_COUNT}>
                {t('tournaments.settings.values.remindAdd')}
              </Button>
            </div>
          )}
        </>
      )}
      <span className="subtle">{remindersSummary(t, rule)}</span>
    </div>
  );
}
