import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Modal, PasswordInput, TextArea } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { isApiError } from '@/lib/api/errors';

/** Errors that leave the dialog open so the user can retry (wrong password / too many attempts). */
const RETRYABLE = new Set(['AUTH_PASSWORD_INCORRECT', 'RATE_LIMITED', 'NETWORK_ERROR', 'CAMP_SIGNATURE_REQUIRED', 'CAMP_SIGNATURE_INVALID']);

export interface PasswordDialogProps {
  open: boolean;
  title: ReactNode;
  message?: ReactNode;
  /** Extra content (summary of what is being confirmed). */
  children?: ReactNode;
  confirmLabel: ReactNode;
  tone?: 'primary' | 'danger';
  /** Ask for the account password (password re-authentication). Default true. */
  requirePassword?: boolean;
  /** Optional free-text note (override responses). */
  withNote?: boolean;
  /** Something in `children` is still missing (e.g. a required signature): the confirm button stays disabled. */
  blocked?: boolean;
  /** Resolve = done (dialog closes). Reject with a retryable error keeps it open; other errors close it and go to `onFailed`. */
  onSubmit: (password: string, note: string) => Promise<unknown>;
  onFailed?: (error: unknown) => void;
  onClose: () => void;
}

/**
 * Password re-authentication dialog (§25.1 step 1, §27.2). The password is kept only in component state
 * and cleared whenever the dialog opens or closes.
 */
export function PasswordDialog({
  open,
  title,
  message,
  children,
  confirmLabel,
  tone = 'primary',
  requirePassword = true,
  withNote,
  blocked,
  onSubmit,
  onFailed,
  onClose,
}: PasswordDialogProps) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setPassword('');
    setNote('');
    setTouched(false);
    setPending(false);
    setError(null);
  }, [open]);

  const missing = requirePassword && password.length === 0;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTouched(true);
    if (missing || pending || blocked) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(password, note.trim());
      setPassword('');
      onClose();
    } catch (err) {
      setPassword('');
      if (isApiError(err) && RETRYABLE.has(err.code)) {
        setError(err);
      } else {
        onClose();
        onFailed?.(err);
      }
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
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} loading={pending} disabled={blocked} onClick={() => void submit()}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => void submit(e)} noValidate>
        {message && <p>{message}</p>}
        {children}
        {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
        {requirePassword && (
          <PasswordInput
            label={t('teamWorkspace.password.label')}
            hint={t('teamWorkspace.password.hint')}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={touched && missing ? t('validation.required') : undefined}
          />
        )}
        {withNote && (
          <TextArea label={t('teamWorkspace.override.note')} optional value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
        )}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
