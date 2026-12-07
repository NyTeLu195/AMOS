import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LoadingState } from '@/components/ui';
import { useCurrentMatch } from '@/features/matches';
import { prematchKeys, usePreMatchRealtime, useTeamPortal } from '@/features/prematch/api';
import { PortalMatchPage } from './portal/PortalMatchPage';
import { PortalOverview } from './portal/PortalOverview';
import { TeamRoom } from './TeamRoomPage';
import './teamWorkspace.css';

/** Path of the team's schedule / pre-match pages inside the workspace (ADR-055). */
export const TEAM_PORTAL_PATH = '/team/schedule';

/**
 * Team workspace on the web (ADR-055): the match room when the team has an active match and the room is allowed in a
 * browser (multi-level setting "Match room on the web"), otherwise the team's schedule with the Game 1 lineup and item
 * requests of each upcoming match. Team Desktop renders {@link TeamRoom} directly (DesktopPage).
 */
export default function TeamWorkspacePage() {
  usePreMatchRealtime();
  return (
    <Routes>
      <Route index element={<TeamHome />} />
      <Route path="schedule" element={<PortalOverview />} />
      <Route path="matches/:matchId" element={<PortalMatchPage />} />
      <Route path="*" element={<Navigate to="/team" replace />} />
    </Routes>
  );
}

function TeamHome() {
  const queryClient = useQueryClient();
  const current = useCurrentMatch();
  const portal = useTeamPortal();
  const matchId = current.data ?? null;

  // A match was prepared / started / ended: the portal's current match and room permission change too.
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: prematchKeys.portal });
  }, [matchId, queryClient]);

  if (current.isLoading || (matchId && portal.isLoading)) {
    return (
      <div className="page">
        <LoadingState />
      </div>
    );
  }
  const roomAllowed = portal.data?.roomAllowed ?? true;
  if (matchId && roomAllowed) return <TeamRoom fallback={<PortalOverview />} portalLink={TEAM_PORTAL_PATH} />;
  return <PortalOverview />;
}
