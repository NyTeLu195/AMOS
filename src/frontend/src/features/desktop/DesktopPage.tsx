import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { ConnectionIndicator, Icon, LoadingState } from '@/components/ui';
import { authApi } from '@/features/auth/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { useErrorText } from '@/i18n/helpers';
import { isApiError } from '@/lib/api/errors';
import { tokenManager } from '@/lib/auth/tokenManager';
import { lazyPage } from '@/lib/staleBuild';
import type { DesktopWindowState } from '@/lib/api/types';
import { isDesktopHost, onWindowState, reportState, requestCredential, sendCommand, sendPolicy, setAttention, type DesktopCredential } from '@/lib/desktop/host';
import { useRealtimeEvent } from '@/lib/realtime/RealtimeProvider';
import './desktop.css';

const TeamWorkspacePage = lazyPage(() => import('@/features/team-workspace/TeamWorkspacePage'));

/** Retry delay after a failed machine sign-in (the endpoint is rate limited like a password login). */
const LOGIN_RETRY_MS = 15_000;

/**
 * Entry page of AMOS Team Desktop, the strategy-room app (ADR-047). The app gives the machine credential; the page polls
 * the machine's assignment, signs in as the team account the referee assigned (no password) and shows only the team
 * workspace. Unassigned → waiting screen; reassigned → the old session ends and the new team signs in.
 */
