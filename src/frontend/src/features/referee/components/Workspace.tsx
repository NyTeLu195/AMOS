import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ConfirmDialog, ErrorState, LoadingState, useToast, type IconName } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import {
  ACTIVE_MATCH_STATUSES,
  ConnectionPanel,
  DraftBoard,
  BanCheckResults,
  GameResultsTable,
  GlobalBanPickPanel,
  LineupCards,
  LiveMatchHeader,
  MatchEvents,
  ResetMatchDialog,
  currentAttempt,
  currentGame,
  matchesApi,
  playerNames as snapshotPlayerNames,
  sideOf,
  substitutionsSincePreviousGame,
  teamName,
  useConnections,
  useLiveMatchId,
  useHeroCatalog,
  useLiveMatch,
  DataFreshnessBanner,
  useMatchLabels,
  useMatchResetPreview,
  useMatchRosters,
  type Guid,
  type LiveGame,
  type LiveSnapshot,
  type MatchEventName,
  type MatchEventPayloads,
} from '@/features/matches';
import { useFormat } from '@/i18n/helpers';
import { useHeroDtos, useRefereeCommand } from '../hooks';
import { computeGates, lineupFromEntries, previousGame, type CommandGates, type Gate } from '../logic';
import { ActionTile, CommandButton, type ActionTone } from './CommandButton';
import { CampSignaturePanel } from './CampSignaturePanel';
import { ConfirmationPanel } from './ConfirmationPanel';
import { DraftEditor } from './DraftEditor';
import { EndGameDialog } from './EndGameDialog';
import { CreateOverrideDialog, OverridePanel } from './OverridePanel';
import { PreparePanel } from './PreparePanel';
import { RemakeDialog, SideDecisionDialog } from './RemakeDialog';
import { AckMonitor, QuickActions, TeamViewPanel } from './SidePanels';
import { StrategyRoomPanel } from './StrategyRoomPanel';

type DialogName = 'forceStart' | 'unlockSelection' | 'saveDraft' | 'endGame' | 'override' | 'sideDecision' | 'remake' | 'endMatch' | 'reset' | null;

