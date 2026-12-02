import { useTranslation } from 'react-i18next';
import { useRealtimeState } from '@/lib/realtime/RealtimeProvider';
import type { RealtimeConnectionState } from '@/lib/realtime/events';

const CLASS: Record<RealtimeConnectionState, string> = {
  idle: 'conn--disconnected',
  connecting: 'conn--connecting',
  connected: 'conn--connected',
  reconnecting: 'conn--reconnecting',
  disconnected: 'conn--disconnected',
};

/** Realtime UI state: Connected / Connecting / Reconnecting / Disconnected (§45.6). */
export function ConnectionIndicator({ compact }: { compact?: boolean }) {
  const { t } = useTranslation();
  const state = useRealtimeState();
  const label = t(`connection.${state}`);
  return (
    <span className={`conn ${CLASS[state]}`} title={t('connection.tooltip', { state: label })} role="status" aria-live="polite">
      <span className="conn__dot" />
      {compact ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}
