import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LoadingState, PageHeader } from '@/components/ui';
import { useCurrentMatch } from '@/features/matches';
import { MatchPicker } from './components/MatchPicker';
import { Workspace } from './components/Workspace';
import './referee.css';

/**
 * Referee workspace (§45.1). `?matchId=` (e.g. from the schedule) opens that match; without it the active match
 * (GET /api/matches/current) opens directly; `?view=matches` shows the match picker.
 */
export default function RefereeWorkspacePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const matchIdParam = params.get('matchId');
  const showPicker = params.get('view') === 'matches';
  const current = useCurrentMatch({ enabled: !matchIdParam });

  const open = (matchId: string) => setParams({ matchId });
  const back = () => setParams({ view: 'matches' });

  const matchId = matchIdParam ?? (showPicker ? null : (current.data ?? null));

  // Pin the active match in the URL so the workspace stays on it after End Match (current → null).
  useEffect(() => {
    if (!matchIdParam && !showPicker && current.data) setParams({ matchId: current.data }, { replace: true });
  }, [matchIdParam, showPicker, current.data, setParams]);

  if (!matchIdParam && !showPicker && current.isLoading) return <LoadingState />;

  return (
    <div className="page ref-page">
      {matchId ? (
        <Workspace key={matchId} matchId={matchId} onBack={back} />
      ) : (
        <>
          <PageHeader title={t('nav.refereeWorkspace')} subtitle={t('referee.picker.subtitle')} />
          <MatchPicker onOpen={open} />
        </>
      )}
    </div>
  );
}
