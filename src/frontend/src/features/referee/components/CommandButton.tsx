import { useTranslation } from 'react-i18next';
import { Button, type ButtonProps } from '@/components/ui';
import type { Gate } from '../logic';

/** Text of a disabled gate (`referee.reasons.<key>`). */
export function useGateText() {
  const { t } = useTranslation();
  return (gate: Gate): string | null => (gate.ok ? null : t(`referee.reasons.${gate.reason}`, gate.params ?? {}));
}

/**
 * Command button driven by a Gate: disabled with the reason as tooltip and (by default) a short line under it,
 * so the Referee always sees why an action is not available in the current state.
 */
export function CommandButton({ gate, showReason = true, block = true, disabled, ...rest }: ButtonProps & { gate: Gate; showReason?: boolean }) {
  const text = useGateText()(gate);
  return (
    <div className="ref-cmd">
      <Button {...rest} block={block} disabled={disabled || !gate.ok} title={text ?? rest.title} />
      {showReason && text && <div className="ref-cmd__reason">{text}</div>}
    </div>
  );
}
