import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, BadgeList, Button, Card, ErrorAlert, PageHeader, PasswordInput, Select, useToast } from '@/components/ui';
import { authApi } from '@/features/auth/api';
import { useAuth, useMe } from '@/features/auth/AuthProvider';
import { isPasswordAcceptable } from '@/features/admin/users/UserFormModal';
import { useLabels } from '@/i18n/helpers';
import { LANGUAGES } from '@/lib/api/types';
import { useDeviceCredential } from '@/lib/auth/useDeviceCredential';

export default function ProfilePage() {
  const { t } = useTranslation();
  const labels = useLabels();
  const me = useMe();
  const credential = useDeviceCredential();

  return (
    <div className="page">
      <PageHeader title={t('nav.profile')} subtitle={t('modules.profile')} />
      <div className="grid-2">
        <Card title={t('profile.account')}>
          <dl className="kv">
            <dt>{t('fields.userName')}</dt>
            <dd className="mono">{me.userName}</dd>
            <dt>{t('fields.displayName')}</dt>
            <dd>{me.displayName}</dd>
            <dt>{t('fields.roles')}</dt>
            <dd>
              <BadgeList>
                {me.roles.map((r) => (
                  <Badge key={r} tone="info">
                    {labels.role(r)}
                  </Badge>
                ))}
              </BadgeList>
            </dd>
          </dl>
        </Card>
        <Card title={t('profile.session')}>
          <dl className="kv">
            <dt>{t('profile.sessionId')}</dt>
            <dd className="mono">{me.sessionId}</dd>
            <dt>{t('profile.device')}</dt>
            <dd>
              {me.deviceId ? (
                <span>
                  {credential?.deviceId === me.deviceId ? `${credential.code} – ${credential.name}` : null}
                  <span className="table__cell-sub mono">{me.deviceId}</span>
                </span>
              ) : (
                <span className="subtle">{t('profile.noDevice')}</span>
              )}
            </dd>
          </dl>
        </Card>
        <LanguageCard />
        <ChangePasswordCard />
        <Card title={t('profile.permissionsCount', { count: me.permissions.length })}>
          <BadgeList>
            {me.permissions.map((p) => (
              <Badge key={p} title={p}>
                {labels.permission(p)}
              </Badge>
            ))}
          </BadgeList>
        </Card>
      </div>
    </div>
  );
}

function LanguageCard() {
  const { t, i18n } = useTranslation();
  const labels = useLabels();
  const toast = useToast();
  const { setLanguage } = useAuth();
  const [value, setValue] = useState(i18n.language);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const save = async () => {
    setPending(true);
    setError(null);
    try {
      await setLanguage(value);
      toast.success(t('profile.language.saved'));
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Card title={t('profile.language.title')} subtitle={t('profile.language.hint')}>
      <div className="form">
        <Select
          label={t('fields.preferredLanguage')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          options={LANGUAGES.map((l) => ({ value: l, label: labels.language(l) }))}
        />
        <ErrorAlert error={error} />
        <div>
          <Button variant="primary" loading={pending} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ChangePasswordCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const errors = {
    current: !current ? t('validation.required') : undefined,
    next: !isPasswordAcceptable(next) ? t('validation.passwordRule', { min: 8 }) : undefined,
    confirm: confirm !== next ? t('validation.passwordMismatch') : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || pending) return;
    setPending(true);
    setError(null);
    try {
      await authApi.changePassword({ currentPassword: current, newPassword: next });
      toast.success(t('profile.password.changed'));
      setCurrent('');
      setNext('');
      setConfirm('');
      setSubmitted(false);
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Card title={t('profile.password.title')}>
      <form className="form" onSubmit={(e) => void submit(e)} noValidate>
        <PasswordInput
          label={t('fields.currentPassword')}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          error={submitted ? errors.current : undefined}
        />
        <PasswordInput
          label={t('fields.newPassword')}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          hint={t('validation.passwordRule', { min: 8 })}
          error={submitted ? errors.next : undefined}
        />
        <PasswordInput
          label={t('fields.confirmPassword')}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          error={submitted ? errors.confirm : undefined}
        />
        <ErrorAlert error={error} />
        <div>
          <Button variant="primary" type="submit" loading={pending}>
            {t('profile.password.submit')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
