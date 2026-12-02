import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, Icon, LoadingState, useToast } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import {
  Countdown,
  DraftBoard,
  currentTurnOrder,
  matchesApi,
  teamName,
  useMatchLabels,
  type DraftSlotView,
  type Guid,
  type HeroCatalog,
  type LiveAttempt,
  type LiveGame,
  type LiveSnapshot,
  type TimerControlRequest,
} from '@/features/matches';
import { useRefereeCommand } from '../hooks';
import { heroRules, nextEmptyOrder, type CommandGates, type HeroFull } from '../logic';
import { CommandButton, useGateText } from './CommandButton';
import { HeroPicker, type HeroPickerHandle } from './HeroPicker';
import { TimerControls } from './TimerControls';

type InputMode = 'sequential' | 'free';
const MODE_KEY = 'amos.referee.draftMode';

function readMode(): InputMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'free' ? 'free' : 'sequential';
  } catch {
    return 'sequential';
  }
}

export interface DraftEditorProps {
  snapshot: LiveSnapshot;
  game: LiveGame;
  attempt: LiveAttempt;
  gates: CommandGates;
  receivedAt: number;
  catalog: HeroCatalog;
  heroes: readonly HeroFull[];
  heroesLoading?: boolean;
  playerNames: Record<Guid, string>;
  onSaveDraft: () => void;
  onEndGame: () => void;
}

/**
 * Draft Editor (§20–§22): Sequential input (auto-advance to the next empty slot) or Free input (any slot),
 * hero grid with rule status, optional hero ↔ player mapping on picks, clear slot, Warning Only flags,
 * Save Draft / End Game, Hidden Draft timer controls for the deciding game.
 */
