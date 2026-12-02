import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { TextArea } from './Field';
import { Modal } from './Modal';
import { Alert, ErrorAlert } from './States';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  message?: ReactNode;
  /** Extra warning shown in an alert box (e.g. "you will be signed out"). */
  warning?: ReactNode;
  confirmLabel?: ReactNode;
  tone?: 'primary' | 'danger';
  /**
   * High-impact actions require a reason that goes to the audit log (§42, §45.6). Default true;
   * only turn it off for actions whose API has no reason field.
   */
  requireReason?: boolean;
  irreversible?: boolean;
  onConfirm: (reason: string) => Promise<unknown> | void;
  onClose: () => void;
}

/** Confirmation for high-impact actions with a mandatory reason field and inline error handling. */
export function ConfirmDialog({
  open,
  title,
  message,
  warning,
  confirmLabel,
  tone = 'danger',
  requireReason = true,
  irreversible,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setTouched(false);
      setPending(false);
      setError(null);
    }
  }, [open]);

  const reasonMissing = requireReason && reason.trim().length === 0;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (reasonMissing || pending) return;
    setPending(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending} onClick={() => void submit()}>
            {confirmLabel ?? t('common.confirm')}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)}>
        {message && <p>{message}</p>}
        {warning && <Alert tone="warning">{warning}</Alert>}
        {irreversible && <Alert tone="danger">{t('ui.confirmDialog.irreversible')}</Alert>}
        {requireReason && (
          <TextArea
            label={t('ui.confirmDialog.reasonLabel')}
            placeholder={t('ui.confirmDialog.reasonPlaceholder')}
            value={reason}
            maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            error={touched && reasonMissing ? t('ui.confirmDialog.reasonRequired') : undefined}
            required
          />
        )}
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
