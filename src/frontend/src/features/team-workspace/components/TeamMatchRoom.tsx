import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Card, ConnectionIndicator } from '@/components/ui';
import {
  Countdown,
  DraftBoard,
  GameResultsTable,
  GameStatusBadge,
  GlobalBanPickPanel,
  LineupView,
  Scoreboard,
  currentAttempt,
  currentGame,
  displayedAttempt,
  isDraftHiddenForViewer,
  opponentOf,
  playerNames,
  sideOf,
  teamName,
  useHeroCatalog,
  type Guid,
  type LiveSnapshot,
  type MatchRosterPlayer,
} from '@/features/matches';
import { ConfirmationPanel } from './ConfirmationPanel';
import { OpponentChangeNotices } from './OpponentChangeNotices';
import { OverridePanel } from './OverridePanel';

export interface TeamMatchRoomProps {
  snapshot: LiveSnapshot;
  teamId: Guid;
  receivedAt: number;
  canAct: boolean;
  /** Own team's active roster (GET /api/matches/{id}/rosters). */
  roster?: readonly MatchRosterPlayer[] | null;
  /** player id → in-game name from the rosters. */
  rosterNames?: Record<Guid, string>;
  rosterError?: unknown;
}

/** Match Room as seen by a Team account (§45.2): role-filtered snapshot, never other matches. */
export function TeamMatchRoom({ snapshot, teamId, receivedAt, canAct, roster, rosterNames, rosterError }: TeamMatchRoomProps) {
  const { t } = useTranslation();
  const catalog = useHeroCatalog();
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const running = currentAttempt(snapshot);
  const attempt = displayedAttempt(snapshot);
  const names = useMemo(() => ({ ...rosterNames, ...playerNames(snapshot) }), [snapshot, rosterNames]);
  const opponentId = opponentOf(match, teamId);
  const hidden = isDraftHiddenForViewer(attempt);

  // Lineups: the running attempt's lineups while a game is played, else the planned lineups for the next attempt.
  const lineupOf = (id: Guid) => (running ? running.lineups[id] : undefined) ?? game?.plannedLineups[id] ?? null;
  const sides = running ?? game;
  const ownSide = sideOf(sides, teamId);
  const oppSide = sideOf(sides, opponentId);

  const heroByPlayer = useMemo(() => {
    if (!attempt) return undefined;
    const map: Record<Guid, ReturnType<typeof catalog.get>> = {};
    for (const s of attempt.draft) if (s.actionType === 'Pick' && s.playerId && s.heroId) map[s.playerId] = catalog.get(s.heroId);
    return map;
  }, [attempt, catalog]);

  let stateAlert: { tone: 'info' | 'warning' | 'success'; text: string } | null = null;
  if (match.status === 'WaitingForTeams') stateAlert = { tone: 'info', text: t('teamWorkspace.room.waitingStart') };
  else if (match.status === 'PendingFinalization') stateAlert = { tone: 'success', text: t('teamWorkspace.room.pendingFinalization') };
  else if (match.status === 'Completed') stateAlert = { tone: 'success', text: t('teamWorkspace.room.completed') };
  else if (game?.status === 'Ready' && !running) stateAlert = { tone: 'info', text: t('teamWorkspace.room.readyNext', { number: game.gameNumber }) };

  return (
    <div className="stack tw-room">
      <div className="tw-room__bar">
        <div className="row">
          <Badge tone="info">{t('teamWorkspace.room.youAre', { team: teamName(match, teamId) })}</Badge>
          {ownSide && <Badge tone={ownSide === 'Blue' ? 'info' : 'danger'}>{t(`matches.side.${ownSide}`)}</Badge>}
          {game && <GameStatusBadge status={game.status} />}
          {game?.isDecidingGame && <Badge tone="warning">{t('matches.deciding')}</Badge>}
        </div>
        <ConnectionIndicator />
      </div>

      <Scoreboard match={match} sides={sides} gameNumber={game?.gameNumber} forceStarted={snapshot.forceStarted} />

      {stateAlert && <Alert tone={stateAlert.tone}>{stateAlert.text}</Alert>}

      <OpponentChangeNotices match={match} />

      <OverridePanel snapshot={snapshot} teamId={teamId} receivedAt={receivedAt} canAct={canAct} playerNames={names} />
      <ConfirmationPanel
        snapshot={snapshot}
        teamId={teamId}
        receivedAt={receivedAt}
        canAct={canAct}
        roster={roster}
        rosterNames={rosterNames}
        rosterError={rosterError}
      />

      <div className="tw-grid">
        <Card
          title={t('teamWorkspace.room.draft')}
          subtitle={game ? t('matches.gameNumber', { number: game.gameNumber }) : undefined}
        >
          {attempt ? (
            <DraftBoard
              attempt={attempt}
              match={match}
              playerNames={names}
              catalog={catalog}
              headerExtra={
                attempt.isHiddenDraft && !attempt.hiddenDraftRevealed && attempt.hiddenDraftTimer ? (
                  <Countdown timer={attempt.hiddenDraftTimer} receivedAt={receivedAt} size="sm" label={t('teamWorkspace.room.revealIn')} />
                ) : undefined
              }
            />
          ) : (
            <div className="subtle">{t('matches.draft.noDraft')}</div>
          )}
          {hidden && <div className="subtle" style={{ marginTop: 8 }}>{t('teamWorkspace.room.hiddenExplain')}</div>}
        </Card>

        <div className="stack">
          <Card title={t('teamWorkspace.room.ownLineup')}>
            <LineupView lineup={lineupOf(teamId)} playerNames={names} side={ownSide} heroByPlayer={hidden ? undefined : heroByPlayer} longPositions />
          </Card>
          <Card title={t('teamWorkspace.room.opponentLineup', { team: teamName(match, opponentId) })}>
            <LineupView lineup={lineupOf(opponentId)} playerNames={names} side={oppSide} heroByPlayer={hidden ? undefined : heroByPlayer} longPositions />
          </Card>
        </div>
      </div>

      <Card title={t('matches.globalBanPick.title')}>
        <GlobalBanPickPanel globalBanPick={snapshot.globalBanPick} match={match} catalog={catalog} showAvailable={snapshot.globalBanPick.enabled} planned={snapshot.settingsSource === 'Planned'} settings={snapshot.settings} gameNumber={snapshot.games.find((x) => x.id === snapshot.currentGameId)?.gameNumber ?? null} />
      </Card>

      <Card title={t('matches.results.title')} flush>
        <GameResultsTable games={snapshot.games} match={match} gameStatistics={snapshot.settings?.gameStatistics} playerNames={names} />
      </Card>
    </div>
  );
}
