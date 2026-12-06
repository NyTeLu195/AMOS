import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, ErrorAlert, Modal, Select, SignaturePad, useToast } from '@/components/ui';
import {
  Countdown,
  LineupView,
  PLAYER_POSITIONS,
  SideBadge,
  SideChoice,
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
  substitutionBaseline,
  toDraft,
  toEntries,
  type LineupDraft,
} from '../lineup';
import { receivedSide, useSignReceivedSide } from '../receivedSide';
import { PasswordDialog } from './PasswordDialog';
import { InChip, OutChip, SwapLine } from './SwapChips';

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
  /** Another popup of the room is open (override, opponent notices): do not open the form over it. */
  suspended?: boolean;
  /** Reports whether one of this panel's popups is open (the room shows one popup at a time). */
  onPopupChange?: (open: boolean) => void;
}

type Step = 'closed' | 'form' | 'password';

/**
 * Confirmation Window for the Team (§24–§26). On the page: a compact status bar (timer, own / opponent state, button).
 * The form is a popup — opened by itself once when the window opens — with the optional side choice, the
 * substitutions editor (continuing players keep their position, bench/returning players any position, limits), private
 * Save selection (repeatable) and ONE Confirm button, followed by the password popup; then read-only "Confirmed".
 * Signatures (ADR-049/053): the team choosing the side signs its choice with Confirm. The team receiving the side
 * confirms only its lineup; it signs the side ("Ký nhận màu") in the same popup when the opponent has chosen already,
 * otherwise in a separate step once it has (opponent notice, or the button on the bar).
 */
