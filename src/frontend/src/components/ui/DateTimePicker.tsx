import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { intlLocale } from '@/i18n';
import { FieldShell } from './Field';
import { Icon } from './Icon';

/**
 * Calendar + time picker. The value uses the format of <input type="datetime-local">
 * ("YYYY-MM-DDTHH:mm", local time; '' = empty), so it is a drop-in replacement for it.
 */
export interface DateTimePickerProps {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  disabled?: boolean;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Minute step of the minute column (default 5). A stored value off the step is still shown. */
  minuteStep?: number;
  placeholder?: string;
}

interface Parts {
  y: number;
  m: number; // 0-11
  d: number;
  hh: number;
  mm: number;
}

const pad = (n: number) => n.toString().padStart(2, '0');
const toValue = (p: Parts) => `${p.y}-${pad(p.m + 1)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}`;

function parse(value: string): Parts | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!r) return null;
  return { y: +r[1], m: +r[2] - 1, d: +r[3], hh: +r[4], mm: +r[5] };
}

const sameDay = (a: { y: number; m: number; d: number }, b: { y: number; m: number; d: number }) =>
  a.y === b.y && a.m === b.m && a.d === b.d;

/** Current time rounded up to the next step. */
function nowParts(step: number): Parts {
  const d = new Date();
  d.setSeconds(0, 0);
  const rem = d.getMinutes() % step;
  if (rem) d.setMinutes(d.getMinutes() + step - rem);
  return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), hh: d.getHours(), mm: d.getMinutes() };
}

const PANEL_WIDTH = 392;

