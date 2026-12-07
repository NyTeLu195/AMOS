import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, DataTable, EmptyState, type Column } from '@/components/ui';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { useProtectedFileUrl } from '@/lib/api/useProtectedFile';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import { useMatchLabels } from '../labels';
import { latestAttempt, sortLineup, teamName } from '../selectors';
import { formatClock } from '../time';
import type { AttemptStatistics, GameStatisticsSettings, Guid, LiveAttempt, LiveGame, MatchSummaryDto, PlayerPosition, StatisticField } from '../types';
import { GameStatusBadge } from './Badges';
import { DraftBoard } from './DraftBoard';
import { HeroAvatar } from './HeroAvatar';
import { matchesApi } from '../api';

type TeamStatKey = 'towersDestroyed' | 'kills' | 'gold' | 'objectives';
const TEAM_STATS: { field: StatisticField; key: TeamStatKey }[] = [
  { field: 'TowersDestroyed', key: 'towersDestroyed' },
  { field: 'Kills', key: 'kills' },
  { field: 'Gold', key: 'gold' },
  { field: 'Objectives', key: 'objectives' },
];

/** Private evidence download (staff only; Referee holds Incidents.Manage). */
const EVIDENCE_PATH = '/api/discipline/evidence';

export interface GameResultsTableProps {
  games: readonly LiveGame[];
  match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'> & Partial<Pick<MatchSummaryDto, 'teamALogo' | 'teamBLogo'>>;
  /** `settings.gameStatistics` of the snapshot: statistics are shown unless the field is Disabled. */
  gameStatistics?: GameStatisticsSettings | null;
  /** player id → name (snapshot lineups, rosters) for MVP and K/D/A rows. */
  playerNames?: Record<Guid, string>;
  /**
   * Referee: supplement / correct the statistics of a played game (PUT /api/games/{id}/statistics). Offered for
   * completed games whose official attempt was played; omit to hide the action.
   */
  onEditStatistics?: (game: LiveGame, attempt: LiveAttempt) => void;
  /** Ban/Pick of every played game, to review after the game / match (default true). */
  showDrafts?: boolean;
}

/** Attempts of a game that have a Ban/Pick to show (entered heroes, hidden or forfeited slots). */
function draftAttempts(game: LiveGame): LiveAttempt[] {
  return [...game.attempts]
    .filter((a) => a.draft.some((s) => !!s.heroId || s.status === 'Hidden' || s.status === 'Forfeited'))
    .sort((a, b) => a.attemptNumber - b.attemptNumber);
}

/** The completed official attempt of a played game (statistics can be supplemented / corrected), else null. */
export function editableStatisticsAttempt(game: LiveGame): LiveAttempt | null {
  if (game.status !== 'Completed' || !game.officialAttemptId) return null;
  const attempt = game.attempts.find((a) => a.id === game.officialAttemptId);
  return attempt?.status === 'Completed' ? attempt : null;
}

/** The attempt whose result / statistics count for the game (official one, else the latest completed one). */
function resultAttempt(game: LiveGame): LiveAttempt | null {
  const attempt = latestAttempt(game);
  if (attempt?.status === 'Completed') return attempt;
  return [...game.attempts].reverse().find((a) => a.status === 'Completed') ?? null;
}

/**
 * One row per game: status, sides, official winner and source, attempts/remakes and the statistics entered at End
 * Game (duration, team statistics, MVP) per `settings.gameStatistics`; null values are shown as "Not entered",
 * never as 0. Below the table, per played game: player K/D/A and — staff only, as returned by the server — the
 * result screenshot and referee notes.
 */
