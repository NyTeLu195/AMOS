import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Card, Checkbox, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePreMatchRealtime } from '@/features/prematch/api';
import { Permissions } from '@/lib/auth/permissions';
import { useReviewMatches } from './api';
import { MatchItemsPanel } from './MatchItemsPanel';
import { MatchList } from './MatchList';
import './item-review.css';

/**
 * Item requests review (ADR-055): matches with items on the left, the items of the selected match per team on the
 * right (`?match=` keeps the selection linkable). The Referee Lead approves / rejects; referees only look.
 */
export default function ItemReviewPage() {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const reviewer = hasPermission(Permissions.ItemsReview);
  usePreMatchRealtime();

  const [params, setParams] = useSearchParams();
  const selectedId = params.get('match');
  const includeAll = params.get('all') === '1';
  const matches = useReviewMatches(includeAll);

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page item-review">
      <PageHeader title={t('itemReview.title')} subtitle={reviewer ? t('itemReview.subtitleReviewer') : t('itemReview.subtitleViewer')} />
      <div className="ir-layout">
        <aside className="ir-layout__list">
          <Card
            title={t('itemReview.matches.title')}
            actions={<Checkbox label={t('itemReview.matches.showAll')} checked={includeAll} onChange={(e) => update('all', e.target.checked ? '1' : null)} />}
            flush
          >
            {matches.isLoading ? (
              <LoadingState />
            ) : matches.error ? (
              <ErrorState error={matches.error} onRetry={() => void matches.refetch()} />
            ) : (matches.data ?? []).length === 0 ? (
              <EmptyState icon="package" title={includeAll ? t('itemReview.matches.emptyAll') : t('itemReview.matches.empty')} />
            ) : (
              <MatchList matches={matches.data ?? []} selectedId={selectedId} onSelect={(id) => update('match', id)} />
            )}
          </Card>
        </aside>
        <section className="ir-layout__detail">
          {selectedId ? (
            <MatchItemsPanel key={selectedId} matchId={selectedId} />
          ) : (
            <Card>
              <EmptyState icon="package" title={t('itemReview.selectMatch')} />
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
