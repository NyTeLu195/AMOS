import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, Input } from '@/components/ui';
import { useFormat } from '@/i18n/helpers';
import type { DesktopPolicy, SetDesktopPolicyRequest } from '@/lib/api/types';
import './policy.css';

const MAX_SECONDS = 3600;

/** One-line description of the policy ("reminds, then locks after 60 s"). */
export function usePolicySummary() {
  const { t } = useTranslation();
  return (p: Pick<DesktopPolicy, 'enforceLock' | 'lockAfterSeconds'>) =>
    !p.enforceLock
      ? t('desktopPolicy.summaryRemind')
      : p.lockAfterSeconds === 0
        ? t('desktopPolicy.summaryLockNow')
        : t('desktopPolicy.summaryLock', { seconds: p.lockAfterSeconds });
}

/**
 * Reminder / lock policy of the strategy-room apps (ADR-047), the same on every machine: the window comes up and reminds
 * the team; with "enforce", after N seconds the machine locks until the team is done. Used by Admin → Devices and the
 * referee desk.
 */
export function DesktopPolicyForm({
  policy,
  canEdit,
  onSave,
  confirmationSeconds,
}: {
  policy: DesktopPolicy;
  canEdit: boolean;
  onSave: (body: SetDesktopPolicyRequest) => Promise<unknown>;
  /** Confirmation time of the match (referee desk): warns when the lock would come after it. */
  confirmationSeconds?: number | null;
}) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const [enforce, setEnforce] = useState(policy.enforceLock);
  const [seconds, setSeconds] = useState(String(policy.lockAfterSeconds));
  const [busy, setBusy] = useState(false);

  // Follow the server value (changed elsewhere) while the form is not being edited.
  const dirty = enforce !== policy.enforceLock || seconds !== String(policy.lockAfterSeconds);
  useEffect(() => {
    if (busy) return;
    setEnforce(policy.enforceLock);
    setSeconds(String(policy.lockAfterSeconds));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy.enforceLock, policy.lockAfterSeconds]);

  const value = Number(seconds);
  const valid = seconds.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= MAX_SECONDS;
  const tooLong = enforce && valid && !!confirmationSeconds && value >= confirmationSeconds;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSave({ enforceLock: enforce, lockAfterSeconds: value });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="stack-sm desktop-policy"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Checkbox
        label={t('desktopPolicy.enforce')}
        checked={enforce}
        disabled={!canEdit || busy}
        onChange={(e) => setEnforce(e.target.checked)}
      />
      <p className="subtle desktop-policy__hint">{enforce ? t('desktopPolicy.enforceOnHint') : t('desktopPolicy.enforceOffHint')}</p>
      <Input
        id="desktop-lock-after"
        label={t('desktopPolicy.lockAfter')}
        hint={t('desktopPolicy.lockAfterHint')}
        error={!valid ? t('desktopPolicy.invalid', { max: MAX_SECONDS }) : undefined}
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_SECONDS}
        step={5}
        value={seconds}
        disabled={!canEdit || busy || !enforce}
        onChange={(e) => setSeconds(e.target.value)}
      />
      {tooLong && <Alert tone="warning">{t('desktopPolicy.tooLong', { seconds: confirmationSeconds })}</Alert>}
      {canEdit && (
        <div className="row">
          <Button type="submit" variant="primary" size="sm" icon="check" loading={busy} disabled={!dirty || !valid}>
            {t('desktopPolicy.save')}
          </Button>
          {policy.updatedAt && <span className="subtle">{t('desktopPolicy.updatedAt', { at: fmt.dateTime(policy.updatedAt) })}</span>}
        </div>
      )}
    </form>
  );
}
