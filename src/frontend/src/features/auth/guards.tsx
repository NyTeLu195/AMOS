import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { landingPath } from '@/app/navigation';
import { ErrorState, LoadingState } from '@/components/ui';
import type { PermissionRequirement } from '@/lib/auth/permissions';
import { useAuth } from './AuthProvider';
import { ForbiddenPage } from './StatusPages';

/** Requires a signed-in user; otherwise redirects to /login and comes back afterwards. */
export function RequireAuth() {
  const { t } = useTranslation();
  const { status, restoreError, retryRestore } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="full-center">
        <LoadingState message={t('auth.restoring')} />
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="full-center">
        <ErrorState error={restoreError} onRetry={retryRestore} />
      </div>
    );
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

/** Permission gate for a route element. */
export function RequirePermission({ requirement, children }: { requirement?: PermissionRequirement; children: ReactNode }) {
  const { can } = useAuth();
  return can(requirement) ? <>{children}</> : <ForbiddenPage />;
}

/** "/" → role-based landing page. */
export function LandingRedirect() {
  const { me, can } = useAuth();
  if (!me) return null;
  return <Navigate to={landingPath(me.roles, can)} replace />;
}