/** One match operated by the Referee: scoreboard header, stage area (prepare / room / draft / between games), right rail. */
export function Workspace({ matchId, onBack }: { matchId: Guid; onBack: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const labels = useMatchLabels();
  const { hasPermission } = useAuth();

  const onEvent = useCallback(
    (event: MatchEventName, data: MatchEventPayloads[MatchEventName]) => {
      switch (event) {
        case MatchEvents.ConfirmationTeamConfirmed: {
          const d = data as MatchEventPayloads['confirmation.teamConfirmed'];
          toast.info(t(d.assisted ? 'referee.events.teamAssisted' : 'referee.events.teamConfirmed', { team: nameRef.current(d.teamId) }));
          break;
        }
        case MatchEvents.ConfirmationClosed: {
          const d = data as MatchEventPayloads['confirmation.closed'];
          toast.info(t('referee.events.confirmationClosed', { reason: labels.closeReason(d.reason) }));
          break;
        }
        case MatchEvents.OverrideResolved: {
          const d = data as MatchEventPayloads['override.resolved'];
          const tone = d.status === 'Accepted' ? 'success' : 'warning';
          toast.show(t('referee.events.overrideResolved', { status: labels.overrideStatus(d.status) }), tone);
          break;
        }
        case MatchEvents.HiddenDraftRevealed:
          toast.success(t('referee.events.hiddenRevealed'));
          break;
      }
    },
    [toast, t, labels],
  );

  const live = useLiveMatch(matchId, { onEvent });
  const snapshot = live.snapshot;
  const nameRef = useNameRef(snapshot);

  const active = snapshot ? ACTIVE_MATCH_STATUSES.includes(snapshot.match.status) : false;
  const connections = useConnections(matchId, { enabled: active });
  const liveMatchId = useLiveMatchId();
  const catalog = useHeroCatalog();
  const heroDtos = useHeroDtos();
  const roster = useMatchRosters(matchId);
  const [dialog, setDialog] = useState<DialogName>(null);
  const closeDialog = () => setDialog(null);
  // Supplement / correct the statistics of a completed game (ids, so the dialog follows snapshot refreshes).
  const [statsTarget, setStatsTarget] = useState<{ gameId: Guid; attemptId: Guid } | null>(null);

  const caps = {
    operate: hasPermission(Permissions.MatchesOperate),
    forceStart: hasPermission(Permissions.MatchesForceStart),
    controlTimer: hasPermission(Permissions.MatchesControlTimer),
    override: hasPermission(Permissions.MatchesOverride),
    remake: hasPermission(Permissions.MatchesRemake),
  };
  // Test support (Matches.Reset): offered once the match left Scheduled, and only when the server enables it.
  const resettable = hasPermission(Permissions.MatchesReset) && !!snapshot && snapshot.match.status !== 'Scheduled';
  const resetPreview = useMatchResetPreview(matchId, { enabled: resettable });

  const start = useRefereeCommand(matchId, (args: { force: boolean; reason: string | null }) => matchesApi.start(matchId, args), 'referee.toast.started');
  const readyToStart = useRefereeCommand(matchId, () => matchesApi.readyToStart(matchId), 'referee.toast.readyToStart');
  const confirmSelection = useRefereeCommand(matchId, () => matchesApi.confirmSelection(matchId), 'referee.toast.selectionConfirmed');
  const unlockSelection = useRefereeCommand(matchId, (reason: string) => matchesApi.unlockSelection(matchId, reason), 'referee.toast.selectionUnlocked');
  const nextGame = useRefereeCommand(matchId, () => matchesApi.nextGame(matchId), 'referee.toast.nextGame');
  const endMatch = useRefereeCommand(matchId, () => matchesApi.end(matchId), 'referee.toast.matchEnded');
  const attemptForSave = currentAttempt(snapshot);
  const saveDraft = useRefereeCommand(matchId, (attemptId: Guid) => matchesApi.saveDraft(attemptId), 'referee.toast.draftSaved');

  const names = useMemo(() => ({ ...roster.names, ...snapshotPlayerNames(snapshot) }), [roster.names, snapshot]);
  const code = snapshot?.match.code;
  useEffect(() => {
    if (code) document.title = `${code} · ${t('nav.refereeWorkspace')} · ${t('common.appName')}`;
  }, [code, t]);

  if (live.isLoading) return <LoadingState />;
  if (!snapshot)
    return (
      <div className="stack">
        <ErrorState error={live.error} onRetry={() => void live.refetch()} />
        <div>
          <Button icon="chevronLeft" onClick={onBack}>
            {t('referee.backToPicker')}
          </Button>
        </div>
      </div>
    );

  const m = snapshot.match;
  const game = currentGame(snapshot);
  const attempt = currentAttempt(snapshot);
  const bothJoined = !!connections.data && connections.data.length === 2 && connections.data.every((c) => c.joined);
  const gates = computeGates({ snapshot, caps, liveMatchId: liveMatchId.data, bothJoined });
  const prev = previousGame(snapshot);
  const penaltyDecision = !!game && !!prev && !!prev.officialResultSource && prev.officialResultSource !== 'Played' && gates.sideDecision.ok;
  const canEditStats = caps.operate && ['InProgress', 'PendingFinalization', 'Completed'].includes(m.status);
  const statsGame = statsTarget ? snapshot.games.find((g) => g.id === statsTarget.gameId) : undefined;
  const statsAttempt = statsGame?.attempts.find((a) => a.id === statsTarget?.attemptId);

  return (
    <div className="ref-workspace">
      <DataFreshnessBanner freshness={snapshot.dataFreshness} />
      <div className="ref-topbar">
        <div className="ref-topbar__left">
          <Button size="sm" variant="ghost" icon="chevronLeft" onClick={onBack}>
            {t('referee.matches')}
          </Button>
          <span className="ref-topbar__divider" aria-hidden="true" />
          <span className="mono ref-header__code">{m.code}</span>
          <Badge>{labels.matchKind(m.kind)}</Badge>
          {snapshot.settings && <Badge tone="info">{labels.validationMode(snapshot.settings.draftValidationMode)}</Badge>}
          {live.isFetching && <span className="subtle ref-topbar__sync">{t('referee.syncing')}</span>}
        </div>
        {resettable && resetPreview.data?.enabled && (
          <Button size="sm" variant="danger-ghost" icon="refresh" onClick={() => setDialog('reset')}>
            {t('matches.reset.action')}
          </Button>
        )}
      </div>
      <LiveMatchHeader snapshot={snapshot} />

      <div className="ref-layout">
        <div className="ref-main">
          {liveMatchId.data && liveMatchId.data !== m.id && (m.status === 'Scheduled' || m.status === 'Preparing') && (
            <Alert tone="warning">{t('referee.anotherActiveAlert')}</Alert>
          )}
          <Stage
            snapshot={snapshot}
            game={game}
            gates={gates}
            receivedAt={live.receivedAt}
            names={names}
            catalog={catalog}
            heroes={heroDtos.data ?? []}
            heroesLoading={heroDtos.isLoading}
            connections={connections}
            onDialog={setDialog}
            onStart={() => void start.run({ force: false, reason: null })}
            starting={start.isPending}
            onNextGame={() => void nextGame.run(undefined)}
            nextPending={nextGame.isPending}
            onEndMatch={() => setDialog('endMatch')}
            canSign={caps.operate}
            onReadyToStart={() => void readyToStart.run(undefined)}
            readying={readyToStart.isPending}
            onConfirmSelection={() => void confirmSelection.run(undefined)}
            confirming={confirmSelection.isPending}
          />

          {penaltyDecision && game && prev && (
            <Alert tone="warning">
              {t('referee.sideDecision.prompt', { game: prev.gameNumber, source: labels.gameResultSource(prev.officialResultSource) })}{' '}
              <Button size="sm" onClick={() => setDialog('sideDecision')}>
                {t('referee.actions.sideDecision')}
              </Button>
            </Alert>
          )}

          {snapshot.games.length > 0 && (
            <Card title={t('referee.games.title')}>
              <GameResultsTable
                games={snapshot.games}
                match={m}
                gameStatistics={snapshot.settings?.gameStatistics}
                playerNames={names}
                onEditStatistics={canEditStats ? (g, a) => setStatsTarget({ gameId: g.id, attemptId: a.id }) : undefined}
              />
              <AttemptHistory snapshot={snapshot} names={names} />
            </Card>
          )}
          {snapshot.settings && (
            <Card title={t('matches.globalBanPick.title')}>
              <GlobalBanPickPanel globalBanPick={snapshot.globalBanPick} match={m} catalog={catalog} planned={snapshot.settingsSource === 'Planned'} settings={snapshot.settings} gameNumber={snapshot.games.find((x) => x.id === snapshot.currentGameId)?.gameNumber ?? null} teamHeader={{ sideOf: (id) => sideOf(game, id) }} />
            </Card>
          )}
          {snapshot.banScreenChecks && snapshot.games.length > 0 && (
            <Card title={t('matches.banCheck.cardTitle')}>
              <BanCheckResults
                checks={snapshot.banScreenChecks}
                match={m}
                catalog={catalog}
                gameNumber={snapshot.games.find((x) => x.id === snapshot.currentGameId)?.gameNumber ?? null}
                canCheck={hasPermission(Permissions.MatchesCheckBanScreen)}
              />
            </Card>
          )}
        </div>

        <aside className="ref-rail">
          <Card title={t('referee.controls.title')}>
            <Controls
              gates={gates}
              onReadyToStart={() => void readyToStart.run(undefined)}
              readying={readyToStart.isPending}
              onConfirmSelection={() => void confirmSelection.run(undefined)}
              confirming={confirmSelection.isPending}
              onStart={() => void start.run({ force: false, reason: null })}
              starting={start.isPending}
              onNextGame={() => void nextGame.run(undefined)}
              nextPending={nextGame.isPending}
              onDialog={setDialog}
            />
          </Card>
          {game && !attempt && <ConfirmationPanel snapshot={snapshot} game={game} gates={gates} receivedAt={live.receivedAt} playerNames={names} />}
          <OverridePanel snapshot={snapshot} receivedAt={live.receivedAt} playerNames={names} canCancel={caps.override} />
          {active && (
            <Card title={t('matches.connections.title')}>
              <ConnectionPanel
                connections={connections.data ?? snapshot.connections}
                match={m}
                loading={connections.isLoading}
                error={connections.error}
                onRetry={() => void connections.refetch()}
              />
            </Card>
          )}
          {m.status !== 'Completed' && m.status !== 'Cancelled' && <StrategyRoomPanel snapshot={snapshot} />}
          {active && <TeamViewPanel snapshot={snapshot} />}
          {m.status !== 'Scheduled' && <QuickActions matchId={m.id} gameId={game?.id ?? null} attemptId={attempt?.id ?? game?.officialAttemptId ?? null} />}
          {m.status !== 'Scheduled' && <AckMonitor matchId={m.id} />}
        </aside>
      </div>

      {/* ---------------------------------------------------------------- dialogs */}
      <ConfirmDialog
        open={dialog === 'forceStart'}
        title={t('referee.forceStart.title')}
        message={t('referee.forceStart.message')}
        warning={bothJoined ? undefined : t('referee.forceStart.notJoined')}
        confirmLabel={t('referee.actions.forceStart')}
        onClose={closeDialog}
        onConfirm={(reason) => start.submit({ force: true, reason })}
      />
      <ConfirmDialog
        open={dialog === 'unlockSelection'}
        title={t('referee.unlockSelection.title', { code: m.code })}
        message={t('referee.unlockSelection.message')}
        tone="danger"
        confirmLabel={t('referee.actions.unlockSelection')}
        onClose={closeDialog}
        onConfirm={(reason) => unlockSelection.submit(reason)}
      />
      <ConfirmDialog
        open={dialog === 'saveDraft'}
        title={t('referee.saveDraft.title', { game: game?.gameNumber ?? '' })}
        message={attempt?.isHiddenDraft && !attempt.hiddenDraftRevealed ? t('referee.saveDraft.hiddenMessage') : t('referee.saveDraft.message')}
        warning={
          attempt && attempt.draft.some((s) => (s.warnings?.length ?? 0) > 0) ? t('referee.saveDraft.withWarnings') : undefined
        }
        tone="primary"
        requireReason={false}
        confirmLabel={t('referee.actions.saveDraft')}
        onClose={closeDialog}
        onConfirm={() => (attemptForSave ? saveDraft.submit(attemptForSave.id) : undefined)}
      />
      <ConfirmDialog
        open={dialog === 'endMatch'}
        title={t('referee.endMatch.title', { code: m.code })}
        message={t('referee.endMatch.message', { a: m.teamAScore, b: m.teamBScore, winner: teamName(m, m.winnerTeamId) })}
        warning={t('referee.endMatch.warning')}
        tone="danger"
        irreversible
        requireReason={false}
        confirmLabel={t('referee.actions.endMatch')}
        onClose={closeDialog}
        onConfirm={() => endMatch.submit(undefined)}
      />
      {game && attempt && (
        <EndGameDialog
          open={dialog === 'endGame'}
          onClose={closeDialog}
          snapshot={snapshot}
          game={game}
          attempt={attempt}
        />
      )}
      {statsGame && statsAttempt && (
        <EndGameDialog open mode="edit" onClose={() => setStatsTarget(null)} snapshot={snapshot} game={statsGame} attempt={statsAttempt} />
      )}
      {game && attempt && <RemakeDialog open={dialog === 'remake'} onClose={closeDialog} snapshot={snapshot} game={game} attempt={attempt} />}
      {game && <CreateOverrideDialog open={dialog === 'override'} onClose={closeDialog} snapshot={snapshot} game={game} gate={gates.createOverride} />}
      {game && <SideDecisionDialog open={dialog === 'sideDecision'} onClose={closeDialog} snapshot={snapshot} game={game} />}
      <ResetMatchDialog open={dialog === 'reset'} match={{ id: m.id, code: m.code }} onClose={closeDialog} />
    </div>
  );
}

/** Team name lookup usable from realtime callbacks registered before the snapshot is loaded. */
function useNameRef(snapshot: LiveSnapshot | undefined) {
  const ref = useRef<(id: Guid) => string>(() => '?');
  ref.current = (id: Guid) => (snapshot ? teamName(snapshot.match, id) : '?');
  return ref;
}

type ActionKey = 'confirmSelection' | 'readyToStart' | 'start' | 'forceStart' | 'saveDraft' | 'endGame' | 'nextGame' | 'override' | 'sideDecision' | 'remake' | 'endMatch';

/** Main actions in lifecycle order: the first available one is offered as "Next step". */
const NEXT_STEP_ORDER: readonly ActionKey[] = ['confirmSelection', 'readyToStart', 'start', 'saveDraft', 'endGame', 'nextGame', 'endMatch'];

const ACTION_GROUPS: readonly { key: 'match' | 'game' | 'sides'; actions: readonly ActionKey[] }[] = [
  { key: 'game', actions: ['saveDraft', 'endGame', 'nextGame', 'remake'] },
  { key: 'sides', actions: ['override', 'sideDecision'] },
  { key: 'match', actions: ['confirmSelection', 'readyToStart', 'start', 'forceStart', 'endMatch'] },
];

/**
 * Control panel: the next lifecycle action as one large button, then every action grouped (game, sides, match) as
 * rows; unavailable rows are neutral and say why.
 */
function Controls({
  gates,
  onReadyToStart,
  readying,
  onConfirmSelection,
  confirming,
  onStart,
  starting,
  onNextGame,
  nextPending,
  onDialog,
}: {
  gates: CommandGates;
  onReadyToStart: () => void;
  readying: boolean;
  onConfirmSelection: () => void;
  confirming: boolean;
  onStart: () => void;
  starting: boolean;
  onNextGame: () => void;
  nextPending: boolean;
  onDialog: (d: DialogName) => void;
}) {
  const { t } = useTranslation();
  const actions: Record<ActionKey, { gate: Gate; icon: IconName; tone: ActionTone; loading?: boolean; run: () => void }> = {
    confirmSelection: { gate: gates.confirmSelection, icon: 'lock', tone: 'primary', loading: confirming, run: onConfirmSelection },
    readyToStart: { gate: gates.readyToStart, icon: 'chevronRight', tone: 'primary', loading: readying, run: onReadyToStart },
    start: { gate: gates.start, icon: 'whistle', tone: 'primary', loading: starting, run: onStart },
    forceStart: { gate: gates.forceStart, icon: 'alert', tone: 'warning', run: () => onDialog('forceStart') },
    saveDraft: { gate: gates.saveDraft, icon: 'check', tone: 'primary', run: () => onDialog('saveDraft') },
    endGame: { gate: gates.endGame, icon: 'flag', tone: 'primary', run: () => onDialog('endGame') },
    nextGame: { gate: gates.nextGame, icon: 'chevronRight', tone: 'primary', loading: nextPending, run: onNextGame },
    override: { gate: gates.createOverride, icon: 'edit', tone: 'neutral', run: () => onDialog('override') },
    sideDecision: { gate: gates.sideDecision, icon: 'sync', tone: 'neutral', run: () => onDialog('sideDecision') },
    remake: { gate: gates.remake, icon: 'refresh', tone: 'danger', run: () => onDialog('remake') },
    endMatch: { gate: gates.endMatch, icon: 'trophy', tone: 'danger', run: () => onDialog('endMatch') },
  };
  const next = NEXT_STEP_ORDER.find((k) => actions[k].gate.ok) ?? null;
  const label = (k: ActionKey) => t('referee.actions.' + k);

  return (
    <div className="ref-controls">
      <div className={'ref-next' + (next ? '' : ' ref-next--idle')}>
        <span className="ref-next__label">{t('referee.controls.nextStep')}</span>
        {next ? (
          <Button
            block
            variant={actions[next].tone === 'danger' ? 'danger' : 'primary'}
            icon={actions[next].icon}
            loading={actions[next].loading}
            onClick={actions[next].run}
            className="ref-next__button"
          >
            {label(next)}
          </Button>
        ) : (
          <span className="subtle">{t('referee.controls.noNextStep')}</span>
        )}
      </div>
      {ACTION_GROUPS.map((group) => {
        const keys = group.actions.filter((k) => k !== next);
        if (keys.length === 0) return null;
        return (
          <div key={group.key} className="ref-action-group">
            <div className="ref-action-group__title">{t('referee.controls.groups.' + group.key)}</div>
            <div className="ref-action-list">
              {keys.map((k) => (
                <ActionTile key={k} gate={actions[k].gate} icon={actions[k].icon} tone={actions[k].tone} loading={actions[k].loading} onClick={actions[k].run}>
                  {label(k)}
                </ActionTile>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface StageProps {
  snapshot: LiveSnapshot;
  game: LiveGame | null;
  gates: CommandGates;
  receivedAt: number;
  names: Record<Guid, string>;
  catalog: ReturnType<typeof useHeroCatalog>;
  heroes: NonNullable<ReturnType<typeof useHeroDtos>['data']>;
  heroesLoading: boolean;
  connections: ReturnType<typeof useConnections>;
  onDialog: (d: DialogName) => void;
  onStart: () => void;
  starting: boolean;
  onNextGame: () => void;
  nextPending: boolean;
  onEndMatch: () => void;
  /** Matches.Operate: may record camp selection signatures (ADR-049). */
  canSign: boolean;
  onReadyToStart: () => void;
  readying: boolean;
  onConfirmSelection: () => void;
  confirming: boolean;
}

/** The main area for the current lifecycle stage (§19). */
function Stage({ snapshot, game, gates, receivedAt, names, catalog, heroes, heroesLoading, connections, onDialog, onStart, starting, onNextGame, nextPending, onEndMatch, canSign, onReadyToStart, readying, onConfirmSelection, confirming }: StageProps) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const fmt = useFormat();
  const labels = useMatchLabels();
  const m = snapshot.match;
  const attempt = currentAttempt(snapshot);
  /** Prepared, not locked: changing the Game 1 side and lineups (ADR-054). */
  const [editingPreparation, setEditingPreparation] = useState(false);
  const editAllowed = gates.editPreparation.ok;
  useEffect(() => {
    // Locked (or moved on) meanwhile, e.g. by another referee: back to the Prepared view.
    if (!editAllowed) setEditingPreparation(false);
  }, [editAllowed]);

  // Planned lineups of the current game as the shared live cards (IN/OUT against the previous game), like OBS / teams.
  const plannedLineups = () => (
    <LineupCards snapshot={snapshot} playerNames={names} replacements={substitutionsSincePreviousGame(snapshot, names)} />
  );

  switch (m.status) {
    case 'Scheduled':
      return <PreparePanel snapshot={snapshot} gate={gates.prepare} />;
    case 'Postponed':
    case 'Cancelled':
      return <Alert tone="warning">{t('referee.stage.notOperable', { status: labels.matchStatus(m.status) })}</Alert>;
    case 'Preparing':
      // Prepared (ADR-049): teams are in the room and sign Game 1 here; "Ready to start" makes it the match being run.
      if (editingPreparation && game)
        return (
          <PreparePanel
            snapshot={snapshot}
            gate={gates.editPreparation}
            initial={{
              side: game.blueTeamId === m.teamAId ? 'Blue' : 'Red',
              lineupA: lineupFromEntries(game.plannedLineups[m.teamAId]),
              lineupB: lineupFromEntries(game.plannedLineups[m.teamBId]),
            }}
            onClose={() => setEditingPreparation(false)}
          />
        );
      return (
        <Card title={t('referee.prepared.title')} subtitle={t('referee.prepared.subtitle')}>
          <div className="stack">
            <ConnectionPanel
              connections={connections.data ?? snapshot.connections}
              match={m}
              loading={connections.isLoading}
              error={connections.error}
              onRetry={() => void connections.refetch()}
            />
            {game && plannedLineups()}
            {game && <CampSignaturePanel snapshot={snapshot} game={game} canSign={canSign} />}
            {snapshot.selectionConfirmedAt && (
              <Alert tone="success">{t('referee.selection.confirmed', { time: fmt.dateTime(snapshot.selectionConfirmedAt) })}</Alert>
            )}
            <div className="ref-actions-row">
              {snapshot.selectionConfirmedAt ? (
                <CommandButton gate={gates.unlockSelection} variant="ghost" icon="unlock" block={false} onClick={() => onDialog('unlockSelection')}>
                  {t('referee.actions.unlockSelection')}
                </CommandButton>
              ) : (
                <>
                  <CommandButton gate={gates.editPreparation} icon="edit" block={false} onClick={() => setEditingPreparation(true)}>
                    {t('referee.actions.editPreparation')}
                  </CommandButton>
                  <CommandButton gate={gates.confirmSelection} variant="primary" icon="lock" block={false} loading={confirming} onClick={onConfirmSelection}>
                    {t('referee.actions.confirmSelection')}
                  </CommandButton>
                </>
              )}
              <CommandButton
                gate={gates.readyToStart}
                variant={snapshot.selectionConfirmedAt ? 'primary' : undefined}
                icon="chevronRight"
                block={false}
                loading={readying}
                onClick={onReadyToStart}
              >
                {t('referee.actions.readyToStart')}
              </CommandButton>
            </div>
          </div>
        </Card>
      );
    case 'WaitingForTeams':
      return (
        <Card title={t('referee.room.title')} subtitle={t('referee.room.subtitle')}>
          <div className="stack">
            <ConnectionPanel
              connections={connections.data ?? snapshot.connections}
              match={m}
              loading={connections.isLoading}
              error={connections.error}
              onRetry={() => void connections.refetch()}
            />
            {game && plannedLineups()}
            {game && <CampSignaturePanel snapshot={snapshot} game={game} canSign={canSign} />}
            <div className="ref-actions-row">
              <CommandButton gate={gates.start} variant="primary" icon="whistle" block={false} loading={starting} onClick={onStart}>
                {t('referee.actions.start')}
              </CommandButton>
              <CommandButton gate={gates.forceStart} icon="alert" block={false} onClick={() => onDialog('forceStart')}>
                {t('referee.actions.forceStart')}
              </CommandButton>
            </div>
          </div>
        </Card>
      );
    case 'InProgress':
      if (game && attempt)
        return (
          <DraftEditor
            snapshot={snapshot}
            game={game}
            attempt={attempt}
            gates={gates}
            receivedAt={receivedAt}
            catalog={catalog}
            heroes={heroes}
            heroesLoading={heroesLoading}
            playerNames={names}
            onSaveDraft={() => onDialog('saveDraft')}
            onEndGame={() => onDialog('endGame')}
          />
        );
      if (!game) return <LoadingState />;
      return (
        <Card title={t('referee.between.title', { game: game.gameNumber })} subtitle={t('referee.between.subtitle')}>
          <div className="stack">
            {game.status === 'AwaitingConfirmation' && <Alert tone="info">{t('referee.between.awaiting')}</Alert>}
            {game.status === 'Ready' && <Alert tone="success">{t('referee.between.ready')}</Alert>}
            {game.sideChooserTeamId ? (
              <div className="subtle">{t('referee.between.sideChooser', { team: teamName(m, game.sideChooserTeamId) })}</div>
            ) : (
              <div className="subtle">{t('referee.between.noSideChooser')}</div>
            )}
            {plannedLineups()}
            <CampSignaturePanel snapshot={snapshot} game={game} canSign={canSign} />
            {Object.keys(snapshot.substitutions).length > 0 && (
              <div className="subtle">
                {t('referee.between.substitutions')}:{' '}
                {Object.entries(snapshot.substitutions)
                  .map(([teamId, n]) => `${teamName(m, teamId)} ${n}`)
                  .join(' · ')}
              </div>
            )}
            <div className="ref-actions-row">
              <CommandButton gate={gates.nextGame} variant="primary" icon="chevronRight" block={false} loading={nextPending} onClick={onNextGame}>
                {t('referee.actions.nextGame')}
              </CommandButton>
              <CommandButton gate={gates.createOverride} icon="edit" block={false} onClick={() => onDialog('override')}>
                {t('referee.actions.override')}
              </CommandButton>
            </div>
          </div>
        </Card>
      );
    case 'PendingFinalization':
      return (
        <Card title={t('referee.finalize.title')}>
          <div className="stack">
            <Alert tone="success">
              {t('referee.finalize.message', { winner: teamName(m, m.winnerTeamId), a: m.teamAScore, b: m.teamBScore })}
            </Alert>
            <Alert tone="warning">{t('referee.endMatch.warning')}</Alert>
            <div className="ref-actions-row">
              <CommandButton gate={gates.endMatch} variant="danger" icon="trophy" block={false} onClick={onEndMatch}>
                {t('referee.actions.endMatch')}
              </CommandButton>
            </div>
          </div>
        </Card>
      );
    case 'Completed':
      return (
        <div className="stack">
          <Alert tone="info">{t('referee.stage.completed', { winner: teamName(m, m.winnerTeamId), a: m.teamAScore, b: m.teamBScore })}</Alert>
          {/* Printable reports (ADR-048): Match Report of both teams + Replacement Report of teams that substituted. */}
          {hasPermission(Permissions.MatchesViewReport) && (
            <Card title={t('matchReport.open')} subtitle={t('matchReport.openHint')}>
              <Button variant="primary" icon="file" onClick={() => window.open(`/match-report/${encodeURIComponent(m.id)}`, '_blank', 'noopener')}>
                {t('matchReport.open')}
              </Button>
            </Card>
          )}
        </div>
      );
    default:
      return null;
  }
}

/** Cancelled attempts (remakes) of every game, with their draft, kept for history (§29.4). */
function AttemptHistory({ snapshot, names }: { snapshot: LiveSnapshot; names: Record<Guid, string> }) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const cancelled = snapshot.games.flatMap((g) => g.attempts.filter((a) => a.status === 'Cancelled').map((a) => ({ g, a })));
  if (cancelled.length === 0) return null;
  return (
    <details className="ref-details" style={{ marginTop: 12 }}>
      <summary>{t('referee.games.cancelledAttempts', { count: cancelled.length })}</summary>
      <div className="stack">
        {cancelled.map(({ g, a }) => (
          <div key={a.id} className="ref-attempt">
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <strong>
                {labels.gameNumber(g.gameNumber)} · {t('matches.attemptNumber', { number: a.attemptNumber })}
              </strong>
              <Badge tone="danger">{labels.attemptStatus(a.status)}</Badge>
              {a.cancelReason && <span className="subtle">{a.cancelReason}</span>}
            </div>
            <DraftBoard attempt={a} match={snapshot.match} playerNames={names} currentTurn={null} showSequence={false} />
          </div>
        ))}
      </div>
    </details>
  );
}
