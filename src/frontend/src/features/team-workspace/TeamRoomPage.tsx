import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ConnectionIndicator, EmptyState, ErrorState, LoadingState, PageHeader, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import {
  MatchEvents,
  matchKeys,
  useCurrentMatch,
  useLiveMatch,
  DataFreshnessBanner,
  useMatchRosters,
  type MatchEventPayloads,
} from '@/features/matches';
import { isApiError } from '@/lib/api/errors';
import { Permissions } from '@/lib/auth/permissions';
import { TeamMatchRoom } from './components/TeamMatchRoom';
import './teamWorkspace.css';

/**
 * Team match room (§45.2, §17): only the team's current active match. States: no active match (waiting screen,
 * refreshed by `match.prepared` pushed to the team account, or `fallback`) and the Match Room.
 * Team Desktop shows it as is; on the web the team workspace shows it only when the room is allowed (ADR-055).
 */
export default function TeamRoomPage() {
  return <TeamRoom />;
}

export function TeamRoom({ fallback, portalLink }: { fallback?: ReactNode; portalLink?: string }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canAct = hasPermission(Permissions.TeamParticipate);
  const current = useCurrentMatch();
  const matchId = current.data ?? null;

  const live = useLiveMatch(matchId, {
    onEvent: (event, data) => {
      switch (event) {
        case MatchEvents.Started:
          toast.info(t('teamWorkspace.events.started'));
          break;
        case MatchEvents.ConfirmationOpened:
          toast.show(t('teamWorkspace.events.confirmationOpened', { number: (data as MatchEventPayloads['confirmation.opened']).gameNumber }), 'warning', 10_000);
          break;
        case MatchEvents.OverrideRequested: {
          const o = data as MatchEventPayloads['override.requested'];
          if (o.targetTeamId === live.snapshot?.viewer.teamId) toast.show(t('teamWorkspace.events.overrideRequested'), 'warning', 10_000);
          break;
        }
        case MatchEvents.GameStarted:
          toast.info(t('teamWorkspace.events.gameStarted', { number: (data as MatchEventPayloads['game.started']).gameNumber }));
          break;
        case MatchEvents.Completed:
          // The backend revokes every Team session right after this event (§17.3); the global handler then
          // returns to the login page. Keep a long toast so the reason is visible there.
          toast.show(t('teamWorkspace.events.completed'), 'info', 15_000);
          break;
        default:
          break;
      }
    },
  });

  const snapshot = live.snapshot;
  const teamId = snapshot?.viewer.teamId ?? null;
  // Team accounts receive only their own roster (eligibility + suspension) — the substitution candidates.
  const rosters = useMatchRosters(matchId, { enabled: !!teamId });

  const title = t('teamWorkspace.title');

  if (current.isLoading) {
    return (
      <div className="page">
        <PageHeader title={title} />
        <LoadingState />
      </div>
    );
  }

  if (current.error) {
    return (
      <div className="page">
        <PageHeader title={title} />
        <ErrorState error={current.error} onRetry={() => void current.refetch()} />
      </div>
    );
  }

  // 403/404 on the live snapshot: the match ended or this account no longer participates → back to waiting.
  const notParticipant = live.accessLost || (isApiError(live.error) && (live.error.status === 403 || live.error.status === 404));

  if (!matchId || notParticipant) {
    if (fallback) return <>{fallback}</>;
    return (
      <div className="page">
        <PageHeader title={title} subtitle={t('teamWorkspace.subtitle')} actions={<ConnectionIndicator />} />
        <div className="tw-waiting">
          <EmptyState
            icon="flag"
            title={t('teamWorkspace.waiting.title')}
            description={t('teamWorkspace.waiting.description')}
            action={
              <Button
                icon="refresh"
                loading={current.isFetching}
                onClick={() => void queryClient.invalidateQueries({ queryKey: matchKeys.current })}
              >
                {t('common.refresh')}
              </Button>
            }
          />
          <p className="subtle tw-waiting__hint">{t('teamWorkspace.waiting.hint')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title={snapshot ? t('teamWorkspace.roomTitle', { code: snapshot.match.code }) : title}
        subtitle={snapshot ? `${snapshot.match.teamAName} ${t('matches.vs')} ${snapshot.match.teamBName}` : undefined}
        actions={
          <>
            {portalLink && (
              <Link className="btn btn--secondary btn--sm" to={portalLink}>
                {t('prematch.portal.scheduleLink')}
              </Link>
            )}
            <Button size="sm" icon="refresh" loading={live.isFetching} onClick={() => void live.refetch()}>
              {t('common.refresh')}
            </Button>
          </>
        }
      />
      <DataFreshnessBanner freshness={snapshot?.dataFreshness} />
      {live.isLoading || !snapshot ? (
        live.error ? (
          <ErrorState error={live.error} onRetry={() => void live.refetch()} />
        ) : (
          <LoadingState />
        )
      ) : !teamId ? (
        <Alert tone="info">{t('teamWorkspace.notTeamViewer')}</Alert>
      ) : (
        <TeamMatchRoom
          snapshot={snapshot}
          teamId={teamId}
          receivedAt={live.receivedAt}
          canAct={canAct}
          roster={rosters.data ? (rosters.byTeam[teamId] ?? []) : null}
          rosterNames={rosters.names}
          rosterError={rosters.error}
        />
      )}
    </div>
  );
}
