import { MatchNotificationsPanel } from '@/features/notifications';

/**
 * What OBS needs to act on (ADR-044): match start / end, side selection, substitutions. The server only sends these
 * categories to OBS accounts; older notifications of other categories are hidden unless still awaiting acknowledgement.
 */
const OBS_CATEGORIES: ReadonlySet<string> = new Set(['MatchStart', 'MatchCompletion', 'SideSelection', 'Substitution']);

/** OBS notification panel (§37): the shared live-workspace panel limited to the OBS categories. */
export function ObsNotificationsPanel({ matchId }: { matchId: string | null }) {
  return <MatchNotificationsPanel matchId={matchId} categories={OBS_CATEGORIES} className="obs-ntf" />;
}
