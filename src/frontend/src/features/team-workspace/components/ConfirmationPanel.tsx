import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ErrorAlert, Select, useToast } from '@/components/ui';
import {
  Countdown,
  LineupView,
  PLAYER_POSITIONS,
  SideBadge,
  TEAM_CONFIRMATION_TONE,
  currentGame,
  lineupSubstitutions,
  matchesApi,
  opponentOf,
  playerNames,
  teamName,
  useMatchCommand,
  useMatchLabels,
  useServerCountdown,
  type DraftSide,
  type Guid,
  type LiveSnapshot,
  type MatchRosterPlayer,
  type PlayerPosition,
} from '@/features/matches';
import { useErrorText, useFormat } from '@/i18n/helpers';
import {
  countSubstitutions,
  knownPlayers,
  lineupProblem,
  optionsForPosition,
  plannedLineup,
  plannedSide,
  sameLineup,
  substitutionBaseline,
  toDraft,
  toEntries,
  type LineupDraft,
} from '../lineup';
import { PasswordDialog } from './PasswordDialog';

export interface ConfirmationPanelProps {
  snapshot: LiveSnapshot;
  teamId: Guid;
  receivedAt: number;
  /** Team.Participate (the backend enforces it anyway). */
  canAct: boolean;
  /** Own team's active roster (GET /api/matches/{id}/rosters); null while loading / unavailable. */
  roster?: readonly MatchRosterPlayer[] | null;
  /** Roster names merged into the snapshot names (players not in any lineup yet). */
  rosterNames?: Record<Guid, string>;
  rosterError?: unknown;
}

/**
 * Confirmation Window for the Team (§24–§26): optional side choice, substitutions editor (continuing players keep
 * their position, bench/returning players any position, limits), private Save selection (repeatable), ONE Confirm
 * button with password re-authentication, then read-only "Confirmed"; server-driven countdown; Expired / Closed.
 */
