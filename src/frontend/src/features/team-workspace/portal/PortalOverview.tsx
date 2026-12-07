import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, ConnectionIndicator, EmptyState, ErrorState, LoadingState, PageHeader } from '@/components/ui';
import { MatchStatusBadge, TeamLogo, type MatchStatus } from '@/features/matches';
import { useTeamPortal } from '@/features/prematch/api';
import { VenueLine, WindowBadge } from '@/features/prematch/components';
import type { PreMatchCard } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';
import './portal.css';

/** The team's upcoming matches with their pre-match submissions, and recent results (ADR-055). */
export function PortalOverview() {
  const { t } = useTranslation();
  const portal = useTeamPortal();
  const [showPast, setShowPast] = useState(false);
  const data = portal.data;

  const header = (
    <PageHeader
      title={t('prematch.portal.title')}
      subtitle={t('prematch.portal.subtitle')}
      actions={
        <>
          <ConnectionIndicator />
          <Button size="sm" icon="refresh" loading={portal.isFetching} onClick={() => void portal.refetch()}>
            {t('common.refresh')}
          </Button>
        </>
      }
    />
  );

  if (portal.isLoading)
    return (
      <div className="page">
        {header}
        <LoadingState />
      </div>
    );
  if (portal.error || !data)
    return (
      <div className="page">
        {header}
        <ErrorState error={portal.error} onRetry={() => void portal.refetch()} />
      </div>
    );

  const current = data.currentMatchId ? data.upcoming.find((m) => m.id === data.currentMatchId) : undefined;

  return (
    <div className="page">
      {header}
      <div className="tp-team">
        <TeamLogo src={data.teamLogo} name={data.teamName} size={40} />
        <strong>{data.teamName}</strong>
      </div>

      {current &&
        (data.roomAllowed ? (
          <Alert tone="success">
            <span>{t('prematch.portal.roomOpen', { code: current.code })}</span>{' '}
            <Link to="/team">{t('prematch.portal.enterRoom')}</Link>
          </Alert>
        ) : (
          <Alert tone="info">{t('prematch.portal.roomDesktopOnly', { code: current.code })}</Alert>
        ))}

      <h2 className="tp-section-title">{t('prematch.portal.upcoming')}</h2>
      {data.upcoming.length === 0 ? (
        <EmptyState icon="calendar" title={t('prematch.portal.noUpcoming')} description={t('prematch.portal.noUpcomingHint')} />
      ) : (
        <div className="tp-cards">
          {data.upcoming.map((m) => (
            <MatchCard key={m.id} match={m} teamId={data.teamId} />
          ))}
        </div>
      )}

      {data.past.length > 0 && (
        <>
          <h2 className="tp-section-title">
            <button type="button" className="link-button" onClick={() => setShowPast((v) => !v)}>
              {t('prematch.portal.past', { count: data.past.length })} {showPast ? '▴' : '▾'}
            </button>
          </h2>
          {showPast && (
            <div className="tp-cards tp-cards--compact">
              {data.past.map((m) => (
                <MatchCard key={m.id} match={m} teamId={data.teamId} past />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MatchCard({ match: m, teamId, past }: { match: PreMatchCard; teamId: string; past?: boolean }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const isA = m.teamAId === teamId;
  const opponent = isA ? { name: m.teamBName, logo: m.teamBLogo } : { name: m.teamAName, logo: m.teamALogo };
  const items = m.items;
  const stage = [m.stageName, m.groupName, m.round ? t('prematch.portal.round', { round: m.round }) : null].filter(Boolean).join(' · ');
  const won = m.winnerTeamId ? m.winnerTeamId === teamId : null;
  return (
    <Link to={`/team/matches/${m.id}`} className={`tp-card${past ? ' tp-card--past' : ''}`}>
      <div className="tp-card__head">
        <span className="tp-card__code">{m.code}</span>
        <MatchStatusBadge status={m.status as MatchStatus} />
      </div>
      <div className="tp-card__vs">
        <span className="muted">{t('prematch.portal.vs')}</span>
        <TeamLogo src={opponent.logo} name={opponent.name} size={28} />
        <strong>{opponent.name}</strong>
        {past && (
          <Badge tone={won === null ? 'neutral' : won ? 'success' : 'danger'}>
            {isA ? `${m.teamAScore} – ${m.teamBScore}` : `${m.teamBScore} – ${m.teamAScore}`}
          </Badge>
        )}
      </div>
      <div className="tp-card__meta">
        <span>{m.scheduledStartTime ? fmt.dateTime(m.scheduledStartTime) : t('prematch.portal.noTime')}</span>
        {stage && <span>{stage}</span>}
        <span>BO{m.bestOf}</span>
      </div>
      <VenueLine venue={m.venue} />
      {!past && (
        <div className="tp-card__status">
          {m.lineupWindow.enabled && (
            <div className="tp-card__row">
              <span>{t('prematch.lineup')}</span>
              {m.lineup?.submitted ? <Badge tone="success">{t('prematch.portal.lineupSubmitted')}</Badge> : <Badge tone="warning">{t('prematch.portal.lineupMissing')}</Badge>}
              <WindowBadge window={m.lineupWindow} />
            </div>
          )}
          {m.itemWindow.enabled && (
            <div className="tp-card__row">
              <span>{t('prematch.items')}</span>
              {items && items.draft + items.pending + items.approved + items.rejected > 0 ? (
                <span className="tp-counts">
                  {items.draft > 0 && <Badge tone="neutral">{t('prematch.portal.countDraft', { count: items.draft })}</Badge>}
                  {items.pending > 0 && <Badge tone="warning">{t('prematch.portal.countPending', { count: items.pending })}</Badge>}
                  {items.approved > 0 && <Badge tone="success">{t('prematch.portal.countApproved', { count: items.approved })}</Badge>}
                  {items.rejected > 0 && <Badge tone="danger">{t('prematch.portal.countRejected', { count: items.rejected })}</Badge>}
                </span>
              ) : (
                <span className="muted">{t('prematch.portal.noItems')}</span>
              )}
              <WindowBadge window={m.itemWindow} />
            </div>
          )}
        </div>
      )}
    </Link>
  );
}