export function ConfirmationPanel({ snapshot, teamId, receivedAt, canAct, roster, rosterNames, rosterError, suspended, onPopupChange }: ConfirmationPanelProps) {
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
  /** Every known name: snapshot lineups, roster (bench players), earlier lineups of the match. */
  const allNames = useMemo(() => ({ ...Object.fromEntries(players.map((p) => [p.playerId, p.name])), ...names }), [players, names]);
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

  // ---------------------------------------------------------------- popups
  const [step, setStep] = useState<Step>('closed');
  const confirmedRef = useRef(false);
  const autoOpened = useRef<string | null>(null);
  const canEditNow = !!cw && cw.status === 'Open' && match.status === 'InProgress' && own?.status === 'Pending' && canAct && !countdown.isElapsed;
  useEffect(() => {
    onPopupChange?.(step !== 'closed');
  }, [step, onPopupChange]);
  // Open the form by itself once per window while the team still has to confirm.
  useEffect(() => {
    if (!cw || !canEditNow || suspended || autoOpened.current === cw.id) return;
    autoOpened.current = cw.id;
    setStep((s) => (s === 'closed' ? 'form' : s));
  }, [cw?.id, canEditNow, suspended]);
  // Confirmed from another device / by the referee, or the window closed: the editable form goes away.
  useEffect(() => {
    if (step === 'form' && !canEditNow && own?.status === 'Pending') setStep('closed');
  }, [canEditNow, step, own?.status]);

  const save = useMatchCommand(match.id, (body: { windowId: Guid; side: DraftSide | null; lineup: ReturnType<typeof toEntries> }) =>
    matchesApi.saveSelection(body.windowId, { side: body.side, lineup: body.lineup }),
  );
  // §25.1 password re-authentication, unless the match settings turn it off (default on).
  const requirePassword = snapshot.settings?.teamConfirmationPassword ?? true;
  // Camp selection signature, shown on the Match Report (ADR-049); required when the match settings say so.
  const requireSignature = snapshot.settings?.campSignatureRequired ?? false;
  const [signature, setSignature] = useState<string | null>(null);
  const received = receivedSide(snapshot, teamId);
  /** Confirm carries the signature: always for the chooser (or nobody chooses), for the receiver once the side is known. */
  const signWithConfirm = !received || (received.chosen && !received.signed);
  const signReceived = useSignReceivedSide(match.id);
  /** Separate "Ký nhận màu" after confirming the lineup (the notice was acknowledged elsewhere, or closed). */
  const [signingSide, setSigningSide] = useState(false);
  const [sideSignature, setSideSignature] = useState<string | null>(null);
  const confirm = useMatchCommand(
    match.id,
    (body: { windowId: Guid; password: string | null; side: DraftSide | null; lineup: ReturnType<typeof toEntries>; signature: string | null }) =>
      matchesApi.confirm(body.windowId, { password: body.password, side: body.side, lineup: body.lineup, signature: body.signature }),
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

  const problemText = problem ? t(`teamWorkspace.confirmation.problem.${problem}`) : null;

  // ---------------------------------------------------------------- what the team gets: side + players in / out
  const shownSide = confirmed ? (own.confirmedSide ?? currentSide) : editable ? (side ?? currentSide) : currentSide;
  const shownLineup = confirmed ? (own.confirmedLineup ?? inherited) : entries;
  const swaps = Object.entries(lineupSubstitutions(confirmed ? baseline : inherited, shownLineup))
    .map(([inId, outId]) => ({ inId, outId, position: shownLineup.find((l) => l.playerId === inId)!.position }))
    .sort((a, b) => PLAYER_POSITIONS.indexOf(a.position) - PLAYER_POSITIONS.indexOf(b.position));
  const nameOf = (id: Guid) => allNames[id] ?? '?';
  const chooserName = teamName(match, opponentId);
  /** Receiver before the opponent chose: the side is not known yet. */
  const sideWaiting = !!received && !received.chosen && !confirmed;
  const sideView = sideWaiting ? (
    <span className="tw-brief__none">{t('teamWorkspace.confirmation.sideWaiting', { team: chooserName })}</span>
  ) : (
    <span className="tw-brief__value">
      <SideBadge side={shownSide} long size="lg" />
      {/* The side is a choice (never a "switch"): tag it when this team is the one choosing. */}
      {own.canChooseSide && <span className="tw-brief__tag">{t('teamWorkspace.confirmation.sideChosen')}</span>}
    </span>
  );
  const swapsView =
    swaps.length === 0 ? (
      <span className="tw-brief__none">{t('teamWorkspace.confirmation.noSubs')}</span>
    ) : (
      <span className="tw-swaps">
        {swaps.map((s) => (
          <SwapLine key={s.inId} position={s.position} playerIn={nameOf(s.inId)} playerOut={nameOf(s.outId)} />
        ))}
      </span>
    );
  /** At a glance: the side the team plays on and who comes in / goes out. */
  const brief = (
    <div className="tw-brief">
      <div className="tw-brief__item">
        <span className="tw-brief__label">{t('teamWorkspace.confirmation.yourSide')}</span>
        {sideView}
      </div>
      <div className="tw-brief__item">
        <span className="tw-brief__label">{t('teamWorkspace.confirmation.changes')}</span>
        {swapsView}
      </div>
    </div>
  );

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

  const opponentState = opponent && (
    <span className="tw-confirm-bar__item">
      <span className="muted">{t('teamWorkspace.confirmation.opponent', { team: teamName(match, opponentId) })}</span>
      {statusBadge(opponent.status)}
      {opponent.status === 'Confirmed' && opponent.confirmedSide && <SideBadge side={opponent.confirmedSide} long />}
    </span>
  );

  let stateLine: ReactNode;
  if (isOpen && !confirmed) {
    stateLine = <Countdown timer={cw.timer} receivedAt={receivedAt} size="lg" label={t('teamWorkspace.confirmation.timeLeft')} showBar />;
  } else if (confirmed) {
    stateLine = (
      <span className="tw-confirm-bar__done">
        ✓ {t('teamWorkspace.confirmation.confirmedTitle')}
        {own.confirmedAt ? ` · ${fmt.dateTime(own.confirmedAt)}` : ''}
        {own.refereeAssisted ? ` · ${t('teamWorkspace.confirmation.assisted')}` : ''}
      </span>
    );
  } else {
    stateLine = (
      <span className={`tw-confirm-bar__closed${timedOut ? ' tw-confirm-bar__closed--danger' : ''}`}>
        {timedOut ? t('teamWorkspace.confirmation.expired') : t('teamWorkspace.confirmation.closed')}
        {cw.closeReason ? ` · ${labels.closeReason(cw.closeReason)}` : ''}
      </span>
    );
  }

  /** Popup body: side, lineup, limits, alerts. */
  const form = (
    <div className="stack">
      {editable && (
        <p className="subtle" style={{ margin: 0 }}>
          {t('teamWorkspace.confirmation.subtitle')}
        </p>
      )}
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
      {isOpen && !confirmed && (
        <div className="tw-confirm__timer">
          <Countdown timer={cw.timer} receivedAt={receivedAt} size="lg" label={t('teamWorkspace.confirmation.timeLeft')} showBar />
        </div>
      )}
      {brief}

      {/* ---------------------------------------------------------- Side */}
      <section className="stack-sm">
        <h3 className="tw-section-title">{t('teamWorkspace.confirmation.side')}</h3>
        {confirmed ? (
          <div className="row">
            <SideBadge side={own.confirmedSide ?? currentSide} long size="lg" />
            {!own.confirmedSide && <span className="subtle">{t('teamWorkspace.confirmation.sideUnchanged')}</span>}
          </div>
        ) : own.canChooseSide ? (
          <>
            <SideChoice
              aria-label={t('teamWorkspace.confirmation.side')}
              size="lg"
              value={side}
              current={currentSide}
              opponentName={teamName(match, teamId === match.teamAId ? match.teamBId : match.teamAId)}
              disabled={!editable}
              onChange={(value) => {
                if (!value) return;
                setSide(value);
                setDirty(true);
              }}
            />
            <div className="subtle">{t('teamWorkspace.confirmation.sideChooserHint')}</div>
          </>
        ) : received ? (
          received.chosen ? (
            <Alert tone="info">
              <div className="row">
                <SideBadge side={currentSide} long size="lg" />
                <span>{t('teamWorkspace.confirmation.sideReceived', { team: chooserName })}</span>
              </div>
            </Alert>
          ) : (
            <div className="subtle">{t('teamWorkspace.confirmation.sideReceiveLater', { team: chooserName })}</div>
          )
        ) : (
          <div className="row">
            <SideBadge side={currentSide} long size="lg" />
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
          <LineupView lineup={shownLineup} playerNames={allNames} replacements={Object.fromEntries(swaps.map((s) => [s.inId, nameOf(s.outId)]))} />
        ) : (
          <>
            <table className="tw-lineup-editor">
              <thead>
                <tr>
                  <th>{t('matches.lineup.position')}</th>
                  <th>{t('teamWorkspace.confirmation.currentPlayer')}</th>
                  <th>{t('teamWorkspace.confirmation.nextPlayer', { number: game.gameNumber })}</th>
                </tr>
              </thead>
              <tbody>
                {PLAYER_POSITIONS.map((position) => {
                  const current = inherited.find((l) => l.position === position)?.playerId ?? null;
                  const selected = draft[position];
                  const changed = selected !== current;
                  const goesOut = changed && !!current;
                  const comesIn = changed && !!selected;
                  const options = optionsForPosition(position, inherited, players);
                  return (
                    <tr key={position} className={changed ? 'tw-lineup-editor__row--changed' : undefined}>
                      <td className="tw-lineup-editor__pos">{labels.position(position)}</td>
                      <td>{!current ? '—' : goesOut ? <OutChip name={names[current] ?? '?'} /> : (names[current] ?? '?')}</td>
                      <td>
                        <div className={comesIn ? 'tw-pick tw-pick--in' : 'tw-pick'}>
                          {comesIn && <InChip />}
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
                        </div>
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
      {isOpen && !canAct && !confirmed && <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
      {opponentState && <div className="tw-opponent-status">{opponentState}</div>}
    </div>
  );

  const footer = editable ? (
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
          onClick={() => {
            confirmedRef.current = false;
            setSignature(null);
            setStep('password');
          }}
          className="tw-confirm__button"
        >
          {t('teamWorkspace.confirmation.confirm')}
        </Button>
      </div>
    </div>
  ) : (
    <Button onClick={() => setStep('closed')}>{t('common.close')}</Button>
  );

  return (
    <section className={`tw-confirm-bar${editable ? ' tw-confirm-bar--open' : ''}${confirmed ? ' tw-confirm-bar--done' : ''}`}>
      <div className="tw-confirm-bar__head">
        <span className="tw-confirm-bar__title">{t('teamWorkspace.confirmation.title', { number: game.gameNumber })}</span>
        {statusBadge(own.status)}
        <Badge tone={cw.status === 'Open' ? 'info' : 'neutral'}>{labels.windowStatus(cw.status)}</Badge>
      </div>
      <div className="tw-confirm-bar__body">
        <div className="tw-confirm-bar__state">{stateLine}</div>
        <span className="tw-confirm-bar__item">
          <span className="muted">{t('teamWorkspace.confirmation.yourSide')}:</span>
          {/* Unsaved / saved choice only while editable; otherwise the side that applies. */}
          {sideView}
        </span>
        {(editable || confirmed) && swaps.length > 0 && (
          <span className="tw-confirm-bar__item">
            <span className="muted">{t('teamWorkspace.confirmation.changes')}:</span>
            {swapsView}
          </span>
        )}
        {opponentState}
        {confirmed && received?.chosen && received.open && !received.signed && canAct && (
          <Button
            variant="primary"
            icon="edit"
            onClick={() => {
              setSideSignature(null);
              setSigningSide(true);
            }}
          >
            {t('teamWorkspace.notices.signAndAcknowledge')}
          </Button>
        )}
        <Button variant={editable ? 'primary' : undefined} icon={editable ? 'edit' : undefined} onClick={() => setStep('form')} className="tw-confirm-bar__open">
          {editable ? t('teamWorkspace.confirmation.openForm') : t('teamWorkspace.confirmation.viewDetails')}
        </Button>
      </div>
      {editable && (
        <div className="subtle">
          {dirty ? t('teamWorkspace.confirmation.unsaved') : own.pendingLineup || own.pendingSide ? t('teamWorkspace.confirmation.savedPrivately') : t('teamWorkspace.confirmation.formHint')}
        </div>
      )}

      <Modal open={step === 'form'} size="lg" title={t('teamWorkspace.confirmation.title', { number: game.gameNumber })} onClose={() => setStep('closed')} footer={footer}>
        {form}
      </Modal>

      <PasswordDialog
        open={step === 'password'}
        title={t('teamWorkspace.confirmation.confirmTitle', { number: game.gameNumber })}
        message={t('teamWorkspace.confirmation.confirmMessage')}
        confirmLabel={t('teamWorkspace.confirmation.confirm')}
        requirePassword={requirePassword}
        blocked={requireSignature && signWithConfirm && !signature}
        onClose={() => setStep(confirmedRef.current ? 'closed' : 'form')}
        onFailed={(e) => toast.error(errorText(e))}
        onSubmit={async (password) => {
          const signed = signWithConfirm ? signature : null;
          await confirm.mutateAsync({ windowId: cw.id, password: requirePassword ? password : null, side: sideToSend, lineup: entries, signature: signed });
          // The receiver signed the side here: its side notice is answered too (best effort, the notice stays otherwise).
          if (received && signed) void signReceived.mutateAsync({ gameId: game.id, gameNumber: game.gameNumber, signature: null }).catch(() => undefined);
          confirmedRef.current = true;
          setDirty(false);
          toast.success(t('teamWorkspace.confirmation.confirmedToast'));
        }}
      >
        <div className="tw-confirm-summary">
          {brief}
          <LineupView lineup={entries} playerNames={allNames} replacements={Object.fromEntries(swaps.map((s) => [s.inId, nameOf(s.outId)]))} />
          {signWithConfirm ? (
            <SignaturePad
              label={received ? t('teamWorkspace.notices.signLabel') : t('teamWorkspace.confirmation.signLabel')}
              hint={requireSignature ? t('teamWorkspace.confirmation.signHintRequired') : t('teamWorkspace.confirmation.signHintOptional')}
              invalid={requireSignature}
              height={160}
              onChange={setSignature}
            />
          ) : received && !received.chosen ? (
            <Alert tone="info">{t('teamWorkspace.confirmation.signLater', { team: chooserName })}</Alert>
          ) : null}
          <Alert tone="warning">{t('teamWorkspace.confirmation.finalWarning')}</Alert>
        </div>
      </PasswordDialog>

      <Modal
        open={signingSide && !!received}
        title={t('teamWorkspace.confirmation.signSideTitle', { number: game.gameNumber })}
        onClose={() => setSigningSide(false)}
        busy={signReceived.isPending}
        footer={
          <>
            <Button onClick={() => setSigningSide(false)} disabled={signReceived.isPending}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              icon="check"
              loading={signReceived.isPending}
              disabled={!sideSignature}
              onClick={() =>
                signReceived.mutate(
                  { gameId: game.id, gameNumber: game.gameNumber, signature: sideSignature },
                  {
                    onSuccess: () => {
                      setSigningSide(false);
                      toast.success(t('teamWorkspace.notices.sideSigned'));
                    },
                    onError: (e) => toast.error(errorText(e)),
                  },
                )
              }
            >
              {t('teamWorkspace.notices.signAndAcknowledge')}
            </Button>
          </>
        }
      >
        <div className="stack">
          <div className="row">
            <SideBadge side={currentSide} long size="lg" />
            <span>{t('teamWorkspace.confirmation.sideReceived', { team: chooserName })}</span>
          </div>
          {signingSide && <SignaturePad label={t('teamWorkspace.notices.signLabel')} height={200} onChange={setSideSignature} />}
        </div>
      </Modal>
    </section>
  );
}
