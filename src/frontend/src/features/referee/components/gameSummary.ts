/**
 * Game summary export of the game server (CSV: id, params, info, teams, players, createdAt, updatedAt — one row per
 * game, the last three JSON columns hold the battle data). Team ids in the file are the game's own ids
 * (e.g. "AIC2026_HKA"), not the tournament's, so the referee maps each file team to a match team before the form is
 * filled; the suggestions here only prefill that mapping.
 */
import { parseCsv } from '@/lib/csv';
import { nameKey } from './sheetStats';

export { parseCsv };

export interface SummaryPlayer {
  /** Name as in the game, usually with the team tag ("HKA YanPu"). */
  name: string;
  heroId: number | null;
  k: number | null;
  d: number | null;
  a: number | null;
  gold: number | null;
  mvp: boolean;
  damageDealt: number | null;
  damageTaken: number | null;
  healing: number | null;
  lastHits: number | null;
  jungleKills: number | null;
  level: number | null;
  /** Kill participation in percent (GroupRatio). */
  killParticipation: number | null;
  /** Game performance score ×100 (KDAScore: 840 = 8.4). */
  kdaScore: number | null;
}

export interface SummaryTeam {
  /** Team id of the game server ("AIC2026_HKA"). */
  fileTeamId: string;
  /** 1 or 2 in the game (camp 1 is the blue / left side). */
  camp: number | null;
  win: boolean | null;
  k: number | null;
  d: number | null;
  a: number | null;
  gold: number | null;
  towers: number | null;
  dragons: number | null;
  darkSlayers: number | null;
  ancientDragons: number | null;
  damageDealt: number | null;
  damageTaken: number | null;
  firstTower: boolean | null;
  firstTowerSeconds: number | null;
  players: SummaryPlayer[];
}

export interface SummaryGame {
  /** Row id of the export. */
  id: string;
  scheduleId: string | null;
  battleId: string | null;
  startedAt: Date | null;
  durationSeconds: number | null;
  teams: SummaryTeam[];
  /** The export row as a JSON object (JSON columns parsed), kept with the statistics so nothing of the file is lost. */
  raw: string;
}

const header = (text: string) => {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  return firstLine.split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
};

/** True when the text looks like the game summary export (header with the info / teams / players JSON columns). */
export function isGameSummaryCsv(text: string): boolean {
  const h = header(text);
  return h.includes('info') && h.includes('teams') && h.includes('players');
}

