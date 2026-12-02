import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { landingPath } from '@/app/navigation';
import { Card, EmptyState, PageHeader } from '@/components/ui';
import { useAuth } from './AuthProvider';

function HomeLink() {
  const { t } = useTranslation();
  const { me, can } = useAuth();
  return (
    <Link className="btn btn--primary" to={me ? landingPath(me.roles, can) : '/login'}>
      {t('pages.goHome')}
    </Link>
  );
}

/** Shown in place of a page the user's permissions do not allow (the API enforces it as well). */
export function ForbiddenPage() {
  const { t } = useTranslation();
  return (
    <div className="page">
      <PageHeader title={t('pages.forbidden.title')} />
      <Card>
        <EmptyState icon="lock" title={t('pages.forbidden.title')} description={t('pages.forbidden.description')} action={<HomeLink />} />
      </Card>
    </div>
  );
}

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="page">
      <PageHeader title={t('pages.notFound.title')} />
      <Card>
        <EmptyState icon="search" title={t('pages.notFound.title')} description={t('pages.notFound.description')} action={<HomeLink />} />
      </Card>
    </div>
  );
}
