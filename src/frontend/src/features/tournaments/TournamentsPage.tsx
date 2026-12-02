import { Navigate, Route, Routes } from 'react-router-dom';
import '@/features/teams/teams.css';
import { SeasonDetailView } from './views/SeasonDetailView';
import { StageDetailView } from './views/StageDetailView';
import { SystemDefaultView } from './views/SystemDefaultView';
import { TournamentDetailView } from './views/TournamentDetailView';
import { TournamentListView } from './views/TournamentListView';
import './tournaments.css';

/** Tournaments → seasons → stages → groups, configuration (§6–§10), referee assignment, hero availability. */
export default function TournamentsPage() {
  return (
    <Routes>
      <Route index element={<TournamentListView />} />
      <Route path="system-default" element={<SystemDefaultView />} />
      <Route path=":tournamentId" element={<TournamentDetailView />} />
      <Route path=":tournamentId/seasons/:seasonId" element={<SeasonDetailView />} />
      <Route path=":tournamentId/seasons/:seasonId/stages/:stageId" element={<StageDetailView />} />
      <Route path="*" element={<Navigate to="/tournaments" replace />} />
    </Routes>
  );
}
