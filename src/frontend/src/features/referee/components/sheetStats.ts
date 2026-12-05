/**
 * Game statistics pasted from a spreadsheet (Excel / Google Sheets copy = tab-separated text), e.g. the 10 rows of
 * one game in the "RAW" sheet of the in-game stats workbook (one row per player: Duration, Side, Team, Win_Lose,
 * Hero_Name, Player_Name, MVP, K, D, A, Gold, KillDragonNum, KillDarkSlayerNum, …).
 *
 * Columns are found from a header row when one is pasted, otherwise from the RAW sheet layout (full rows, or a
 * partial copy located by the column holding the lineup's player names). Rows are matched to the lineup by player
 * name, then by Side + Position (1–5 Blue, 6–10 Red, lane order DSL → SP).
 */

export type SheetField =
  | 'duration'
  | 'game'
  | 'gameId'
  | 'position'
  | 'side'
  | 'team'
  | 'win'
  | 'hero'
  | 'name'
  | 'mvp'
  | 'mvpWin'
  | 'mvpLose'
  | 'k'
  | 'd'
  | 'a'
  | 'gold'
  | 'dragons'
  | 'darkSlayers';

/** Column index (0-based) of each field in the RAW sheet. */
const RAW_LAYOUT: Record<SheetField, number> = {
  duration: 3,
  game: 4,
  gameId: 5,
  position: 6,
  side: 7,
  team: 8,
  win: 9,
  hero: 10,
  name: 11,
  mvp: 12,
  mvpWin: 13,
  mvpLose: 14,
  k: 15,
  d: 16,
  a: 17,
  gold: 18,
  dragons: 36,
  darkSlayers: 37,
};

/** Header aliases (lower case, letters and digits only). The first matching column wins (RAW repeats some names). */
const HEADER_ALIASES: Record<SheetField, string[]> = {
  duration: ['duration', 'thoigian', 'thoiluong', 'time'],
  game: ['game', 'gamenumber', 'van'],
  gameId: ['gameid'],
  position: ['position', 'pos', 'vitri'],
  side: ['side', 'phe', 'ben'],
  team: ['team', 'doi', 'teamtag'],
  win: ['winlose', 'win', 'result', 'ketqua', 'thangthua'],
  hero: ['heroname', 'hero', 'tuong', 'champion'],
  name: ['playername', 'player', 'tuyenthu', 'name', 'ign'],
  mvp: ['mvp'],
  mvpWin: ['mvpwin'],
  mvpLose: ['mvplose'],
  k: ['k', 'kill', 'kills', 'ha'],
  d: ['d', 'death', 'deaths', 'chet'],
  a: ['a', 'assist', 'assists', 'hotro'],
  gold: ['gold', 'vang'],
  dragons: ['killdragonnum', 'dragon', 'dragons', 'rong'],
  darkSlayers: ['killdarkslayernum', 'darkslayer', 'darkslayers', 'killdaskslayernum'],
};

const normalizeHeader = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Player name key: case, spaces and punctuation ignored. */
export const nameKey = (v: string) => normalizeHeader(v);

