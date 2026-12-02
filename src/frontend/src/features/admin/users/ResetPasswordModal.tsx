import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ErrorAlert, Modal, PasswordInput, TextArea } from '@/components/ui';
import type { UserDto } from '@/lib/api/types';
import { isPasswordAcceptable } from './UserFormModal';

interface Props {
  user: UserDto | null;
  onClose: () => void;
  onSubmit: (user: UserDto, newPassword: string, reason: string) => Promise<unknown>;
}

/** Admin password reset (§39.5): new password + mandatory reason; the user's sessions are revoked. */
export function ResetPasswordModal({ user, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setPassword('');
    setConfirm('');
    setReason('');
    setSubmitted(false);
    setError(null);
  }, [user]);

  const errors = {
    password: !isPasswordAcceptable(password) ? t('validation.passwordRule', { min: 8 }) : undefined,
    confirm: confirm !== password ? t('validation.passwordMismatch') : undefined,
    reason: !reason.trim() ? t('ui.confirmDialog.reasonRequired') : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!user || Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(user, password, reason.trim());
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={user !== null}
      title={t('admin.users.resetTitle', { userName: user?.userName })}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" type="submit" form="reset-password-form" loading={pending}>
            {t('admin.users.resetPassword')}
          </Button>
        </>
      }
    >
      <form id="reset-password-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <Alert tone="warning">{t('admin.users.resetWarning')}</Alert>
        <PasswordInput
          label={t('fields.newPassword')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          hint={t('validation.passwordRule', { min: 8 })}
          error={submitted ? errors.password : undefined}
        />
        <PasswordInput
          label={t('fields.confirmPassword')}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          error={submitted ? errors.confirm : undefined}
        />
        <TextArea
          label={t('ui.confirmDialog.reasonLabel')}
          placeholder={t('ui.confirmDialog.reasonPlaceholder')}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
          error={submitted ? errors.reason : undefined}
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
