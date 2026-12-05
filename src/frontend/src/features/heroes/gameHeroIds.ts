/**
 * Game hero ids: the game server identifies heroes by number (105 = Toro) in its exports, the catalog by its own
 * id. The game's hero list (CSV: id, name, icon…) is matched to the catalog by name; the Admin reviews the result
 * before it is saved.
 */
import { parseCsv } from '@/lib/csv';
import type { HeroDto } from './types';

export interface GameHeroRow {
  gameId: number;
  name: string;
}

/** Rows of the game's hero list (columns id + name, any other column ignored). Null when the file is not one. */
export function parseGameHeroList(text: string): GameHeroRow[] | null {
  const rows = parseCsv(text);
  if (rows.length < 2) return null;
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const iId = head.findIndex((h) => h === 'id' || h === 'heroid' || h === 'hero_id');
  const iName = head.findIndex((h) => h === 'name' || h === 'heroname' || h === 'hero_name');
  if (iId < 0 || iName < 0) return null;
  const out: GameHeroRow[] = [];
  for (const r of rows.slice(1)) {
    const id = Number((r[iId] ?? '').trim());
    const name = (r[iName] ?? '').trim();
    if (Number.isInteger(id) && id > 0 && name) out.push({ gameId: id, name });
  }
  return out.length > 0 ? out : null;
}

const key = (v: string) =>
  v
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Names of the game's (global) hero list that the catalog knows under another name (Vietnamese server names).
 * Keys and values are compared after normalization (no accents, no spaces).
 */
const ALIASES: Record<string, string[]> = {
  lubu: ['lubo'],
  wukong: ['ngokhong'],
  diaochan: ['dieuthuyen'],
  zanis: ['trieuvan'],
  jinnar: ['jinna'],
  zhaoyun: ['trieuvan'],
  sunwukong: ['ngokhong'],
};

/** "Flowborn - Mage": the part after the dash names the class (two heroes share the name in the catalog). */
const CLASS_HINTS: Record<string, string[]> = {
  mage: ['mage', 'phapsu'],
  archer: ['marksman', 'archer', 'xathu'],
  marksman: ['marksman', 'archer', 'xathu'],
  assassin: ['assassin', 'satthu'],
  fighter: ['fighter', 'warrior', 'dausi'],
  warrior: ['fighter', 'warrior', 'dausi'],
  tank: ['tank', 'dodon'],
  support: ['support', 'trothu'],
};

const namesOf = (h: HeroDto) => [h.code, h.defaultName, ...h.localizedNames.map((n) => n.name)].map(key);

/** Catalog hero for a name of the game's list, when exactly one fits. */
export function suggestHero(name: string, heroes: HeroDto[]): HeroDto | null {
  const one = (list: HeroDto[]) => (list.length === 1 ? list[0] : null);
  const k = key(name);
  const exact = heroes.filter((h) => namesOf(h).includes(k));
  if (exact.length === 1) return exact[0];

  const [base, hint] = name.split(/\s+[-–]\s+/);
  if (hint) {
    const kb = key(base);
    const sameName = heroes.filter((h) => namesOf(h).includes(kb) || (ALIASES[kb] ?? []).some((a) => namesOf(h).includes(a)));
    const classes = CLASS_HINTS[key(hint)] ?? [key(hint)];
    const byClass = one(sameName.filter((h) => h.classes.some((c) => classes.includes(key(c.name)) || classes.includes(key(c.code)))));
    if (byClass) return byClass;
    if (sameName.length === 1) return sameName[0];
  }

  const aliased = one(heroes.filter((h) => (ALIASES[k] ?? []).some((a) => namesOf(h).includes(a))));
  if (aliased) return aliased;
  // A spelling variant of the same name ("Jinnar" / "Jinna"): one name starts with the other (4+ letters).
  return one(heroes.filter((h) => namesOf(h).some((n) => n.length >= 4 && k.length >= 4 && (n.startsWith(k) || k.startsWith(n)))));
}
