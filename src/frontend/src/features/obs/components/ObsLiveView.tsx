import type { TFunction } from 'i18next';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import {
  Countdown,
  DataFreshnessBanner,
  DraftBoard,
  GameResultsTable,
  GameStatusBadge,
  GlobalBanPickPanel,
  LineupView,
  MatchEvents,
  MatchStatusBadge,
  ResultTypeBadge,
  SideBadge,
  TEAM_CONFIRMATION_TONE,
  TeamLogo,
  currentAttempt,
  currentGame,
  displayedAttempt,
  isDraftHiddenForViewer,
  playerNames,
  sideOf,
  teamName,
  toUtcMs,
  useHeroCatalog,
  useLiveMatch,
  useMatchLabels,
  type Guid,
  type LiveSnapshot,
  type MatchEventName,
  type MatchEventPayloads,
} from '@/features/matches';
import { useFormat } from '@/i18n/helpers';

export interface ObsChange {
  id: string;
  at: string;
  text: string;
  tone: 'info' | 'warning' | 'success' | 'danger';
}

/** Read-only live view for production monitors (§36, §45.3). */
export function ObsLiveView({ matchId }: { matchId: Guid }) {
  const { t } = useTranslation();
  const [changes, setChanges] = useState<ObsChange[]>([]);
  const snapshotRef = useRef<LiveSnapshot | null>(null);

  const live = useLiveMatch(matchId, {
    onEvent: (event, data, envelope) => {
      const change = describeChange(t, snapshotRef.current, event, data);
      if (!change) return;
      setChanges((list) => [{ id: `${envelope.sequence}-${event}`, at: envelope.occurredAt, ...change }, ...list].slice(0, 40));
    },
  });
  snapshotRef.current = live.snapshot ?? null;

  if (live.isLoading) return <LoadingState />;
  if (!live.snapshot) {
    return live.error ? <ErrorState error={live.error} onRetry={() => void live.refetch()} /> : <EmptyState icon="broadcast" title={t('obs.noMatch.title')} />;
  }
  return <ObsBoard snapshot={live.snapshot} receivedAt={live.receivedAt} changes={changes} />;
}


/** Human-readable change line from a match event (lineup / side changes, results, overrides). */
function describeChange(t: TFunction, snapshot: LiveSnapshot | null, event: MatchEventName, data: unknown): Omit<ObsChange, 'id' | 'at'> | null {
  const name = (id: Guid | null | undefined) => (snapshot ? teamName(snapshot.match, id) : '?');
  switch (event) {
    case MatchEvents.ConfirmationTeamConfirmed: {
      const d = data as MatchEventPayloads['confirmation.teamConfirmed'];
      const side = d.blueTeamId === d.teamId ? 'Blue' : 'Red';
      return {
        tone: 'success',
        text: t(d.assisted ? 'obs.changes.confirmedAssisted' : 'obs.changes.confirmed', { team: name(d.teamId), side: t(`matches.side.${side}`) }),
      };
    }
    case MatchEvents.ConfirmationOpened: {
      const d = data as MatchEventPayloads['confirmation.opened'];
      return { tone: 'info', text: t('obs.changes.confirmationOpened', { number: d.gameNumber }) };
    }
    case MatchEvents.ConfirmationClosed: {
      const d = data as MatchEventPayloads['confirmation.closed'];
      return { tone: d.reason === 'BothConfirmed' ? 'success' : 'warning', text: t('obs.changes.confirmationClosed', { reason: t(`matches.closeReason.${d.reason}`) }) };
    }
    case MatchEvents.ConfirmationTimer: {
      const d = data as MatchEventPayloads['confirmation.timer'];
      return { tone: 'warning', text: t('obs.changes.timer', { action: t(`matches.timerAction.${d.action}`) }) };
    }
    case MatchEvents.OverrideRequested: {
      const d = data as MatchEventPayloads['override.requested'];
      return { tone: 'warning', text: t('obs.changes.overrideRequested', { team: name(d.targetTeamId), number: d.gameNumber }) };
    }
    case MatchEvents.OverrideResolved: {
      const d = data as MatchEventPayloads['override.resolved'];
      return { tone: d.status === 'Accepted' ? 'success' : 'warning', text: t('obs.changes.overrideResolved', { team: name(d.targetTeamId), status: t(`matches.overrideStatus.${d.status}`) }) };
    }
    case MatchEvents.GameStarted: {
      const d = data as MatchEventPayloads['game.started'];
      return { tone: 'info', text: t('obs.changes.gameStarted', { number: d.gameNumber }) };
    }
    case MatchEvents.GameEnded: {
      const d = data as MatchEventPayloads['game.ended'];
      return { tone: 'success', text: t('obs.changes.gameEnded', { number: d.gameNumber, team: name(d.winnerTeamId), a: d.teamAScore, b: d.teamBScore }) };
    }
    case MatchEvents.Remade: {
      const d = data as MatchEventPayloads['game.remade'];
      return { tone: 'warning', text: t('obs.changes.remade', { type: t(`matches.remakeType.${d.type}`) }) };
    }
    case MatchEvents.HiddenDraftRevealed:
      return { tone: 'info', text: t('obs.changes.revealed') };
    case MatchEvents.DraftSaved:
      return { tone: 'info', text: t('obs.changes.draftSaved') };
    case MatchEvents.ResultChanged:
      return { tone: 'warning', text: t('obs.changes.resultChanged') };
    case MatchEvents.Completed:
      return { tone: 'success', text: t('obs.changes.completed') };
    default:
      return null;
  }
}

