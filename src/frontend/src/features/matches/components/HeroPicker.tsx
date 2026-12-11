import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui';
import type { HeroCatalog } from '../hooks';
import type { Guid, HeroInfo } from '../types';
import { HeroAvatar } from './HeroAvatar';

const WIDTH = 300;
const LIST_HEIGHT = 320;

/** Lower case, no accents, letters and digits only: "Azzen’Ka" and "azzenka", "Điêu Thuyền" and "dieu thuyen" match. */
export function heroSearchKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

type Row = { kind: 'none' } | { kind: 'hero'; hero: HeroInfo } | { kind: 'section'; label: string };

export interface HeroPickerProps {
  catalog: HeroCatalog;
  value: Guid | '' | null | undefined;
  onChange: (heroId: Guid | '') => void;
  /** Shown first when nothing is typed (e.g. the closest heroes of a recognised icon). */
  suggestions?: Guid[];
  suggestionsLabel?: string;
  /** Heroes marked with a tick (e.g. heroes that must be banned). */
  marked?: ReadonlySet<Guid>;
  markedLabel?: string;
  /** Adds a first choice with this label that clears the value (''). */
  noneLabel?: string;
  /** Text of the button when nothing is chosen. */
  placeholder?: string;
  /** Heroes not offered. */
  exclude?: ReadonlySet<Guid>;
  disabled?: boolean;
  'aria-label'?: string;
}

/**
 * Hero choice with search: type part of the name (accents and punctuation ignored), arrows + Enter to choose. The list
 * opens over the page (not clipped by dialogs) below or above the button, wherever there is room.
 */
export function HeroPicker({
  catalog,
  value,
  onChange,
  suggestions = [],
  suggestionsLabel,
  marked,
  markedLabel,
  noneLabel,
  placeholder,
  exclude,
  disabled,
  'aria-label': ariaLabel,
}: HeroPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const hero = catalog.get(value || null);

  const sorted = useMemo(
    () => catalog.heroes.filter((h) => !exclude?.has(h.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [catalog.heroes, exclude],
  );

  const rows = useMemo<Row[]>(() => {
    const key = heroSearchKey(query);
    if (key) {
      const scored = sorted
        .map((h) => {
          const name = heroSearchKey(h.name);
          const code = heroSearchKey(h.code);
          const rank = name.startsWith(key) ? 0 : name.includes(key) ? 1 : code.includes(key) ? 2 : -1;
          return { h, rank };
        })
        .filter((x) => x.rank >= 0)
        .sort((a, b) => a.rank - b.rank);
      return scored.map((x) => ({ kind: 'hero', hero: x.h }));
    }
    const result: Row[] = [];
    if (noneLabel) result.push({ kind: 'none' });
    const suggested = suggestions.map((id) => catalog.get(id)).filter((h): h is HeroInfo => !!h && !exclude?.has(h.id));
    if (suggested.length > 0) {
      result.push({ kind: 'section', label: suggestionsLabel ?? t('matches.heroPicker.suggested') });
      suggested.forEach((h) => result.push({ kind: 'hero', hero: h }));
      result.push({ kind: 'section', label: t('matches.heroPicker.all') });
    }
    sorted.forEach((h) => result.push({ kind: 'hero', hero: h }));
    return result;
  }, [query, sorted, suggestions, suggestionsLabel, noneLabel, catalog, exclude, t]);

  const choosable = useMemo(() => rows.map((r, i) => (r.kind === 'section' ? -1 : i)).filter((i) => i >= 0), [rows]);

  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8));
    const below = window.innerHeight - r.bottom;
    setPos(below >= LIST_HEIGHT + 60 || below >= r.top ? { left, top: r.bottom + 4 } : { left, bottom: window.innerHeight - r.top + 4 });
  };

  useLayoutEffect(() => {
    if (!open) return;
    setQuery('');
    place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!panelRef.current?.contains(e.target as Node)) place();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // First choice active whenever the list changes (typing).
  useEffect(() => setActive(choosable[0] ?? 0), [choosable]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (row: Row | undefined) => {
    if (!row || row.kind === 'section') return;
    onChange(row.kind === 'none' ? '' : row.hero.id);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const at = choosable.indexOf(active);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(choosable[Math.min(at + 1, choosable.length - 1)] ?? active);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(choosable[Math.max(at - 1, 0)] ?? active);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(rows[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`hero-picker__trigger${open ? ' hero-picker__trigger--open' : ''}`}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {hero ? <HeroAvatar hero={hero} size={22} /> : null}
        <span className={`hero-picker__value${hero ? '' : ' subtle'}`}>{hero?.name ?? (value === '' && noneLabel ? noneLabel : placeholder ?? t('matches.heroPicker.choose'))}</span>
        {hero && marked?.has(hero.id) && <Icon name="check" size={14} className="hero-picker__mark" />}
        <Icon name="chevronDown" size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={panelRef} className="hero-picker" style={{ width: WIDTH, left: pos.left, top: pos.top, bottom: pos.bottom }}>
            <div className="hero-picker__search">
              <Icon name="search" size={14} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t('matches.heroPicker.search')}
                aria-label={t('matches.heroPicker.search')}
              />
            </div>
            <ul ref={listRef} className="hero-picker__list" role="listbox" style={{ maxHeight: LIST_HEIGHT }}>
              {rows.length === 0 && <li className="hero-picker__empty subtle">{t('matches.heroPicker.noMatch')}</li>}
              {rows.map((row, i) =>
                row.kind === 'section' ? (
                  <li key={`s${i}`} className="hero-picker__section">
                    {row.label}
                  </li>
                ) : (
                  <li
                    key={row.kind === 'none' ? 'none' : `${i}-${row.hero.id}`}
                    data-row={i}
                    role="option"
                    aria-selected={row.kind === 'none' ? !value : row.hero.id === value}
                    className={`hero-picker__option${i === active ? ' hero-picker__option--active' : ''}${(row.kind === 'none' ? !value : row.hero.id === value) ? ' hero-picker__option--selected' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(row)}
                  >
                    {row.kind === 'none' ? (
                      <>
                        <span className="hero-picker__none">
                          <Icon name="ban" size={16} />
                        </span>
                        <span>{noneLabel}</span>
                      </>
                    ) : (
                      <>
                        <HeroAvatar hero={row.hero} size={28} />
                        <span className="hero-picker__name">{row.hero.name}</span>
                        {marked?.has(row.hero.id) && (
                          <span className="hero-picker__tag">
                            <Icon name="check" size={12} /> {markedLabel}
                          </span>
                        )}
                      </>
                    )}
                  </li>
                ),
              )}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
