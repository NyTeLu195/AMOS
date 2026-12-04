import { lazy, Suspense, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoadingState } from '@/components/ui';
import { LandingRedirect, RequireAuth, RequirePermission } from '@/features/auth/guards';
import LoginPage from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/StatusPages';
import { Permissions } from '@/lib/auth/permissions';
import { NAV_ITEMS, type NavKey } from './navigation';

/**
 * Page per navigation key. New modules replace their placeholder here (src/features/<area>/...).
 * Pages are code-split so each workspace only downloads what it uses.
 */
const PAGES: Record<NavKey, LazyExoticComponent<ComponentType>> = {
  adminHome: lazy(() => import('@/features/admin/home/AdminHomePage')),
  refereeWorkspace: lazy(() => import('@/features/referee/RefereeWorkspacePage')),
  teamWorkspace: lazy(() => import('@/features/team-workspace/TeamWorkspacePage')),
  obsWorkspace: lazy(() => import('@/features/obs/ObsWorkspacePage')),
  schedule: lazy(() => import('@/features/schedule/SchedulePage')),
  tournaments: lazy(() => import('@/features/tournaments/TournamentsPage')),
  overview: lazy(() => import('@/features/competition/OverviewPage')),
  teams: lazy(() => import('@/features/teams/TeamsPage')),
  standings: lazy(() => import('@/features/competition/StandingsPage')),
  competition: lazy(() => import('@/features/competition/CompetitionPage')),
  discipline: lazy(() => import('@/features/discipline/DisciplinePage')),
  approvals: lazy(() => import('@/features/approvals/ApprovalsPage')),
  heroes: lazy(() => import('@/features/heroes/HeroesPage')),
  heroSync: lazy(() => import('@/features/heroes/HeroSyncPage')),
  users: lazy(() => import('@/features/admin/users/UsersPage')),
  roles: lazy(() => import('@/features/admin/roles/RolesPage')),
  sessions: lazy(() => import('@/features/admin/sessions/SessionsPage')),
  devices: lazy(() => import('@/features/admin/devices/DevicesPage')),
  dataSync: lazy(() => import('@/features/sync/SyncPage')),
  auditLog: lazy(() => import('@/features/audit/AuditLogPage')),
  notifications: lazy(() => import('@/features/notifications/NotificationsPage')),
  profile: lazy(() => import('@/features/profile/ProfilePage')),
};

const DesktopPage = lazy(() => import('@/features/desktop/DesktopPage'));
// Printable match reports (ADR-048): full page without the app shell, so it prints as A4 pages.
const MatchReportPage = lazy(() => import('@/features/match-report/MatchReportPage'));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingState />}>{children}</Suspense>;
}

const protectedRoutes: RouteObject[] = NAV_ITEMS.map((item) => {
  const Page = PAGES[item.key];
  return {
    // "/*" lets a feature own nested routes (e.g. /tournaments/:id/seasons/:seasonId) with its own <Routes>.
    path: `${item.path}/*`,
    element: (
      <RequirePermission requirement={item.requirement}>
        <Lazy>
          <Page />
        </Lazy>
      </RequirePermission>
    ),
  };
});

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  // AMOS Team Desktop (strategy-room app, ADR-047): signs in by itself with the machine credential.
  { path: '/desktop', element: <Lazy><DesktopPage /></Lazy> },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/match-report/:matchId',
        element: (
          <RequirePermission requirement={{ anyOf: [Permissions.MatchesOperate] }}>
            <Lazy>
              <MatchReportPage />
            </Lazy>
          </RequirePermission>
        ),
      },
      {
        element: <AppLayout />,
        children: [{ index: true, element: <LandingRedirect /> }, ...protectedRoutes, { path: '*', element: <NotFoundPage /> }],
      },
    ],
  },
]);
