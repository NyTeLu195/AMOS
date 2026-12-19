/**
 * Matches data layer + shared read-only match components (namespace `matches`, errors = MatchErrors codes).
 * Import everything from '@/features/matches'. Importing this module also loads `matches.css`.
 *
 * ── API (`matchesApi`, api.ts) ─ one typed function per endpoint of MatchesController, GamesController,
 *    AttemptsController, ConfirmationsController, OverridesController (+ `heroes()`); change requests live in
 *    the approvals feature. Commands accept `{ idempotencyKey }` (not read by the backend today).
 *
 * ── Hooks (hooks.ts)
 *    matchKeys / matchQueryRoots(matchId)            React Query keys.
 *    useMatches(filter, { enabled?, pollMs? })        GET /api/matches (paged, keepPreviousData, realtime + 30 s poll).
 *    useMatch(id)                                     GET /api/matches/{id}.
 *    useLiveMatch(matchId, { enabled?, joinRoom?, debounceMs?, onEvent? })
 *        → { snapshot, isLoading, isFetching, error, receivedAt, refetch, lastEventSequence }
 *        Joins the match room, refetches the role-filtered snapshot ~100 ms after any MatchEvents event of the
 *        match, and on reconnect/out-of-order. Never patch the snapshot from event payloads.
 *    useCurrentMatch({ enabled? })                    → query whose data is the matchId to land on | null (§17.1).
 *    useLiveMatchId({ enabled? })                     → the match being played (single-active lock) | null (ADR-049).
 *    useConnections(matchId, { enabled?, pollMs? })   Referee team connections (event + 10 s poll).
 *    useMatchOverrides(matchId)                       Override history.
 *    useMatchRosters(matchId, { enabled? })           GET /api/matches/{id}/rosters → query + { byTeam, names }
 *                                                     (Team: own roster only; eligibility + suspension flags).
 *    useMatchCommand(matchId, fn)                     useMutation that refetches every query of the match on settle
 *                                                     (success or 409/422) — use for all Referee/Team commands.
 *    useMatchEvents(matchId | null, handler, events?, enabled?)  Raw typed subscription (toasts, sounds).
 *    useServerCountdown(timer, { receivedAt?, tickMs? }) → { remainingMs, remainingSeconds, durationSeconds, status,
 *        isRunning, isPaused, isFinished, isElapsed, fraction }; computeRemainingMs(timer, receivedAt?, now?) (pure).
 *    useHeroCatalog({ enabled? }) → { heroes, byId, get(id), isLoading, error } (localized name + avatar URL).
 *    heroName(heroDto, lang), heroImageSrc(url).
 *
 * ── Labels (labels.ts): useMatchLabels() → matchStatus, matchKind, resultType, gameStatus, gameResultSource,
 *    attemptStatus, draftStatus, remakeType, timerStatus, timerAction, side, sideShort, actionType, slotStatus,
 *    validationMode, statRequirement, statField, position, positionShort, teamConfirmationStatus, windowStatus,
 *    closeReason, overrideStatus, viewerRole, bestOf(n), bestOfLong(n), gameNumber(n).
 *    Tone maps: MATCH_STATUS_TONE, GAME_STATUS_TONE, RESULT_TYPE_TONE, TIMER_STATUS_TONE, TEAM_CONFIRMATION_TONE,
 *    OVERRIDE_STATUS_TONE.
 *
 * ── Selectors (selectors.ts, pure): currentGame, currentAttempt, latestAttempt, displayedAttempt, currentTurnOrder,
 *    slotsOfSide, isDraftHiddenForViewer, teamConfirmation, playerNames, withPlayerNames, sortLineup, sideOf,
 *    teamOnSide, teamName, teamLogo, opponentOf, isTeamA, winsRequired.
 * ── Time (time.ts): asUtc / toUtcMs (server timestamps often lack "Z" — always use these), formatClock,
 *    localInputToUtcIso, utcIsoToLocalInput, localDateToUtcIso.
 *
 * ── Components (all read-only, translated)
 *    <MatchStatusBadge status/>  <GameStatusBadge status/>  <ResultTypeBadge resultType showNormal?/>
 *    <TimerStatusBadge status/>  <SideBadge side long?/>  <TeamLogo src name size?/>
 *    <HeroAvatar hero size? title?/>  <HeroChip heroId catalog? size?/>  <HeroChips heroIds catalog? empty?/>
 *    <Scoreboard match sides? gameNumber? showStatus? showActual? extra? forceStarted? compact?/>
 *    <LineupView lineup playerNames? title? side? highlightPlayerIds? heroByPlayer? longPositions?/>
 *    <DraftBoard attempt match playerNames? currentTurn? selectedOrder? onSlotClick? showSequence? catalog? headerExtra?/>
 *        (onSlotClick turns slots into buttons for the Referee draft editor)
 *    <GlobalBanPickPanel globalBanPick match catalog? showAvailable? showCurrent?/>
 *    <Countdown timer receivedAt? label? size? warnAtSeconds? dangerAtSeconds? showBar?/>
 *    <GameResultsTable games match gameStatistics? playerNames?/>  (attempt statistics from the snapshot; staff:
 *        screenshot + notes)
 *    <ConnectionPanel connections match loading? error? onRetry?/>
 *    <DataFreshnessBanner freshness={snapshot.dataFreshness} prominent?/>  (§41.3 stale replica warning on Cloud)
 *
 * Typical live screen:
 *    const { snapshot, receivedAt, error, refetch } = useLiveMatch(matchId);
 *    const game = currentGame(snapshot); const attempt = displayedAttempt(snapshot);
 *    <Scoreboard match={snapshot.match} sides={game} gameNumber={game?.gameNumber} />
 *    <DraftBoard attempt={attempt} match={snapshot.match} playerNames={playerNames(snapshot)} />
 *    <Countdown timer={snapshot.confirmation?.timer} receivedAt={receivedAt} />
 */
import './matches.css';

export * from './types';
export * from './api';
export * from './hooks';
export * from './labels';
export * from './selectors';
export * from './sidePriority';
export * from './time';

export { GameStatusBadge, MatchStatusBadge, ResultTypeBadge, SideBadge, TimerStatusBadge } from './components/Badges';
export { TeamLogo, publicFileSrc } from './components/TeamLogo';
export { HeroAvatar, HeroChip, HeroChips } from './components/HeroAvatar';
export { HeroPicker, heroSearchKey } from './components/HeroPicker';
export { Scoreboard, type ScoreboardProps } from './components/Scoreboard';
export { LiveMatchHeader, type LiveMatchHeaderProps } from './components/LiveMatchHeader';
export { LineupCards, type LineupCardsProps } from './components/LineupCards';
export { LineupView, type LineupViewProps } from './components/LineupView';
export { DraftBoard, type DraftBoardProps } from './components/DraftBoard';
export { GlobalBanPickPanel, type GlobalBanPickPanelProps } from './components/GlobalBanPickPanel';
export { BanCheckDialog, BanCheckResults, type BanCheckDialogProps, type BanCheckResultsProps } from './components/BanScreenCheck';
export { Countdown, type CountdownProps } from './components/Countdown';
export { DataFreshnessBanner, type DataFreshnessBannerProps } from './components/DataFreshness';
export { GameResultsTable, type GameResultsTableProps } from './components/GameResultsTable';
export { ConnectionPanel, type ConnectionPanelProps } from './components/ConnectionPanel';
export { ResetMatchDialog, type ResetMatchDialogProps } from './components/ResetMatchDialog';
export { SideChoice, TeamChoice, type SideChoiceProps, type TeamChoiceProps } from './components/Choices';
