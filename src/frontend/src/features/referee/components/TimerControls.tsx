import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Input, Modal, TextArea, type IconName } from '@/components/ui';
import { useMatchLabels, type TimerAction, type TimerControlRequest, type TimerView } from '@/features/matches';
import type { Gate } from '../logic';
import { useGateText } from './CommandButton';

const ACTIONS: { action: TimerAction; icon: IconName }[] = [
  { action: 'Pause', icon: 'lock' },
  { action: 'Resume', icon: 'chevronRight' },
  { action: 'Extend', icon: 'plus' },
  { action: 'Reset', icon: 'refresh' },
  { action: 'EndEarly', icon: 'x' },
];

/** Mirrors TimerOperations.Apply: which actions the server accepts in each timer status. */
function allowed(action: TimerAction, timer: TimerView): boolean {
  switch (action) {
    case 'Pause':
      return timer.status === 'Running';
    case 'Resume':
      return timer.status === 'Paused';
    case 'Reset':
    case 'Extend':
      return timer.status === 'Running' || timer.status === 'Paused' || timer.status === 'Expired';
    case 'EndEarly':
      return timer.status === 'Running' || timer.status === 'Paused';
  }
}

export interface TimerControlsProps {
  timer: TimerView | null | undefined;
  gate: Gate;
  /** Translated name of the timer for the dialog title ("Confirmation timer"). */
  timerName: string;
  /** Extra warning per action (e.g. End Early closes the window). */
  warnings?: Partial<Record<TimerAction, string>>;
  onSubmit: (body: TimerControlRequest) => Promise<unknown>;
}

/** Pause / Resume / Extend / Reset / End Early with a mandatory reason (§22.2, §26.2). */
export function TimerControls({ timer, gate, timerName, warnings, onSubmit }: TimerControlsProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const gateText = useGateText()(gate);
  const [action, setAction] = useState<TimerAction | null>(null);
  if (!timer) return null;
  return (
    <div className="stack-sm">
      <div className="ref-timer-actions">
        {ACTIONS.map(({ action: a, icon }) => {
          const can = gate.ok && allowed(a, timer);
          return (
            <Button
              key={a}
              size="sm"
              icon={icon}
              variant={a === 'EndEarly' ? 'danger-ghost' : 'secondary'}
              disabled={!can}
              title={gateText ?? (can ? undefined : t('referee.timer.notAllowed', { status: labels.timerStatus(timer.status) }))}
              onClick={() => setAction(a)}
            >
              {labels.timerAction(a)}
            </Button>
          );
        })}
      </div>
      {gateText && <div className="ref-cmd__reason">{gateText}</div>}
      <TimerActionDialog
        action={action}
        timer={timer}
        timerName={timerName}
        warning={action ? warnings?.[action] : undefined}
        onClose={() => setAction(null)}
        onSubmit={onSubmit}
      />
    </div>
  );
}

function TimerActionDialog({
  action,
  timer,
  timerName,
  warning,
  onClose,
  onSubmit,
}: {
  action: TimerAction | null;
  timer: TimerView;
  timerName: string;
  warning?: string;
  onClose: () => void;
  onSubmit: (body: TimerControlRequest) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const [seconds, setSeconds] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!action) return;
    setSeconds(action === 'Extend' ? '30' : action === 'Reset' ? String(timer.durationSeconds) : '');
    setReason('');
    setTouched(false);
    setError(null);
    // Reset only when the dialog opens for an action (not on every timer refresh).
  }, [action]);

  const needsSeconds = action === 'Extend' || action === 'Reset';
  const secondsValue = seconds.trim() === '' ? null : Number(seconds);
  const secondsInvalid =
    needsSeconds && (secondsValue === null || !Number.isInteger(secondsValue) || secondsValue < 1 || secondsValue > 3600);
  const reasonMissing = reason.trim() === '';

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (!action || reasonMissing || secondsInvalid || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit({ action, seconds: needsSeconds ? secondsValue : null, reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={!!action}
      title={action ? `${timerName}: ${labels.timerAction(action)}` : ''}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant={action === 'EndEarly' ? 'danger' : 'primary'} loading={pending} onClick={() => void submit()}>
            {action ? labels.timerAction(action) : t('common.confirm')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        {warning && <Alert tone="warning">{warning}</Alert>}
        {needsSeconds && (
          <Input
            type="number"
            min={1}
            max={3600}
            step={1}
            label={action === 'Extend' ? t('referee.timer.extendSeconds') : t('referee.timer.resetSeconds')}
            hint={t('referee.timer.secondsHint')}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
            error={touched && secondsInvalid ? t('referee.timer.secondsInvalid') : undefined}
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