type Json = Record<string, unknown>;
const json = (value: string | undefined): unknown => {
  if (!value?.trim()) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const count = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n >= 0 ? Math.round(n) : null;
};
const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Games of the export, newest first. Rows that are not valid game summaries are skipped. */
export function parseGameSummaryCsv(csv: string): SummaryGame[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const cols = rows[0].map((h) => h.trim().toLowerCase());
  const at = (name: string) => cols.indexOf(name);
  const [iId, iParams, iInfo, iTeams, iPlayers, iCreated] = ['id', 'params', 'info', 'teams', 'players', 'createdat'].map(at);
  if (iInfo < 0 || iTeams < 0 || iPlayers < 0) return [];

  const games: SummaryGame[] = [];
  for (const row of rows.slice(1)) {
    const info = obj(json(row[iInfo]));
    const params = obj(json(iParams >= 0 ? row[iParams] : undefined));
    const teamList = list(json(row[iTeams]));
    const playerList = list(json(row[iPlayers]));
    if (teamList.length === 0 && playerList.length === 0) continue;

    const winCamp = num(info.WinCamp);
    // Team ids from the teams column, else from the camps of the battle info.
    const teamIds = new Map<string, number | null>();
    for (const t of teamList) if (text(t.TeamId)) teamIds.set(text(t.TeamId), num(t.Camp));
    if (text(info.Camp1TeamId) && !teamIds.has(text(info.Camp1TeamId))) teamIds.set(text(info.Camp1TeamId), 1);
    if (text(info.Camp2TeamId) && !teamIds.has(text(info.Camp2TeamId))) teamIds.set(text(info.Camp2TeamId), 2);
    for (const p of playerList) if (text(p.TeamId) && !teamIds.has(text(p.TeamId))) teamIds.set(text(p.TeamId), null);

    const teams: SummaryTeam[] = [...teamIds.entries()].map(([fileTeamId, camp]) => {
      const t = teamList.find((x) => text(x.TeamId) === fileTeamId) ?? {};
      const players = playerList
        .filter((p) => text(p.TeamId) === fileTeamId)
        .map(
          (p): SummaryPlayer => ({
            name: text(p.PlayerName).trim(),
            heroId: num(p.HeroID ?? p.HeroId),
            k: count(p.K),
            d: count(p.D),
            a: count(p.A),
            gold: count(p.Coins),
            mvp: (num(p.MvpCnt) ?? 0) > 0,
            damageDealt: count(p.HurtCnt),
            damageTaken: count(p.BeHurtCnt),
            healing: count(p.HealCnt),
            lastHits: count(p.LastHit),
            jungleKills: count(p.KillJungle),
            level: count(p.Level),
            killParticipation: count(p.GroupRatio),
            kdaScore: count(p.KDAScore),
          }),
        );
      const isWin = num(t.IsWin);
      const win = isWin === 1 ? true : winCamp !== null && camp !== null ? winCamp === camp : isWin === 0 ? false : null;
      return {
        fileTeamId,
        camp,
        win,
        k: count(t.K),
        d: count(t.D),
        a: count(t.A),
        gold: count(t.Coins),
        towers: count(t.TowerDestroyNum),
        dragons: count(t.KillDragonNum),
        darkSlayers: count(t.KillDarkSlayerNum),
        ancientDragons: count(t.KillAncientDragonNum),
        damageDealt: count(t.HurtCnt),
        damageTaken: count(t.BeHurtCnt),
        firstTower: typeof t.FirstDesTower === 'boolean' ? t.FirstDesTower : null,
        firstTowerSeconds: t.FirstDesTower === true && num(t.FirstDesTowerTime) !== null ? Math.floor((num(t.FirstDesTowerTime) ?? 0) / 1000) : null,
        players,
      };
    });
    // A team flag missing from the export (IsWin is left out for the loser): the other team won.
    if (teams.length === 2 && teams.filter((x) => x.win === true).length === 1) for (const x of teams) x.win ??= false;
    teams.sort((x, y) => (x.camp ?? 9) - (y.camp ?? 9));

    // In-game clock: GameTime (ms) of the teams / players; else the fight time of the battle info (s).
    const gameTimeMs = num(teamList.find((x) => num(x.GameTime) !== null)?.GameTime) ?? num(playerList.find((x) => num(x.GameTime) !== null)?.GameTime);
    const begin = num(info.BeginFightTime);
    const end = num(info.EndFightTime);
    const durationSeconds =
      gameTimeMs !== null && gameTimeMs > 0
        ? Math.floor(gameTimeMs / 1000)
        : begin !== null && end !== null && end > begin
          ? end - begin
          : count(info.UseTime);

    const start = num(info.StartTime);
    const created = iCreated >= 0 ? Date.parse(row[iCreated] ?? '') : NaN;
    // The row as one JSON object: JSON columns parsed, the other columns as text.
    const raw = Object.fromEntries(rows[0].map((h, i) => [h.trim(), ['params', 'info', 'teams', 'players'].includes(cols[i]) ? (json(row[i]) ?? row[i] ?? null) : (row[i] ?? null)]));
    games.push({
      id: text(row[iId] ?? '').trim(),
      scheduleId: text(params.scheduleid ?? info.ScheduleId) || null,
      battleId: text(info.BattleId) || null,
      startedAt: start !== null && start > 0 ? new Date(start * 1000) : Number.isNaN(created) ? null : new Date(created),
      durationSeconds,
      teams,
      raw: JSON.stringify(raw),
    });
  }
  return games.sort((x, y) => (y.startedAt?.getTime() ?? 0) - (x.startedAt?.getTime() ?? 0));
}

// ------------------------------------------------------------------ mapping suggestions

export interface MappingLineupPlayer {
  playerId: string;
  playerName: string;
  teamId: string;
}

