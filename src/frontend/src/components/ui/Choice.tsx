import { useId, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export type ChoiceTone = 'primary' | 'blue' | 'red' | 'success' | 'danger' | 'neutral';

export interface ChoiceOption<T extends string> {
  value: T;
  title: ReactNode;
  description?: ReactNode;
  /** Logo, colour swatch or icon on the left. */
  leading?: ReactNode;
  /** Small tag next to the title (e.g. "Current"). */
  tag?: ReactNode;
  /** Accent colour when selected. */
  tone?: ChoiceTone;
  disabled?: boolean;
}

export interface ChoiceGroupProps<T extends string> {
  value: T | null | undefined;
  onChange: (value: T) => void;
  options: readonly ChoiceOption<T>[];
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Columns on wide screens; defaults to the number of options (max 3). 1 = vertical list. */
  columns?: number;
  size?: 'md' | 'lg';
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** Moves focus / selection with the arrow keys (WAI-ARIA radio group). */
function useRovingKeys<T extends string>(options: readonly { value: T; disabled?: boolean }[], onChange: (v: T) => void, disabled?: boolean) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step || disabled) return;
    e.preventDefault();
    for (let i = 1; i <= options.length; i++) {
      const next = (index + step * i + options.length) % options.length;
      if (!options[next].disabled) {
        refs.current[next]?.focus();
        onChange(options[next].value);
        return;
      }
    }
  };
  const tabIndexOf = (index: number, selectedIndex: number) => {
    const focusable = selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled);
    return index === focusable ? 0 : -1;
  };
  return { refs, onKeyDown, tabIndexOf };
}

/**
 * Card-style single choice (side, team, mode …): large click targets, a colour accent and a check mark on the
 * selected card. Use instead of a native select when there are 2–5 options the user should see at a glance.
 */
export function ChoiceGroup<T extends string>({
  value,
  onChange,
  options,
  label,
  hint,
  error,
  columns,
  size = 'md',
  disabled,
  className,
  ...aria
}: ChoiceGroupProps<T>) {
  const labelId = useId();
  const selectedIndex = options.findIndex((o) => o.value === value);
  const { refs, onKeyDown, tabIndexOf } = useRovingKeys(options, onChange, disabled);
  const cols = columns ?? Math.min(options.length, 3);
  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      {label && (
        <span className="field__label" id={labelId}>
          {label}
        </span>
      )}
      <div
        role="radiogroup"
        aria-labelledby={label ? labelId : undefined}
        aria-label={label ? undefined : aria['aria-label']}
        aria-invalid={error ? true : undefined}
        className={`choice choice--${size}`}
        style={{ '--choice-cols': cols } as CSSProperties}
      >
        {options.map((o, i) => {
          const selected = i === selectedIndex;
          return (
            <button
              key={o.value}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={tabIndexOf(i, selectedIndex)}
              disabled={disabled || o.disabled}
              className={`choice__option choice__option--${o.tone ?? 'primary'}${selected ? ' is-selected' : ''}`}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {o.leading && <span className="choice__leading">{o.leading}</span>}
              <span className="choice__body">
                <span className="choice__title">
                  <span className="choice__title-text">{o.title}</span>
                  {o.tag && <span className="choice__tag">{o.tag}</span>}
                </span>
                {o.description && <span className="choice__desc">{o.description}</span>}
              </span>
              <span className="choice__check" aria-hidden="true">
                <Icon name="check" size={12} />
              </span>
            </button>
          );
        })}
      </div>
      {error ? (
        <div className="field__error" role="alert">
          {error}
        </div>
      ) : (
        hint && <div className="field__hint">{hint}</div>
      )}
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: IconName;
  title?: string;
  disabled?: boolean;
}

/** Compact pill switch for 2–4 short options (view modes, filters). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  disabled,
  'aria-label': ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  size?: 'sm' | 'md';
  disabled?: boolean;
  'aria-label'?: string;
}) {
  const selectedIndex = options.findIndex((o) => o.value === value);
  const { refs, onKeyDown, tabIndexOf } = useRovingKeys(options, onChange, disabled);
  return (
    <div className={`segmented segmented--${size}`} role="radiogroup" aria-label={ariaLabel}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={i === selectedIndex}
          tabIndex={tabIndexOf(i, selectedIndex)}
          disabled={disabled || o.disabled}
          title={o.title}
          className={`segmented__option${i === selectedIndex ? ' is-selected' : ''}`}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {o.icon && <Icon name={o.icon} size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
