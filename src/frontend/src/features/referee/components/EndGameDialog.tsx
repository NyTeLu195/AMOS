import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import {
  SideBadge,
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
  type TeamStatisticsInput,
  type UpdateGameStatisticsRequest,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';

type TeamStatKey = 'towersDestroyed' | 'kills' | 'gold' | 'objectives';
const TEAM_STATS: { field: StatisticField; key: TeamStatKey }[] = [
  { field: 'TowersDestroyed', key: 'towersDestroyed' },
  { field: 'Kills', key: 'kills' },
  { field: 'Gold', key: 'gold' },
  { field: 'Objectives', key: 'objectives' },
];
type Kda = { kills: string; deaths: string; assists: string };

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

  const [winner, setWinner] = useState<Guid | ''>('');
  const [minutes, setMinutes] = useState('');
  const [seconds, setSeconds] = useState('');
  const [teamStats, setTeamStats] = useState<Record<Guid, Record<TeamStatKey, string>>>({});
  const [kda, setKda] = useState<Record<Guid, Kda>>({});
  const [mvp, setMvp] = useState('');
  const [notes, setNotes] = useState('');
  const [screenshot, setScreenshot] = useState<{ path: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [reason, setReason] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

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
    setScreenshot(s?.screenshotPath ? { path: s.screenshotPath, name: t('referee.editStats.currentScreenshot') } : null);
    setUploadError(null);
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
    const row: TeamStatisticsInput = { teamId, towersDestroyed: null, kills: null, gold: null, objectives: null };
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
  const sentTeams = teamRows.filter((r) => TEAM_STATS.some(({ key }) => r[key] !== null));

  const playerRows: PlayerStatisticsInput[] = [];
  if (on('PlayerKda')) {
    for (const p of players) {
      const k = kda[p.playerId];
      const row = { playerId: p.playerId, kills: parseCount(k?.kills ?? ''), deaths: parseCount(k?.deaths ?? ''), assists: parseCount(k?.assists ?? '') };
      if (invalid(row.kills) || invalid(row.deaths) || invalid(row.assists)) anyInvalid = true;
      else if (row.kills !== null || row.deaths !== null || row.assists !== null) playerRows.push(row);
    }
    need('PlayerKda', players.every((p) => playerRows.some((r) => r.playerId === p.playerId && r.kills !== null && r.deaths !== null && r.assists !== null)));
  }
  if (on('Mvp')) need('Mvp', !!mvp);
  if (on('ResultScreenshot')) need('ResultScreenshot', !!screenshot);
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
    screenshotPath: on('ResultScreenshot') ? (screenshot?.path ?? null) : null,
    refereeNotes: on('RefereeNotes') && notes.trim() ? notes.trim() : null,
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

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const res = await matchesApi.uploadScreenshot(m.id, file);
      setScreenshot({ path: res.path, name: file.name });
    } catch (err) {
      setUploadError(err);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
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
      <form className="form ref-endgame" onSubmit={(e) => void submit(e)}>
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
        <div className="field">
          <span className="field__label">{t('referee.endGame.winner')}</span>
          <div className="ref-winner">
            {teams.map((teamId) => {
              const side = sideOf(attempt, teamId);
              return (
                <button
                  key={teamId}
                  type="button"
                  role="radio"
                  aria-checked={winner === teamId}
                  className={`ref-winner__option${winner === teamId ? ' is-active' : ''}${side ? ` ref-winner__option--${side.toLowerCase()}` : ''}`}
                  onClick={() => setWinner(teamId)}
                >
                  <TeamLogo src={teamLogo(m, teamId)} name={teamName(m, teamId)} size={32} />
                  <strong>{teamName(m, teamId)}</strong>
                  <SideBadge side={side} />
                </button>
              );
            })}
          </div>
          {touched && winnerMissing && (
            <div className="field__error" role="alert">
              {t('referee.endGame.winnerRequired')}
            </div>
          )}
        </div>
        )}

        <div className="subtle">{t('referee.endGame.emptyHint')}</div>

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
              {teams.map((teamId) => (
                <tr key={teamId}>
                  <th scope="row">{teamName(m, teamId)}</th>
                  {TEAM_STATS.filter(({ field }) => on(field)).map(({ field, key }) => (
                    <td key={field}>
                      <input
                        className="input ref-num"
                        type="number"
                        min={0}
                        inputMode="numeric"
                        aria-label={`${teamName(m, teamId)} · ${labels.statField(field)}`}
                        value={teamStats[teamId]?.[key] ?? ''}
                        onChange={(e) => setTeamStat(teamId, key, e.target.value)}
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
                {players.map((p) => (
                  <tr key={p.playerId}>
                    <th scope="row">
                      <span className="subtle">{teamName(m, p.teamId)} · {labels.positionShort(p.position)}</span> {p.playerName}
                    </th>
                    {(['kills', 'deaths', 'assists'] as const).map((key) => (
                      <td key={key}>
                        <input
                          className="input ref-num"
                          type="number"
                          min={0}
                          inputMode="numeric"
                          aria-label={`${p.playerName} · ${t(`referee.endGame.${key}`)}`}
                          value={kda[p.playerId]?.[key] ?? ''}
                          onChange={(e) => setKdaValue(p.playerId, key, e.target.value)}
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
          <div className="field">
            <span className="field__label">
              {labels.statField('ResultScreenshot')} {reqBadge('ResultScreenshot')}
            </span>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
              <Button size="sm" icon="file" loading={uploading} onClick={() => fileRef.current?.click()}>
                {screenshot ? t('referee.endGame.replaceScreenshot') : t('referee.endGame.uploadScreenshot')}
              </Button>
              {screenshot && (
                <>
                  <Badge tone="success">{screenshot.name}</Badge>
                  <Button size="sm" variant="ghost" icon="x" onClick={() => setScreenshot(null)}>
                    {t('common.clear')}
                  </Button>
                </>
              )}
            </div>
            <div className="field__hint">{t('referee.endGame.screenshotHint')}</div>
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
    </Modal>
  );
}
