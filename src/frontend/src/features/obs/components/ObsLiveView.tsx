import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import {
  Countdown,
  DataFreshnessBanner,
  DraftBoard,
  GameResultsTable,
  GameStatusBadge,
  GlobalBanPickPanel,
  LineupView,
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
  useHeroCatalog,
  useLiveMatch,
  useMatchLabels,
  type Guid,
  type LiveSnapshot,
} from '@/features/matches';

/** Live Ban/Pick is collapsed by default on OBS monitors (ADR-044); the choice is remembered per browser. */
const DRAFT_OPEN_KEY = 'amos.obs.liveDraftOpen';

function readDraftOpen(): boolean {
  try {
    return window.localStorage.getItem(DRAFT_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Read-only live view for production monitors (§36, §45.3). */
export function ObsLiveView({ matchId }: { matchId: Guid }) {
  const { t } = useTranslation();
  const live = useLiveMatch(matchId);

  if (live.isLoading) return <LoadingState />;
  if (!live.snapshot) {
    return live.error ? <ErrorState error={live.error} onRetry={() => void live.refetch()} /> : <EmptyState icon="broadcast" title={t('obs.noMatch.title')} />;
  }
  return <ObsBoard snapshot={live.snapshot} receivedAt={live.receivedAt} />;
}

function ObsBoard({ snapshot, receivedAt }: { snapshot: LiveSnapshot; receivedAt: number }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const [draftOpen, setDraftOpen] = useState(readDraftOpen);
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_OPEN_KEY, draftOpen ? '1' : '0');
    } catch {
      // storage unavailable: the choice only lasts for this page
    }
  }, [draftOpen]);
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

      {/* ------------------------------------------------------------ Lineups */}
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

      {/* ------------------------------------------------------------ Global Ban/Pick (large, class filter) */}
      <section className="obs-panel">
        <div className="obs-panel__title">{t('matches.globalBanPick.title')}</div>
        <GlobalBanPickPanel
          globalBanPick={snapshot.globalBanPick}
          match={match}
          catalog={catalog}
          showAvailable={snapshot.globalBanPick.enabled}
          planned={snapshot.settingsSource === 'Planned'}
          settings={snapshot.settings}
          gameNumber={snapshot.games.find((x) => x.id === snapshot.currentGameId)?.gameNumber ?? null}
          size="lg"
        />
      </section>

      {/* ------------------------------------------------------------ Live Ban/Pick (collapsible) */}
      <section className={`obs-panel obs-draft${draftOpen ? '' : ' obs-draft--collapsed'}`}>
        <div className="obs-draft__head">
          <span className="obs-panel__title">{t('obs.liveDraft.title')}</span>
          {!draftOpen && attempt && (
            <span className="subtle">
              {labels.gameNumber(game?.gameNumber ?? 0)} · {labels.draftStatus(attempt.draftStatus)}
            </span>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={draftOpen ? 'chevronDown' : 'chevronRight'}
            aria-expanded={draftOpen}
            onClick={() => setDraftOpen((v) => !v)}
          >
            {draftOpen ? t('obs.liveDraft.hide') : t('obs.liveDraft.show')}
          </Button>
        </div>
        {draftOpen &&
          (attempt ? (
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
          ))}
      </section>

      <section className="obs-panel obs-panel--flush">
        <div className="obs-panel__title">{t('matches.results.title')}</div>
        <GameResultsTable games={snapshot.games} match={match} gameStatistics={snapshot.settings?.gameStatistics} playerNames={names} />
      </section>
    </div>
  );
}
