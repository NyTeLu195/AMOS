import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ConnectionIndicator } from '@/components/ui';
import {
  Countdown,
  DraftBoard,
  GameResultsTable,
  GlobalBanPickPanel,
  LineupCards,
  LiveMatchHeader,
  currentAttempt,
  currentGame,
  displayedAttempt,
  globalBanPickPlacement,
  isDraftHiddenForViewer,
  playerNames,
  previousPlayedGame,
  sideOf,
  substitutionsSincePreviousGame,
  useHeroCatalog,
  useMatchLabels,
  type Guid,
  type LiveSnapshot,
  type MatchRosterPlayer,
} from '@/features/matches';
import { MatchNotificationsPanel } from '@/features/notifications';
import { useDesktopAttention, useTeamAttention } from '../attention';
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

type PopupSource = 'confirmation' | 'override' | 'notices';

/**
 * Match Room as seen by a Team account (§45.2), in the live-screen standard (ADR-044) shared with OBS: compact header
 * with the score, lineup cards with IN / OUT chips, Global Ban/Pick placed by game, notification panel on the side.
 * Confirmation, referee override and opponent changes are popups (one at a time); the page keeps a status bar for
 * each. The referee can hide Global Ban/Pick and the games table (`snapshot.teamView`).
 */
export function TeamMatchRoom({ snapshot, teamId, receivedAt, canAct, roster, rosterNames, rosterError }: TeamMatchRoomProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const catalog = useHeroCatalog();
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const running = currentAttempt(snapshot);
  const attempt = displayedAttempt(snapshot);
  const names = useMemo(() => ({ ...rosterNames, ...playerNames(snapshot) }), [snapshot, rosterNames]);
  const hidden = isDraftHiddenForViewer(attempt);
  const sides = running ?? game;
  const view = { showGlobalBanPick: true, showGames: true, showDraft: true, ...snapshot.teamView };
  // Strategy-room app (ADR-047): full screen on top while the team must confirm / answer / acknowledge.
  useDesktopAttention(useTeamAttention(snapshot, teamId, canAct));

  // One popup at a time: each source reports whether its popup is open; the others wait.
  const [popups, setPopups] = useState<Record<PopupSource, boolean>>({ confirmation: false, override: false, notices: false });
  const report = useCallback((source: PopupSource) => (open: boolean) => setPopups((p) => (p[source] === open ? p : { ...p, [source]: open })), []);
  const onConfirmationPopup = useMemo(() => report('confirmation'), [report]);
  const onOverridePopup = useMemo(() => report('override'), [report]);
  const onNoticesPopup = useMemo(() => report('notices'), [report]);
  const busyExcept = (source: PopupSource) => (Object.keys(popups) as PopupSource[]).some((k) => k !== source && popups[k]);

  const heroByPlayer = useMemo(() => {
    if (!attempt || hidden) return undefined;
    const map: Record<Guid, ReturnType<typeof catalog.get>> = {};
    for (const s of attempt.draft) if (s.actionType === 'Pick' && s.playerId && s.heroId) map[s.playerId] = catalog.get(s.heroId);
    return map;
  }, [attempt, hidden, catalog]);

  const replacements = substitutionsSincePreviousGame(snapshot, names);
  const hasSubstitution = Object.values(replacements).some((r) => Object.keys(r).length > 0);
  const gbpPlace = globalBanPickPlacement(snapshot, hasSubstitution);
  const gbp = snapshot.globalBanPick;

  let stateAlert: { tone: 'info' | 'warning' | 'success'; text: string } | null = null;
  if (match.status === 'Preparing') stateAlert = { tone: 'info', text: t('teamWorkspace.room.prepared') };
  else if (match.status === 'WaitingForTeams') stateAlert = { tone: 'info', text: t('teamWorkspace.room.waitingStart') };
  else if (match.status === 'PendingFinalization') stateAlert = { tone: 'success', text: t('teamWorkspace.room.pendingFinalization') };
  else if (match.status === 'Completed') stateAlert = { tone: 'success', text: t('teamWorkspace.room.completed') };
  else if (game?.status === 'Ready' && !running) stateAlert = { tone: 'info', text: t('teamWorkspace.room.readyNext', { number: game.gameNumber }) };

  const globalBanPickSection = view.showGlobalBanPick ? (
    <section className="tw-panel">
      <div className="tw-panel__title">{t('matches.globalBanPick.title')}</div>
      <GlobalBanPickPanel
        globalBanPick={gbp}
        match={match}
        catalog={catalog}
        showAvailable={gbp.enabled}
        planned={snapshot.settingsSource === 'Planned'}
        settings={snapshot.settings}
        gameNumber={game?.gameNumber ?? null}
        size="lg"
        teamHeader={{ sideOf: (id) => sideOf(sides, id) }}
      />
    </section>
  ) : null;

  return (
    <div className="tw-room">
      <div className="tw-layout">
        <div className="tw-layout__main">
          <LiveMatchHeader snapshot={snapshot} ownTeamId={teamId} />
          {stateAlert && <Alert tone={stateAlert.tone}>{stateAlert.text}</Alert>}

          <OpponentChangeNotices match={match} snapshot={snapshot} teamId={teamId} suspended={busyExcept('notices')} onPopupChange={onNoticesPopup} />
          <OverridePanel
            snapshot={snapshot}
            teamId={teamId}
            receivedAt={receivedAt}
            canAct={canAct}
            playerNames={names}
            suspended={busyExcept('override')}
            onPopupChange={onOverridePopup}
          />
          <ConfirmationPanel
            snapshot={snapshot}
            teamId={teamId}
            receivedAt={receivedAt}
            canAct={canAct}
            roster={roster}
            rosterNames={rosterNames}
            rosterError={rosterError}
            suspended={busyExcept('confirmation')}
            onPopupChange={onConfirmationPopup}
          />

          {gbpPlace === 'top' && globalBanPickSection}

          <section className="tw-panel">
            <div className="tw-panel__title">{t('teamWorkspace.room.lineups')}</div>
            <LineupCards snapshot={snapshot} playerNames={names} heroByPlayer={heroByPlayer} replacements={replacements} ownTeamId={teamId} />
            <div className="subtle">
              {previousPlayedGame(snapshot) && !hasSubstitution ? t('teamWorkspace.room.noSubstitution') : t('teamWorkspace.room.substitutedHint')}
            </div>
          </section>

          {gbpPlace === 'afterLineups' && globalBanPickSection}

          {view.showDraft && (
          <section className="tw-panel">
            <div className="tw-panel__title">
              {t('teamWorkspace.room.draft')}
              {game ? ` · ${labels.gameNumber(game.gameNumber)}` : ''}
            </div>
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
            {hidden && <div className="subtle">{t('teamWorkspace.room.hiddenExplain')}</div>}
          </section>
          )}

          {view.showGames && (
            <section className="tw-panel tw-panel--flush">
              <div className="tw-panel__title">{t('matches.results.title')}</div>
              <GameResultsTable games={snapshot.games} match={match} gameStatistics={snapshot.settings?.gameStatistics} playerNames={names} />
            </section>
          )}

          {gbpPlace === 'bottom' && globalBanPickSection}
        </div>

        <aside className="tw-layout__side">
          <div className="tw-layout__status">
            <ConnectionIndicator />
          </div>
          <MatchNotificationsPanel matchId={match.id} />
        </aside>
      </div>
    </div>
  );
}
