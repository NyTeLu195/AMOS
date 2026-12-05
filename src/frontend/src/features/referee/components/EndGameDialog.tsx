import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { useProtectedFileUrl } from '@/lib/api/useProtectedFile';
import {
  TeamChoice,
  TeamLogo,
  matchesApi,
  sideOf,
  sortLineup,
  teamLogo,
  teamName,
  useMatchLabels,
  type EndGameRequest,
  type Guid,
  type LiveAttempt,
  type LiveGame,
  type LiveSnapshot,
  type PlayerStatisticsInput,
  type StatisticField,
  type StatisticRequirement,
  type PlayerGameStatisticsView,
  type TeamGameStatisticsView,
  type TeamStatisticsInput,
  type UpdateGameStatisticsRequest,
  useHeroCatalog,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { GameSummaryDialog, type SummaryMapping } from './GameSummaryDialog';
import { isGameSummaryCsv, parseGameSummaryCsv, type SummaryGame } from './gameSummary';
import { matchRows, parseCell, parseSheet, parseTsv, type LineupSlot } from './sheetStats';

type TeamStatKey = 'towersDestroyed' | 'kills' | 'gold' | 'objectives';
const TEAM_STATS: { field: StatisticField; key: TeamStatKey }[] = [
  { field: 'TowersDestroyed', key: 'towersDestroyed' },
  { field: 'Kills', key: 'kills' },
  { field: 'Gold', key: 'gold' },
  { field: 'Objectives', key: 'objectives' },
];
type Kda = { kills: string; deaths: string; assists: string };
/** Detail of the game summary export, kept as imported (not editable in the form). */
const TEAM_DETAIL_KEYS = ['deaths', 'assists', 'damageDealt', 'damageTaken', 'dragons', 'darkSlayers', 'ancientDragons', 'firstTower', 'firstTowerSeconds'] as const;
const PLAYER_DETAIL_KEYS = ['gold', 'damageDealt', 'damageTaken', 'healing', 'lastHits', 'jungleKills', 'level', 'killParticipation', 'kdaScore', 'gameHeroId'] as const;
type TeamDetail = Pick<TeamGameStatisticsView, (typeof TEAM_DETAIL_KEYS)[number]>;
type PlayerDetail = Pick<PlayerGameStatisticsView, (typeof PLAYER_DETAIL_KEYS)[number]>;
const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null])) as Pick<T, K>;
const hasAny = (o: object | undefined) => !!o && Object.values(o).some((v) => v !== null && v !== undefined);
const KDA_KEYS = ['kills', 'deaths', 'assists'] as const;
/** Result screenshots: path from the upload; preview = local object URL of an image uploaded in this dialog. */
type Shot = { path: string; name: string; preview?: string };
const MAX_SHOTS = 10;
const EVIDENCE_PATH = '/api/discipline/evidence';

/** A pasted cell as the input value: number cleaned ("16,688" → "16688"), empty → '', not a number → as typed. */
function cellValue(cell: string): string {
  const n = parseCell(cell);
  if (n === null) return '';
  return Number.isNaN(n) ? cell : String(n);
}

