import { useTranslation } from 'react-i18next';
import { Card, EmptyState, PageHeader } from '@/components/ui';
import { ScopeSelector, useScopeParams } from './components/ScopeSelector';
import { SeasonOverview } from './overview/SeasonOverview';
import './competition.css';

/**
 * Read-only season competition overview for roles that follow tournaments without managing them
 * (Referee, OBS, Referee Lead, Admin): tournament + season selection (?tournament=&season=), stage in ?stage=.
 */
export default function OverviewPage() {
  const { t } = useTranslation();
  const scope = useScopeParams();
  return (
    <div className="page comp-page">
      <PageHeader title={t('nav.overview')} subtitle={t('modules.overview')} />
      <Card>
        <ScopeSelector scope={scope} seasonOnly />
      </Card>
      {scope.seasonId ? (
        <Card>
          <SeasonOverview seasonId={scope.seasonId} stageId={scope.stageId} onStageChange={(id) => scope.set('stage', id)} />
        </Card>
      ) : (
        <EmptyState icon="bracket" title={t('competition.overview.selectTitle')} description={t('competition.overview.selectDescription')} />
      )}
    </div>
  );
}
