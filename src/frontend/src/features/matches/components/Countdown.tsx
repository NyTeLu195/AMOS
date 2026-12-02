import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useServerCountdown } from '../hooks';
import { formatClock } from '../time';
import type { TimerView } from '../types';

export interface CountdownProps {
  timer: TimerView | null | undefined;
  /** Local receive time of the snapshot (useLiveMatch().receivedAt) for the best accuracy; optional. */
  receivedAt?: number;
  label?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Warning color below this many seconds (default 30). */
  warnAtSeconds?: number;
  /** Danger color below this many seconds (default 10). */
  dangerAtSeconds?: number;
  /** Progress bar under the value (default false). */
  showBar?: boolean;
}

/**
 * Server-authoritative countdown (ADR-012): m:ss from `timer.expiresAt` + server clock offset, ticking every
 * 250 ms while Running; frozen while Paused; "Time is up" / "Ended" when finished. Renders nothing without a timer.
 */
export function Countdown({ timer, receivedAt, label, size = 'md', warnAtSeconds = 30, dangerAtSeconds = 10, showBar }: CountdownProps) {
  const { t } = useTranslation();
  const c = useServerCountdown(timer, { receivedAt });
  if (!timer) return null;

  let tone = '';
  if (c.isPaused) tone = 'countdown--paused';
  else if (c.isFinished || (c.isRunning && c.remainingSeconds <= dangerAtSeconds)) tone = 'countdown--danger';
  else if (c.isRunning && c.remainingSeconds <= warnAtSeconds) tone = 'countdown--warning';

  let state: string | null = null;
  if (c.isPaused) state = t('matches.countdown.paused');
  if (timer.status === 'Expired') state = t('matches.countdown.expired');
  if (timer.status === 'Ended') state = t('matches.countdown.ended');
  if (c.isElapsed) state = t('matches.countdown.waiting');

  return (
    <span className={`countdown countdown--${size} ${tone}`} role="timer" aria-live="off">
      <span>
        {label && <span className="subtle">{label} </span>}
        <span className="countdown__value">{formatClock(c.remainingSeconds)}</span>
        {showBar && (
          <span className="countdown__bar">
            <span style={{ width: `${Math.round(c.fraction * 100)}%` }} />
          </span>
        )}
      </span>
      {state && <span className="subtle">{state}</span>}
    </span>
  );
}
