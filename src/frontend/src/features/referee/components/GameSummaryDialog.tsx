import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, Modal } from '@/components/ui';
import { HeroAvatar, useHeroCatalog, type Guid } from '@/features/matches';
import { lineupFit, rememberTeams, rememberedTeams, suggestPlayers, suggestTeams, type MappingLineupPlayer, type SummaryGame } from './gameSummary';

export interface SummaryMatchTeam {
  teamId: Guid;
  name: string;
  side: 'Blue' | 'Red' | null;
}

/** What the referee confirmed: the game of the file, the match team of each file team, the lineup player of each file player. */
export interface SummaryMapping {
  game: SummaryGame;
  /** Per file team (same order as game.teams): match team id, '' = skipped. */
  teams: (Guid | '')[];
  /** Per file team, per file player: lineup player id, '' = skipped. */
  players: (Guid | '')[][];
}

export interface GameSummaryDialogProps {
  open: boolean;
  games: SummaryGame[];
  matchTeams: SummaryMatchTeam[];
  lineup: (MappingLineupPlayer & { label: string })[];
  onClose: () => void;
  onApply: (mapping: SummaryMapping) => void;
}

const fmt = (n: number | null) => (n === null ? '–' : n.toLocaleString());

/** Maps the teams (and players) of a game summary export to the match before the End Game form is filled. */
export function GameSummaryDialog({ open, games, matchTeams, lineup, onClose, onApply }: GameSummaryDialogProps) {
  const { t, i18n } = useTranslation();
  const catalog = useHeroCatalog({ enabled: open });
  const [gameIndex, setGameIndex] = useState(0);
  const [teams, setTeams] = useState<(Guid | '')[]>([]);
  const [players, setPlayers] = useState<(Guid | '')[][]>([]);
  const [remember, setRemember] = useState(true);
  const game = games[gameIndex];

  const suggestFor = (g: SummaryGame) => {
    const mapped = suggestTeams(g, matchTeams, lineup, rememberedTeams());
    setTeams(mapped);
    setPlayers(g.teams.map((ft, i) => (mapped[i] ? suggestPlayers(ft.players, lineup.filter((l) => l.teamId === mapped[i])) : ft.players.map(() => ''))));
  };

  useEffect(() => {
    if (!open || games.length === 0) return;
    // Preselect the game whose players best fit the lineup (newest first on a tie).
    let best = 0;
    games.forEach((g, i) => {
      if (lineupFit(g, lineup) > lineupFit(games[best], lineup)) best = i;
    });
    setGameIndex(best);
    suggestFor(games[best]);
    // Only when the dialog opens with a new file.
  }, [open, games]);

  if (!game) return null;

  const setTeam = (i: number, teamId: Guid | '') => {
    setTeams((list) => list.map((x, j) => (j === i ? teamId : x)));
    const ft = game.teams[i];
    setPlayers((list) => list.map((x, j) => (j === i ? (teamId ? suggestPlayers(ft.players, lineup.filter((l) => l.teamId === teamId)) : ft.players.map(() => '')) : x)));
  };
  const setPlayer = (i: number, p: number, playerId: Guid | '') =>
    setPlayers((list) => list.map((x, j) => (j === i ? x.map((y, q) => (q === p ? playerId : y)) : x)));

  const problems: string[] = [];
  const chosenTeams = teams.filter(Boolean);
  if (chosenTeams.length === 0) problems.push(t('referee.endGame.summary.noTeam'));
  if (new Set(chosenTeams).size < chosenTeams.length) problems.push(t('referee.endGame.summary.sameTeam'));
  const chosenPlayers = players.flatMap((list, i) => (teams[i] ? list.filter(Boolean) : []));
  const twice = chosenPlayers.filter((id, i) => chosenPlayers.indexOf(id) !== i);
  if (twice.length > 0)
    problems.push(t('referee.endGame.summary.samePlayer', { name: [...new Set(twice)].map((id) => lineup.find((l) => l.playerId === id)?.playerName ?? id).join(', ') }));

  const apply = () => {
    if (problems.length > 0) return;
    if (remember) rememberTeams(Object.fromEntries(game.teams.flatMap((ft, i) => (teams[i] ? [[ft.fileTeamId, teams[i]]] : []))));
    onApply({ game, teams, players: players.map((list, i) => (teams[i] ? list : list.map(() => ''))) });
  };

  const gameLabel = (g: SummaryGame) =>
    [
      g.startedAt ? g.startedAt.toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' }) : null,
      g.teams.map((x) => x.fileTeamId).join(' vs '),
      g.battleId ?? g.id,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <Modal
      open={open}
      size="lg"
      title={t('referee.endGame.summary.title')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" icon="check" disabled={problems.length > 0} onClick={apply}>
            {t('referee.endGame.summary.apply')}
          </Button>
        </>
      }
    >
      <div className="form">
        {games.length > 1 && (
          <label className="field">
            <span className="field__label">{t('referee.endGame.summary.game', { count: games.length })}</span>
            <select
              className="select"
              value={gameIndex}
              onChange={(e) => {
                const i = Number(e.target.value);
                setGameIndex(i);
                suggestFor(games[i]);
              }}
            >
              {games.map((g, i) => (
                <option key={`${g.id}-${i}`} value={i}>
                  {gameLabel(g)}
                </option>
              ))}
            </select>
          </label>
        )}
        {games.length === 1 && <div className="subtle">{gameLabel(game)}</div>}

        <div className="field">
          <span className="field__label">{t('referee.endGame.summary.teamsTitle')}</span>
          <div className="field__hint">{t('referee.endGame.summary.teamsHint')}</div>
          <table className="ref-stats ref-summary">
            <thead>
              <tr>
                <th>{t('referee.endGame.summary.fileTeam')}</th>
                <th>{t('referee.endGame.summary.fileStats')}</th>
                <th>{t('referee.endGame.summary.matchTeam')}</th>
              </tr>
            </thead>
            <tbody>
              {game.teams.map((ft, i) => (
                <tr key={ft.fileTeamId}>
                  <th scope="row">
                    <strong>{ft.fileTeamId}</strong>
                    <div className="subtle">
                      {ft.camp !== null ? t('referee.endGame.summary.camp', { camp: ft.camp }) : null}
                      {ft.win ? ` · ${t('referee.endGame.summary.won')}` : ''}
                    </div>
                  </th>
                  <td className="subtle">
                    {t('referee.endGame.summary.teamLine', {
                      kda: `${fmt(ft.k)}/${fmt(ft.d)}/${fmt(ft.a)}`,
                      gold: fmt(ft.gold),
                      towers: fmt(ft.towers),
                    })}
                  </td>
                  <td>
                    <select
                      className="select"
                      aria-label={`${ft.fileTeamId} → ${t('referee.endGame.summary.matchTeam')}`}
                      value={teams[i] ?? ''}
                      onChange={(e) => setTeam(i, e.target.value)}
                    >
                      <option value="">{t('referee.endGame.summary.skip')}</option>
                      {matchTeams.map((mt) => (
                        <option key={mt.teamId} value={mt.teamId}>
                          {mt.name}
                          {mt.side ? ` (${t(`matches.sideShort.${mt.side}`)})` : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="field">
          <span className="field__label">{t('referee.endGame.summary.playersTitle')}</span>
          <div className="field__hint">{t('referee.endGame.summary.playersHint')}</div>
          <div className="ref-summary__teams">
            {game.teams.map((ft, i) => (
              <table key={ft.fileTeamId} className="ref-stats ref-summary">
                <thead>
                  <tr>
                    <th>{ft.fileTeamId}</th>
                    <th>{t('referee.endGame.summary.hero')}</th>
                    <th>K/D/A</th>
                    <th>{teams[i] ? matchTeams.find((x) => x.teamId === teams[i])?.name : t('referee.endGame.summary.skip')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ft.players.map((p, q) => (
                    <tr key={`${p.name}-${q}`}>
                      <th scope="row">
                        {p.name || '?'}
                        {p.mvp ? <span className="subtle"> · MVP</span> : null}
                      </th>
                      <td>
                        {(() => {
                          const hero = catalog.byGameId(p.heroId);
                          if (hero)
                            return (
                              <span className="row" style={{ gap: 4 }} title={hero.name}>
                                <HeroAvatar hero={hero} size={22} />
                                <span className="ref-summary__hero">{hero.name}</span>
                              </span>
                            );
                          return p.heroId != null ? <span className="subtle">#{p.heroId}</span> : null;
                        })()}
                      </td>
                      <td className="subtle">
                        {fmt(p.k)}/{fmt(p.d)}/{fmt(p.a)}
                      </td>
                      <td>
                        <select
                          className="select"
                          aria-label={`${p.name} → ${t('referee.endGame.player')}`}
                          disabled={!teams[i]}
                          value={players[i]?.[q] ?? ''}
                          onChange={(e) => setPlayer(i, q, e.target.value)}
                        >
                          <option value="">{t('referee.endGame.summary.skip')}</option>
                          {lineup
                            .filter((l) => l.teamId === teams[i])
                            .map((l) => (
                              <option key={l.playerId} value={l.playerId}>
                                {l.label}
                              </option>
                            ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>

        <Checkbox label={t('referee.endGame.summary.remember')} checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {problems.length > 0 && (
          <Alert tone="warning">
            <ul className="ref-warnings">
              {problems.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Alert>
        )}
      </div>
    </Modal>
  );
}
