import { useTranslation } from 'react-i18next';
import type { MatchSummaryDto } from './types';

/** Side-selection privilege of a match as text parts ({ team, games }), or null under the normal rules. */
export function useSidePriority() {
  const { t } = useTranslation();
  return (m: MatchSummaryDto) => {
    if (!m.sidePriorityTeam || !m.sidePriorityGames) return null;
    const n = m.sidePriorityGames;
    return {
      team: m.sidePriorityTeam === 'TeamA' ? m.teamAName : m.teamBName,
      games: n === 1 ? t('schedule.sidePriority.gamesOne') : t('schedule.sidePriority.gamesRange', { count: n }),
    };
  };
}