/** Tab-separated text → rows of cells. Quoted cells (Excel quotes cells with tabs / line breaks) are unquoted. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === '\t') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

/** Whole number ≥ 0 from a cell ("16688", "16,688", "16 688", "3.0"); '' → null; anything else → NaN. */
export function parseCell(value: string | undefined): number | null {
  const v = (value ?? '').trim().replace(/ /g, ' ');
  if (v === '' || v === '-') return null;
  let n: number;
  if (/^\d{1,3}([,. ]\d{3})+$/.test(v)) n = Number(v.replace(/[,. ]/g, ''));
  else n = Number(v.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Number.isInteger(n) ? n : NaN;
}

/**
 * Game duration in seconds. "mm:ss"; "h:mm:ss" — the RAW sheet types the duration as hours:minutes, so "24:06:00"
 * (seconds 0, first part ≥ 2) is read as 24 min 6 s; a plain number is seconds.
 */
export function parseDuration(value: string | undefined): number | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  const parts = v.split(':').map((x) => x.trim());
  if (parts.some((x) => !/^\d+(\.\d+)?$/.test(x))) return null;
  const n = parts.map((x) => Math.floor(Number(x)));
  if (n.length === 1) return n[0];
  if (n.length === 2) return n[1] < 60 ? n[0] * 60 + n[1] : null;
  if (n.length === 3) {
    const [h, m, s] = n;
    if (m >= 60 || s >= 60) return null;
    if (s === 0 && h >= 2) return h * 60 + m;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

const truthy = (v: string | undefined) => {
  const x = normalizeHeader(v ?? '');
  if (['1', 'win', 'w', 'thang', 'true', 'yes', 'x'].includes(x)) return true;
  if (['0', 'lose', 'loss', 'l', 'thua', 'false', 'no'].includes(x)) return false;
  return null;
};

export interface SheetRow {
  name: string;
  hero: string;
  team: string;
  side: 'Blue' | 'Red' | null;
  /** 1–10 (Blue 1–5, Red 6–10) or 1–5 within the side. */
  position: number | null;
  game: string;
  win: boolean | null;
  mvp: boolean;
  k: number | null;
  d: number | null;
  a: number | null;
  gold: number | null;
  durationSeconds: number | null;
  dragons: number | null;
  darkSlayers: number | null;
}

export interface SheetParseResult {
  rows: SheetRow[];
  /** How the columns were found. */
  layout: 'header' | 'raw' | 'kda' | null;
  /** Number of distinct games in the paste (only the best matching one is kept). */
  gamesInPaste: number;
}

type ColumnMap = Partial<Record<SheetField, number>>;

function headerMap(row: string[]): ColumnMap | null {
  const map: ColumnMap = {};
  row.forEach((cell, i) => {
    const key = normalizeHeader(cell);
    if (!key) return;
    for (const field of Object.keys(HEADER_ALIASES) as SheetField[])
      if (map[field] === undefined && HEADER_ALIASES[field].includes(key)) {
        map[field] = i;
        break;
      }
  });
  const found = Object.keys(map).length;
  return found >= 3 && (map.k !== undefined || map.name !== undefined) ? map : null;
}

/** RAW layout shifted so that the player name lands on the column where lineup names were found. */
function rawMapAt(nameColumn: number, width: number): ColumnMap {
  const shift = nameColumn - RAW_LAYOUT.name;
  const map: ColumnMap = {};
  for (const field of Object.keys(RAW_LAYOUT) as SheetField[]) {
    const i = RAW_LAYOUT[field] + shift;
    if (i >= 0 && i < width) map[field] = i;
  }
  return map;
}

function rowOf(cells: string[], map: ColumnMap): SheetRow {
  const get = (f: SheetField) => (map[f] === undefined ? undefined : cells[map[f]!]);
  const side = normalizeHeader(get('side') ?? '');
  const mvpWin = truthy(get('mvpWin'));
  const mvpLose = truthy(get('mvpLose'));
  const mvpFlag = map.mvpWin === undefined ? truthy(get('mvp')) : null;
  return {
    name: get('name') ?? '',
    hero: get('hero') ?? '',
    team: get('team') ?? '',
    side: side === 'blue' || side === 'xanh' ? 'Blue' : side === 'red' || side === 'do' ? 'Red' : null,
    position: ((p) => (p !== null && Number.isInteger(p) && p >= 1 && p <= 10 ? p : null))(parseCell(get('position'))),
    game: get('gameId') || get('game') || '',
    win: truthy(get('win')),
    // MVP_Win marks the MVP of the game (MVP_Lose = best player of the losing team); a 0/1 "MVP" column also works.
    mvp: mvpWin === true || (mvpWin === null && mvpLose === null && mvpFlag === true),
    k: parseCell(get('k')),
    d: parseCell(get('d')),
    a: parseCell(get('a')),
    gold: parseCell(get('gold')),
    durationSeconds: parseDuration(get('duration')),
    dragons: parseCell(get('dragons')),
    darkSlayers: parseCell(get('darkSlayers')),
  };
}

const emptyRow = (): SheetRow => ({
  name: '',
  hero: '',
  team: '',
  side: null,
  position: null,
  game: '',
  win: null,
  mvp: false,
  k: null,
  d: null,
  a: null,
  gold: null,
  durationSeconds: null,
  dragons: null,
  darkSlayers: null,
});

/**
 * Reads pasted sheet text. `lineupNames` are the players of the attempt (used to find the name column of a copy
 * without header and to pick the right game when several are pasted); `gameNumber` breaks ties between games.
 */
export function parseSheet(text: string, lineupNames: string[], gameNumber: number): SheetParseResult {
  const table = parseTsv(text);
  if (table.length === 0) return { rows: [], layout: null, gamesInPaste: 0 };
  const known = new Set(lineupNames.map(nameKey).filter(Boolean));
  const isKnown = (v: string) => known.has(nameKey(v));

  let map: ColumnMap | null = null;
  let layout: SheetParseResult['layout'] = null;
  let body = table;
  const headerIndex = table.findIndex((r, i) => i < 3 && headerMap(r) !== null);
  if (headerIndex >= 0) {
    map = headerMap(table[headerIndex]);
    layout = 'header';
    body = table.slice(headerIndex + 1);
  } else if (table.every((r) => r.length <= 3) && table.every((r) => r.every((c) => c === '' || !Number.isNaN(parseCell(c) ?? 0)))) {
    // Only numbers, three columns: K / D / A in the order of the form (Blue … then Red …).
    return {
      rows: table.map((r) => ({ ...emptyRow(), k: parseCell(r[0]), d: parseCell(r[1]), a: parseCell(r[2]) })),
      layout: 'kda',
      gamesInPaste: 1,
    };
  } else {
    const width = Math.max(...table.map((r) => r.length));
    // Column holding the most lineup names; full RAW rows fall back to the RAW layout itself.
    let best = -1;
    let bestCount = 0;
    for (let c = 0; c < width; c++) {
      const count = table.filter((r) => r[c] !== undefined && isKnown(r[c])).length;
      if (count > bestCount) [best, bestCount] = [c, count];
    }
    if (best >= 0) map = rawMapAt(best, width);
    else if (width > RAW_LAYOUT.gold) map = rawMapAt(RAW_LAYOUT.name, width);
    layout = map ? 'raw' : null;
  }
  if (!map) return { rows: [], layout: null, gamesInPaste: 0 };

  const rows = body.map((r) => rowOf(r, map!)).filter((r) => r.name || r.k !== null || r.d !== null || r.a !== null);
  // Several games pasted: keep the one with the most lineup names, then the one numbered like this game.
  const groups = new Map<string, SheetRow[]>();
  for (const r of rows) groups.set(r.game, [...(groups.get(r.game) ?? []), r]);
  if (groups.size <= 1) return { rows, layout, gamesInPaste: groups.size };
  const score = ([key, g]: [string, SheetRow[]]) =>
    g.filter((r) => isKnown(r.name)).length * 100 + (new RegExp(`(^|\\D)${gameNumber}$`).test(key) ? 1 : 0);
  const [, chosen] = [...groups.entries()].sort((x, y) => score(y) - score(x))[0];
  return { rows: chosen, layout, gamesInPaste: groups.size };
}

export interface LineupSlot {
  playerId: string;
  playerName: string;
  teamId: string;
  side: 'Blue' | 'Red' | null;
  /** Index of the player in the team's lane order (0 = DSL … 4 = SP). */
  lane: number;
}

export interface SheetMatch {
  /** playerId → pasted row. */
  byPlayer: Map<string, SheetRow>;
  /** Rows matched by Side + Position (or row order) because the name was not found. */
  byPosition: string[];
  /** Pasted names that match no player. */
  unmatched: string[];
}

/** Matches pasted rows to the lineup: by name first, then by Side + Position, then (10 rows in order) by row order. */
export function matchRows(rows: SheetRow[], slots: LineupSlot[], layout: SheetParseResult['layout']): SheetMatch {
  const byPlayer = new Map<string, SheetRow>();
  const byPosition: string[] = [];
  const unmatched: string[] = [];
  const free = (s: LineupSlot) => !byPlayer.has(s.playerId);
  const left: SheetRow[] = [];

  if (layout === 'kda') {
    // In the order of the form.
    rows.forEach((r, i) => slots[i] && byPlayer.set(slots[i].playerId, r));
    return { byPlayer, byPosition, unmatched };
  }

  for (const r of rows) {
    const key = nameKey(r.name);
    const slot =
      key &&
      (slots.find((s) => free(s) && nameKey(s.playerName) === key) ??
        // In-game names often carry the team tag ("HKATakeshi"): accept a name contained in the other.
        slots.find((s) => {
          const k = nameKey(s.playerName);
          return free(s) && k.length >= 3 && key.length >= 3 && (key.endsWith(k) || k.endsWith(key));
        }));
    if (slot) byPlayer.set(slot.playerId, r);
    else left.push(r);
  }
  for (const r of left) {
    let slot: LineupSlot | undefined;
    if (r.position !== null) {
      const side = r.side ?? (r.position <= 5 ? 'Blue' : 'Red');
      const lane = (r.position - 1) % 5;
      slot = slots.find((s) => free(s) && s.side === side && s.lane === lane);
    }
    if (!slot && rows.length === slots.length) {
      const i = rows.indexOf(r);
      // Sheet order: Blue DSL → SP, then Red DSL → SP.
      const side = i < 5 ? 'Blue' : 'Red';
      slot = slots.find((s) => free(s) && s.side === side && s.lane === i % 5);
    }
    if (slot) {
      byPlayer.set(slot.playerId, r);
      byPosition.push(r.name ? `${r.name} → ${slot.playerName}` : slot.playerName);
    } else if (r.name) unmatched.push(r.name);
  }
  return { byPlayer, byPosition, unmatched };
}
