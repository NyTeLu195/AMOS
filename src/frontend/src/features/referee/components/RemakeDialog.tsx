import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Modal, Select, TextArea } from '@/components/ui';
import {
  REMAKE_TYPES,
  matchesApi,
  sideOf,
  useMatchLabels,
  type DraftSide,
  type Guid,
  type LiveAttempt,
  type LiveGame,
  type LiveSnapshot,
  type RemakeRequest,
  type RemakeType,
  type SideDecisionRequest,
  useMatchRosters,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { lineupFromEntries, lineupToEntries, lineupsOverlap, validateLineup, type LineupDraft } from '../logic';
import { LineupEditor, SideSelect } from './LineupEditor';

/** Remake (§29): Same Draft / New Draft keep sides + lineups; Full re-enters sides and both lineups. Reason required. */
export function RemakeDialog({
  open,
  onClose,
  snapshot,
  game,
  attempt,
}: {
  open: boolean;
  onClose: () => void;
  snapshot: LiveSnapshot;
  game: LiveGame;
  attempt: LiveAttempt;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const m = snapshot.match;
  const roster = useMatchRosters(m.id);
  const [type, setType] = useState<RemakeType>('NewDraft');
  const [side, setSide] = useState<DraftSide>('Blue');
  const [lineupA, setLineupA] = useState<LineupDraft>(() => lineupFromEntries(attempt.lineups[m.teamAId]));
  const [lineupB, setLineupB] = useState<LineupDraft>(() => lineupFromEntries(attempt.lineups[m.teamBId]));
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const remake = useRefereeCommand(m.id, (body: RemakeRequest) => matchesApi.remake(game.id, body), 'referee.remake.done');

  useEffect(() => {
    if (!open) return;
    setType('NewDraft');
    setSide(sideOf(attempt, m.teamAId) ?? 'Blue');
    setLineupA(lineupFromEntries(attempt.lineups[m.teamAId]));
    setLineupB(lineupFromEntries(attempt.lineups[m.teamBId]));
    setReason('');
    setTouched(false);
    setError(null);
    // Reset only when opened for an attempt (snapshot refetches must not wipe the form).
  }, [open, attempt.id]);

  const full = type === 'Full';
  const errA = full ? validateLineup(lineupA, roster.byTeam[m.teamAId] ?? []) : null;
  const errB = full ? validateLineup(lineupB, roster.byTeam[m.teamBId] ?? []) : null;
  const overlap = full && !errA && !errB && lineupsOverlap(lineupA, lineupB);
  const reasonMissing = reason.trim() === '';

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (errA || errB || overlap || reasonMissing || remake.isPending) return;
    setError(null);
    try {
      await remake.submit({
        type,
        reason: reason.trim(),
        teamASide: full ? side : null,
        teamALineup: full ? lineupToEntries(lineupA) : null,
        teamBLineup: full ? lineupToEntries(lineupB) : null,
      });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={open}
      size={full ? 'lg' : 'md'}
      title={t('referee.remake.title', { game: game.gameNumber, attempt: attempt.attemptNumber })}
      onClose={onClose}
      busy={remake.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={remake.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={remake.isPending} onClick={() => void submit()}>
            {t('referee.remake.submit')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="ref-choice" role="radiogroup">
          {REMAKE_TYPES.map((rt) => (
            <label key={rt} className={`ref-choice__option${type === rt ? ' is-active' : ''}`}>
              <input type="radio" name="remake-type" value={rt} checked={type === rt} onChange={() => setType(rt)} />
              <span>
                <strong>{labels.remakeType(rt)}</strong>
                <span className="subtle">{t(`referee.remake.describe.${rt}`)}</span>
              </span>
            </label>
          ))}
        </div>
        <Alert tone="warning">{t('referee.remake.warning')}</Alert>
        {full && (
          <>
            <SideSelect label={t('referee.prepare.teamASide', { team: m.teamAName })} value={side} onChange={(s) => s && setSide(s)} />
            <div className="ref-grid-2">
              <LineupEditor
                title={m.teamAName}
                side={side}
                roster={roster.byTeam[m.teamAId] ?? []}
                value={lineupA}
                onChange={setLineupA}
                error={errA ? t(`errors.${errA}`) : null}
              />
              <LineupEditor
                title={m.teamBName}
                side={side === 'Blue' ? 'Red' : 'Blue'}
                roster={roster.byTeam[m.teamBId] ?? []}
                value={lineupB}
                onChange={setLineupB}
                error={errB ? t(`errors.${errB}`) : null}
              />
            </div>
            {overlap && <Alert tone="danger">{t('errors.LINEUP_DUPLICATE_PLAYER')}</Alert>}
          </>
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

/** Referee decision on the side selection right for the next game (after a penalty Game Loss, §24 / §31.5). */
export function SideDecisionDialog({
  open,
  onClose,
  snapshot,
  game,
}: {
  open: boolean;
  onClose: () => void;
  snapshot: LiveSnapshot;
  game: LiveGame;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const m = snapshot.match;
  const [chooser, setChooser] = useState<Guid | ''>('');
  const [side, setSide] = useState<DraftSide | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const decide = useRefereeCommand(m.id, (body: SideDecisionRequest) => matchesApi.sideDecision(game.id, body), 'referee.sideDecision.done');

  useEffect(() => {
    if (!open) return;
    setChooser(game.sideChooserTeamId ?? '');
    setSide(null);
    setReason('');
    setTouched(false);
    setError(null);
  }, [open, game.sideChooserTeamId]);

  const reasonMissing = reason.trim() === '';
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (reasonMissing || decide.isPending) return;
    setError(null);
    try {
      await decide.submit({ sideChooserTeamId: chooser || null, teamASide: side, reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal
      open={open}
      title={t('referee.sideDecision.title', { game: game.gameNumber })}
      onClose={onClose}
      busy={decide.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={decide.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={decide.isPending} onClick={() => void submit()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        <Alert tone="info">{t('referee.sideDecision.info')}</Alert>
        <Select
          label={t('referee.sideDecision.chooser')}
          value={chooser}
          onChange={(e) => setChooser(e.target.value)}
          options={[
            { value: '', label: t('referee.sideDecision.noChooser') },
            { value: m.teamAId, label: m.teamAName },
            { value: m.teamBId, label: m.teamBName },
          ]}
        />
        <SideSelect
          label={t('referee.sideDecision.teamASide', { team: m.teamAName })}
          value={side}
          onChange={setSide}
          allowKeep
          keepLabel={t('referee.assist.keepSide', { side: labels.sideShort(sideOf(game, m.teamAId)) })}
        />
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