export function DateTimePicker({
  label,
  hint,
  error,
  optional,
  disabled,
  id,
  value,
  onChange,
  minuteStep = 5,
  placeholder,
}: DateTimePickerProps) {
  const { t, i18n } = useTranslation();
  const autoId = useId();
  const fieldId = id ?? autoId;
  const locale = intlLocale(i18n.language);
  const selected = parse(value);

  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const p = selected ?? nowParts(minuteStep);
    return { y: p.y, m: p.m };
  });
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const hourColRef = useRef<HTMLDivElement>(null);
  const minuteColRef = useRef<HTMLDivElement>(null);

  const fmt = useMemo(
    () => ({
      display: new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
      monthTitle: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }),
      weekday: new Intl.DateTimeFormat(locale, { weekday: 'short' }),
      fullDay: new Intl.DateTimeFormat(locale, { dateStyle: 'full' }),
    }),
    [locale],
  );

  // Monday-first weekday headers (2024-01-01 is a Monday).
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, i) => fmt.weekday.format(new Date(2024, 0, 1 + i))), [fmt]);

  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const panelH = panelRef.current?.offsetHeight ?? 380;
    const below = window.innerHeight - r.bottom;
    const top = below < panelH + 12 && r.top > panelH + 12 ? r.top - panelH - 6 : r.bottom + 6;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - PANEL_WIDTH - 8));
    setPos({ top, left });
  }, []);

  const openPanel = () => {
    if (disabled) return;
    const p = selected ?? nowParts(minuteStep);
    setView({ y: p.y, m: p.m });
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  // Keep the chosen hour / minute in view inside their columns.
  useEffect(() => {
    if (!open) return;
    for (const col of [hourColRef.current, minuteColRef.current]) {
      const active = col?.querySelector<HTMLElement>('.dtp__time-item--active');
      if (col && active) col.scrollTop = active.offsetTop - col.clientHeight / 2 + active.offsetHeight / 2;
    }
  }, [open, value]);

  const commit = (p: Parts) => onChange(toValue(p));
  const base = (): Parts => selected ?? nowParts(minuteStep);

  const pickDay = (y: number, m: number, d: number) => {
    const b = base();
    commit({ ...b, y, m, d });
    if (m !== view.m || y !== view.y) setView({ y, m });
  };
  const pickHour = (hh: number) => commit({ ...base(), hh });
  const pickMinute = (mm: number) => commit({ ...base(), mm });
  const shiftMonth = (delta: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  const today = new Date();
  const todayParts = { y: today.getFullYear(), m: today.getMonth(), d: today.getDate() };

  // 6×7 grid starting on the Monday on or before the 1st.
  const firstDow = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => {
    const date = new Date(view.y, view.m, 1 - firstDow + i);
    return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate(), outside: date.getMonth() !== view.m };
  });

  const minutes = useMemo(() => {
    const list = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, i) => i * minuteStep);
    if (selected && !list.includes(selected.mm)) list.push(selected.mm);
    return list.sort((a, b) => a - b);
  }, [minuteStep, selected?.mm]); // eslint-disable-line react-hooks/exhaustive-deps

  const display = selected ? fmt.display.format(new Date(selected.y, selected.m, selected.d, selected.hh, selected.mm)) : '';

  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional}>
      <div ref={triggerRef} className="input-group dtp">
        <button
          id={fieldId}
          type="button"
          className={`input dtp__trigger${error ? ' input--invalid' : ''}${open ? ' dtp__trigger--open' : ''}`}
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          onClick={() => (open ? setOpen(false) : openPanel())}
        >
          <Icon name="calendar" size={15} />
          <span className={display ? 'dtp__value' : 'dtp__placeholder'}>{display || placeholder || t('ui.dateTime.placeholder')}</span>
        </button>
        {selected && !disabled && (
          <span className="input-group__addon">
            <button type="button" className="dtp__clear" aria-label={t('common.clear')} title={t('common.clear')} onClick={() => onChange('')}>
              <Icon name="x" size={14} />
            </button>
          </span>
        )}
      </div>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            className="dtp__panel"
            role="dialog"
            aria-label={typeof label === 'string' ? label : t('ui.dateTime.placeholder')}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: PANEL_WIDTH }}
          >
            <div className="dtp__body">
              <div className="dtp__calendar">
                <div className="dtp__nav">
                  <button type="button" className="dtp__nav-btn" aria-label={t('ui.dateTime.prevMonth')} onClick={() => shiftMonth(-1)}>
                    <Icon name="chevronLeft" size={16} />
                  </button>
                  <span className="dtp__month">{fmt.monthTitle.format(new Date(view.y, view.m, 1))}</span>
                  <button type="button" className="dtp__nav-btn" aria-label={t('ui.dateTime.nextMonth')} onClick={() => shiftMonth(1)}>
                    <Icon name="chevronRight" size={16} />
                  </button>
                </div>
                <div className="dtp__grid" role="grid">
                  {weekdays.map((w) => (
                    <span key={w} className="dtp__weekday">
                      {w}
                    </span>
                  ))}
                  {cells.map((c) => {
                    const isSel = !!selected && sameDay(c, selected);
                    const isToday = sameDay(c, todayParts);
                    return (
                      <button
                        key={`${c.y}-${c.m}-${c.d}`}
                        type="button"
                        className={`dtp__day${c.outside ? ' dtp__day--outside' : ''}${isToday ? ' dtp__day--today' : ''}${isSel ? ' dtp__day--selected' : ''}`}
                        aria-pressed={isSel}
                        aria-label={fmt.fullDay.format(new Date(c.y, c.m, c.d))}
                        onClick={() => pickDay(c.y, c.m, c.d)}
                      >
                        {c.d}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="dtp__time">
                <div className="dtp__time-head">
                  <span>{t('ui.dateTime.hour')}</span>
                  <span>{t('ui.dateTime.minute')}</span>
                </div>
                <div className="dtp__time-cols">
                  <div ref={hourColRef} className="dtp__time-col" aria-label={t('ui.dateTime.hour')}>
                    {Array.from({ length: 24 }, (_, h) => (
                      <button
                        key={h}
                        type="button"
                        className={`dtp__time-item${selected?.hh === h ? ' dtp__time-item--active' : ''}`}
                        aria-pressed={selected?.hh === h}
                        onClick={() => pickHour(h)}
                      >
                        {pad(h)}
                      </button>
                    ))}
                  </div>
                  <div ref={minuteColRef} className="dtp__time-col" aria-label={t('ui.dateTime.minute')}>
                    {minutes.map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        className={`dtp__time-item${selected?.mm === mm ? ' dtp__time-item--active' : ''}`}
                        aria-pressed={selected?.mm === mm}
                        onClick={() => pickMinute(mm)}
                      >
                        {pad(mm)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="dtp__footer">
              <button
                type="button"
                className="dtp__link"
                onClick={() => {
                  const n = nowParts(minuteStep);
                  setView({ y: n.y, m: n.m });
                  commit(n);
                }}
              >
                {t('ui.dateTime.now')}
              </button>
              <button
                type="button"
                className="dtp__link"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                {t('common.clear')}
              </button>
              <span className="dtp__spacer" />
              <span className="dtp__summary">{display}</span>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setOpen(false)}>
                {t('ui.dateTime.done')}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </FieldShell>
  );
}
