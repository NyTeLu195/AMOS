import { useTranslation } from 'react-i18next';
import { navItem, type NavKey } from '@/app/navigation';
import { Card } from './ui/Card';
import { PageHeader } from './ui/PageHeader';
import { EmptyState } from './ui/States';

/** Route placeholder for modules of later phases: title + description + EmptyState. */
export function ModulePlaceholder({ navKey }: { navKey: NavKey }) {
  const { t } = useTranslation();
  const item = navItem(navKey);
  return (
    <div className="page">
      <PageHeader title={t(`nav.${navKey}`)} subtitle={t(`modules.${navKey}`)} />
      <Card>
        <EmptyState icon={item.icon} title={t('placeholder.title')} description={t('placeholder.description')} />
      </Card>
    </div>
  );
}
