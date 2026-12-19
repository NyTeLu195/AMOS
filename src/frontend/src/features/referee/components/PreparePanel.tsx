import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, ConfirmDialog, ErrorState, LoadingState } from '@/components/ui';
import { matchesApi, useMatchRosters, useSidePriority, type DraftSide, type LiveSnapshot } from '@/features/matches';
import { useSubmittedLineups } from '@/features/prematch/api';
import type { SubmittedLineup } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';
import { useRefereeCommand } from '../hooks';
import {
  emptyLineup,
  lineupFromEntries,
  lineupToEntries,
  lineupsOverlap,
  sameLineup,
  suggestLineup,
  validateLineup,
  type Gate,
  type LineupDraft,
} from '../logic';
import { CommandButton } from './CommandButton';
import { LineupEditor, SideSelect } from './LineupEditor';

/** Current Game 1 selection, to change it while the match is Prepared and not locked (ADR-054). */
export interface PreparedSelection {
  side: DraftSide;
  lineupA: LineupDraft;
  lineupB: LineupDraft;
}

export interface PreparePanelProps {
  snapshot: LiveSnapshot;
  gate: Gate;
  /** Edit mode: start from this selection and save it with PUT /prepare instead of preparing the match. */
  initial?: PreparedSelection;
  /** Edit mode: back to the Prepared view (after saving or on Cancel). */
  onClose?: () => void;
}

/**
 * Prepare Match (§16): Team A side for Game 1 + both starting lineups with positions. Also used, prefilled, to change
 * them while the match is Prepared and the selection is not locked yet (ADR-054).
 */
