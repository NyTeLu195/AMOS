import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, CheckboxGroup, ErrorAlert, Input, Modal, PasswordInput, Select } from '@/components/ui';
import { useLabels } from '@/i18n/helpers';
import { LANGUAGES, ROLES, USER_STATUSES, type UserDto, type UserStatus } from '@/lib/api/types';

const PASSWORD_MIN = 8;

export interface UserFormValues {
  userName: string;
  displayName: string;
  password: string;
  roles: string[];
  status: UserStatus;
  preferredLanguage: string;
}

interface Props {
  open: boolean;
  /** null = create */
  user: UserDto | null;
  isSelf: boolean;
  onClose: () => void;
  onSubmit: (values: UserFormValues) => Promise<unknown>;
}

export function isPasswordAcceptable(password: string): boolean {
  return password.length >= PASSWORD_MIN && password.length <= 128 && /\p{L}/u.test(password) && /\p{N}/u.test(password);
}

export function UserFormModal({ open, user, isSelf, onClose, onSubmit }: Props) {
  const { t } = useTranslation();
  const labels = useLabels();
  const creating = user === null;
  const [values, setValues] = useState<UserFormValues>(() => initial(user));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (open) {
      setValues(initial(user));
      setSubmitted(false);
      setError(null);
    }
  }, [open, user]);

  const set = <K extends keyof UserFormValues>(key: K, value: UserFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  const errors = {
    userName: creating && !values.userName.trim() ? t('validation.required') : undefined,
    displayName: !values.displayName.trim() ? t('validation.required') : undefined,
    password: creating && !isPasswordAcceptable(values.password) ? t('validation.passwordRule', { min: PASSWORD_MIN }) : undefined,
    roles: values.roles.length === 0 ? t('validation.selectRole') : undefined,
  };
  const invalid = Object.values(errors).some(Boolean);

  const rolesChanged = !!user && [...user.roles].sort().join() !== [...values.roles].sort().join();
  const statusChanged = !!user && user.status !== values.status;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (invalid || pending) return;
    setPending(true);
    setError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  const show = (msg: string | undefined) => (submitted ? msg : undefined);

  return (
    <Modal
      open={open}
      title={creating ? t('admin.users.createTitle') : t('admin.users.editTitle', { userName: user?.userName })}
      onClose={onClose}
      busy={pending}
      size="lg"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="user-form" loading={pending}>
            {creating ? t('common.create') : t('common.save')}
          </Button>
        </>
      }
    >
      <form id="user-form" className="form" onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-row">
          <Input
            label={t('fields.userName')}
            value={values.userName}
            onChange={(e) => set('userName', e.target.value)}
            disabled={!creating}
            maxLength={64}
            autoComplete="off"
            error={show(errors.userName)}
          />
          <Input
            label={t('fields.displayName')}
            value={values.displayName}
            onChange={(e) => set('displayName', e.target.value)}
            maxLength={128}
            error={show(errors.displayName)}
          />
        </div>
        {creating && (
          <PasswordInput
            label={t('fields.password')}
            value={values.password}
            onChange={(e) => set('password', e.target.value)}
            autoComplete="new-password"
            hint={t('validation.passwordRule', { min: PASSWORD_MIN })}
            error={show(errors.password)}
          />
        )}
        <CheckboxGroup
          label={t('fields.roles')}
          options={ROLES.map((r) => ({ value: r, label: labels.role(r) }))}
          value={values.roles}
          onChange={(roles) => set('roles', roles)}
          error={show(errors.roles)}
        />
        <div className="form-row">
          {!creating && (
            <Select
              label={t('fields.status')}
              value={values.status}
              onChange={(e) => set('status', e.target.value as UserStatus)}
              options={USER_STATUSES.map((s) => ({ value: s, label: labels.userStatus(s) }))}
            />
          )}
          <Select
            label={t('fields.preferredLanguage')}
            value={values.preferredLanguage}
            onChange={(e) => set('preferredLanguage', e.target.value)}
            options={LANGUAGES.map((l) => ({ value: l, label: labels.language(l) }))}
          />
        </div>
        {(rolesChanged || statusChanged) && (
          <Alert tone="warning">{isSelf ? t('admin.users.selfWarning') : t('admin.users.sessionWarning')}</Alert>
        )}
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

function initial(user: UserDto | null): UserFormValues {
  return user
    ? {
        userName: user.userName,
        displayName: user.displayName,
        password: '',
        roles: [...user.roles],
        status: user.status,
        preferredLanguage: user.preferredLanguage,
      }
    : { userName: '', displayName: '', password: '', roles: [], status: 'Active', preferredLanguage: 'vi' };
}
