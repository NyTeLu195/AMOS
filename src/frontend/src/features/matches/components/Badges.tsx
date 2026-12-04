import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { GAME_STATUS_TONE, MATCH_STATUS_TONE, RESULT_TYPE_TONE, TIMER_STATUS_TONE, useMatchLabels } from '../labels';
import type { DraftSide, GameStatus, MatchResultType, MatchStatus, TimerStatus } from '../types';

/** Translated, colored match status badge. */
export function MatchStatusBadge({ status }: { status: MatchStatus }) {
  const labels = useMatchLabels();
  return (
    <Badge tone={MATCH_STATUS_TONE[status] ?? 'neutral'} dot={status === 'InProgress'}>
      {labels.matchStatus(status)}
    </Badge>
  );
}

/** Translated game status badge. */
export function GameStatusBadge({ status }: { status: GameStatus }) {
  const labels = useMatchLabels();
  return <Badge tone={GAME_STATUS_TONE[status] ?? 'neutral'}>{labels.gameStatus(status)}</Badge>;
}

/** Result type badge; renders nothing for "Normal" unless `showNormal`. */
export function ResultTypeBadge({ resultType, showNormal }: { resultType: MatchResultType; showNormal?: boolean }) {
  const labels = useMatchLabels();
  if (resultType === 'Normal' && !showNormal) return null;
  return <Badge tone={RESULT_TYPE_TONE[resultType] ?? 'neutral'}>{labels.resultType(resultType)}</Badge>;
}

/** Timer status badge (Running / Paused / Expired / Ended). */
export function TimerStatusBadge({ status }: { status: TimerStatus }) {
  const labels = useMatchLabels();
  return <Badge tone={TIMER_STATUS_TONE[status] ?? 'neutral'}>{labels.timerStatus(status)}</Badge>;
}

/** Blue / Red side pill with the side color. `long` shows "Blue side" instead of "Blue"; `size="lg"` is a solid, larger pill. */
export function SideBadge({ side, long, size }: { side: DraftSide | null | undefined; long?: boolean; size?: 'lg' }) {
  const { t } = useTranslation();
  if (!side) return null;
  return (
    <span className={`side-badge side-badge--${side === 'Blue' ? 'blue' : 'red'}${size === 'lg' ? ' side-badge--lg' : ''}`}>
      {long ? t(`matches.side.${side}`) : t(`matches.sideShort.${side}`)}
    </span>
  );
}
