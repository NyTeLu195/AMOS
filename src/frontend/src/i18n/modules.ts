/** Feature-area translation bundles. Each area owns src/features/<area>/i18n/*.ts. */
import { bundle as heroesBundle } from '@/features/heroes/i18n';
import { bundle as auditBundle } from '@/features/audit/i18n';
import { bundle as notificationCenterBundle } from '@/features/notifications/i18n';
import { bundle as tournamentsBundle } from '@/features/tournaments/i18n';
import { bundle as teamsBundle } from '@/features/teams/i18n';
import { bundle as disciplineBundle } from '@/features/discipline/i18n';
import { bundle as approvalsBundle } from '@/features/approvals/i18n';
import { bundle as matchesBundle } from '@/features/matches/i18n';
import { bundle as refereeBundle } from '@/features/referee/i18n';
import { bundle as scheduleBundle } from '@/features/schedule/i18n';
import { bundle as teamWorkspaceBundle } from '@/features/team-workspace/i18n';
import { bundle as obsBundle } from '@/features/obs/i18n';
import { bundle as competitionBundle } from '@/features/competition/i18n';
import { bundle as syncBundle } from '@/features/sync/i18n';
import { bundle as matchReportBundle } from '@/features/match-report/i18n';
import { bundle as prematchBundle } from '@/features/prematch/i18n';
import { bundle as venuesBundle } from '@/features/venues/i18n';
import { bundle as discordBundle } from '@/features/discord/i18n';
import { bundle as itemReviewBundle } from '@/features/item-review/i18n';
import type { LocaleBundle } from './types';

export const moduleBundles: LocaleBundle[] = [
  heroesBundle,
  auditBundle,
  notificationCenterBundle,
  tournamentsBundle,
  teamsBundle,
  disciplineBundle,
  approvalsBundle,
  matchesBundle,
  refereeBundle,
  scheduleBundle,
  teamWorkspaceBundle,
  obsBundle,
  competitionBundle,
  syncBundle,
  matchReportBundle,
  prematchBundle,
  venuesBundle,
  discordBundle,
  itemReviewBundle,
];
