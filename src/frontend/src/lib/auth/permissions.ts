/**
 * Permission catalog mirrored from Amos.BuildingBlocks/Security/Permissions.cs.
 * The UI only uses permissions to hide/show navigation and actions; the backend enforces every one.
 */
export const Permissions = {
  UsersManage: 'Users.Manage',
  RolesManage: 'Roles.Manage',
  PasswordReset: 'Users.PasswordReset',
  SessionsView: 'Sessions.View',
  SessionsForceLogout: 'Sessions.ForceLogout',
  DevicesView: 'Devices.View',
  DevicesManage: 'Devices.Manage',
  SystemConfigure: 'System.Configure',
  DataSyncManage: 'DataSync.Manage',
  AuditView: 'Audit.View',

  TournamentsView: 'Tournaments.View',
  TournamentsManage: 'Tournaments.Manage',
  TeamsManage: 'Teams.Manage',
  PlayersManage: 'Players.Manage',
  RostersManage: 'Rosters.Manage',
  TransfersManage: 'Transfers.Manage',
  RefereesAssign: 'Referees.Assign',
  /** Venues screen, read only. */
  VenuesView: 'Venues.View',
  /** Create / edit venues and areas. */
  VenuesManage: 'Venues.Manage',
  /** Discord screen: bot state, team channels (ADR-056). */
  DiscordView: 'Discord.View',
  /** Link codes, test messages, tags, disconnect (ADR-056). */
  DiscordManage: 'Discord.Manage',

  HeroesView: 'Heroes.View',
  HeroesManage: 'Heroes.Manage',
  HeroesManageAvailability: 'Heroes.ManageAvailability',
  HeroSyncExecute: 'HeroSync.Execute',
  HeroSyncViewHistory: 'HeroSync.ViewHistory',

  MatchesViewSchedule: 'Matches.ViewSchedule',
  MatchesSchedule: 'Matches.Schedule',
  MatchesCreateTieBreak: 'Matches.CreateTieBreak',
  MatchesOperate: 'Matches.Operate',
  MatchesForceStart: 'Matches.ForceStart',
  MatchesControlTimer: 'Matches.ControlTimer',
  MatchesOverride: 'Matches.Override',
  /** Shows "apply without the opponent's acceptance" in the override popup. */
  MatchesOverrideWithoutAcceptance: 'Matches.OverrideWithoutAcceptance',
  MatchesRemake: 'Matches.Remake',
  MatchesViewLive: 'Matches.ViewLive',
  MatchesViewHistory: 'Matches.ViewHistory',
  MatchesDirectEdit: 'Matches.DirectEdit',
  /** Test support: return a match to Scheduled (only when the server enables Matches:ResetEnabled). */
  MatchesReset: 'Matches.Reset',
  /** Approve / reject the teams' item requests (ADR-055). */
  ItemsReview: 'Items.Review',
  /** Item review screen, read only (ADR-055). */
  ItemsView: 'Items.View',
  /** Open / print the Match Report (ADR-048). */
  MatchesViewReport: 'Matches.ViewReport',
  MatchesCheckBanScreen: 'Matches.CheckBanScreen',
  HeroesManageIconSamples: 'Heroes.ManageIconSamples',
  TeamParticipate: 'Team.Participate',

  IncidentsManage: 'Incidents.Manage',
  ViolationsRecord: 'Violations.Record',
  PenaltiesWarn: 'Penalties.Warn',
  PenaltiesRequest: 'Penalties.Request',
  PenaltiesManage: 'Penalties.Manage',

  ChangeRequestsCreate: 'ChangeRequests.Create',
  ChangeRequestsReview: 'ChangeRequests.Review',

  StandingsView: 'Standings.View',
  StandingsConfigureRankingPoints: 'Standings.ConfigureRankingPoints',
  StandingsConfigureTieBreaker: 'Standings.ConfigureTieBreaker',
  StandingsManualRank: 'Standings.ManualRank',
  StandingsAdjustPoints: 'Standings.AdjustPoints',
  StandingsPublish: 'Standings.Publish',
  StandingsRestoreAutomaticRank: 'Standings.RestoreAutomaticRank',
  StandingsManageQualification: 'Standings.ManageQualification',
  CompetitionManage: 'Competition.Manage',

  NotificationsAcknowledge: 'Notifications.Acknowledge',
  NotificationsMonitor: 'Notifications.Monitor',
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];

export type PermissionGroup =
  | 'identity'
  | 'tournament'
  | 'heroes'
  | 'matches'
  | 'discipline'
  | 'approval'
  | 'competition'
  | 'notifications'
  | 'other';

export const PERMISSION_GROUP_ORDER: PermissionGroup[] = [
  'identity',
  'tournament',
  'heroes',
  'matches',
  'discipline',
  'approval',
  'competition',
  'notifications',
  'other',
];

const PREFIX_GROUPS: Record<string, PermissionGroup> = {
  Users: 'identity',
  Roles: 'identity',
  Sessions: 'identity',
  Devices: 'identity',
  System: 'identity',
  DataSync: 'identity',
  Audit: 'identity',
  Tournaments: 'tournament',
  Teams: 'tournament',
  Players: 'tournament',
  Rosters: 'tournament',
  Transfers: 'tournament',
  Referees: 'tournament',
  Venues: 'tournament',
  Discord: 'tournament',
  Heroes: 'heroes',
  HeroSync: 'heroes',
  Matches: 'matches',
  Team: 'matches',
  Items: 'matches',
  Incidents: 'discipline',
  Violations: 'discipline',
  Penalties: 'discipline',
  ChangeRequests: 'approval',
  Standings: 'competition',
  Competition: 'competition',
  Notifications: 'notifications',
};

export function permissionGroup(permission: string): PermissionGroup {
  return PREFIX_GROUPS[permission.split('.')[0]] ?? 'other';
}

/** Requirement for a route/nav item: any of the listed permissions (empty = any signed-in user). */
export interface PermissionRequirement {
  anyOf?: readonly string[];
}

export function satisfies(granted: ReadonlySet<string>, requirement: PermissionRequirement | undefined): boolean {
  if (!requirement?.anyOf || requirement.anyOf.length === 0) return true;
  return requirement.anyOf.some((p) => granted.has(p));
}