export function DraftEditor({ snapshot, game, attempt, gates, receivedAt, catalog, heroes, heroesLoading, playerNames, onSaveDraft, onEndGame }: DraftEditorProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const toast = useToast();
  const gateText = useGateText();
  const errorText = useErrorText();
  const match = snapshot.match;
  const editable = gates.editDraft.ok;
  const strict = snapshot.settings?.draftValidationMode !== 'WarningOnly';
  const pickerRef = useRef<HeroPickerHandle>(null);

  const [mode, setModeState] = useState<InputMode>(readMode);
  const setMode = (next: InputMode) => {
    setModeState(next);
    setExplicit(null);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
  };

  // Sequential: follow the current turn unless the Referee clicked a slot to correct it.
  const [explicit, setExplicit] = useState<number | null>(null);
  useEffect(() => setExplicit(null), [attempt.id]);
  const turn = currentTurnOrder(attempt);
  const selectedOrder = editable ? (explicit ?? (mode === 'sequential' ? turn : null)) : null;
  const slot = attempt.draft.find((s) => s.actionOrder === selectedOrder) ?? null;

  const rules = useMemo(() => heroRules(snapshot, game, attempt, heroes), [snapshot, game, attempt, heroes]);

  // Player mapping for the selected Pick slot.
  const lineup = slot && slot.actionType === 'Pick' ? (attempt.lineups[slot.teamId] ?? []) : [];
  const mappedElsewhere = new Set(attempt.draft.filter((s) => s.actionOrder !== slot?.actionOrder && s.playerId).map((s) => s.playerId!));
  const [player, setPlayer] = useState('');
  useEffect(() => setPlayer(slot?.playerId ?? ''), [slot?.actionOrder, slot?.playerId]);

  const setSlot = useRefereeCommand(match.id, (args: { order: number; heroId: Guid | null; playerId: Guid | null }) =>
    matchesApi.setDraftSlot(attempt.id, args.order, { heroId: args.heroId, playerId: args.playerId }),
  );
  const hiddenTimer = useRefereeCommand(match.id, (body: TimerControlRequest) => matchesApi.controlHiddenTimer(attempt.id, body));

  /** Enter / change / clear one slot; `advance` moves the selection (Sequential: next turn, Free: next empty). */
  const submitSlot = async (order: number, heroId: Guid | null, playerId: Guid | null, advance: boolean) => {
    try {
      const result = await setSlot.mutateAsync({ order, heroId, playerId });
      if (result.warnings.length > 0)
        toast.warning(
          `${t('referee.draft.recordedWithWarnings', { order })}: ${result.warnings.map((w) => t(`errors.${w}`, { defaultValue: w })).join(' · ')}`,
        );
      if (advance) setExplicit(mode === 'free' ? nextEmptyOrder(attempt.draft.filter((s) => s.actionOrder !== order), order) : null);
    } catch (error) {
      // The snapshot was refetched by useMatchCommand (409 / 422 → latest state).
      toast.error(errorText(error));
    } finally {
      pickerRef.current?.focus();
    }
  };

  const pick = (heroId: Guid) => {
    if (!slot) return;
    void submitSlot(slot.actionOrder, heroId, slot.actionType === 'Pick' && player ? player : null, true);
  };

  const onSlotClick = (s: DraftSlotView) => {
    setExplicit(s.actionOrder);
    pickerRef.current?.focus();
  };

  const warningSlots = attempt.draft.filter((s) => (s.warnings?.length ?? 0) > 0);
  const filled = attempt.draft.filter((s) => s.status === 'Entered').length;
  const missingPicks = attempt.draft.filter((s) => s.actionType === 'Pick' && s.status !== 'Entered').length;
  const hiddenActive = attempt.isHiddenDraft && !attempt.hiddenDraftRevealed;
  const timer = attempt.hiddenDraftTimer;
  const timerDone = timer?.status === 'Ended' || timer?.status === 'Expired';

  return (
    <Card
      title={t('referee.draft.title', { game: game.gameNumber })}
      subtitle={t('referee.draft.subtitle', { filled, total: attempt.draft.length })}
      actions={
        <div className="ref-mode" role="radiogroup" aria-label={t('referee.draft.inputMode')}>
          {(['sequential', 'free'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`ref-mode__option${mode === m ? ' is-active' : ''}`}
              onClick={() => setMode(m)}
              title={t(`referee.draft.mode.${m}Hint`)}
            >
              {t(`referee.draft.mode.${m}`)}
            </button>
          ))}
        </div>
      }
    >
      <div className="stack">
        {attempt.isHiddenDraft && (
          <div className={`ref-hidden${hiddenActive ? ' ref-hidden--active' : ''}`}>
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Icon name={hiddenActive ? 'eyeOff' : 'eye'} />
                <strong>{hiddenActive ? t('referee.hidden.active') : t('referee.hidden.revealed')}</strong>
                <Badge tone={timerDone ? 'success' : 'warning'}>{timerDone ? t('referee.hidden.timerDone') : t('referee.hidden.timerRunning')}</Badge>
                <Badge tone={attempt.draftStatus === 'Saved' ? 'success' : 'warning'}>
                  {attempt.draftStatus === 'Saved' ? t('referee.hidden.saved') : t('referee.hidden.notSaved')}
                </Badge>
              </div>
              <Countdown timer={timer} receivedAt={receivedAt} size="lg" label={t('referee.hidden.timer')} showBar />
            </div>
            {hiddenActive && <div className="subtle">{t('referee.hidden.rule')}</div>}
            {hiddenActive && (
              <TimerControls
                timer={timer}
                gate={gates.hiddenTimer}
                timerName={t('referee.hidden.timer')}
                warnings={{ EndEarly: t('referee.hidden.endEarlyWarning'), Reset: t('referee.hidden.resetWarning') }}
                onSubmit={(body) => hiddenTimer.mutateAsync(body)}
              />
            )}
          </div>
        )}

        <DraftBoard
          attempt={attempt}
          match={match}
          playerNames={playerNames}
          catalog={catalog}
          currentTurn={editable ? turn : null}
          selectedOrder={selectedOrder}
          onSlotClick={editable ? onSlotClick : undefined}
        />

        {editable ? (
          <>
            <div className="ref-slot-bar">
              {slot ? (
                <>
                  <span className={`ref-slot-bar__label ref-slot-bar__label--${slot.side.toLowerCase()}`}>
                    {t('referee.draft.selectedSlot', {
                      order: slot.actionOrder,
                      action: labels.actionType(slot.actionType),
                      team: teamName(match, slot.teamId),
                      side: labels.sideShort(slot.side),
                    })}
                  </span>
                  {slot.actionType === 'Pick' && (
                    <select
                      className="select ref-slot-bar__player"
                      aria-label={t('referee.draft.player')}
                      value={player}
                      disabled={setSlot.isPending}
                      onChange={(e) => {
                        const value = e.target.value;
                        setPlayer(value);
                        // Entered pick: update the mapping right away (same hero).
                        if (slot.status === 'Entered' && slot.heroId) void submitSlot(slot.actionOrder, slot.heroId, value || null, false);
                      }}
                    >
                      <option value="">{t('referee.draft.noPlayer')}</option>
                      {lineup.map((p) => (
                        <option key={p.playerId} value={p.playerId} disabled={mappedElsewhere.has(p.playerId)}>
                          {labels.positionShort(p.position)} · {p.playerName}
                          {mappedElsewhere.has(p.playerId) ? ` (${t('referee.draft.alreadyMapped')})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="x"
                    disabled={slot.status !== 'Entered' || setSlot.isPending}
                    onClick={() => void submitSlot(slot.actionOrder, null, null, false)}
                  >
                    {t('referee.draft.clearSlot')}
                  </Button>
                  {explicit !== null && mode === 'sequential' && (
                    <Button size="sm" variant="ghost" onClick={() => setExplicit(null)}>
                      {t('referee.draft.backToTurn')}
                    </Button>
                  )}
                </>
              ) : (
                <span className="subtle">{turn === null ? t('referee.draft.allFilled') : t('referee.draft.selectSlot')}</span>
              )}
              {setSlot.isPending && <span className="subtle">{t('common.saving')}</span>}
            </div>
            {heroesLoading && <LoadingState />}
            <HeroPicker
              ref={pickerRef}
              heroes={heroes}
              rules={rules}
              draft={attempt.draft}
              slot={slot}
              strict={strict}
              disabled={setSlot.isPending}
              onPick={pick}
            />
          </>
        ) : (
          <Alert tone="info">{gateText(gates.editDraft)}</Alert>
        )}

        {!strict && <div className="subtle">{t('referee.draft.warningOnlyMode')}</div>}
        {warningSlots.length > 0 && (
          <Alert tone="warning" detail={t('referee.draft.warningsDetail')}>
            <strong>{t('referee.draft.warningsTitle', { count: warningSlots.length })}</strong>
            <ul className="ref-warnings">
              {warningSlots.map((s) => (
                <li key={s.actionOrder}>
                  {t('matches.draft.order', { order: s.actionOrder })} · {teamName(match, s.teamId)} · {labels.actionType(s.actionType)} ·{' '}
                  {catalog.get(s.heroId)?.name ?? '?'}: {(s.warnings ?? []).map((w) => t(`errors.${w}`, { defaultValue: w })).join(' · ')}
                </li>
              ))}
            </ul>
          </Alert>
        )}

        <div className="ref-actions-row">
          <CommandButton gate={gates.saveDraft} variant="primary" icon="check" block={false} onClick={onSaveDraft}>
            {t('referee.actions.saveDraft')}
            {missingPicks > 0 && attempt.draftStatus !== 'Saved' ? ` (${missingPicks})` : ''}
          </CommandButton>
          <CommandButton gate={gates.endGame} variant="primary" icon="flag" block={false} onClick={onEndGame}>
            {t('referee.actions.endGame')}
          </CommandButton>
        </div>
      </div>
    </Card>
  );
}