/** Name without the team tag the game puts in front ("HKA YanPu" → "YanPu"). */
const withoutTag = (name: string) => name.trim().split(/\s+/).slice(1).join(' ');

function sameName(fileName: string, lineupName: string): 0 | 1 | 2 {
  const f = nameKey(fileName);
  const l = nameKey(lineupName);
  if (!f || !l) return 0;
  if (f === l || nameKey(withoutTag(fileName)) === l) return 2;
  if (l.length >= 3 && (f.endsWith(l) || l.endsWith(f))) return 1;
  return 0;
}

/** Players of the file mapped to lineup players by name; with one player left on each side, those two are paired. */
export function suggestPlayers(filePlayers: SummaryPlayer[], lineup: MappingLineupPlayer[]): (string | '')[] {
  const result: (string | '')[] = filePlayers.map(() => '');
  const used = new Set<string>();
  for (const strength of [2, 1] as const) {
    filePlayers.forEach((p, i) => {
      if (result[i]) return;
      const hits = lineup.filter((l) => !used.has(l.playerId) && sameName(p.name, l.playerName) === strength);
      if (hits.length === 1) {
        result[i] = hits[0].playerId;
        used.add(hits[0].playerId);
      }
    });
  }
  const freeFile = result.flatMap((r, i) => (r ? [] : [i]));
  const freeLineup = lineup.filter((l) => !used.has(l.playerId));
  if (freeFile.length === 1 && freeLineup.length === 1) result[freeFile[0]] = freeLineup[0].playerId;
  return result;
}

const tagOf = (fileTeamId: string) => fileTeamId.split(/[_\-\s]/).filter(Boolean).pop() ?? fileTeamId;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('');

/**
 * Match team for each file team: the mapping remembered from an earlier import, then the players' names, then the team
 * tag against the team name, then camp 1 = Blue. Never two file teams on the same match team.
 */
export function suggestTeams(
  game: SummaryGame,
  matchTeams: { teamId: string; name: string; side: 'Blue' | 'Red' | null }[],
  lineup: MappingLineupPlayer[],
  remembered: Record<string, string>,
): (string | '')[] {
  const score = (t: SummaryTeam, teamId: string, name: string, side: 'Blue' | 'Red' | null) => {
    let s = 0;
    if (remembered[t.fileTeamId] === teamId) s += 1000;
    const names = lineup.filter((l) => l.teamId === teamId);
    s += 20 * t.players.filter((p) => names.some((l) => sameName(p.name, l.playerName) > 0)).length;
    const tag = nameKey(tagOf(t.fileTeamId));
    const key = nameKey(name);
    if (tag && (key === tag || nameKey(initials(name)) === tag)) s += 50;
    else if (tag.length >= 2 && key.includes(tag)) s += 10;
    if (t.camp !== null && side) s += (t.camp === 1) === (side === 'Blue') ? 1 : 0;
    return s;
  };
  const pairs = game.teams.flatMap((t, i) => matchTeams.map((m) => ({ i, teamId: m.teamId, s: score(t, m.teamId, m.name, m.side) })));
  pairs.sort((x, y) => y.s - x.s);
  const result: (string | '')[] = game.teams.map(() => '');
  const used = new Set<string>();
  for (const p of pairs) {
    if (p.s <= 0 || result[p.i] || used.has(p.teamId)) continue;
    result[p.i] = p.teamId;
    used.add(p.teamId);
  }
  return result;
}

/** How well a game of the file fits the lineup (number of player names found), to preselect it. */
export function lineupFit(game: SummaryGame, lineup: MappingLineupPlayer[]): number {
  return game.teams.flatMap((t) => t.players).filter((p) => lineup.some((l) => sameName(p.name, l.playerName) > 0)).length;
}

const STORAGE_KEY = 'amos.gameSummary.teamMap';
export function rememberedTeams(): Record<string, string> {
  try {
    return obj(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')) as Record<string, string>;
  } catch {
    return {};
  }
}
export function rememberTeams(map: Record<string, string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...rememberedTeams(), ...map }));
  } catch {
    /* storage full / disabled: only the suggestion is lost */
  }
}
