import type { IconName } from '@/components/ui/Icon';
import { Permissions as P, type PermissionRequirement } from '@/lib/auth/permissions';

export type NavSection = 'workspace' | 'competition' | 'heroes' | 'administration' | 'account';

/** Keys of `nav.<key>` (label) and `modules.<key>` (description). */
export type NavKey =
  | 'adminHome'
  | 'refereeWorkspace'
  | 'teamWorkspace'
  | 'obsWorkspace'
  | 'schedule'
  | 'itemReview'
  | 'venues'
  | 'discord'
  | 'tournaments'
  | 'overview'
  | 'teams'
  | 'standings'
  | 'competition'
  | 'discipline'
  | 'approvals'
  | 'heroes'
  | 'heroSync'
  | 'heroIconSamples'
  | 'users'
  | 'roles'
  | 'sessions'
  | 'devices'
  | 'dataSync'
  | 'auditLog'
  | 'notifications'
  | 'profile';

export interface NavItem {
  key: NavKey;
  path: string;
  icon: IconName;
  section: NavSection;
  /** Visible / routable when the user holds any of these permissions (UI only; the API enforces). */
  requirement?: PermissionRequirement;
}

export const NAV_SECTIONS: NavSection[] = ['workspace', 'competition', 'heroes', 'administration', 'account'];

export const NAV_ITEMS: NavItem[] = [
  {
    key: 'adminHome',
    path: '/admin',
    icon: 'home',
    section: 'workspace',
    requirement: { anyOf: [P.UsersManage, P.RolesManage, P.SessionsView, P.DevicesManage, P.AuditView, P.TournamentsManage, P.DataSyncManage] },
  },
  { key: 'refereeWorkspace', path: '/referee', icon: 'whistle', section: 'workspace', requirement: { anyOf: [P.MatchesOperate] } },
  { key: 'teamWorkspace', path: '/team', icon: 'flag', section: 'workspace', requirement: { anyOf: [P.TeamParticipate] } },
  { key: 'obsWorkspace', path: '/obs', icon: 'broadcast', section: 'workspace', requirement: { anyOf: [P.MatchesViewLive] } },
  { key: 'schedule', path: '/schedule', icon: 'calendar', section: 'workspace', requirement: { anyOf: [P.MatchesViewSchedule] } },
  { key: 'itemReview', path: '/item-review', icon: 'package', section: 'workspace', requirement: { anyOf: [P.ItemsView, P.ItemsReview] } },

  { key: 'tournaments', path: '/tournaments', icon: 'trophy', section: 'competition', requirement: { anyOf: [P.TournamentsView, P.TournamentsManage] } },
  { key: 'venues', path: '/venues', icon: 'pin', section: 'competition', requirement: { anyOf: [P.VenuesView, P.VenuesManage] } },
  { key: 'discord', path: '/discord', icon: 'bell', section: 'competition', requirement: { anyOf: [P.DiscordView, P.DiscordManage] } },
  { key: 'overview', path: '/overview', icon: 'bracket', section: 'competition', requirement: { anyOf: [P.StandingsView] } },
  {
    key: 'teams',
    path: '/teams',
    icon: 'users',
    section: 'competition',
    requirement: { anyOf: [P.TeamsManage, P.PlayersManage, P.RostersManage, P.TransfersManage] },
  },
  { key: 'standings', path: '/standings', icon: 'chart', section: 'competition', requirement: { anyOf: [P.StandingsView] } },
  { key: 'competition', path: '/competition', icon: 'trophy', section: 'competition', requirement: { anyOf: [P.CompetitionManage, P.MatchesCreateTieBreak] } },
  {
    key: 'discipline',
    path: '/discipline',
    icon: 'gavel',
    section: 'competition',
    requirement: { anyOf: [P.IncidentsManage, P.ViolationsRecord, P.PenaltiesWarn, P.PenaltiesRequest, P.PenaltiesManage] },
  },
  {
    key: 'approvals',
    path: '/approvals',
    icon: 'clipboard',
    section: 'competition',
    requirement: { anyOf: [P.ChangeRequestsCreate, P.ChangeRequestsReview] },
  },

  { key: 'heroes', path: '/heroes', icon: 'sword', section: 'heroes', requirement: { anyOf: [P.HeroesView, P.HeroesManage] } },
  { key: 'heroSync', path: '/heroes/sync', icon: 'sync', section: 'heroes', requirement: { anyOf: [P.HeroSyncExecute, P.HeroSyncViewHistory] } },
  { key: 'heroIconSamples', path: '/heroes/icon-samples', icon: 'image', section: 'heroes', requirement: { anyOf: [P.HeroesManageIconSamples] } },

  { key: 'users', path: '/admin/users', icon: 'user', section: 'administration', requirement: { anyOf: [P.UsersManage] } },
  { key: 'roles', path: '/admin/roles', icon: 'shield', section: 'administration', requirement: { anyOf: [P.RolesManage] } },
  { key: 'sessions', path: '/admin/sessions', icon: 'key', section: 'administration', requirement: { anyOf: [P.SessionsView] } },
  { key: 'devices', path: '/admin/devices', icon: 'monitor', section: 'administration', requirement: { anyOf: [P.DevicesView] } },
  { key: 'dataSync', path: '/admin/sync', icon: 'cloud', section: 'administration', requirement: { anyOf: [P.DataSyncManage] } },
  { key: 'auditLog', path: '/admin/audit', icon: 'file', section: 'administration', requirement: { anyOf: [P.AuditView] } },

  { key: 'notifications', path: '/notifications', icon: 'bell', section: 'account' },
  { key: 'profile', path: '/profile', icon: 'user', section: 'account' },
];

export function navItem(key: NavKey): NavItem {
  const item = NAV_ITEMS.find((i) => i.key === key);
  if (!item) throw new Error(`Unknown nav item ${key}`);
  return item;
}

/**
 * Role-based landing (§45): Admin / Referee Lead → admin workspace, Referee → referee workspace,
 * Team → team workspace, OBS → OBS workspace. Falls back to the first reachable page.
 */
export function landingPath(roles: readonly string[], can: (req: PermissionRequirement | undefined) => boolean): string {
  const byRole: [string, NavKey][] = [
    ['Admin', 'adminHome'],
    ['RefereeLead', 'adminHome'],
    ['Referee', 'refereeWorkspace'],
    ['OBS', 'obsWorkspace'],
    ['Team', 'teamWorkspace'],
  ];
  for (const [role, key] of byRole) {
    const item = navItem(key);
    if (roles.includes(role) && can(item.requirement)) return item.path;
  }
  const first = NAV_ITEMS.find((i) => i.key !== 'profile' && i.key !== 'notifications' && can(i.requirement));
  return first?.path ?? '/profile';
}