function ObsBoard({ snapshot, receivedAt, changes }: { snapshot: LiveSnapshot; receivedAt: number; changes: ObsChange[] }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const catalog = useHeroCatalog();
  const match = snapshot.match;
  const game = currentGame(snapshot);
  const running = currentAttempt(snapshot);
  const attempt = displayedAttempt(snapshot);
  const names = useMemo(() => playerNames(snapshot), [snapshot]);
  const sides = running ?? game;
  const hidden = isDraftHiddenForViewer(attempt);
  const cw =
    snapshot.confirmation &&
    game &&
    snapshot.confirmation.gameId === game.id &&
    (snapshot.confirmation.status === 'Open' || game.status === 'AwaitingConfirmation' || game.status === 'Ready')
      ? snapshot.confirmation
      : null;

  const heroByPlayer = useMemo(() => {
    if (!attempt || hidden) return undefined;
    const map: Record<Guid, ReturnType<typeof catalog.get>> = {};
    for (const s of attempt.draft) if (s.actionType === 'Pick' && s.playerId && s.heroId) map[s.playerId] = catalog.get(s.heroId);
    return map;
  }, [attempt, hidden, catalog]);

  const lineupOf = (id: Guid) => (running ? running.lineups[id] : undefined) ?? game?.plannedLineups[id] ?? null;
  const substituted = (id: Guid) => {
    const prev = [...snapshot.games].filter((g) => game && g.gameNumber < game.gameNumber && g.officialAttemptId).sort((a, b) => b.gameNumber - a.gameNumber)[0];
    const prevRows = prev?.attempts.find((a) => a.id === prev.officialAttemptId)?.lineups[id];
    if (!prevRows) return [];
    return (lineupOf(id) ?? []).filter((r) => !prevRows.some((p) => p.playerId === r.playerId)).map((r) => r.playerId);
  };

  const team = (id: Guid, key: 'a' | 'b') => {
    const side = sideOf(sides, id);
    const conf = cw?.teams.find((x) => x.teamId === id);
    const score = key === 'a' ? match.teamAScore : match.teamBScore;
    const winner = match.winnerTeamId === id;
    return (
      <div className={`obs-team obs-team--${key}${side ? ` obs-team--${side.toLowerCase()}` : ''}`}>
        <TeamLogo src={key === 'a' ? match.teamALogo : match.teamBLogo} name={teamName(match, id)} size={88} />
        <div className="obs-team__info">
          <div className="obs-team__name">{teamName(match, id)}</div>
          <div className="row">
            <SideBadge side={side} long />
            {winner && <Badge tone="success">{t('matches.scoreboard.winner')}</Badge>}
          </div>
          {conf && (
            <div className="row obs-team__conf">
              <Badge tone={TEAM_CONFIRMATION_TONE[conf.status]} dot={conf.status === 'Pending'}>
                {labels.teamConfirmationStatus(conf.status)}
              </Badge>
              {conf.refereeAssisted && <Badge tone="warning">{t('obs.assisted')}</Badge>}
              {conf.canChooseSide && <Badge tone="info">{t('obs.sideChooser')}</Badge>}
            </div>
          )}
        </div>
        <div className={`obs-team__score${winner ? ' obs-team__score--winner' : ''}`}>{score}</div>
      </div>
    );
  };

  return (
    <div className="obs-board">
      <DataFreshnessBanner freshness={snapshot.dataFreshness} prominent />
      {/* ------------------------------------------------------------ Header */}
      <section className="obs-header">
        {team(match.teamAId, 'a')}
        <div className="obs-header__center">
          <div className="obs-header__code">{match.code}</div>
          <div className="obs-header__bo">{labels.bestOfLong(match.bestOf)}</div>
          {game && <div className="obs-header__game">{labels.gameNumber(game.gameNumber)}</div>}
          <div className="row" style={{ justifyContent: 'center' }}>
            <MatchStatusBadge status={match.status} />
            {game && <GameStatusBadge status={game.status} />}
            <ResultTypeBadge resultType={match.resultType} />
            {game?.isDecidingGame && <Badge tone="warning">{t('matches.deciding')}</Badge>}
            {snapshot.forceStarted && <Badge tone="warning">{t('matches.scoreboard.forceStarted')}</Badge>}
          </div>
          {(match.actualTeamAScore !== match.teamAScore || match.actualTeamBScore !== match.teamBScore) && (
            <div className="subtle">{t('matches.scoreboard.actual', { a: match.actualTeamAScore, b: match.actualTeamBScore })}</div>
          )}
        </div>
        {team(match.teamBId, 'b')}
      </section>

      {/* ------------------------------------------------------------ Confirmation timer */}
      {cw && (
        <section className={`obs-panel obs-confirm${cw.status === 'Open' ? ' obs-confirm--open' : ''}`}>
          <div className="obs-panel__title">
            {t('obs.confirmation', { number: game?.gameNumber ?? '' })} · {labels.windowStatus(cw.status)}
            {cw.closeReason ? ` · ${labels.closeReason(cw.closeReason)}` : ''}
          </div>
          {cw.status === 'Open' && <Countdown timer={cw.timer} receivedAt={receivedAt} size="lg" showBar />}
        </section>
      )}

      {snapshot.pendingOverrides.length > 0 && (
        <section className="obs-panel obs-panel--warning">
          <div className="obs-panel__title">{t('obs.pendingOverride')}</div>
          {snapshot.pendingOverrides.map((o) => (
            <div key={o.id} className="row">
              <span>{t('obs.overrideLine', { team: teamName(match, o.targetTeamId), opponent: teamName(match, o.opponentTeamId) })}</span>
              <Countdown timer={o.timer} receivedAt={receivedAt} size="sm" />
            </div>
          ))}
        </section>
      )}

      {/* ------------------------------------------------------------ Lineups + draft */}
      <div className="obs-main">
        <section className="obs-panel">
          <div className="obs-panel__title">{t('obs.lineups')}</div>
          <div className="obs-lineups">
            {[match.teamAId, match.teamBId].map((id) => (
              <LineupView
                key={id}
                title={teamName(match, id)}
                side={sideOf(sides, id)}
                lineup={lineupOf(id)}
                playerNames={names}
                heroByPlayer={heroByPlayer}
                highlightPlayerIds={substituted(id)}
                longPositions
              />
            ))}
          </div>
          <div className="subtle">{t('obs.substitutedHint')}</div>
        </section>
        <section className="obs-panel">
          <div className="obs-panel__title">{t('matches.draft.title')}</div>
          {attempt ? (
            <DraftBoard
              attempt={attempt}
              match={match}
              playerNames={names}
              catalog={catalog}
              headerExtra={
                attempt.isHiddenDraft && !attempt.hiddenDraftRevealed && attempt.hiddenDraftTimer ? (
                  <Countdown timer={attempt.hiddenDraftTimer} receivedAt={receivedAt} size="sm" label={t('obs.revealIn')} />
                ) : undefined
              }
            />
          ) : (
            <div className="subtle">{t('matches.draft.noDraft')}</div>
          )}
        </section>
      </div>

      <div className="obs-main">
        <section className="obs-panel">
          <div className="obs-panel__title">{t('matches.globalBanPick.title')}</div>
          <GlobalBanPickPanel globalBanPick={snapshot.globalBanPick} match={match} catalog={catalog} showAvailable={snapshot.globalBanPick.enabled} planned={snapshot.settingsSource === 'Planned'} settings={snapshot.settings} gameNumber={snapshot.games.find((x) => x.id === snapshot.currentGameId)?.gameNumber ?? null} />
        </section>
        <section className="obs-panel">
          <div className="obs-panel__title">{t('obs.changes.title')}</div>
          {changes.length === 0 ? (
            <div className="subtle">{t('obs.changes.empty')}</div>
          ) : (
            <ul className="obs-changes">
              {changes.map((c) => (
                <li key={c.id} className={`obs-changes__item obs-changes__item--${c.tone}`}>
                  <span className="obs-changes__time">{fmt.time(toUtcMs(c.at) ?? Date.now())}</span>
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="obs-panel obs-panel--flush">
        <div className="obs-panel__title">{t('matches.results.title')}</div>
        <GameResultsTable games={snapshot.games} match={match} gameStatistics={snapshot.settings?.gameStatistics} playerNames={names} />
      </section>
    </div>
  );
}
