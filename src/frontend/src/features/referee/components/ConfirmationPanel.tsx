import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import {
  Countdown,
  LineupView,
  SideBadge,
  TEAM_CONFIRMATION_TONE,
  TeamLogo,
  matchesApi,
  sideOf,
  teamLogo,
  teamName,
  useMatchLabels,
  type DraftSide,
  type Guid,
  type LiveGame,
  type LiveSnapshot,
  type RefereeAssistRequest,
  type TeamConfirmationView,
  type TimerControlRequest,
  useMatchRosters,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { countSubstitutions, lineupFromEntries, lineupToEntries, validateLineup, type CommandGates, type LineupDraft } from '../logic';
import { useGateText } from './CommandButton';
import { LineupEditor, SideSelect } from './LineupEditor';
import { TimerControls } from './TimerControls';

export interface ConfirmationPanelProps {
  snapshot: LiveSnapshot;
  game: LiveGame;
  gates: CommandGates;
  receivedAt: number;
  playerNames: Record<Guid, string>;
}

/**
 * Confirmation Window of the next game (§25–§27.1): both teams' status, server-time countdown, timer controls
 * with reason, Referee Assist (Case 1) for a team that has not confirmed.
 */
export function ConfirmationPanel({ snapshot, game, gates, receivedAt, playerNames }: ConfirmationPanelProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const gateText = useGateText();
  const m = snapshot.match;
  const window = snapshot.confirmation;
  const [assistTeam, setAssistTeam] = useState<TeamConfirmationView | null>(null);
  const timerCmd = useRefereeCommand(m.id, (body: TimerControlRequest) => matchesApi.controlConfirmationTimer(window!.id, body));

  if (!window || window.gameId !== game.id) return null;
  const open = window.status === 'Open';
  const ordered = [...window.teams].sort((a, b) => (a.teamId === m.teamAId ? -1 : b.teamId === m.teamAId ? 1 : 0));

  return (
    <Card
      title={t('referee.confirmation.title', { game: game.gameNumber })}
      actions={<Badge tone={open ? 'warning' : 'neutral'}>{labels.windowStatus(window.status)}</Badge>}
    >
      <div className="stack-sm">
        <Countdown timer={window.timer} receivedAt={receivedAt} size="lg" label={t('referee.confirmation.timer')} showBar />
        {!open && window.closeReason && <div className="subtle">{labels.closeReason(window.closeReason)}</div>}
        {ordered.map((tc) => {
          const name = teamName(m, tc.teamId);
          const plannedSide = sideOf(game, tc.teamId);
          return (
            <div key={tc.teamId} className="ref-confirm-team">
              <div className="row-between" style={{ gap: 6 }}>
                <span className="row" style={{ gap: 6, minWidth: 0 }}>
                  <TeamLogo src={teamLogo(m, tc.teamId)} name={name} size={24} />
                  <strong className="ref-ellipsis">{name}</strong>
                  <SideBadge side={plannedSide} />
                </span>
                <Badge tone={TEAM_CONFIRMATION_TONE[tc.status]}>{labels.teamConfirmationStatus(tc.status)}</Badge>
              </div>
              <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                {tc.canChooseSide && <Badge tone="info">{t('referee.confirmation.sideChooser')}</Badge>}
                {tc.refereeAssisted && <Badge tone="primary">{t('referee.confirmation.assisted')}</Badge>}
                {tc.confirmedSide && <Badge>{t('referee.confirmation.chose', { side: labels.sideShort(tc.confirmedSide) })}</Badge>}
                {tc.confirmedAt && <span className="subtle">{fmt.dateTime(tc.confirmedAt)}</span>}
              </div>
              {tc.status === 'Confirmed' && tc.confirmedLineup && (
                <details className="ref-details">
                  <summary>{t('referee.confirmation.confirmedLineup')}</summary>
                  <LineupView lineup={tc.confirmedLineup} playerNames={playerNames} />
                </details>
              )}
              {tc.status === 'Pending' && open && (
                <Button
                  size="sm"
                  icon="user"
                  disabled={!gates.assist.ok}
                  title={gateText(gates.assist) ?? t('referee.confirmation.assistHint')}
                  onClick={() => setAssistTeam(tc)}
                  style={{ marginTop: 6 }}
                >
                  {t('referee.confirmation.assist')}
                </Button>
              )}
            </div>
          );
        })}
        {open && (
          <TimerControls
            timer={window.timer}
            gate={gates.confirmationTimer}
            timerName={t('referee.confirmation.timer')}
            warnings={{ EndEarly: t('referee.confirmation.endEarlyWarning') }}
            onSubmit={(body) => timerCmd.mutateAsync(body)}
          />
        )}
        {!open && <div className="subtle">{t('referee.confirmation.closedHint')}</div>}
      </div>
      <AssistDialog snapshot={snapshot} game={game} windowId={window.id} team={assistTeam} onClose={() => setAssistTeam(null)} />
    </Card>
  );
}

/** Referee Override Case 1 (§27.1): enter side / lineup for a team that has not confirmed yet; reason required. */
function AssistDialog({
  snapshot,
  game,
  windowId,
  team,
  onClose,
}: {
  snapshot: LiveSnapshot;
  game: LiveGame;
  windowId: Guid;
  team: TeamConfirmationView | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const m = snapshot.match;
  const roster = useMatchRosters(m.id);
  const teamId = team?.teamId ?? '';
  const planned = lineupFromEntries(game.plannedLineups[teamId]);
  const [side, setSide] = useState<DraftSide | null>(null);
  const [lineup, setLineup] = useState<LineupDraft>(planned);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const assist = useRefereeCommand(m.id, (body: RefereeAssistRequest) => matchesApi.assist(windowId, body), 'referee.toast.assisted');

  useEffect(() => {
    if (!team) return;
    setSide(null);
    setLineup(lineupFromEntries(game.plannedLineups[team.teamId]));
    setReason('');
    setTouched(false);
    setError(null);
    // Reset only when opened for a team (snapshot refetches must not wipe the form).
  }, [team]);

  const teamRoster = roster.byTeam[teamId] ?? [];
  const lineupError = validateLineup(lineup, teamRoster, planned);
  const subs = countSubstitutions(planned, lineup);
  const reasonMissing = reason.trim() === '';

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (!team || lineupError || reasonMissing || assist.isPending) return;
    setError(null);
    try {
      await assist.submit({ teamId: team.teamId, side: team.canChooseSide ? side : null, lineup: lineupToEntries(lineup), reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={!!team}
      size="lg"
      title={t('referee.assist.title', { team: teamName(m, teamId), game: game.gameNumber })}
      onClose={onClose}
      busy={assist.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={assist.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={assist.isPending} onClick={() => void submit()}>
            {t('referee.assist.submit')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Alert tone="info">{t('referee.assist.info')}</Alert>
        {team?.canChooseSide ? (
          <SideSelect
            label={t('referee.assist.side')}
            value={side}
            onChange={setSide}
            allowKeep
            keepLabel={t('referee.assist.keepSide', { side: labels.sideShort(sideOf(game, teamId)) })}
          />
        ) : (
          <div className="subtle">{t('referee.assist.noSideRight')}</div>
        )}
        <LineupEditor
          title={t('referee.assist.lineup')}
          roster={teamRoster}
          value={lineup}
          onChange={setLineup}
          previous={planned}
          error={lineupError ? t(`errors.${lineupError}`) : null}
        />
        {subs > 0 && <div className="subtle">{t('referee.lineup.substitutions', { count: subs })}</div>}
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
          error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
          required
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