/** '' → null (not entered); otherwise a non-negative integer or NaN (invalid). Empty is never sent as 0 (§23.1). */
function parseCount(value: string): number | null {
  const v = value.trim();
  if (v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : NaN;
}

export interface EndGameDialogProps {
  open: boolean;
  onClose: () => void;
  snapshot: LiveSnapshot;
  game: LiveGame;
  attempt: LiveAttempt;
  /**
   * end (default): End Game of the attempt in progress. edit: supplement / correct the statistics of a completed
   * game — prefilled with what was entered, the winner is shown read-only and a reason is required (audited).
   */
  mode?: 'end' | 'edit';
}

const str = (v: number | null | undefined) => (v == null ? '' : String(v));

/** End Game (§23): winner (required) + statistics per settings.gameStatistics (Disabled / Optional / Required). */
export function EndGameDialog({ open, onClose, snapshot, game, attempt, mode = 'end' }: EndGameDialogProps) {
  const editing = mode === 'edit';
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const errorText = useErrorText();
  const m = snapshot.match;
  const req = (field: StatisticField): StatisticRequirement => snapshot.settings?.gameStatistics?.[field] ?? 'Optional';
  const on = (field: StatisticField) => req(field) !== 'Disabled';
  const teams = [m.teamAId, m.teamBId];
  const players = teams.flatMap((teamId) => sortLineup(attempt.lineups[teamId] ?? []).map((p) => ({ ...p, teamId })));
  const catalog = useHeroCatalog({ enabled: open });

  const [winner, setWinner] = useState<Guid | ''>('');
  const [minutes, setMinutes] = useState('');
  const [seconds, setSeconds] = useState('');
  const [teamStats, setTeamStats] = useState<Record<Guid, Record<TeamStatKey, string>>>({});
  const [kda, setKda] = useState<Record<Guid, Kda>>({});
  const [mvp, setMvp] = useState('');
  const [notes, setNotes] = useState('');
  const [shots, setShots] = useState<Shot[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [shotNote, setShotNote] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetText, setSheetText] = useState('');
  const [sheetReport, setSheetReport] = useState<{ filled: string[]; warnings: string[]; source?: 'sheet' | 'file' } | null>(null);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [reason, setReason] = useState('');
  const [summaryGames, setSummaryGames] = useState<SummaryGame[] | null>(null);
  const [teamDetail, setTeamDetail] = useState<Record<Guid, TeamDetail>>({});
  const [playerDetail, setPlayerDetail] = useState<Record<Guid, PlayerDetail>>({});
  /** Export to save with the statistics: null = unchanged (keep the saved one), json '' = remove it. */
  const [importChange, setImportChange] = useState<{ battleId: string | null; json: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const csvRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // Edit: start from the statistics entered so far (null = not entered stays empty).
    const s = editing ? attempt.statistics : null;
    setWinner(editing ? (game.officialWinnerTeamId ?? '') : '');
    setMinutes(s?.durationSeconds != null ? String(Math.floor(s.durationSeconds / 60)) : '');
    setSeconds(s?.durationSeconds != null ? String(s.durationSeconds % 60) : '');
    setTeamStats(
      Object.fromEntries(
        (s?.teams ?? []).map((x) => [x.teamId, { towersDestroyed: str(x.towersDestroyed), kills: str(x.kills), gold: str(x.gold), objectives: str(x.objectives) }]),
      ),
    );
    setKda(Object.fromEntries((s?.players ?? []).map((x) => [x.playerId, { kills: str(x.kills), deaths: str(x.deaths), assists: str(x.assists) }])));
    setMvp(s?.mvpPlayerId ?? '');
    setNotes(s?.refereeNotes ?? '');
    const saved = s?.screenshotPaths ?? [];
    setShots(saved.map((path, i) => ({ path, name: saved.length > 1 ? `${t('referee.editStats.currentScreenshot')} ${i + 1}` : t('referee.editStats.currentScreenshot') })));
    setUploadError(null);
    setShotNote('');
    setSheetOpen(false);
    setSheetText('');
    setSheetReport(null);
    setSummaryGames(null);
    setTeamDetail(Object.fromEntries((s?.teams ?? []).filter((x) => hasAny(pick(x, TEAM_DETAIL_KEYS))).map((x) => [x.teamId, pick(x, TEAM_DETAIL_KEYS)])));
    setPlayerDetail(Object.fromEntries((s?.players ?? []).filter((x) => hasAny(pick(x, PLAYER_DETAIL_KEYS))).map((x) => [x.playerId, pick(x, PLAYER_DETAIL_KEYS)])));
    setImportChange(null);
    setTouched(false);
    setError(null);
    setReason('');
    // Reset only when the dialog opens for an attempt, not on every snapshot refresh.
  }, [open, attempt.id, editing]);

  const endGame = useRefereeCommand(m.id, (body: EndGameRequest) => matchesApi.endGame(game.id, body), 'referee.toast.gameEnded');
  const updateStats = useRefereeCommand(
    m.id,
    (body: UpdateGameStatisticsRequest) => matchesApi.updateGameStatistics(game.id, body),
    'referee.toast.statisticsUpdated',
  );
  const pending = editing ? updateStats.isPending : endGame.isPending;

  // ------------------------------------------------------------ build + validate
  const problems: string[] = [];
  const need = (field: StatisticField, provided: boolean) => {
    if (req(field) === 'Required' && !provided) problems.push(t('referee.endGame.required', { field: labels.statField(field) }));
  };
  const invalid = (n: number | null) => n !== null && Number.isNaN(n);
  let anyInvalid = false;

  let durationSeconds: number | null = null;
  if (on('Duration')) {
    const mm = parseCount(minutes);
    const ss = parseCount(seconds);
    if (invalid(mm) || invalid(ss) || (ss !== null && ss > 59)) anyInvalid = true;
    else if (mm !== null || ss !== null) durationSeconds = (mm ?? 0) * 60 + (ss ?? 0);
    need('Duration', durationSeconds !== null);
  }

  const teamRows: TeamStatisticsInput[] = teams.map((teamId) => {
    const row: TeamStatisticsInput = { teamId, towersDestroyed: null, kills: null, gold: null, objectives: null, ...teamDetail[teamId] };
    for (const { field, key } of TEAM_STATS) {
      if (!on(field)) continue;
      const v = parseCount(teamStats[teamId]?.[key] ?? '');
      if (invalid(v)) anyInvalid = true;
      else row[key] = v;
    }
    return row;
  });
  for (const { field, key } of TEAM_STATS)
    if (on(field)) need(field, teamRows.every((r) => r[key] !== null));
  const sentTeams = teamRows.filter((r) => TEAM_STATS.some(({ key }) => r[key] !== null) || hasAny(teamDetail[r.teamId]));

  const playerRows: PlayerStatisticsInput[] = [];
  for (const p of players) {
    const k = on('PlayerKda') ? kda[p.playerId] : undefined;
    const row: PlayerStatisticsInput = {
      playerId: p.playerId,
      kills: parseCount(k?.kills ?? ''),
      deaths: parseCount(k?.deaths ?? ''),
      assists: parseCount(k?.assists ?? ''),
      ...playerDetail[p.playerId],
    };
    if (invalid(row.kills) || invalid(row.deaths) || invalid(row.assists)) anyInvalid = true;
    else if (row.kills !== null || row.deaths !== null || row.assists !== null || hasAny(playerDetail[p.playerId])) playerRows.push(row);
  }
  if (on('PlayerKda')) {
    need('PlayerKda', players.every((p) => playerRows.some((r) => r.playerId === p.playerId && r.kills !== null && r.deaths !== null && r.assists !== null)));
  }
  if (on('Mvp')) need('Mvp', !!mvp);
  if (on('ResultScreenshot')) need('ResultScreenshot', shots.length > 0);
  if (on('RefereeNotes')) need('RefereeNotes', notes.trim() !== '');
  if (anyInvalid) problems.unshift(t('referee.endGame.invalidNumbers'));
  if (editing && !reason.trim()) problems.push(t('referee.editStats.reasonRequired'));
  const winnerMissing = !editing && !winner;

  const body: EndGameRequest = {
    winnerTeamId: winner,
    durationSeconds: on('Duration') ? durationSeconds : null,
    teams: sentTeams.length > 0 ? sentTeams : null,
    players: playerRows.length > 0 ? playerRows : null,
    mvpPlayerId: on('Mvp') && mvp ? mvp : null,
    screenshotPaths: on('ResultScreenshot') && shots.length > 0 ? shots.map((x) => x.path) : null,
    refereeNotes: on('RefereeNotes') && notes.trim() ? notes.trim() : null,
    ...(importChange ? { importedBattleId: importChange.battleId, importedSummaryJson: importChange.json } : {}),
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (winnerMissing || problems.length > 0 || pending || uploading) return;
    setError(null);
    try {
      if (editing) {
        const { winnerTeamId: _winner, ...stats } = body;
        await updateStats.submit({ ...stats, reason: reason.trim() });
      } else await endGame.submit(body);
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  const upload = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    setUploadError(null);
    setShotNote('');
    const room = MAX_SHOTS - shots.length;
    if (images.length > room) setShotNote(t('referee.endGame.tooManyScreenshots', { max: MAX_SHOTS }));
    if (room <= 0) return;
    setUploading(true);
    try {
      // One by one, in the order chosen: each image becomes a separate result screenshot.
      for (const file of images.slice(0, room)) {
        const res = await matchesApi.uploadScreenshot(m.id, file);
        setShots((list) => [...list, { path: res.path, name: file.name || 'image.png', preview: URL.createObjectURL(file) }]);
      }
    } catch (err) {
      setUploadError(err);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeShot = (path: string) =>
    setShots((list) => {
      const gone = list.find((x) => x.path === path);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((x) => x.path !== path);
    });

  /** Images pasted anywhere in the dialog (Ctrl+V of a screenshot) are uploaded as result screenshots. */
  const onFormPaste = (e: ClipboardEvent<HTMLFormElement>) => {
    if (!on('ResultScreenshot')) return;
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    void upload(files);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    void upload(Array.from(e.dataTransfer.files));
  };

  // ------------------------------------------------------------ paste from the stats sheet
  const slots: LineupSlot[] = players.map((p) => ({
    playerId: p.playerId,
    playerName: p.playerName,
    teamId: p.teamId,
    side: sideOf(attempt, p.teamId),
    lane: players.filter((x) => x.teamId === p.teamId).indexOf(p),
  }));

  /** Fills the form from rows copied in the stats sheet: only enabled fields, only values found in the paste. */
  const applySheet = (text: string) => {
    if (isGameSummaryCsv(text)) {
      openSummary(text);
      return;
    }
    const filled: string[] = [];
    const warnings: string[] = [];
    const parsed = parseSheet(text, players.map((p) => p.playerName), game.gameNumber);
    const found = parsed.rows.length > 0 ? matchRows(parsed.rows, slots, parsed.layout) : null;
    if (!found || found.byPlayer.size === 0) {
      setSheetReport({ filled, warnings: [t('referee.endGame.sheet.nothing')] });
      return;
    }
    let invalidSeen = false;
    const ok = (n: number | null) => {
      if (n !== null && Number.isNaN(n)) {
        invalidSeen = true;
        return null;
      }
      return n;
    };
    const entries = [...found.byPlayer.entries()];
    const teamOfPlayer = (playerId: string) => players.find((p) => p.playerId === playerId)?.teamId;
    const rowsOfTeam = (teamId: Guid) => entries.filter(([pid]) => teamOfPlayer(pid) === teamId).map(([, r]) => r);

    if (on('PlayerKda')) {
      const updates: Record<Guid, Partial<Kda>> = {};
      for (const [playerId, r] of entries) {
        const [k, d, a] = [ok(r.k), ok(r.d), ok(r.a)];
        if (k === null && d === null && a === null) continue;
        const u: Partial<Kda> = {};
        if (k !== null) u.kills = String(k);
        if (d !== null) u.deaths = String(d);
        if (a !== null) u.assists = String(a);
        updates[playerId] = u;
      }
      const count = Object.keys(updates).length;
      if (count > 0) {
        setKda((prev) => {
          const next = { ...prev };
          for (const [playerId, u] of Object.entries(updates)) next[playerId] = { ...(prev[playerId] ?? { kills: '', deaths: '', assists: '' }), ...u };
          return next;
        });
        filled.push(t('referee.endGame.sheet.kda', { count, total: players.length }));
      }
    }

    // Team totals: kills and gold = sums of the team's players; objectives = dragons + dark slayers of the team.
    const teamFields = new Set<StatisticField>();
    const teamUpdates: Record<Guid, Partial<Record<TeamStatKey, string>>> = {};
    for (const teamId of teams) {
      const rows = rowsOfTeam(teamId);
      const size = players.filter((p) => p.teamId === teamId).length;
      const sum = (f: (r: (typeof rows)[number]) => number | null) =>
        size > 0 && rows.length === size && rows.every((r) => ok(f(r)) !== null) ? rows.reduce((acc, r) => acc + (f(r) ?? 0), 0) : null;
      const u: Partial<Record<TeamStatKey, string>> = {};
      const kills = on('Kills') ? sum((r) => r.k) : null;
      if (kills !== null) {
        u.kills = String(kills);
        teamFields.add('Kills');
      }
      const gold = on('Gold') ? sum((r) => r.gold) : null;
      if (gold !== null) {
        u.gold = String(gold);
        teamFields.add('Gold');
      }
      const obj = rows.find((r) => ok(r.dragons) !== null || ok(r.darkSlayers) !== null);
      if (on('Objectives') && obj) {
        u.objectives = String((obj.dragons ?? 0) + (obj.darkSlayers ?? 0));
        teamFields.add('Objectives');
      }
      if (Object.keys(u).length > 0) teamUpdates[teamId] = u;
    }
    if (Object.keys(teamUpdates).length > 0) {
      setTeamStats((prev) => {
        const next = { ...prev };
        for (const [teamId, u] of Object.entries(teamUpdates))
          next[teamId] = { ...({ towersDestroyed: '', kills: '', gold: '', objectives: '' } as Record<TeamStatKey, string>), ...prev[teamId], ...u };
        return next;
      });
      const fields = [...teamFields].map((f) => labels.statField(f)).join(', ');
      filled.push(t(teamFields.has('Objectives') ? 'referee.endGame.sheet.teamStatsObjectives' : 'referee.endGame.sheet.teamStats', { fields }));
    }

    const duration = parsed.rows.find((r) => r.durationSeconds !== null)?.durationSeconds ?? null;
    if (on('Duration') && duration !== null) {
      setMinutes(String(Math.floor(duration / 60)));
      setSeconds(String(duration % 60));
      filled.push(t('referee.endGame.sheet.duration', { value: `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, '0')}` }));
    }

    const mvpEntry = entries.find(([, r]) => r.mvp);
    if (on('Mvp') && mvpEntry) {
      setMvp(mvpEntry[0]);
      filled.push(t('referee.endGame.sheet.mvp', { name: players.find((p) => p.playerId === mvpEntry[0])?.playerName ?? '' }));
    }

    if (!editing) {
      const winners = teams.filter((teamId) => {
        const rows = rowsOfTeam(teamId);
        return rows.length > 0 && rows.every((r) => r.win === true);
      });
      if (winners.length === 1) {
        setWinner(winners[0]);
        filled.push(t('referee.endGame.sheet.winner', { team: teamName(m, winners[0]) }));
      }
    }

    if (parsed.gamesInPaste > 1) warnings.push(t('referee.endGame.sheet.severalGames', { count: parsed.gamesInPaste, game: parsed.rows[0]?.game ?? '' }));
    if (found.byPosition.length > 0) warnings.push(t('referee.endGame.sheet.byPosition', { names: found.byPosition.join(', ') }));
    if (found.unmatched.length > 0) warnings.push(t('referee.endGame.sheet.unmatched', { names: found.unmatched.join(', ') }));
    if (invalidSeen) warnings.push(t('referee.endGame.sheet.invalid'));
    setSheetReport({ filled, warnings });
  };

  // ------------------------------------------------------------ import the game summary export (CSV)
  /** Reads the export (file or pasted text) and opens the team mapping popup. */
  const openSummary = (text: string) => {
    const games = isGameSummaryCsv(text) ? parseGameSummaryCsv(text) : [];
    if (games.length === 0) {
      setSheetReport({ filled: [], warnings: [t(isGameSummaryCsv(text) ? 'referee.endGame.summary.empty' : 'referee.endGame.summary.notSummary')] });
      return;
    }
    setSummaryGames(games);
  };

  const openCsvFile = async (file: File | undefined) => {
    if (csvRef.current) csvRef.current.value = '';
    if (!file) return;
    try {
      openSummary(await file.text());
    } catch {
      setSheetReport({ filled: [], warnings: [t('referee.endGame.summary.readError')] });
    }
  };

  /** Fills the form from the mapped export: only enabled fields, only mapped teams and players. */
  const applySummary = ({ game: g, teams: teamMap, players: playerMap }: SummaryMapping) => {
    setSummaryGames(null);
    const filled: string[] = [];
    const warnings: string[] = [];

    // Detail of the export (damage, gold, healing, ... and the whole row): saved with the statistics as imported.
    const nextPlayerDetail: Record<Guid, PlayerDetail> = {};
    const nextTeamDetail: Record<Guid, TeamDetail> = {};
    g.teams.forEach((ft, i) => {
      const teamId = teamMap[i];
      if (teamId) {
        nextTeamDetail[teamId] = {
          deaths: ft.d,
          assists: ft.a,
          damageDealt: ft.damageDealt,
          damageTaken: ft.damageTaken,
          dragons: ft.dragons,
          darkSlayers: ft.darkSlayers,
          ancientDragons: ft.ancientDragons,
          firstTower: ft.firstTower,
          firstTowerSeconds: ft.firstTowerSeconds,
        };
      }
      ft.players.forEach((p, q) => {
        const playerId = playerMap[i]?.[q];
        if (!playerId) return;
        nextPlayerDetail[playerId] = {
          gold: p.gold,
          damageDealt: p.damageDealt,
          damageTaken: p.damageTaken,
          healing: p.healing,
          lastHits: p.lastHits,
          jungleKills: p.jungleKills,
          level: p.level,
          killParticipation: p.killParticipation,
          kdaScore: p.kdaScore,
          gameHeroId: p.heroId,
        };
      });
    });
    setTeamDetail(nextTeamDetail);
    setPlayerDetail(nextPlayerDetail);
    setImportChange({ battleId: g.battleId, json: g.raw });

    if (on('PlayerKda')) {
      const updates: Record<Guid, Kda> = {};
      g.teams.forEach((ft, i) =>
        ft.players.forEach((p, q) => {
          const playerId = playerMap[i]?.[q];
          if (!playerId || (p.k === null && p.d === null && p.a === null)) return;
          updates[playerId] = { kills: str(p.k), deaths: str(p.d), assists: str(p.a) };
        }),
      );
      const count = Object.keys(updates).length;
      if (count > 0) {
        setKda((prev) => {
          const next = { ...prev };
          for (const [playerId, u] of Object.entries(updates))
            next[playerId] = {
              kills: u.kills || prev[playerId]?.kills || '',
              deaths: u.deaths || prev[playerId]?.deaths || '',
              assists: u.assists || prev[playerId]?.assists || '',
            };
          return next;
        });
        filled.push(t('referee.endGame.sheet.kda', { count, total: players.length }));
      }
      const missing = players.filter((p) => !updates[p.playerId]).map((p) => p.playerName);
      if (missing.length > 0 && count > 0) warnings.push(t('referee.endGame.summary.playersNotFilled', { names: missing.join(', ') }));
    }

    const teamFields = new Set<StatisticField>();
    const teamUpdates: Record<Guid, Partial<Record<TeamStatKey, string>>> = {};
    g.teams.forEach((ft, i) => {
      const teamId = teamMap[i];
      if (!teamId) return;
      const u: Partial<Record<TeamStatKey, string>> = {};
      const put = (field: StatisticField, key: TeamStatKey, v: number | null) => {
        if (!on(field) || v === null) return;
        u[key] = String(v);
        teamFields.add(field);
      };
      put('TowersDestroyed', 'towersDestroyed', ft.towers);
      put('Kills', 'kills', ft.k ?? (ft.players.length > 0 && ft.players.every((p) => p.k !== null) ? ft.players.reduce((s, p) => s + (p.k ?? 0), 0) : null));
      put('Gold', 'gold', ft.gold ?? (ft.players.length > 0 && ft.players.every((p) => p.gold !== null) ? ft.players.reduce((s, p) => s + (p.gold ?? 0), 0) : null));
      put('Objectives', 'objectives', ft.dragons === null && ft.darkSlayers === null ? null : (ft.dragons ?? 0) + (ft.darkSlayers ?? 0));
      if (Object.keys(u).length > 0) teamUpdates[teamId] = u;
    });
    if (Object.keys(teamUpdates).length > 0) {
      setTeamStats((prev) => {
        const next = { ...prev };
        for (const [teamId, u] of Object.entries(teamUpdates))
          next[teamId] = { ...({ towersDestroyed: '', kills: '', gold: '', objectives: '' } as Record<TeamStatKey, string>), ...prev[teamId], ...u };
        return next;
      });
      const fields = TEAM_STATS.filter(({ field }) => teamFields.has(field)).map(({ field }) => labels.statField(field)).join(', ');
      const which = Object.keys(teamUpdates).length === teams.length ? null : Object.keys(teamUpdates).map((id) => teamName(m, id)).join(', ');
      filled.push(
        t(teamFields.has('Objectives') ? 'referee.endGame.summary.teamStatsObjectives' : 'referee.endGame.summary.teamStats', {
          fields,
          teams: which ?? t('referee.endGame.summary.bothTeams'),
        }),
      );
    }

    if (on('Duration') && g.durationSeconds !== null) {
      setMinutes(String(Math.floor(g.durationSeconds / 60)));
      setSeconds(String(g.durationSeconds % 60));
      filled.push(t('referee.endGame.sheet.duration', { value: `${Math.floor(g.durationSeconds / 60)}:${String(g.durationSeconds % 60).padStart(2, '0')}` }));
    }

    if (on('Mvp')) {
      const mvpId = g.teams.flatMap((ft, i) => ft.players.map((p, q) => (p.mvp ? playerMap[i]?.[q] : ''))).find(Boolean);
      if (mvpId) {
        setMvp(mvpId);
        filled.push(t('referee.endGame.sheet.mvp', { name: players.find((p) => p.playerId === mvpId)?.playerName ?? '' }));
      }
    }

    const winIndex = g.teams.findIndex((ft) => ft.win === true);
    const fileWinner = winIndex >= 0 ? teamMap[winIndex] : '';
    if (fileWinner && !editing) {
      setWinner(fileWinner);
      filled.push(t('referee.endGame.sheet.winner', { team: teamName(m, fileWinner) }));
    } else if (fileWinner && editing && game.officialWinnerTeamId && fileWinner !== game.officialWinnerTeamId)
      warnings.push(t('referee.endGame.summary.winnerDiffers', { team: teamName(m, fileWinner) }));

    // Heroes of the file against the Ban/Pick entered for this game (by player).
    const unknownHeroes = new Set<number>();
    const differ: string[] = [];
    for (const [playerId, d] of Object.entries(nextPlayerDetail)) {
      if (d.gameHeroId == null) continue;
      const fileHero = catalog.byGameId(d.gameHeroId);
      if (!fileHero) {
        if (!catalog.isLoading) unknownHeroes.add(d.gameHeroId);
        continue;
      }
      const picked = attempt.draft.find((s) => s.actionType === 'Pick' && s.playerId === playerId && s.heroId);
      if (picked && picked.heroId !== fileHero.id)
        differ.push(
          t('referee.endGame.summary.heroDiffers', {
            player: players.find((p) => p.playerId === playerId)?.playerName ?? '',
            file: fileHero.name,
            draft: catalog.get(picked.heroId)?.name ?? '?',
          }),
        );
    }
    if (differ.length > 0) warnings.push(t('referee.endGame.summary.heroesDiffer', { list: differ.join('; ') }));
    if (unknownHeroes.size > 0) warnings.push(t('referee.endGame.summary.heroesUnknown', { ids: [...unknownHeroes].join(', ') }));

    if (Object.keys(nextPlayerDetail).length > 0)
      filled.push(t('referee.endGame.summary.detailKept', { count: Object.keys(nextPlayerDetail).length, total: players.length }));
    if (filled.length === 0) warnings.push(t('referee.endGame.summary.nothing'));
    setSheetReport({ filled, warnings, source: 'file' });
  };

  /**
   * Paste into a table cell: a block copied from the sheet fills the cells to the right and below, like in a sheet.
   * Whole sheet rows (wider than the table) go through the sheet import instead.
   */
  const pasteGrid = (e: ClipboardEvent<HTMLInputElement>, onCells: (grid: string[][]) => void, width: number) => {
    const text = e.clipboardData.getData('text/plain');
    const grid = parseTsv(text);
    if (grid.length === 0) return;
    e.preventDefault();
    if (grid.length > 1 && grid.some((r) => r.length > width)) {
      setSheetOpen(true);
      setSheetText(text);
      applySheet(text);
      return;
    }
    onCells(grid);
  };

  const pasteKda = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) =>
    pasteGrid(
      e,
      (grid) =>
        setKda((prev) => {
          const next = { ...prev };
          grid.forEach((cells, r) => {
            const p = players[row + r];
            if (!p) return;
            const value: Kda = { ...(next[p.playerId] ?? { kills: '', deaths: '', assists: '' }) };
            cells.forEach((cell, c) => {
              const key = KDA_KEYS[col + c];
              if (key) value[key] = cellValue(cell);
            });
            next[p.playerId] = value;
          });
          return next;
        }),
      KDA_KEYS.length,
    );

  const pasteTeam = (e: ClipboardEvent<HTMLInputElement>, row: number, col: number) => {
    const keys = TEAM_STATS.filter(({ field }) => on(field)).map(({ key }) => key);
    pasteGrid(
      e,
      (grid) =>
        setTeamStats((prev) => {
          const next = { ...prev };
          grid.forEach((cells, r) => {
            const teamId = teams[row + r];
            if (!teamId) return;
            const value = { ...({ towersDestroyed: '', kills: '', gold: '', objectives: '' } as Record<TeamStatKey, string>), ...next[teamId] };
            cells.forEach((cell, c) => {
              const key = keys[col + c];
              if (key) value[key] = cellValue(cell);
            });
            next[teamId] = value;
          });
          return next;
        }),
      keys.length,
    );
  };

  const reqBadge = (field: StatisticField) =>
    req(field) === 'Required' ? <Badge tone="warning">{labels.statRequirement('Required')}</Badge> : <span className="subtle">({t('common.optional')})</span>;

  const setTeamStat = (teamId: Guid, key: TeamStatKey, value: string) =>
    setTeamStats((s) => ({ ...s, [teamId]: { ...({ towersDestroyed: '', kills: '', gold: '', objectives: '' } as Record<TeamStatKey, string>), ...s[teamId], [key]: value } }));
  const setKdaValue = (playerId: Guid, key: keyof Kda, value: string) =>
    setKda((s) => {
      const base: Kda = s[playerId] ?? { kills: '', deaths: '', assists: '' };
      return { ...s, [playerId]: { ...base, [key]: value } };
    });

  const anyTeamStat = TEAM_STATS.some(({ field }) => on(field));
  const hasDetail = Object.values(playerDetail).some(hasAny) || Object.values(teamDetail).some(hasAny);
  const savedImport = editing && !!attempt.statistics?.hasImportedSummary;
  const hasImport = importChange ? importChange.json !== '' : savedImport;
  const importBattleId = importChange ? importChange.battleId : savedImport ? (attempt.statistics?.importedBattleId ?? null) : null;
  /** Removes the export detail from the form (and, on a correction, the export saved before). */
  const dropImport = () => {
    setTeamDetail({});
    setPlayerDetail({});
    setImportChange(savedImport ? { battleId: null, json: '' } : null);
    setSheetReport(null);
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={editing ? t('referee.editStats.title', { game: game.gameNumber }) : t('referee.endGame.title', { game: game.gameNumber })}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon={editing ? 'check' : 'flag'} loading={pending} disabled={uploading} onClick={() => void submit()}>
            {editing ? t('referee.editStats.save') : t('referee.actions.endGame')}
          </Button>
        </>
      }
    >
      <form className="form ref-endgame" onSubmit={(e) => void submit(e)} onPaste={onFormPaste}>
        {editing && <Alert tone="info">{t('referee.editStats.info')}</Alert>}
        {editing ? (
          <div className="field">
            <span className="field__label">{t('referee.endGame.winner')}</span>
            <div className="row" style={{ gap: 8 }}>
              {game.officialWinnerTeamId ? (
                <>
                  <TeamLogo src={teamLogo(m, game.officialWinnerTeamId)} name={teamName(m, game.officialWinnerTeamId)} size={24} />
                  <strong>{teamName(m, game.officialWinnerTeamId)}</strong>
                </>
              ) : (
                <span className="subtle">—</span>
              )}
            </div>
            <div className="field__hint">{t('referee.editStats.winnerLocked')}</div>
          </div>
        ) : (
        <TeamChoice
          label={t('referee.endGame.winner')}
          match={m}
          value={winner}
          onChange={setWinner}
          sideOfTeam={(id) => sideOf(attempt, id)}
          tone="success"
          error={touched && winnerMissing ? t('referee.endGame.winnerRequired') : undefined}
        />
        )}

        <div className="subtle">{t('referee.endGame.emptyHint')}</div>

        {(on('PlayerKda') || anyTeamStat || on('Duration') || on('Mvp')) && (
          <div className="ref-sheet">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <Button size="sm" icon="clipboard" aria-expanded={sheetOpen} onClick={() => setSheetOpen((v) => !v)}>
                {t('referee.endGame.sheet.button')}
              </Button>
              <input ref={csvRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => void openCsvFile(e.target.files?.[0])} />
              <Button size="sm" icon="file" onClick={() => csvRef.current?.click()}>
                {t('referee.endGame.summary.button')}
              </Button>
              {!sheetOpen && <span className="subtle">{t('referee.endGame.summary.short')}</span>}
            </div>
            {sheetOpen && (
              <div className="stack-sm">
                <div className="field__hint">{t('referee.endGame.sheet.hint')}</div>
                <textarea
                  className="textarea ref-sheet__input"
                  rows={4}
                  spellCheck={false}
                  placeholder={t('referee.endGame.sheet.placeholder')}
                  aria-label={t('referee.endGame.sheet.button')}
                  value={sheetText}
                  onChange={(e) => setSheetText(e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text/plain');
                    if (!text) return;
                    e.preventDefault();
                    setSheetText(text);
                    applySheet(text);
                  }}
                />
                <div className="row" style={{ gap: 8 }}>
                  <Button size="sm" icon="check" disabled={!sheetText.trim()} onClick={() => applySheet(sheetText)}>
                    {t('referee.endGame.sheet.apply')}
                  </Button>
                  {sheetText && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="x"
                      onClick={() => {
                        setSheetText('');
                        setSheetReport(null);
                      }}
                    >
                      {t('common.clear')}
                    </Button>
                  )}
                </div>
              </div>
            )}
            {sheetReport && sheetReport.filled.length > 0 && (
              <Alert tone="success">
                {t(sheetReport.source === 'file' ? 'referee.endGame.summary.filled' : 'referee.endGame.sheet.filled')}
                <ul className="ref-warnings">
                  {sheetReport.filled.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {sheetReport && sheetReport.warnings.length > 0 && (
              <Alert tone="warning">
                <ul className="ref-warnings">
                  {sheetReport.warnings.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </Alert>
            )}
            {(hasImport || hasDetail) && (
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="subtle">
                  {importBattleId ? t('referee.endGame.summary.savedWith', { battle: importBattleId }) : t('referee.endGame.summary.savedWithNoBattle')}
                </span>
                <Button size="sm" variant="ghost" icon="x" onClick={dropImport}>
                  {t('referee.endGame.summary.drop')}
                </Button>
              </div>
            )}
          </div>
        )}

        {on('Duration') && (
          <div className="field">
            <span className="field__label">
              {labels.statField('Duration')} {reqBadge('Duration')}
            </span>
            <div className="row" style={{ gap: 6 }}>
              <input className="input ref-num" type="number" min={0} inputMode="numeric" aria-label={t('referee.endGame.minutes')} placeholder={t('referee.endGame.minutes')} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
              <span>:</span>
              <input className="input ref-num" type="number" min={0} max={59} inputMode="numeric" aria-label={t('referee.endGame.seconds')} placeholder={t('referee.endGame.seconds')} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
            </div>
          </div>
        )}

        {anyTeamStat && (
          <table className="ref-stats">
            <thead>
              <tr>
                <th />
                {TEAM_STATS.filter(({ field }) => on(field)).map(({ field }) => (
                  <th key={field}>
                    {labels.statField(field)} {reqBadge(field)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {teams.map((teamId, row) => (
                <tr key={teamId}>
                  <th scope="row">{teamName(m, teamId)}</th>
                  {TEAM_STATS.filter(({ field }) => on(field)).map(({ field, key }, col) => (
                    <td key={field}>
                      <input
                        className="input ref-num"
                        type="number"
                        min={0}
                        inputMode="numeric"
                        aria-label={`${teamName(m, teamId)} · ${labels.statField(field)}`}
                        value={teamStats[teamId]?.[key] ?? ''}
                        onChange={(e) => setTeamStat(teamId, key, e.target.value)}
                        onPaste={(e) => pasteTeam(e, row, col)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {on('PlayerKda') && (
          <div className="field">
            <span className="field__label">
              {labels.statField('PlayerKda')} {reqBadge('PlayerKda')}
            </span>
            <div className="field__hint">{t('referee.endGame.sheet.gridHint')}</div>
            <table className="ref-stats">
              <thead>
                <tr>
                  <th>{t('referee.endGame.player')}</th>
                  <th>{t('referee.endGame.kills')}</th>
                  <th>{t('referee.endGame.deaths')}</th>
                  <th>{t('referee.endGame.assists')}</th>
                </tr>
              </thead>
              <tbody>
                {players.map((p, row) => (
                  <tr key={p.playerId}>
                    <th scope="row">
                      <span className="subtle">{teamName(m, p.teamId)} · {labels.positionShort(p.position)}</span> {p.playerName}
                    </th>
                    {KDA_KEYS.map((key, col) => (
                      <td key={key}>
                        <input
                          className="input ref-num"
                          type="number"
                          min={0}
                          inputMode="numeric"
                          aria-label={`${p.playerName} · ${t(`referee.endGame.${key}`)}`}
                          value={kda[p.playerId]?.[key] ?? ''}
                          onChange={(e) => setKdaValue(p.playerId, key, e.target.value)}
                          onPaste={(e) => pasteKda(e, row, col)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {on('Mvp') && (
          <label className="field">
            <span className="field__label">
              {labels.statField('Mvp')} {reqBadge('Mvp')}
            </span>
            <select className="select" value={mvp} onChange={(e) => setMvp(e.target.value)}>
              <option value="">{t('referee.endGame.noMvp')}</option>
              {players.map((p) => (
                <option key={p.playerId} value={p.playerId}>
                  {teamName(m, p.teamId)} · {labels.positionShort(p.position)} · {p.playerName}
                </option>
              ))}
            </select>
          </label>
        )}

        {on('ResultScreenshot') && (
          <div
            className={`field ref-shots${dragOver ? ' ref-shots--over' : ''}`}
            onDragOver={(e) => {
              if (!Array.from(e.dataTransfer.types).includes('Files')) return;
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
          >
            <span className="field__label">
              {labels.statField('ResultScreenshot')} {reqBadge('ResultScreenshot')}
            </span>
            {shots.length > 0 && (
              <div className="ref-shots__list">
                {shots.map((shot) => (
                  <ShotThumb key={shot.path} shot={shot} onRemove={() => removeShot(shot.path)} />
                ))}
              </div>
            )}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => void upload(Array.from(e.target.files ?? []))} />
              <Button
                size="sm"
                icon={shots.length > 0 ? 'plus' : 'file'}
                loading={uploading}
                disabled={shots.length >= MAX_SHOTS}
                onClick={() => fileRef.current?.click()}
              >
                {shots.length > 0 ? t('referee.endGame.addScreenshot') : t('referee.endGame.uploadScreenshot')}
              </Button>
              {shots.length > 1 && (
                <Button size="sm" variant="ghost" icon="x" onClick={() => shots.forEach((x) => removeShot(x.path))}>
                  {t('referee.endGame.clearScreenshots')}
                </Button>
              )}
            </div>
            <div className="field__hint">{t('referee.endGame.screenshotHint', { max: MAX_SHOTS })}</div>
            {shotNote ? <div className="field__error">{shotNote}</div> : null}
            {uploadError ? <div className="field__error">{errorText(uploadError)}</div> : null}
          </div>
        )}

        {on('RefereeNotes') && (
          <TextArea
            label={
              <>
                {labels.statField('RefereeNotes')} {reqBadge('RefereeNotes')}
              </>
            }
            value={notes}
            maxLength={4000}
            onChange={(e) => setNotes(e.target.value)}
          />
        )}

        {editing && (
          <TextArea
            label={t('referee.editStats.reason')}
            value={reason}
            maxLength={1000}
            required
            onChange={(e) => setReason(e.target.value)}
          />
        )}

        {touched && problems.length > 0 && (
          <Alert tone="danger">
            <ul className="ref-warnings">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Alert>
        )}
        <ErrorAlert error={error} />
      </form>
      <GameSummaryDialog
        open={summaryGames !== null}
        games={summaryGames ?? []}
        matchTeams={teams.map((teamId) => ({ teamId, name: teamName(m, teamId), side: sideOf(attempt, teamId) }))}
        lineup={players.map((p) => ({ playerId: p.playerId, playerName: p.playerName, teamId: p.teamId, label: `${labels.positionShort(p.position)} · ${p.playerName}` }))}
        onClose={() => setSummaryGames(null)}
        onApply={applySummary}
      />
    </Modal>
  );
}

/** Thumbnail of a result screenshot: the local image for a new upload, the saved file (staff only) otherwise. */
function ShotThumb({ shot, onRemove }: { shot: Shot; onRemove: () => void }) {
  const { t } = useTranslation();
  const file = useProtectedFileUrl(shot.preview ? null : EVIDENCE_PATH, { path: shot.path });
  const src = shot.preview ?? file.url;
  return (
    <figure className="ref-shot" title={shot.name}>
      {src ? (
        <a href={src} target="_blank" rel="noopener noreferrer">
          <img src={src} alt={shot.name} />
        </a>
      ) : (
        <div className="ref-shot__empty">{file.error ? '!' : '…'}</div>
      )}
      <figcaption>{shot.name}</figcaption>
      <button
        type="button"
        className="ref-shot__remove"
        aria-label={t('referee.endGame.removeScreenshot')}
        title={t('referee.endGame.removeScreenshot')}
        onClick={onRemove}
      >
        ×
      </button>
    </figure>
  );
}