export function GameResultsTable({ games, match, gameStatistics, playerNames, onEditStatistics, showDrafts = true }: GameResultsTableProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const enabled = (field: StatisticField) => !!gameStatistics && (gameStatistics[field] ?? 'Optional') !== 'Disabled';
  const notEntered = <span className="subtle">{t('matches.results.noStats')}</span>;
  const noGame = <span className="subtle">—</span>;
  const sorted = [...games].sort((a, b) => a.gameNumber - b.gameNumber);
  const statsOf = (g: LiveGame): AttemptStatistics | null => resultAttempt(g)?.statistics ?? null;
  const name = (id: Guid) => playerNames?.[id] ?? '?';

  const teamValue = (s: AttemptStatistics, teamId: Guid, key: TeamStatKey): ReactNode => {
    const v = s.teams.find((x) => x.teamId === teamId)?.[key];
    if (v == null) return <span className="subtle" title={t('matches.results.noStats')}>–</span>;
    return key === 'gold' ? fmt.number(v) : v;
  };
  const pair = (g: LiveGame, key: TeamStatKey): ReactNode => {
    const s = statsOf(g);
    if (!s) return noGame;
    const a = s.teams.find((x) => x.teamId === match.teamAId)?.[key];
    const b = s.teams.find((x) => x.teamId === match.teamBId)?.[key];
    if (a == null && b == null) return notEntered;
    return (
      <span>
        {teamValue(s, match.teamAId, key)} : {teamValue(s, match.teamBId, key)}
      </span>
    );
  };

  const columns: Column<LiveGame>[] = [
    {
      key: 'game',
      header: t('matches.results.game'),
      className: 'nowrap',
      render: (g) => (
        <span className="row" style={{ gap: 6 }}>
          <strong>{labels.gameNumber(g.gameNumber)}</strong>
          {g.isDecidingGame && <Badge tone="warning">{t('matches.deciding')}</Badge>}
        </span>
      ),
    },
    { key: 'status', header: t('matches.results.status'), render: (g) => <GameStatusBadge status={g.status} /> },
    {
      key: 'sides',
      header: t('matches.results.sides'),
      render: (g) => (
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="side-badge side-badge--blue">{teamName(match, g.blueTeamId)}</span>
          <span className="side-badge side-badge--red">{teamName(match, g.redTeamId)}</span>
        </span>
      ),
    },
    {
      key: 'winner',
      header: t('matches.results.winner'),
      className: 'game-results__winner',
      render: (g) =>
        g.officialWinnerTeamId ? (
          <span>
            {teamName(match, g.officialWinnerTeamId)}
            {g.officialResultSource && g.officialResultSource !== 'Played' && (
              <span className="table__cell-sub">{labels.gameResultSource(g.officialResultSource)}</span>
            )}
          </span>
        ) : (
          noGame
        ),
    },
    {
      key: 'attempts',
      header: t('matches.results.attempts'),
      render: (g) => {
        const remakes = g.attempts.filter((a) => a.remake).length;
        return (
          <span>
            {g.attempts.length}
            {remakes > 0 && <span className="table__cell-sub">{t('matches.results.remakes', { count: remakes })}</span>}
            {!g.countsForGlobalBanPick && <span className="table__cell-sub">{t('matches.results.notCountedGbp')}</span>}
            {!g.countsForStatistics && <span className="table__cell-sub">{t('matches.results.notCountedStats')}</span>}
          </span>
        );
      },
    },
  ];

  if (enabled('Duration'))
    columns.push({
      key: 'duration',
      header: t('matches.results.duration'),
      className: 'nowrap',
      render: (g) => {
        const s = statsOf(g);
        if (!s) return noGame;
        return s.durationSeconds == null ? notEntered : formatClock(s.durationSeconds);
      },
    });
  for (const stat of TEAM_STATS)
    if (enabled(stat.field))
      columns.push({ key: stat.key, header: labels.statField(stat.field), className: 'nowrap', render: (g) => pair(g, stat.key) });
  if (enabled('Mvp'))
    columns.push({
      key: 'mvp',
      header: t('matches.results.mvp'),
      render: (g) => {
        const s = statsOf(g);
        if (!s) return noGame;
        return s.mvpPlayerId ? name(s.mvpPlayerId) : notEntered;
      },
    });

  if (onEditStatistics)
    columns.push({
      key: 'editStats',
      header: '',
      className: 'nowrap',
      render: (g) => {
        const attempt = editableStatisticsAttempt(g);
        if (!attempt) return null;
        return (
          <Button size="sm" variant="ghost" icon="edit" onClick={() => onEditStatistics(g, attempt)}>
            {t('matches.results.editStatistics')}
          </Button>
        );
      },
    });

  const catalog = useHeroCatalog({ enabled: showDrafts });
  const drafts = showDrafts ? sorted.filter((g) => draftAttempts(g).length > 0) : [];
  const showKda = enabled('PlayerKda');
  const showShot = enabled('ResultScreenshot');
  const showNotes = enabled('RefereeNotes');
  const details = sorted
    .map((g) => ({ g, attempt: resultAttempt(g) }))
    .filter(({ attempt }) => {
      const s = attempt?.statistics;
      return !!s && (showKda || (showShot && (s.screenshotPaths?.length ?? 0) > 0) || (showNotes && !!s.refereeNotes) || hasImportDetail(s));
    });

  return (
    <div className="game-results">
      <DataTable
        columns={columns}
        rows={sorted}
        rowKey={(g) => g.id}
        sortable={false}
        empty={<EmptyState icon="flag" title={t('matches.results.empty')} />}
      />
      {details.length > 0 && (
        <div className="game-stats">
          {details.map(({ g, attempt }) => (
            <GameStatisticsDetails
              key={g.id}
              game={g}
              attempt={attempt!}
              match={match}
              name={name}
              showKda={showKda}
              showShot={showShot}
              showNotes={showNotes}
            />
          ))}
        </div>
      )}
      {drafts.length > 0 && (
        <div className="game-stats game-drafts">
          {drafts.map((g) => (
            <GameDraftDetails key={g.id} game={g} match={match} catalog={catalog} playerNames={playerNames} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Ban/Pick review of one game; a remade game lets you switch between its attempts (official one first shown). */
function GameDraftDetails({
  game,
  match,
  catalog,
  playerNames,
}: {
  game: LiveGame;
  match: GameResultsTableProps['match'];
  catalog: HeroCatalog;
  playerNames?: Record<Guid, string>;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const attempts = draftAttempts(game);
  const initial = attempts.find((a) => a.id === game.officialAttemptId) ?? attempts[attempts.length - 1];
  const [selectedId, setSelectedId] = useState(initial?.id ?? null);
  const attempt = attempts.find((a) => a.id === selectedId) ?? initial;
  if (!attempt) return null;
  const teams = { ...match, teamALogo: match.teamALogo ?? null, teamBLogo: match.teamBLogo ?? null };
  return (
    <details className="game-stats__game">
      <summary>
        {t('matches.results.draftOf', { number: game.gameNumber })}
        {game.officialWinnerTeamId && <span className="subtle"> · {t('matches.results.winnerOf', { team: teamName(match, game.officialWinnerTeamId) })}</span>}
      </summary>
      <div className="stack-sm game-stats__body">
        {attempts.length > 1 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }} role="group" aria-label={t('matches.results.attempts')}>
            {attempts.map((a) => (
              <Button key={a.id} size="sm" variant={a.id === attempt.id ? 'primary' : 'ghost'} aria-pressed={a.id === attempt.id} onClick={() => setSelectedId(a.id)}>
                {labels.attemptNumber(a.attemptNumber)}
                {a.id === game.officialAttemptId ? ` · ${t('matches.results.official')}` : a.remake ? ` · ${t('matches.results.remade')}` : ''}
              </Button>
            ))}
          </div>
        )}
        <DraftBoard attempt={attempt} match={teams} playerNames={playerNames} catalog={catalog} currentTurn={null} showSequence={false} />
      </div>
    </details>
  );
}

function GameStatisticsDetails({
  game,
  attempt,
  match,
  name,
  showKda,
  showShot,
  showNotes,
}: {
  game: LiveGame;
  attempt: LiveAttempt;
  match: GameResultsTableProps['match'];
  name: (id: Guid) => string;
  showKda: boolean;
  showShot: boolean;
  showNotes: boolean;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const s = attempt.statistics!;
  const cell = (v: number | null | undefined) => (v == null ? <span className="subtle" title={t('matches.results.noStats')}>–</span> : v);

  return (
    <details className="game-stats__game">
      <summary>
        {t('matches.results.statistics', { number: game.gameNumber })}
        {s.mvpPlayerId && <span className="subtle"> · {t('matches.results.mvpOf', { name: name(s.mvpPlayerId) })}</span>}
      </summary>
      <div className="stack-sm game-stats__body">
        {showKda && (
          <div className="game-stats__teams">
            {[match.teamAId, match.teamBId].map((teamId) => {
              // Lineup of the attempt (every player who played), with the entered K/D/A when present.
              const lineup = sortLineup(attempt.lineups[teamId] ?? []);
              const extra = s.players.filter((p) => p.teamId === teamId && !lineup.some((l) => l.playerId === p.playerId));
              const rows = [
                ...lineup.map((l) => ({ playerId: l.playerId, position: l.position as PlayerPosition | null, playerName: l.playerName })),
                ...extra.map((p) => ({ playerId: p.playerId, position: null, playerName: name(p.playerId) })),
              ];
              return (
                <table key={teamId} className="game-stats__kda">
                  <thead>
                    <tr>
                      <th>{teamName(match, teamId)}</th>
                      <th title={t('matches.results.kills')}>{t('matches.results.killsShort')}</th>
                      <th title={t('matches.results.deaths')}>{t('matches.results.deathsShort')}</th>
                      <th title={t('matches.results.assists')}>{t('matches.results.assistsShort')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const p = s.players.find((x) => x.playerId === r.playerId);
                      return (
                        <tr key={r.playerId}>
                          <th scope="row">
                            {r.position && <span className="subtle">{labels.positionShort(r.position)} </span>}
                            {r.playerName}
                            {s.mvpPlayerId === r.playerId && (
                              <>
                                {' '}
                                <Badge tone="success">{t('matches.results.mvp')}</Badge>
                              </>
                            )}
                          </th>
                          <td>{cell(p?.kills)}</td>
                          <td>{cell(p?.deaths)}</td>
                          <td>{cell(p?.assists)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              );
            })}
          </div>
        )}
        {showKda && s.players.length === 0 && <div className="subtle">{t('matches.results.noKda')}</div>}
        {hasImportDetail(s) && <ImportedDetail game={game} attempt={attempt} match={match} name={name} />}
        {showShot && (s.screenshotPaths?.length ?? 0) > 0 && <ResultScreenshots paths={s.screenshotPaths} />}
        {showNotes && s.refereeNotes && (
          <div>
            <div className="game-stats__label">{labels.statField('RefereeNotes')}</div>
            <div className="game-stats__notes">{s.refereeNotes}</div>
          </div>
        )}
      </div>
    </details>
  );
}

const PLAYER_DETAIL = ['gold', 'damageDealt', 'damageTaken', 'healing', 'lastHits', 'jungleKills', 'level', 'killParticipation', 'kdaScore'] as const;
const TEAM_DETAIL = ['deaths', 'assists', 'damageDealt', 'damageTaken', 'dragons', 'darkSlayers', 'ancientDragons'] as const;

/** Statistics imported from the game summary export (damage, gold, healing, ...) are present. */
function hasImportDetail(s: AttemptStatistics): boolean {
  return (
    !!s.hasImportedSummary ||
    s.players.some((p) => PLAYER_DETAIL.some((k) => p[k] != null)) ||
    s.teams.some((x) => TEAM_DETAIL.some((k) => x[k] != null) || x.firstTower != null)
  );
}

/** Detail imported from the game's result file: per team and per player; staff can download the file row. */
function ImportedDetail({
  game,
  attempt,
  match,
  name,
}: {
  game: LiveGame;
  attempt: LiveAttempt;
  match: GameResultsTableProps['match'];
  name: (id: Guid) => string;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const errorText = useErrorText();
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const s = attempt.statistics!;
  const catalog = useHeroCatalog({ enabled: s.players.some((p) => p.gameHeroId != null) });
  const num = (v: number | null | undefined) => (v == null ? <span className="subtle">–</span> : fmt.number(v));
  const teams = [match.teamAId, match.teamBId];
  const order = (teamId: Guid) => sortLineup(attempt.lineups[teamId] ?? []).map((l) => l.playerId);
  const players = teams.flatMap((teamId) => {
    const ids = order(teamId);
    return s.players
      .filter((p) => p.teamId === teamId && PLAYER_DETAIL.some((k) => p[k] != null))
      .sort((a, b) => ids.indexOf(a.playerId) - ids.indexOf(b.playerId));
  });
  const teamRows = s.teams.filter((x) => TEAM_DETAIL.some((k) => x[k] != null) || x.firstTower != null);

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const data = await matchesApi.importedSummary(game.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `game-${game.gameNumber}-${s.importedBattleId ?? 'summary'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="stack-sm">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="game-stats__label">{t('matches.results.detail.title')}</span>
        {s.importedBattleId && <span className="subtle">{t('matches.results.detail.battle', { battle: s.importedBattleId })}</span>}
        {s.hasImportedSummary && (
          <Button size="sm" variant="ghost" icon="download" loading={downloading} onClick={() => void download()}>
            {t('matches.results.detail.download')}
          </Button>
        )}
      </div>
      {error ? <div className="field__error">{errorText(error)}</div> : null}
      {teamRows.length > 0 && (
        <div className="game-stats__wide">
          <table className="game-stats__kda game-stats__detail">
            <thead>
              <tr>
                <th />
                <th>{t('matches.results.deathsShort')}</th>
                <th>{t('matches.results.assistsShort')}</th>
                <th>{t('matches.results.detail.damageDealt')}</th>
                <th>{t('matches.results.detail.damageTaken')}</th>
                <th>{t('matches.results.detail.dragons')}</th>
                <th>{t('matches.results.detail.darkSlayers')}</th>
                <th>{t('matches.results.detail.ancientDragons')}</th>
                <th>{t('matches.results.detail.firstTower')}</th>
              </tr>
            </thead>
            <tbody>
              {teamRows.map((x) => (
                <tr key={x.teamId}>
                  <th scope="row">{teamName(match, x.teamId)}</th>
                  <td>{num(x.deaths)}</td>
                  <td>{num(x.assists)}</td>
                  <td>{num(x.damageDealt)}</td>
                  <td>{num(x.damageTaken)}</td>
                  <td>{num(x.dragons)}</td>
                  <td>{num(x.darkSlayers)}</td>
                  <td>{num(x.ancientDragons)}</td>
                  <td>{x.firstTower ? (x.firstTowerSeconds != null ? formatClock(x.firstTowerSeconds) : '✓') : x.firstTower === false ? '–' : <span className="subtle">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {players.length > 0 && (
        <div className="game-stats__wide">
          <table className="game-stats__kda game-stats__detail">
            <thead>
              <tr>
                <th />
                <th>{t('matches.results.detail.hero')}</th>
                <th>{t('matches.results.detail.gold')}</th>
                <th>{t('matches.results.detail.damageDealt')}</th>
                <th>{t('matches.results.detail.damageTaken')}</th>
                <th>{t('matches.results.detail.healing')}</th>
                <th>{t('matches.results.detail.lastHits')}</th>
                <th>{t('matches.results.detail.jungleKills')}</th>
                <th>{t('matches.results.detail.level')}</th>
                <th>{t('matches.results.detail.killParticipation')}</th>
                <th>{t('matches.results.detail.score')}</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const position = attempt.lineups[p.teamId]?.find((l) => l.playerId === p.playerId)?.position;
                return (
                  <tr key={p.playerId}>
                    <th scope="row">
                      <span className="subtle">
                        {teamName(match, p.teamId)}
                        {position ? ` · ${labels.positionShort(position)}` : ''}{' '}
                      </span>
                      {name(p.playerId)}
                    </th>
                    <td>
                      {(() => {
                        const hero = catalog.byGameId(p.gameHeroId);
                        if (hero)
                          return (
                            <span className="row" style={{ gap: 4 }}>
                              <HeroAvatar hero={hero} size={20} />
                              {hero.name}
                            </span>
                          );
                        return p.gameHeroId != null ? <span className="subtle">#{p.gameHeroId}</span> : <span className="subtle">–</span>;
                      })()}
                    </td>
                    <td>{num(p.gold)}</td>
                    <td>{num(p.damageDealt)}</td>
                    <td>{num(p.damageTaken)}</td>
                    <td>{num(p.healing)}</td>
                    <td>{num(p.lastHits)}</td>
                    <td>{num(p.jungleKills)}</td>
                    <td>{num(p.level)}</td>
                    <td>{p.killParticipation == null ? <span className="subtle">–</span> : `${p.killParticipation}%`}</td>
                    <td>{p.kdaScore == null ? <span className="subtle">–</span> : (p.kdaScore / 100).toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Staff-only result screenshots: loaded with the bearer token on demand, each opened full size in a new tab. */
function ResultScreenshots({ paths }: { paths: string[] }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const [shown, setShown] = useState(false);
  return (
    <div className="stack-sm">
      <div className="row" style={{ gap: 8 }}>
        <span className="game-stats__label">
          {labels.statField('ResultScreenshot')}
          {paths.length > 1 ? ` (${paths.length})` : ''}
        </span>
        <Button size="sm" variant="ghost" icon={shown ? 'eyeOff' : 'eye'} onClick={() => setShown((v) => !v)}>
          {shown ? t('matches.results.hideScreenshot') : t('matches.results.showScreenshot')}
        </Button>
      </div>
      {shown && (
        <div className="game-stats__shots">
          {paths.map((path, i) => (
            <ResultScreenshot key={path} path={path} index={i + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function ResultScreenshot({ path, index }: { path: string; index: number }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const errorText = useErrorText();
  const file = useProtectedFileUrl(EVIDENCE_PATH, { path });
  if (file.error) return <div className="field__error">{errorText(file.error)}</div>;
  if (!file.url) return <div className="subtle">{t('common.loading')}</div>;
  return (
    <a href={file.url} target="_blank" rel="noopener noreferrer" title={t('matches.results.openScreenshot')}>
      <img className="game-stats__shot" src={file.url} alt={`${labels.statField('ResultScreenshot')} ${index}`} />
    </a>
  );
}
