import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { landingPath, NAV_ITEMS } from '@/app/navigation';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Alert, Badge, Button, Checkbox, ErrorAlert, Icon, Input, PasswordInput } from '@/components/ui';
import { useErrorText } from '@/i18n/helpers';
import { ApiError } from '@/lib/api/errors';
import { useDeviceCredential } from '@/lib/auth/useDeviceCredential';
import { readString, StorageKeys, writeString } from '@/lib/storage';
import { authApi } from './api';
import { readLogoutNotice, useAuth, type LogoutNotice } from './AuthProvider';

/** session.forceLogout reasonKey → auth.reasons.* (unknown keys fall back to the generic force-logout text). */
const FORCE_LOGOUT_REASONS: Record<string, string> = {
  'session.revoked': 'forceLogout',
  'session.matchCompleted': 'matchCompleted',
  'session.loggedOut': 'sessionLoggedOut',
  'session.passwordChanged': 'passwordChanged',
  'session.deviceRevoked': 'deviceRevoked',
};

function noticeKey(notice: LogoutNotice): string {
  if (notice.reason === 'forceLogout') return FORCE_LOGOUT_REASONS[notice.code ?? ''] ?? 'forceLogout';
  return notice.reason;
}

export default function LoginPage() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { status, me, login, can } = useAuth();
  const location = useLocation();
  const credential = useDeviceCredential();
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  // "Keep me signed in" is remembered for this browser (the last choice is preselected).
  const [rememberMe, setRememberMe] = useState(() => readString(localStorage, StorageKeys.rememberMe) === '1');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const deviceStatus = useQuery({
    queryKey: ['auth', 'device-status', credential?.deviceId],
    queryFn: authApi.deviceStatus,
    enabled: !!credential,
    staleTime: 30_000,
  });
  const [notice] = useState<LogoutNotice | null>(() => readLogoutNotice());

  useEffect(() => {
    document.title = `${t('auth.login.title')} · ${t('common.appName')}`;
  }, [t]);

  if (status === 'authenticated' && me) {
    // Return to the page that required sign-in only if this (possibly different) account may open it.
    const from = (location.state as { from?: string } | null)?.from;
    const target = from && from !== '/login' && from !== '/' ? NAV_ITEMS.filter((i) => from.startsWith(i.path)).sort((a, b) => b.path.length - a.path.length)[0] : undefined;
    const allowed = !!target && can(target.requirement) && notice?.reason !== 'loggedOut';
    return <Navigate to={allowed ? from! : landingPath(me.roles, can)} replace />;
  }

  const errors = {
    userName: !userName.trim() ? t('validation.required') : undefined,
    password: !password ? t('validation.required') : undefined,
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (errors.userName || errors.password || pending) return;
    setPending(true);
    setError(null);
    try {
      writeString(localStorage, StorageKeys.rememberMe, rememberMe ? '1' : '0');
      await login({ userName: userName.trim(), password, rememberMe });
    } catch (err) {
      setError(err);
      setPassword('');
      setSubmitted(false);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-card__top">
          <div className="auth-card__brand">
            <span className="sidebar__logo" aria-hidden="true">
              A
            </span>
            <div>
              <div style={{ fontWeight: 700, letterSpacing: '0.04em' }}>{t('common.appName')}</div>
              <div className="subtle" style={{ fontSize: 'var(--fs-sm)' }}>
                {t('common.appTagline')}
              </div>
            </div>
          </div>
          <LanguageSwitcher />
        </div>

        <section className="card auth-card__panel">
          <form className="form" onSubmit={(e) => void submit(e)} noValidate>
            <div>
              <h1 style={{ fontSize: 'var(--fs-xl)' }}>{t('auth.login.title')}</h1>
              <p className="muted" style={{ marginTop: 4 }}>
                {t('auth.login.subtitle')}
              </p>
            </div>
            {notice && !error && (
              <Alert
                tone={notice.reason === 'loggedOut' ? 'info' : 'warning'}
                detail={notice.code && notice.reason !== 'forceLogout' ? errorText(new ApiError(0, notice.code)) : undefined}
              >
                {t(`auth.reasons.${noticeKey(notice)}`)}
              </Alert>
            )}
            <Input
              label={t('fields.userName')}
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              autoComplete="username"
              autoFocus
              error={submitted ? errors.userName : undefined}
            />
            <PasswordInput
              label={t('fields.password')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              error={submitted ? errors.password : undefined}
            />
            <Checkbox label={t('auth.login.rememberMe')} checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
            <ErrorAlert error={error} />
            <Button variant="primary" type="submit" block loading={pending}>
              {pending ? t('auth.login.submitting') : t('auth.login.submit')}
            </Button>
          </form>
        </section>

        <section className="card device-status" aria-label={t('auth.device.title')}>
          <span className={`device-status__icon ${credential ? 'device-status__icon--ok' : 'device-status__icon--none'}`}>
            <Icon name="monitor" />
          </span>
          <div className="stack-sm" style={{ gap: 2, minWidth: 0 }}>
            <strong>
              {credential ? t('auth.device.registered', { name: credential.name, code: credential.code }) : t('auth.device.none')}
            </strong>
            <span className="muted" style={{ fontSize: 'var(--fs-sm)' }}>
              {credential ? t('auth.device.registeredHint') : t('auth.device.noneHint')}
            </span>
            {credential && deviceStatus.data && (
              <span style={{ fontSize: 'var(--fs-sm)' }}>
                {deviceStatus.data.status ? (
                  <Badge tone={deviceStatus.data.valid ? 'success' : 'warning'} dot>
                    {t('auth.device.serverStatus', { status: t(`statuses.device.${deviceStatus.data.status}`) })}
                  </Badge>
                ) : (
                  <span style={{ color: 'var(--color-danger)' }}>{t('auth.device.invalid')}</span>
                )}
              </span>
            )}
            {credential && (
              <span className="subtle mono" style={{ fontSize: 'var(--fs-xs)', wordBreak: 'break-all' }}>
                {t('auth.device.id')}: {credential.deviceId}
              </span>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
