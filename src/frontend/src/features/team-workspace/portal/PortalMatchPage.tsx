import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, ErrorState, LoadingState, PageHeader, Tabs } from '@/components/ui';
import { MatchStatusBadge, TeamLogo, type MatchStatus } from '@/features/matches';
import { useTeamPortalMatch } from '@/features/prematch/api';
import { VenueLine } from '@/features/prematch/components';
import { useFormat } from '@/i18n/helpers';
import { ItemsTab } from './ItemsTab';
import { LineupTab } from './LineupTab';
import './portal.css';

/** One upcoming match of the team: Game 1 lineup and item requests (ADR-055). */
export function PortalMatchPage() {
  const { t } = useTranslation();
  const fmt = useFormat();
  const { matchId } = useParams();
  const [params, setParams] = useSearchParams();
  const q = useTeamPortalMatch(matchId);
  const data = q.data;

  const back = (
    <Link className="btn btn--ghost btn--sm" to="/team/schedule">
      ← {t('prematch.portal.back')}
    </Link>
  );

  if (q.isLoading)
    return (
      <div className="page">
        <PageHeader title={t('prematch.portal.title')} actions={back} />
        <LoadingState />
      </div>
    );
  if (q.error || !data)
    return (
      <div className="page">
        <PageHeader title={t('prematch.portal.title')} actions={back} />
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );

  const m = data.match;
  const isA = m.teamAId === data.teamId;
  const opponent = isA ? { name: m.teamBName, logo: m.teamBLogo } : { name: m.teamAName, logo: m.teamALogo };
  const tabs = [
    ...(m.lineupWindow.enabled || data.submittedLineup || data.preparedLineup ? [{ id: 'lineup', label: t('prematch.lineup') }] : []),
    ...(m.itemWindow.enabled || data.items.length > 0
      ? [{ id: 'items', label: <>{t('prematch.items')} {data.items.length > 0 && <Badge tone="neutral">{data.items.length}</Badge>}</> }]
      : []),
  ];
  const tab = tabs.some((x) => x.id === params.get('tab')) ? params.get('tab')! : (tabs[0]?.id ?? '');

  return (
    <div className="page">
      <PageHeader
        title={t('prematch.portal.matchTitle', { code: m.code })}
        actions={
          <>
            {back}
            <Button size="sm" icon="refresh" loading={q.isFetching} onClick={() => void q.refetch()}>
              {t('common.refresh')}
            </Button>
          </>
        }
      />
      <div className="tp-match-head card">
        <div className="tp-card__vs">
          <span className="muted">{t('prematch.portal.vs')}</span>
          <TeamLogo src={opponent.logo} name={opponent.name} size={32} />
          <strong>{opponent.name}</strong>
          <MatchStatusBadge status={m.status as MatchStatus} />
        </div>
        <div className="tp-card__meta">
          <span>{m.scheduledStartTime ? fmt.dateTime(m.scheduledStartTime) : t('prematch.portal.noTime')}</span>
          {m.stageName && <span>{[m.stageName, m.groupName, m.round ? t('prematch.portal.round', { round: m.round }) : null].filter(Boolean).join(' · ')}</span>}
          <span>BO{m.bestOf}</span>
          <VenueLine venue={m.venue} />
        </div>
      </div>

      {tabs.length === 0 ? (
        <p className="muted">{t('prematch.portal.nothingToSubmit')}</p>
      ) : (
        <>
          <Tabs items={tabs} value={tab} onChange={(id) => setParams({ tab: id }, { replace: true })} />
          {tab === 'lineup' && <LineupTab data={data} />}
          {tab === 'items' && <ItemsTab data={data} />}
        </>
      )}
    </div>
  );
}
