import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Card, ConfirmDialog, ErrorState, LoadingState } from '@/components/ui';
import { matchesApi, useMatchRosters, type DraftSide, type LiveSnapshot } from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { emptyLineup, lineupToEntries, lineupsOverlap, suggestLineup, validateLineup, type Gate, type LineupDraft } from '../logic';
import { CommandButton } from './CommandButton';
import { LineupEditor, SideSelect } from './LineupEditor';

/** Prepare Match (§16): Team A side for Game 1 + both starting lineups with positions. */
export function PreparePanel({ snapshot, gate }: { snapshot: LiveSnapshot; gate: Gate }) {
  const { t } = useTranslation();
  const m = snapshot.match;
  const roster = useMatchRosters(m.id);
  const rosterA = roster.byTeam[m.teamAId] ?? [];
  const rosterB = roster.byTeam[m.teamBId] ?? [];

  const [side, setSide] = useState<DraftSide>('Blue');
  const [lineupA, setLineupA] = useState<LineupDraft>(emptyLineup);
  const [lineupB, setLineupB] = useState<LineupDraft>(emptyLineup);
  const [seeded, setSeeded] = useState(false);
  const [touched, setTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Pre-fill once with the suggested lineups (primary positions) when the roster arrives.
  useEffect(() => {
    if (seeded || !roster.data) return;
    setLineupA(suggestLineup(rosterA));
    setLineupB(suggestLineup(rosterB));
    setSeeded(true);
  }, [roster.data, seeded, rosterA, rosterB]);

  const prepare = useRefereeCommand(m.id, () =>
    matchesApi.prepare(m.id, { teamASide: side, teamALineup: lineupToEntries(lineupA), teamBLineup: lineupToEntries(lineupB) }),
    'referee.toast.prepared',
  );

  const errA = validateLineup(lineupA, rosterA);
  const errB = validateLineup(lineupB, rosterB);
  const overlap = !errA && !errB && lineupsOverlap(lineupA, lineupB) ? 'LINEUP_DUPLICATE_PLAYER' : null;
  const valid = !errA && !errB && !overlap;
  const show = (code: string | null) => (code && (touched || seeded) ? t(`errors.${code}`) : null);

  if (roster.error) return <ErrorState error={roster.error} onRetry={() => void roster.refetch()} />;
  if (roster.isLoading) return <LoadingState />;

  const formGate: Gate = !gate.ok ? gate : valid ? gate : { ok: false, reason: 'lineupInvalid' };

  return (
    <Card title={t('referee.prepare.title')} subtitle={t('referee.prepare.subtitle')}>
      <div className="stack">
        <SideSelect
          label={t('referee.prepare.teamASide', { team: m.teamAName })}
          value={side}
          onChange={(s) => s && setSide(s)}
          disabled={!gate.ok}
          opponentName={m.teamBName}
        />
        <div className="ref-grid-2">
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
        </div>
        {overlap && <Alert tone="danger">{t(`errors.${overlap}`)}</Alert>}
        <div className="ref-actions-row">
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
            {t('referee.prepare.submit')}
          </CommandButton>
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title={t('referee.prepare.confirmTitle', { code: m.code })}
        message={t('referee.prepare.confirmMessage')}
        tone="primary"
        requireReason={false}
        confirmLabel={t('referee.prepare.submit')}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => prepare.submit(undefined)}
      />
    </Card>
  );
}
