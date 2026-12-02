import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { MatchEvents, matchKeys, useCurrentMatch, useMatchEvents } from '@/features/matches';
import { Permissions } from '@/lib/auth/permissions';

/** Path of the Team workspace (navigation item `teamWorkspace`). */
export const TEAM_WORKSPACE_PATH = '/team';

/**
 * Automatic join (§17.1). Mount once inside the authenticated layout (renders nothing). For accounts with
 * Team.Participate it (a) checks GET /api/matches/current after sign-in and (b) listens to `match.prepared`
 * (pushed to the Team account's user group, even outside the match room) and navigates to the Team workspace
 * when a match of this team is prepared / active. Each match id triggers at most one automatic navigation,
 * so the user can still leave the page afterwards.
 */
export function MatchAutoJoin() {
  const { hasPermission, me } = useAuth();
  const enabled = hasPermission(Permissions.TeamParticipate);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const current = useCurrentMatch({ enabled });
  const handled = useRef<Set<string>>(new Set());

  // match.prepared arrives through the user group; refresh "current" immediately (useCurrentMatch debounces too).
  useMatchEvents(
    null,
    () => void queryClient.invalidateQueries({ queryKey: matchKeys.current }),
    [MatchEvents.Prepared, MatchEvents.Started],
    enabled,
  );

  // A different account signed in on this tab: allow auto-join again.
  useEffect(() => {
    handled.current = new Set();
  }, [me?.id]);

  const matchId = enabled ? (current.data ?? null) : null;
  const onTeamPage = location.pathname === TEAM_WORKSPACE_PATH || location.pathname.startsWith(`${TEAM_WORKSPACE_PATH}/`);

  useEffect(() => {
    if (!matchId || handled.current.has(matchId)) return;
    handled.current.add(matchId);
    if (!onTeamPage) navigate(TEAM_WORKSPACE_PATH);
  }, [matchId, onTeamPage, navigate]);

  return null;
}
