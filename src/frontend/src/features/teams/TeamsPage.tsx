import { Navigate, Route, Routes } from 'react-router-dom';
import { PlayerDetailView } from './views/PlayerDetailView';
import { PlayersListView } from './views/PlayersListView';
import { TeamDetailView } from './views/TeamDetailView';
import { TeamsListView } from './views/TeamsListView';
import { TransfersView } from './views/TransfersView';
import './teams.css';

/** Teams, players, rosters (via tournaments → season) and transfers (§11–§13). */
export default function TeamsPage() {
  return (
    <Routes>
      <Route index element={<TeamsListView />} />
      <Route path="players" element={<PlayersListView />} />
      <Route path="players/:playerId" element={<PlayerDetailView />} />
      <Route path="transfers" element={<TransfersView />} />
      <Route path=":teamId" element={<TeamDetailView />} />
      <Route path="*" element={<Navigate to="/teams" replace />} />
    </Routes>
  );
}
