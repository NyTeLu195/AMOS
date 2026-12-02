import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader, Tabs } from '@/components/ui';

type Section = 'teams' | 'players' | 'transfers';

const PATHS: Record<Section, string> = { teams: '/teams', players: '/teams/players', transfers: '/teams/transfers' };

/** Page header + section tabs shared by the Teams / Players / Transfers lists. */
export function TeamsSectionHeader({ actions }: { actions?: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current: Section = pathname.startsWith('/teams/players') ? 'players' : pathname.startsWith('/teams/transfers') ? 'transfers' : 'teams';
  return (
    <>
      <PageHeader title={t('nav.teams')} subtitle={t(`teams.sections.${current}Subtitle`)} actions={actions} />
      <Tabs
        items={[
          { id: 'teams', label: t('teams.sections.teams') },
          { id: 'players', label: t('teams.sections.players') },
          { id: 'transfers', label: t('teams.sections.transfers') },
        ]}
        value={current}
        onChange={(id) => navigate(PATHS[id as Section])}
      />
    </>
  );
}
