import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, ErrorAlert, Modal, TextArea } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';
import { useFormat } from '@/i18n/helpers';
import {
  Countdown,
  LineupView,
  OVERRIDE_STATUS_TONE,
  TeamChoice,
  matchesApi,
  sideOf,
  teamConfirmation,
  teamName,
  useMatchLabels,
  useMatchOverrides,
  type CreateOverrideRequest,
  type DraftSide,
  type Guid,
  type LiveGame,
  type LiveSnapshot,
  type OverrideData,
  type PendingOverrideView,
  useMatchRosters,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { countSubstitutions, lineupFromEntries, lineupToEntries, sameLineup, validateLineup, type Gate, type LineupDraft } from '../logic';
import { LineupEditor, SideSelect } from './LineupEditor';

/** Pending Referee Override (Case 2, §27.2) with its countdown + cancel, and the override history of the match. */
export function OverridePanel({
  snapshot,
  receivedAt,
  playerNames,
  canCancel,
}: {
  snapshot: LiveSnapshot;
  receivedAt: number;
  playerNames: Record<Guid, string>;
  canCancel: boolean;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const fmt = useFormat();
  const m = snapshot.match;
  const history = useMatchOverrides(m.id);
  const [cancelling, setCancelling] = useState<PendingOverrideView | null>(null);
  const cancel = useRefereeCommand(m.id, (args: { id: Guid; reason: string }) => matchesApi.cancelOverride(args.id, args.reason), 'referee.override.cancelled');
  const resolved = (history.data ?? []).filter((o) => o.status !== 'Pending');

  if (snapshot.pendingOverrides.length === 0 && resolved.length === 0) return null;

  const describe = (data: OverrideData, targetTeamId: Guid) => (
    <div className="stack-sm">
      <div className="subtle">
        {labels.sideShort(sideOf(data, targetTeamId))} · {teamName(m, targetTeamId)}
      </div>
      <LineupView lineup={data.lineup} playerNames={playerNames} />
    </div>
  );

  return (
    <Card title={t('referee.override.title')}>
      <div className="stack-sm">
        {snapshot.pendingOverrides.map((o) => (
          <div key={o.id} className="ref-override">
            <div className="row-between" style={{ gap: 6, flexWrap: 'wrap' }}>
              <strong>{t('referee.override.pendingFor', { team: teamName(m, o.targetTeamId) })}</strong>
              <Badge tone="warning">{labels.overrideStatus('Pending')}</Badge>
            </div>
            <div className="subtle">{t('referee.override.waitingFor', { team: teamName(m, o.opponentTeamId) })}</div>
            <Countdown timer={o.timer} receivedAt={receivedAt} label={t('referee.override.timer')} showBar />
            <div className="subtle">{o.reason}</div>
            <div className="ref-grid-2">
              <div>
                <div className="gbp__section-title">{t('referee.override.previous')}</div>
                {describe(o.previous, o.targetTeamId)}
              </div>
              <div>
                <div className="gbp__section-title">{t('referee.override.proposed')}</div>
                {describe(o.proposed, o.targetTeamId)}
              </div>
            </div>
            <Button size="sm" variant="danger-ghost" icon="x" disabled={!canCancel} onClick={() => setCancelling(o)}>
              {t('referee.override.cancel')}
            </Button>
          </div>
        ))}
        {resolved.length > 0 && (
          <details className="ref-details">
            <summary>{t('referee.override.history', { count: resolved.length })}</summary>
            <ul className="ref-history">
              {resolved.map((o) => (
                <li key={o.id}>
                  <Badge tone={OVERRIDE_STATUS_TONE[o.status]}>{labels.overrideStatus(o.status)}</Badge>{' '}
                  {labels.gameNumber(o.gameNumber)} · {teamName(m, o.targetTeamId)} · {fmt.dateTime(o.requestedAt)}
                  <div className="subtle">{o.reason}</div>
                  {o.responseNote && <div className="subtle">{t('referee.override.note', { note: o.responseNote })}</div>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <ConfirmDialog
        open={!!cancelling}
        title={t('referee.override.cancelTitle')}
        message={t('referee.override.cancelMessage')}
        confirmLabel={t('referee.override.cancel')}
        onClose={() => setCancelling(null)}
        onConfirm={(reason) => cancel.submit({ id: cancelling!.id, reason })}
      />
    </Card>
  );
}

/** Create a Referee Override (Case 2): change side and/or lineup of a team after it confirmed or after the deadline. */
export function CreateOverrideDialog({
  open,
  onClose,
  snapshot,
  game,
  gate,
}: {
  open: boolean;
  onClose: () => void;
  snapshot: LiveSnapshot;
  game: LiveGame;
  gate: Gate;
}) {
  const { t } = useTranslation();
  const m = snapshot.match;
  const roster = useMatchRosters(m.id);
  const [target, setTarget] = useState<Guid>(m.teamAId);
  const [side, setSide] = useState<DraftSide | null>(null);
  const [lineup, setLineup] = useState<LineupDraft>(() => lineupFromEntries(game.plannedLineups[m.teamAId]));
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { hasPermission } = useAuth();
  const canApplyNow = hasPermission(Permissions.MatchesOverrideWithoutAcceptance);
  const [applyNow, setApplyNow] = useState(false);
  const send = useRefereeCommand(m.id, (body: CreateOverrideRequest) => matchesApi.createOverride(m.id, body), 'referee.override.created');
  const apply = useRefereeCommand(m.id, (body: CreateOverrideRequest) => matchesApi.createOverride(m.id, body), 'referee.override.applied');
  const create = applyNow ? apply : send;

  // First team that can be overridden (confirmed / timed out / window closed).
  const window = snapshot.confirmation?.gameId === game.id ? snapshot.confirmation : null;
  const needsAssist = (teamId: Guid) => window?.status === 'Open' && teamConfirmation(snapshot, teamId)?.status === 'Pending';

  useEffect(() => {
    if (!open) return;
    const first = [m.teamAId, m.teamBId].find((id) => !needsAssist(id)) ?? m.teamAId;
    setTarget(first);
    setSide(null);
    setLineup(lineupFromEntries(game.plannedLineups[first]));
    setReason('');
    setApplyNow(false);
    setTouched(false);
    setError(null);
    // Reset when the dialog opens.
  }, [open]);

  const planned = lineupFromEntries(game.plannedLineups[target]);
  const teamRoster = roster.byTeam[target] ?? [];
  const lineupError = validateLineup(lineup, teamRoster, planned);
  const unchanged = side === null && sameLineup(planned, lineup);
  const reasonMissing = reason.trim() === '';
  const assistFirst = needsAssist(target);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (!gate.ok || assistFirst || lineupError || unchanged || reasonMissing || create.isPending) return;
    setError(null);
    try {
      await create.submit({
        gameId: game.id,
        targetTeamId: target,
        targetTeamSide: side,
        lineup: sameLineup(planned, lineup) ? null : lineupToEntries(lineup),
        reason: reason.trim(),
        applyImmediately: canApplyNow && applyNow,
      });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={t('referee.override.createTitle', { game: game.gameNumber })}
      onClose={onClose}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant={applyNow ? 'danger' : 'primary'} loading={create.isPending} disabled={!gate.ok || assistFirst} onClick={() => void submit()}>
            {applyNow ? t('referee.override.submitApply') : t('referee.override.submit')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        {applyNow ? <Alert tone="warning">{t('referee.override.applyNowHint')}</Alert> : <Alert tone="info">{t('referee.override.info')}</Alert>}
        <TeamChoice
          label={t('referee.override.target')}
          match={m}
          value={target}
          sideOfTeam={(id) => sideOf(game, id)}
          onChange={(id) => {
            if (!id || id === target) return;
            setTarget(id);
            setSide(null);
            setLineup(lineupFromEntries(game.plannedLineups[id]));
          }}
        />
        {assistFirst && <Alert tone="warning">{t('errors.OVERRIDE_USE_ASSIST_BEFORE_CONFIRMATION')}</Alert>}
        <SideSelect
          label={t('referee.override.side')}
          value={side}
          onChange={setSide}
          allowKeep
          current={sideOf(game, target)}
          opponentName={teamName(m, target === m.teamAId ? m.teamBId : m.teamAId)}
        />
        <LineupEditor
          title={t('referee.override.lineup')}
          roster={teamRoster}
          value={lineup}
          onChange={setLineup}
          previous={planned}
          error={lineupError ? t(`errors.${lineupError}`) : null}
        />
        {countSubstitutions(planned, lineup) > 0 && (
          <div className="subtle">{t('referee.lineup.substitutions', { count: countSubstitutions(planned, lineup) })}</div>
        )}
        {touched && unchanged && <div className="field__error">{t('referee.override.nothingChanged')}</div>}
        {canApplyNow && (
          <Checkbox
            className="ref-apply-now"
            label={t('referee.override.applyNow')}
            checked={applyNow}
            disabled={create.isPending}
            onChange={(e) => setApplyNow(e.target.checked)}
          />
        )}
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
