import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import {
  BanCheckResults,
  Countdown,
  DataFreshnessBanner,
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

  const replacements = substitutionsSincePreviousGame(snapshot, names);
  const hasSubstitution = Object.values(replacements).some((r) => Object.keys(r).length > 0);
  const gbpPlace = globalBanPickPlacement(snapshot, hasSubstitution);
  const gbp = snapshot.globalBanPick;
  const { hasPermission } = useAuth();

  const globalBanPickSection = (
    <section className="obs-panel">
      <div className="obs-panel__title">{t('matches.globalBanPick.title')}</div>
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
      {snapshot.banScreenChecks && game && (
        <div className="obs-ban-check">
          <div className="obs-panel__title">{t('matches.banCheck.cardTitle')}</div>
          <BanCheckResults
            checks={snapshot.banScreenChecks}
            match={match}
            catalog={catalog}
            gameNumber={game.gameNumber}
            canCheck={hasPermission(Permissions.MatchesCheckBanScreen)}
          />
        </div>
      )}
    </section>
  );

  return (
    <div className="obs-board">
      <DataFreshnessBanner freshness={snapshot.dataFreshness} prominent />
      <LiveMatchHeader snapshot={snapshot} />

      {/* ------------------------------------------------------------ Confirmation timer */}
      {cw && (
        <section className={`obs-panel obs-confirm${cw.status === 'Open' ? ' obs-confirm--open' : ''}`}>
          <div className="obs-panel__title">
            {t('obs.confirmation', { number: game?.gameNumber ?? '' })} · {labels.windowStatus(cw.status)}
            {cw.closeReason ? ` · ${labels.closeReason(cw.closeReason)}` : ''}
          </div>
          {cw.status === 'Open' && <Countdown timer={cw.timer} receivedAt={receivedAt} size="md" showBar />}
        </section>
      )}

      {snapshot.pendingOverrides.length > 0 && (
        <section className="obs-panel obs-panel--warning">
          <div className="obs-panel__title">{t('obs.pendingOverride')}</div>
          {snapshot.pendingOverrides.map((o) => (
            <div key={o.id} className="row">
              <span>{t('obs.overrideLine', { team: teamName(match, o.targetTeamId) })}</span>
              <Countdown timer={o.timer} receivedAt={receivedAt} size="sm" />
            </div>
          ))}
        </section>
      )}

      {gbpPlace === 'top' && globalBanPickSection}

      {/* ------------------------------------------------------------ Lineups */}
      <section className="obs-panel">
        <div className="obs-panel__title">{t('obs.lineups')}</div>
        <LineupCards snapshot={snapshot} playerNames={names} heroByPlayer={heroByPlayer} replacements={replacements} />
        <div className="subtle">{previousPlayedGame(snapshot) && !hasSubstitution ? t('obs.noSubstitution') : t('obs.substitutedHint')}</div>
      </section>

      {gbpPlace === 'afterLineups' && globalBanPickSection}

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

      {gbpPlace === 'bottom' && globalBanPickSection}
    </div>
  );
}
