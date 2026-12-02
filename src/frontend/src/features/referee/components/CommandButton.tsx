import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icon, Spinner, type ButtonProps, type IconName } from '@/components/ui';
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

export type ActionTone = 'primary' | 'neutral' | 'warning' | 'danger';

/**
 * One action row of the referee control panel: icon, label and — when the gate is closed — the reason under the
 * label. Blocked actions stay visible but neutral, so the available ones stand out.
 */
export function ActionTile({
  gate,
  icon,
  tone = 'neutral',
  loading,
  onClick,
  children,
}: {
  gate: Gate;
  icon: IconName;
  tone?: ActionTone;
  loading?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const text = useGateText()(gate);
  return (
    <button
      type="button"
      className={`ref-action ref-action--${tone}${gate.ok ? '' : ' is-blocked'}`}
      disabled={!gate.ok || loading}
      aria-busy={loading || undefined}
      title={text ?? undefined}
      onClick={onClick}
    >
      <span className="ref-action__icon">{loading ? <Spinner /> : <Icon name={icon} size={16} />}</span>
      <span className="ref-action__body">
        <span className="ref-action__label">{children}</span>
        {text && <span className="ref-action__reason">{text}</span>}
      </span>
      {gate.ok && <Icon name="chevronRight" size={14} className="ref-action__go" />}
    </button>
  );
}