export default function DesktopPage() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const { status, me } = useAuth();
  const host = isDesktopHost();
  const [credential, setCredential] = useState<DesktopCredential | null | undefined>(undefined);
  const [loginError, setLoginError] = useState<unknown>(null);
  const loginState = useRef<{ busy: boolean; nextAt: number }>({ busy: false, nextAt: 0 });
  // Window state reported by the app, sent with the poll so the referee desk sees it (locked / reminding / hidden…).
  const windowState = useRef<DesktopWindowState | null>(null);
  useEffect(
    () =>
      onWindowState((state) => {
        windowState.current = state;
      }),
    [],
  );

  useEffect(() => {
    if (!host) return;
    let cancelled = false;
    void requestCredential().then((c) => {
      if (!cancelled) setCredential(c);
    });
    return () => {
      cancelled = true;
    };
  }, [host]);

  const assignment = useQuery({
    queryKey: ['desktop', 'assignment', credential?.deviceId],
    queryFn: () => authApi.deviceAssignment(credential!, windowState.current),
    enabled: !!credential,
    refetchInterval: 3_000,
    refetchIntervalInBackground: true,
  });
  const a = assignment.data;
  const signedInAsAssigned = status === 'authenticated' && !!a?.assigned && me?.id === a.userId;

  // Reminder / lock policy and referee desk commands go to the app. Commands come at once through realtime while a team
  // is signed in, and through the poll otherwise (the app runs each command id once).
  useEffect(() => {
    if (!a?.valid) return;
    sendPolicy({ enforceLock: a.enforceLock, lockAfterSeconds: a.lockAfterSeconds, recordScreen: a.recordScreen ?? true });
    if (a.command) sendCommand(a.command);
  }, [a]);
  useRealtimeEvent('desktop.command', (data) => {
    if (data?.commandId && (data.action === 'release' || data.action === 'hide')) sendCommand({ id: data.commandId, action: data.action });
  });

  // Sign in as the assigned team / leave when the assignment changed.
  useEffect(() => {
    if (!credential || !a) return;
    if (status === 'authenticated' && (!a.valid || !a.assigned || me?.id !== a.userId)) {
      void authApi.logout().catch(() => undefined).finally(() => tokenManager.end('loggedOut'));
      return;
    }
    if (status !== 'anonymous' || !a.valid || !a.assigned) return;
    const st = loginState.current;
    if (st.busy || Date.now() < st.nextAt) return;
    st.busy = true;
    authApi
      .deviceLogin(credential)
      .then((result) => {
        setLoginError(null);
        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'desktop' });
        tokenManager.setFromAuthResult(result);
      })
      .catch((error: unknown) => {
        setLoginError(error);
        st.nextAt = Date.now() + LOGIN_RETRY_MS;
      })
      .finally(() => {
        st.busy = false;
      });
  }, [credential, a, status, me?.id, queryClient]);

  const machine = a?.room || a?.name || credential?.machineName || null;
  useEffect(() => {
    reportState({ team: signedInAsAssigned ? (me?.displayName ?? null) : null, machine });
    if (!signedInAsAssigned) setAttention(false);
  }, [signedInAsAssigned, me?.displayName, machine]);

  if (signedInAsAssigned) {
    return (
      <div className="desktop-shell">
        <header className="desktop-bar">
          <span className="desktop-bar__brand">AMOS</span>
          <span className="desktop-bar__divider" aria-hidden="true" />
          <span className="desktop-bar__machine">
            <Icon name="monitor" size={14} aria-hidden="true" /> {machine}
          </span>
          <span className="desktop-bar__team">{me?.displayName}</span>
          <span className="desktop-bar__spacer" />
          <LanguageSwitcher />
          <ConnectionIndicator />
        </header>
        <main className="desktop-main">
          <Suspense fallback={<LoadingState />}>
            <TeamWorkspacePage />
          </Suspense>
        </main>
      </div>
    );
  }

  // ---------------------------------------------------------------- waiting / problem screens
  let tone: 'wait' | 'warn' = 'wait';
  let title = t('teamWorkspace.desktop.waitingTitle');
  let text = t('teamWorkspace.desktop.waitingText');
  if (!host) {
    tone = 'warn';
    title = t('teamWorkspace.desktop.browserTitle');
    text = t('teamWorkspace.desktop.browserText');
  } else if (credential === undefined || (credential && assignment.isLoading)) {
    title = t('teamWorkspace.desktop.connecting');
    text = '';
  } else if (credential === null) {
    tone = 'warn';
    title = t('teamWorkspace.desktop.notRegisteredTitle');
    text = t('teamWorkspace.desktop.notRegisteredText');
  } else if (assignment.error && !a) {
    tone = 'warn';
    title = t('teamWorkspace.desktop.offlineTitle');
    text = errorText(assignment.error);
  } else if (a && !a.valid) {
    tone = 'warn';
    title = a.status ? t('teamWorkspace.desktop.inactiveTitle') : t('teamWorkspace.desktop.notRegisteredTitle');
    text = a.status ? t('teamWorkspace.desktop.inactiveText', { status: a.status }) : t('teamWorkspace.desktop.notRegisteredText');
  } else if (a?.assigned) {
    title = t('teamWorkspace.desktop.signingIn', { team: a.displayName ?? '' });
    text = loginError ? errorText(loginError) : '';
    if (loginError && isApiError(loginError)) tone = 'warn';
  }

  return (
    <div className="desktop-idle">
      <IdleTitle title={title} />
      {/* Before a team signs in the choice stays on this machine; signed in, it is the team account's preference. */}
      <div className="desktop-idle__lang">
        <LanguageSwitcher />
      </div>
      <div className={`desktop-idle__card desktop-idle__card--${tone}`}>
        <div className="desktop-idle__icon" aria-hidden="true">
          <Icon name={tone === 'warn' ? 'alert' : 'monitor'} size={36} />
        </div>
        {machine && <div className="desktop-idle__machine">{machine}</div>}
        <h1 className="desktop-idle__title">{title}</h1>
        {text && <p className="desktop-idle__text">{text}</p>}
        {tone === 'wait' && <div className="desktop-idle__pulse" aria-hidden="true" />}
      </div>
      <div className="desktop-idle__footer">AMOS · {t('teamWorkspace.desktop.footer')}</div>
    </div>
  );
}

/** Replaces the title the team workspace left behind once the machine goes back to waiting. */
function IdleTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = `${title} · AMOS`;
  }, [title]);
  return null;
}
