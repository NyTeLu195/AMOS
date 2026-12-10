import { Suspense, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoadingState } from '@/components/ui';
import { LandingRedirect, RequireAuth, RequirePermission } from '@/features/auth/guards';
import LoginPage from '@/features/auth/LoginPage';
import { NotFoundPage } from '@/features/auth/StatusPages';
import { Permissions } from '@/lib/auth/permissions';
import { lazyPage } from '@/lib/staleBuild';
import { NAV_ITEMS, type NavKey } from './navigation';

/**
 * Page per navigation key. New modules replace their placeholder here (src/features/<area>/...).
 * Pages are code-split so each workspace only downloads what it uses.
 */
const PAGES: Record<NavKey, LazyExoticComponent<ComponentType>> = {
  adminHome: lazyPage(() => import('@/features/admin/home/AdminHomePage')),
  refereeWorkspace: lazyPage(() => import('@/features/referee/RefereeWorkspacePage')),
  teamWorkspace: lazyPage(() => import('@/features/team-workspace/TeamWorkspacePage')),
  obsWorkspace: lazyPage(() => import('@/features/obs/ObsWorkspacePage')),
  schedule: lazyPage(() => import('@/features/schedule/SchedulePage')),
  itemReview: lazyPage(() => import('@/features/item-review/ItemReviewPage')),
  venues: lazyPage(() => import('@/features/venues/VenuesPage')),
  discord: lazyPage(() => import('@/features/discord/DiscordPage')),
  tournaments: lazyPage(() => import('@/features/tournaments/TournamentsPage')),
  overview: lazyPage(() => import('@/features/competition/OverviewPage')),
  teams: lazyPage(() => import('@/features/teams/TeamsPage')),
  standings: lazyPage(() => import('@/features/competition/StandingsPage')),
  competition: lazyPage(() => import('@/features/competition/CompetitionPage')),
  discipline: lazyPage(() => import('@/features/discipline/DisciplinePage')),
  approvals: lazyPage(() => import('@/features/approvals/ApprovalsPage')),
  heroes: lazyPage(() => import('@/features/heroes/HeroesPage')),
  heroSync: lazyPage(() => import('@/features/heroes/HeroSyncPage')),
  heroIconSamples: lazyPage(() => import('@/features/heroes/HeroIconSamplesPage')),
  users: lazyPage(() => import('@/features/admin/users/UsersPage')),
  roles: lazyPage(() => import('@/features/admin/roles/RolesPage')),
  sessions: lazyPage(() => import('@/features/admin/sessions/SessionsPage')),
  devices: lazyPage(() => import('@/features/admin/devices/DevicesPage')),
  dataSync: lazyPage(() => import('@/features/sync/SyncPage')),
  auditLog: lazyPage(() => import('@/features/audit/AuditLogPage')),
  notifications: lazyPage(() => import('@/features/notifications/NotificationsPage')),
  profile: lazyPage(() => import('@/features/profile/ProfilePage')),
};

const DesktopPage = lazyPage(() => import('@/features/desktop/DesktopPage'));
// Printable match reports (ADR-048): full page without the app shell, so it prints as A4 pages.
const MatchReportPage = lazyPage(() => import('@/features/match-report/MatchReportPage'));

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
          <RequirePermission requirement={{ anyOf: [Permissions.MatchesViewReport] }}>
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
