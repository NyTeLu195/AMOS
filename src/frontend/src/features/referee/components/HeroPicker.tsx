import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox, Icon } from '@/components/ui';
import { HeroAvatar, PLAYER_POSITIONS, heroName, heroImageSrc, useMatchLabels, type DraftSlotView, type Guid } from '@/features/matches';
import { HERO_STATE_CODE, heroStates, heroViolations, normalizeText, type HeroFull, type HeroRules, type HeroState } from '../logic';

export interface HeroPickerHandle {
  focus: () => void;
}

export interface HeroPickerProps {
  heroes: readonly HeroFull[];
  rules: HeroRules;
  draft: readonly DraftSlotView[];
  /** Target slot; null = nothing to fill (statuses only). */
  slot: DraftSlotView | null;
  /** Strict validation blocks rule violations; Warning Only lets the Referee record them. */
  strict: boolean;
  disabled?: boolean;
  onPick: (heroId: Guid) => void;
}

interface Row {
  hero: HeroFull;
  name: string;
  search: string;
  states: HeroState[];
  blocked: boolean;
  flagged: boolean;
}

/**
 * Hero grid for the Referee draft editor: search (accent-insensitive, name or code), class / position filters,
 * status per draft rules for the selected slot, keyboard quick pick (type → arrows → Enter).
 */
export const HeroPicker = forwardRef<HeroPickerHandle, HeroPickerProps>(function HeroPicker(
  { heroes, rules, draft, slot, strict, disabled, onPick },
  ref,
) {
  const { t, i18n } = useTranslation();
  const labels = useMatchLabels();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [heroClass, setHeroClass] = useState('');
  const [position, setPosition] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [highlight, setHighlight] = useState(0);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus({ preventScroll: true }) }), []);

  // A new target slot (slot clicked, or auto-advance after a pick / a live update) puts the cursor in the search box,
  // unless the Referee is working elsewhere (another input, a dialog) — then the focus is left alone.
  useEffect(() => {
    if (!slot) return;
    const active = document.activeElement;
    const free = !active || active === document.body || !!active.closest('.ref-picker, .draft-board, .ref-slot-bar button');
    if (free && !document.querySelector('[role="dialog"]')) inputRef.current?.focus({ preventScroll: true });
  }, [slot?.actionOrder]);

  const classes = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of heroes) for (const c of h.classes ?? []) map.set(c.id, c.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [heroes]);

  const rows: Row[] = useMemo(() => {
    const q = normalizeText(query);
    return heroes
      .map((hero) => {
        const name = heroName(hero, i18n.language);
        const states = heroStates(hero.id, slot, draft, rules);
        const violations = heroViolations(states);
        return {
          hero,
          name,
          search: normalizeText(`${name} ${hero.defaultName} ${hero.code}`),
          states,
          blocked: strict && violations.length > 0,
          flagged: violations.length > 0,
        };
      })
      .filter((r) => r.hero.status === 'Active' || r.states.includes('current'))
      .filter((r) => !q || r.search.includes(q))
      .filter((r) => !heroClass || (r.hero.classes ?? []).some((c) => c.id === heroClass))
      .filter((r) => !position || r.hero.positions.some((p) => p.position === position))
      .filter((r) => !availableOnly || !r.flagged)
      .sort((a, b) => Number(a.flagged) - Number(b.flagged) || a.name.localeCompare(b.name));
  }, [heroes, query, heroClass, position, availableOnly, slot, draft, rules, strict, i18n.language]);

  const selectable = rows.filter((r) => !r.blocked && !r.states.includes('current'));
  useEffect(() => setHighlight(0), [query, heroClass, position, availableOnly, slot?.actionOrder]);
  const highlighted = selectable[Math.min(highlight, Math.max(0, selectable.length - 1))];

  const canPick = !disabled && !!slot;
  const pick = (row: Row | undefined) => {
    if (!row || !canPick || row.blocked) return;
    onPick(row.hero.id);
    setQuery('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      pick(highlighted);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      if (e.key === 'ArrowRight' && query && (e.currentTarget.selectionStart ?? 0) < query.length) return;
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(0, selectable.length - 1)));
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      if (e.key === 'ArrowLeft' && query) return;
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  };

  const stateText = (row: Row) => {
    const v = heroViolations(row.states);
    if (row.states.includes('current')) return t('referee.heroState.current');
    if (v.length === 0) return t('referee.heroState.available');
    return v.map((s) => t(`referee.heroState.${s}`)).join(' · ');
  };

  return (
    <div className="ref-picker">
      <div className="ref-picker__filters">
        <div className="ref-picker__search">
          <Icon name="search" size={14} />
          <input
            ref={inputRef}
            className="input"
            type="search"
            value={query}
            placeholder={t('referee.draft.searchPlaceholder')}
            aria-label={t('referee.draft.search')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            autoComplete="off"
          />
        </div>
        <select className="select" aria-label={t('referee.draft.classFilter')} value={heroClass} onChange={(e) => setHeroClass(e.target.value)}>
          <option value="">{t('referee.draft.allClasses')}</option>
          {classes.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select className="select" aria-label={t('referee.draft.positionFilter')} value={position} onChange={(e) => setPosition(e.target.value)}>
          <option value="">{t('referee.draft.allPositions')}</option>
          {PLAYER_POSITIONS.map((p) => (
            <option key={p} value={p}>
              {labels.position(p)}
            </option>
          ))}
        </select>
        <Checkbox label={t('referee.draft.availableOnly')} checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
      </div>
      <div className="ref-picker__hint subtle">
        {slot
          ? t('referee.draft.pickHint', { order: slot.actionOrder, action: labels.actionType(slot.actionType), side: labels.sideShort(slot.side) })
          : t('referee.draft.noSlotHint')}
        {' · '}
        {t('referee.draft.keyboardHint')}
      </div>
      {rows.length === 0 ? (
        <div className="subtle" style={{ padding: 12 }}>
          {t('referee.draft.noHeroMatch')}
        </div>
      ) : (
        <div className="ref-picker__grid" role="listbox" aria-label={t('referee.draft.heroes')}>
          {rows.map((row) => {
            const primary = row.states[0];
            const isHighlighted = canPick && highlighted?.hero.id === row.hero.id;
            const code = HERO_STATE_CODE[heroViolations(row.states)[0] as HeroState];
            return (
              <button
                key={row.hero.id}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                className={[
                  'ref-hero',
                  `ref-hero--${primary}`,
                  row.flagged ? 'ref-hero--flagged' : '',
                  isHighlighted ? 'ref-hero--highlight' : '',
                ].join(' ')}
                disabled={!canPick || row.blocked || row.states.includes('current')}
                title={`${row.name} — ${stateText(row)}${code && !strict ? ` (${t('referee.draft.warningOnlyHint')})` : ''}`}
                onClick={() => pick(row)}
              >
                <HeroAvatar
                  hero={{ id: row.hero.id, code: row.hero.code, name: row.name, avatarUrl: heroImageSrc(row.hero.avatarUrl) ?? null, status: row.hero.status }}
                  size={44}
                />
                <span className="ref-hero__name">{row.name}</span>
                {row.flagged && <span className="ref-hero__state">{t(`referee.heroState.${heroViolations(row.states)[0]}`)}</span>}
                {row.states.includes('current') && <span className="ref-hero__state">{t('referee.heroState.current')}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