export function PreparePanel({ snapshot, gate, initial, onClose }: PreparePanelProps) {
  const { t } = useTranslation();
  const m = snapshot.match;
  const priority = useSidePriority()(m);
  const roster = useMatchRosters(m.id);
  const rosterA = roster.byTeam[m.teamAId] ?? [];
  const rosterB = roster.byTeam[m.teamBId] ?? [];

  const editing = !!initial;
  const [side, setSide] = useState<DraftSide>(initial?.side ?? 'Blue');
  const [lineupA, setLineupA] = useState<LineupDraft>(() => initial?.lineupA ?? emptyLineup());
  const [lineupB, setLineupB] = useState<LineupDraft>(() => initial?.lineupB ?? emptyLineup());
  const [seeded, setSeeded] = useState(editing);
  const [touched, setTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Game 1 lineups the teams submitted (ADR-055). A failed request (no access…) just means no prefill.
  const submitted = useSubmittedLineups(m.id);
  const subA = submitted.data?.lineups.find((s) => s.teamId === m.teamAId) ?? null;
  const subB = submitted.data?.lineups.find((s) => s.teamId === m.teamBId) ?? null;
  const waitSubmitted = !editing && submitted.isLoading;
  /** What each lineup was last filled with automatically and from which source ("suggest" or the submission time). */
  const autoFill = useRef<{ A: { key: string; value: LineupDraft } | null; B: { key: string; value: LineupDraft } | null }>({ A: null, B: null });

  // Pre-fill each team with its submitted lineup, otherwise the suggested one (primary positions), once the roster and
  // the submissions are known. A later (re)submission replaces the lineup only while the referee has not changed it.
  useEffect(() => {
    if (editing || !roster.data || waitSubmitted) return;
    const fill = (team: 'A' | 'B', sub: SubmittedLineup | null, teamRoster: typeof rosterA, current: LineupDraft, set: (v: LineupDraft) => void) => {
      const key = sub ? sub.submittedAt : 'suggest';
      const prev = autoFill.current[team];
      if (prev && (prev.key === key || !sub || !sameLineup(current, prev.value))) return;
      const value = sub ? lineupFromEntries(sub.lineup) : suggestLineup(teamRoster);
      autoFill.current[team] = { key, value };
      set(value);
    };
    fill('A', subA, rosterA, lineupA, setLineupA);
    fill('B', subB, rosterB, lineupB, setLineupB);
    setSeeded(true);
  }, [editing, roster.data, waitSubmitted, subA, subB, rosterA, rosterB, lineupA, lineupB]);

  const prepare = useRefereeCommand(m.id, () =>
    matchesApi.prepare(m.id, { teamASide: side, teamALineup: lineupToEntries(lineupA), teamBLineup: lineupToEntries(lineupB) }),
    'referee.toast.prepared',
  );
  const update = useRefereeCommand(m.id, () =>
    matchesApi.updatePreparation(m.id, { teamASide: side, teamALineup: lineupToEntries(lineupA), teamBLineup: lineupToEntries(lineupB) }),
    'referee.toast.preparationUpdated',
  );
  const sideChanged = !!initial && side !== initial.side;
  const unchanged = !!initial && !sideChanged && sameLineup(lineupA, initial.lineupA) && sameLineup(lineupB, initial.lineupB);
  const hasSignatures = (snapshot.campSignatures ?? []).some((s) => snapshot.games.some((g) => g.gameNumber === 1 && g.id === s.gameId));

  const errA = validateLineup(lineupA, rosterA);
  const errB = validateLineup(lineupB, rosterB);
  const overlap = !errA && !errB && lineupsOverlap(lineupA, lineupB) ? 'LINEUP_DUPLICATE_PLAYER' : null;
  const valid = !errA && !errB && !overlap;
  const show = (code: string | null) => (code && (touched || seeded) ? t(`errors.${code}`) : null);

  if (roster.error) return <ErrorState error={roster.error} onRetry={() => void roster.refetch()} />;
  if (roster.isLoading || waitSubmitted) return <LoadingState />;

  const formGate: Gate = !gate.ok ? gate : !valid ? { ok: false, reason: 'lineupInvalid' } : unchanged ? { ok: false, reason: 'noChanges' } : gate;

  return (
    <Card
      title={editing ? t('referee.prepare.editTitle') : t('referee.prepare.title')}
      subtitle={editing ? t('referee.prepare.editSubtitle') : t('referee.prepare.subtitle')}
    >
      <div className="stack">
        {priority && <Alert tone="info">{t('schedule.sidePriority.prepareHint', priority)}</Alert>}
        <SideSelect
          label={t('referee.prepare.teamASide', { team: m.teamAName })}
          value={side}
          onChange={(s) => s && setSide(s)}
          disabled={!gate.ok}
          opponentName={m.teamBName}
        />
        <div className="ref-grid-2">
          <div className="stack-sm">
            <LineupEditor
              title={`${t('matches.teamA')} · ${m.teamAName}`}
              side={side}
              roster={rosterA}
              value={lineupA}
              onChange={setLineupA}
              disabled={!gate.ok}
              allowSuggest
              error={show(errA)}
            />
            {submitted.isSuccess && (submitted.data.enabled || !!subA) && (
              <SubmittedNote submission={subA} value={lineupA} editing={editing} disabled={!gate.ok} onUse={setLineupA} />
            )}
          </div>
          <div className="stack-sm">
            <LineupEditor
              title={`${t('matches.teamB')} · ${m.teamBName}`}
              side={side === 'Blue' ? 'Red' : 'Blue'}
              roster={rosterB}
              value={lineupB}
              onChange={setLineupB}
              disabled={!gate.ok}
              allowSuggest
              error={show(errB)}
            />
            {submitted.isSuccess && (submitted.data.enabled || !!subB) && (
              <SubmittedNote submission={subB} value={lineupB} editing={editing} disabled={!gate.ok} onUse={setLineupB} />
            )}
          </div>
        </div>
        {overlap && <Alert tone="danger">{t(`errors.${overlap}`)}</Alert>}
        {sideChanged && hasSignatures && <Alert tone="warning">{t('referee.prepare.signaturesCleared')}</Alert>}
        <div className="ref-actions-row">
          {editing && (
            <Button onClick={onClose} disabled={update.isPending}>
              {t('common.cancel')}
            </Button>
          )}
          <CommandButton
            gate={formGate}
            variant="primary"
            icon="check"
            block={false}
            onClick={() => {
              setTouched(true);
              if (valid) setConfirmOpen(true);
            }}
          >
            {editing ? t('referee.prepare.saveEdit') : t('referee.prepare.submit')}
          </CommandButton>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title={editing ? t('referee.prepare.editConfirmTitle', { code: m.code }) : t('referee.prepare.confirmTitle', { code: m.code })}
        message={
          editing
            ? sideChanged && hasSignatures
              ? t('referee.prepare.signaturesCleared')
              : t('referee.prepare.editConfirmMessage')
            : t('referee.prepare.confirmMessage')
        }
        tone="primary"
        requireReason={false}
        confirmLabel={editing ? t('referee.prepare.saveEdit') : t('referee.prepare.submit')}
        onClose={() => setConfirmOpen(false)}
        onConfirm={async () => {
          if (!editing) return prepare.submit(undefined);
          // Errors are rethrown: the dialog shows them and stays open; on success back to the Prepared view.
          await update.submit(undefined);
          onClose?.();
        }}
      />
    </Card>
  );
}

/**
 * Where a team's Game 1 lineup comes from (ADR-055): prefilled from / same as / changed from the lineup the team
 * submitted (with a way back to it), or a warning when the team did not submit one.
 */
function SubmittedNote({
  submission,
  value,
  editing,
  disabled,
  onUse,
}: {
  submission: SubmittedLineup | null;
  value: LineupDraft;
  editing: boolean;
  disabled: boolean;
  onUse: (lineup: LineupDraft) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  if (!submission) return <Alert tone="warning">{t('referee.prepare.lineupNotSubmitted')}</Alert>;
  const lineup = lineupFromEntries(submission.lineup);
  const params = { time: fmt.dateTime(submission.submittedAt), name: submission.submittedBy };
  if (sameLineup(value, lineup))
    return <div className="subtle">{editing ? t('referee.prepare.lineupSameAsSubmitted', params) : t('referee.prepare.lineupPrefilled', params)}</div>;
  return (
    <div className="row subtle">
      <span>{t('referee.prepare.lineupChangedFromSubmitted', params)}</span>
      {!disabled && (
        <Button size="sm" variant="ghost" icon="refresh" onClick={() => onUse(lineup)}>
          {t('referee.prepare.useSubmittedLineup')}
        </Button>
      )}
    </div>
  );
}