export function ConfirmationPanel({ snapshot, teamId, receivedAt, canAct, roster, rosterNames, rosterError }: ConfirmationPanelProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const toast = useToast();
  const errorText = useErrorText();
  const fmt = useFormat();
  const match = snapshot.match;
  const cw = snapshot.confirmation;
  const game = currentGame(snapshot);
  const own = cw?.teams.find((x) => x.teamId === teamId) ?? null;
  const opponentId = opponentOf(match, teamId);
  const opponent = cw?.teams.find((x) => x.teamId === opponentId) ?? null;
  const countdown = useServerCountdown(cw?.timer, { receivedAt });
  const names = useMemo(() => ({ ...rosterNames, ...playerNames(snapshot) }), [snapshot, rosterNames]);

  const inherited = useMemo(() => plannedLineup(game, teamId), [game, teamId]);
  const baseline = useMemo(() => (game ? substitutionBaseline(snapshot, game, teamId) : []), [snapshot, game, teamId]);
  const players = useMemo(() => knownPlayers(snapshot, teamId, roster), [snapshot, teamId, roster]);
  const currentSide = plannedSide(game, teamId);

  // ---------------------------------------------------------------- working selection (local until saved)
  const serverLineup = own?.pendingLineup ?? inherited;
  const serverSide = (own?.pendingSide ?? currentSide) as DraftSide | null;
  const serverKey = `${cw?.id}|${JSON.stringify(serverLineup)}|${serverSide}`;
  const [draft, setDraft] = useState<LineupDraft>(() => toDraft(serverLineup));
  const [side, setSide] = useState<DraftSide | null>(serverSide);
  const [dirty, setDirty] = useState(false);
  const windowRef = useRef(cw?.id);
  useEffect(() => {
    // New window → always reset; same window → follow the server copy unless the user has local edits.
    const newWindow = windowRef.current !== cw?.id;
    windowRef.current = cw?.id;
    if (newWindow || !dirty) {
      setDraft(toDraft(serverLineup));
      setSide(serverSide);
      setDirty(false);
    }
  }, [serverKey]);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useMatchCommand(match.id, (body: { windowId: Guid; side: DraftSide | null; lineup: ReturnType<typeof toEntries> }) =>
    matchesApi.saveSelection(body.windowId, { side: body.side, lineup: body.lineup }),
  );
  // §25.1 password re-authentication, unless the match settings turn it off (default on).
  const requirePassword = snapshot.settings?.teamConfirmationPassword ?? true;
  const confirm = useMatchCommand(match.id, (body: { windowId: Guid; password: string | null; side: DraftSide | null; lineup: ReturnType<typeof toEntries> }) =>
    matchesApi.confirm(body.windowId, { password: body.password, side: body.side, lineup: body.lineup }),
  );

  if (!cw || !game || cw.gameId !== game.id || !own) return null;
  // Once the game has started (or the series ended) a closed window is history: hide it.
  if (cw.status === 'Closed' && game.status !== 'AwaitingConfirmation' && game.status !== 'Ready') return null;

  const isOpen = cw.status === 'Open' && match.status === 'InProgress';
  const confirmed = own.status === 'Confirmed';
  const timedOut = own.status === 'TimedOut';
  const editable = isOpen && own.status === 'Pending' && canAct && !countdown.isElapsed;

  const entries = toEntries(draft);
  const problem = lineupProblem(draft, inherited);
  const sideToSend = own.canChooseSide ? side : null;
  const subs = countSubstitutions(baseline, entries);
  const s = snapshot.settings;
  const unlimited = !s || s.unlimitedSubstitutions;
  const countedBefore = snapshot.substitutions[teamId] ?? 0;
  const perGame = unlimited ? null : s?.maxSubstitutionsPerGame ?? null;
  const perMatch = unlimited ? null : s?.maxSubstitutionsPerMatch ?? null;
  const overGame = perGame !== null && subs > perGame;
  const overMatch = perMatch !== null && countedBefore + subs > perMatch;
  const changedFromInherited = !sameLineup(inherited, entries) || (own.canChooseSide && side !== currentSide);

  const problemText = problem ? t(`teamWorkspace.confirmation.problem.${problem}`) : null;

  const setPlayer = (position: PlayerPosition, playerId: string) => {
    setDraft((d) => {
      const next = { ...d, [position]: playerId || null };
      // A player can only hold one position: clear the slot they came from.
      if (playerId) for (const p of PLAYER_POSITIONS) if (p !== position && next[p] === playerId) next[p] = null;
      return next;
    });
    setDirty(true);
  };

  const resetToCurrent = () => {
    setDraft(toDraft(inherited));
    setSide(currentSide);
    setDirty(true);
  };

  const onSave = () =>
    save.mutate(
      { windowId: cw.id, side: sideToSend, lineup: entries },
      {
        onSuccess: () => {
          setDirty(false);
          toast.success(t('teamWorkspace.confirmation.saved'));
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );

  const statusBadge = (status: typeof own.status) => <Badge tone={TEAM_CONFIRMATION_TONE[status]}>{labels.teamConfirmationStatus(status)}</Badge>;

  let header: ReactNode;
  if (isOpen) {
    header = (
      <div className="tw-confirm__timer">
        <Countdown timer={cw.timer} receivedAt={receivedAt} size="lg" label={t('teamWorkspace.confirmation.timeLeft')} showBar />
      </div>
    );
  } else {
    header = (
      <Alert tone={timedOut ? 'danger' : 'info'}>
        {timedOut ? t('teamWorkspace.confirmation.expired') : t('teamWorkspace.confirmation.closed')}
        {cw.closeReason ? ` · ${labels.closeReason(cw.closeReason)}` : ''}
      </Alert>
    );
  }

  return (
    <Card
      title={t('teamWorkspace.confirmation.title', { number: game.gameNumber })}
      subtitle={t('teamWorkspace.confirmation.subtitle')}
      actions={
        <>
          {statusBadge(own.status)}
          <Badge tone={cw.status === 'Open' ? 'info' : 'neutral'}>{labels.windowStatus(cw.status)}</Badge>
        </>
      }
    >
      <div className="stack">
        {header}

        {confirmed && (
          <div className="tw-confirmed" role="status">
            <span className="tw-confirmed__icon" aria-hidden="true">
              ✓
            </span>
            <div>
              <div className="tw-confirmed__title">{t('teamWorkspace.confirmation.confirmedTitle')}</div>
              <div className="muted">
                {t('teamWorkspace.confirmation.confirmedAt', { time: fmt.dateTime(own.confirmedAt) })}
                {own.refereeAssisted ? ` · ${t('teamWorkspace.confirmation.assisted')}` : ''}
              </div>
            </div>
          </div>
        )}

        {timedOut && <Alert tone="warning">{t('teamWorkspace.confirmation.timedOutHint')}</Alert>}

        {/* ---------------------------------------------------------- Side */}
        <section className="stack-sm">
          <h3 className="tw-section-title">{t('teamWorkspace.confirmation.side')}</h3>
          {confirmed ? (
            <div className="row">
              <SideBadge side={own.confirmedSide ?? currentSide} long />
              {!own.confirmedSide && <span className="subtle">{t('teamWorkspace.confirmation.sideUnchanged')}</span>}
            </div>
          ) : own.canChooseSide ? (
            <>
              <div className="tw-side-choice" role="radiogroup" aria-label={t('teamWorkspace.confirmation.side')}>
                {(['Blue', 'Red'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={side === value}
                    disabled={!editable}
                    className={`tw-side-choice__option tw-side-choice__option--${value.toLowerCase()}${side === value ? ' is-selected' : ''}`}
                    onClick={() => {
                      setSide(value);
                      setDirty(true);
                    }}
                  >
                    {labels.side(value)}
                    {currentSide === value && <span className="tw-side-choice__current">{t('teamWorkspace.confirmation.currentSide')}</span>}
                  </button>
                ))}
              </div>
              <div className="subtle">{t('teamWorkspace.confirmation.sideChooserHint')}</div>
            </>
          ) : (
            <div className="row">
              <SideBadge side={currentSide} long />
              <span className="subtle">
                {game.sideChooserTeamId && game.sideChooserTeamId !== teamId
                  ? t('teamWorkspace.confirmation.opponentChoosesSide', { team: teamName(match, game.sideChooserTeamId) })
                  : t('teamWorkspace.confirmation.noSideChoice')}
              </span>
            </div>
          )}
        </section>

        {/* ---------------------------------------------------------- Lineup / substitutions */}
        <section className="stack-sm">
          <div className="row-between">
            <h3 className="tw-section-title">{t('teamWorkspace.confirmation.lineup')}</h3>
            {editable && (
              <Button size="sm" variant="ghost" icon="refresh" onClick={resetToCurrent}>
                {t('teamWorkspace.confirmation.resetToCurrent')}
              </Button>
            )}
          </div>
          {confirmed ? (
            <LineupView lineup={own.confirmedLineup ?? inherited} playerNames={names} longPositions />
          ) : (
            <>
              <table className="tw-lineup-editor">
                <thead>
                  <tr>
                    <th>{t('matches.lineup.position')}</th>
                    <th>{t('teamWorkspace.confirmation.currentPlayer')}</th>
                    <th>{t('teamWorkspace.confirmation.nextPlayer')}</th>
                  </tr>
                </thead>
                <tbody>
                  {PLAYER_POSITIONS.map((position) => {
                    const current = inherited.find((l) => l.position === position)?.playerId ?? null;
                    const selected = draft[position];
                    const changed = selected !== current;
                    const options = optionsForPosition(position, inherited, players);
                    return (
                      <tr key={position} className={changed ? 'tw-lineup-editor__row--changed' : undefined}>
                        <td className="tw-lineup-editor__pos">{labels.position(position)}</td>
                        <td>{current ? (names[current] ?? '?') : '—'}</td>
                        <td>
                          <Select
                            aria-label={labels.position(position)}
                            value={selected ?? ''}
                            disabled={!editable}
                            onChange={(e) => setPlayer(position, e.target.value)}
                            options={[
                              { value: '', label: t('teamWorkspace.confirmation.choosePlayer') },
                              ...options.map((p) => ({
                                value: p.playerId,
                                label: [
                                  p.name,
                                  p.playerId === current ? t('teamWorkspace.confirmation.continuing') : null,
                                  p.suspended
                                    ? t('teamWorkspace.confirmation.suspended')
                                    : p.eligible === false
                                      ? t('teamWorkspace.confirmation.ineligible')
                                      : p.inRoster === false
                                        ? t('teamWorkspace.confirmation.notInRoster')
                                        : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · '),
                                disabled: !!p.suspended || p.eligible === false || p.inRoster === false,
                              })),
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="subtle">{t('teamWorkspace.confirmation.swapRule')}</div>
              {rosterError ? <ErrorAlert error={rosterError} /> : null}
            </>
          )}
        </section>

        {/* ---------------------------------------------------------- Limits */}
        {!confirmed && (
          <div className="tw-subs">
            <span>
              {t('teamWorkspace.confirmation.subsThisGame', { n: subs })}
              {perGame !== null && ` / ${perGame}`}
            </span>
            <span>
              {t('teamWorkspace.confirmation.subsMatch', { n: countedBefore + subs })}
              {perMatch !== null ? ` / ${perMatch}` : ` · ${t('teamWorkspace.confirmation.unlimited')}`}
            </span>
          </div>
        )}
        {!confirmed && (overGame || overMatch) && (
          <Alert tone="danger">{overGame ? t('errors.SUBSTITUTION_LIMIT_PER_GAME') : t('errors.SUBSTITUTION_LIMIT_PER_MATCH')}</Alert>
        )}
        {!confirmed && editable && problemText && <Alert tone="warning">{problemText}</Alert>}

        {/* ---------------------------------------------------------- Actions */}
        {editable && (
          <div className="tw-confirm__actions">
            <div className="subtle">
              {dirty ? t('teamWorkspace.confirmation.unsaved') : own.pendingLineup || own.pendingSide ? t('teamWorkspace.confirmation.savedPrivately') : null}
            </div>
            <div className="row">
              <Button icon="file" loading={save.isPending} onClick={onSave}>
                {t('teamWorkspace.confirmation.saveSelection')}
              </Button>
              <Button
                variant="primary"
                icon="lock"
                disabled={!!problem || overGame || overMatch}
                onClick={() => setConfirmOpen(true)}
                className="tw-confirm__button"
              >
                {t('teamWorkspace.confirmation.confirm')}
              </Button>
            </div>
          </div>
        )}
        {isOpen && !canAct && !confirmed && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}

        {/* ---------------------------------------------------------- Opponent status (public) */}
        {opponent && (
          <div className="tw-opponent-status">
            <span className="muted">{t('teamWorkspace.confirmation.opponent', { team: teamName(match, opponentId) })}</span>
            {statusBadge(opponent.status)}
            {opponent.status === 'Confirmed' && opponent.confirmedSide && <SideBadge side={opponent.confirmedSide} long />}
          </div>
        )}
      </div>

      <PasswordDialog
        open={confirmOpen}
        title={t('teamWorkspace.confirmation.confirmTitle', { number: game.gameNumber })}
        message={t('teamWorkspace.confirmation.confirmMessage')}
        confirmLabel={t('teamWorkspace.confirmation.confirm')}
        requirePassword={requirePassword}
        onClose={() => setConfirmOpen(false)}
        onFailed={(e) => toast.error(errorText(e))}
        onSubmit={async (password) => {
          await confirm.mutateAsync({ windowId: cw.id, password: requirePassword ? password : null, side: sideToSend, lineup: entries });
          setDirty(false);
          toast.success(t('teamWorkspace.confirmation.confirmedToast'));
        }}
      >
        <div className="tw-confirm-summary">
          {own.canChooseSide && (
            <div className="row">
              <span className="muted">{t('teamWorkspace.confirmation.side')}:</span>
              <SideBadge side={side ?? currentSide} long />
            </div>
          )}
          <LineupView
            lineup={entries}
            playerNames={Object.fromEntries(players.map((p) => [p.playerId, p.name]))}
            replacements={Object.fromEntries(
              Object.entries(lineupSubstitutions(inherited, entries)).map(([inId, outId]) => [inId, players.find((p) => p.playerId === outId)?.name ?? '?']),
            )}
          />
          <div className="subtle">
            {changedFromInherited ? t('teamWorkspace.confirmation.withChanges', { n: subs }) : t('teamWorkspace.confirmation.noChanges')}
          </div>
          <Alert tone="warning">{t('teamWorkspace.confirmation.finalWarning')}</Alert>
        </div>
      </PasswordDialog>
    </Card>
  );
}
