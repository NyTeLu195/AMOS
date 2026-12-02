import { useTranslation } from 'react-i18next';
import { useFormat } from '@/i18n/helpers';
import { Badge, EmptyState, ErrorState, LoadingState } from '@/components/ui';
import { toUtcMs } from '../time';
import { teamLogo, teamName } from '../selectors';
import type { MatchSummaryDto, TeamConnection } from '../types';
import { TeamLogo } from './TeamLogo';

export interface ConnectionPanelProps {
  /** `useConnections(matchId).data` or `snapshot.connections` (Referee only). */
  connections: readonly TeamConnection[] | null | undefined;
  match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamALogo' | 'teamBId' | 'teamBName' | 'teamBLogo'>;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
}

/** Team connection status for the Referee (§17.2): joined / connected / reconnected + sessions and devices. */
export function ConnectionPanel({ connections, match, loading, error, onRetry }: ConnectionPanelProps) {
  const { t } = useTranslation();
  const fmt = useFormat();
  if (error && !connections) return <ErrorState error={error} onRetry={onRetry} />;
  if (loading && !connections) return <LoadingState />;
  if (!connections || connections.length === 0) return <EmptyState icon="users" title={t('matches.connections.empty')} />;

  // Team A first, then Team B.
  const ordered = [...connections].sort((a, b) => (a.teamId === match.teamAId ? -1 : b.teamId === match.teamAId ? 1 : 0));

  return (
    <div className="connections">
      {ordered.map((c) => {
        const name = teamName(match, c.teamId);
        return (
          <div key={c.teamId} className="connections__team">
            <div className="row" style={{ marginBottom: 6 }}>
              <TeamLogo src={teamLogo(match, c.teamId)} name={name} size={28} />
              <strong>{name}</strong>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
              <Badge tone={c.joined ? 'success' : 'warning'}>{c.joined ? t('matches.connections.joined') : t('matches.connections.notJoined')}</Badge>
              <Badge tone={c.connected ? 'success' : 'danger'} dot>
                {c.connected ? t('matches.connections.connected') : t('matches.connections.disconnected')}
              </Badge>
              {c.reconnected && <Badge tone="info">{t('matches.connections.reconnected')}</Badge>}
            </div>
            <div className="gbp__section-title" style={{ marginTop: 8 }}>
              {t('matches.connections.devices')}
            </div>
            {c.devices.length === 0 ? (
              <div className="subtle">{t('matches.connections.noDevices')}</div>
            ) : (
              <ul className="connections__devices">
                {c.devices.map((d) => {
                  const last = toUtcMs(d.lastActivityAt);
                  return (
                    <li key={d.sessionId}>
                      <span style={{ minWidth: 0 }}>
                        <span>{d.deviceName ?? t('matches.connections.unknownDevice')}</span>
                        {last !== null && (
                          <span className="table__cell-sub">{t('matches.connections.lastActivity', { time: fmt.time(last) })}</span>
                        )}
                      </span>
                      <span className="row" style={{ gap: 4 }}>
                        <Badge tone={d.status === 'Online' ? 'success' : 'neutral'} dot>
                          {t(`statuses.connection.${d.status}`)}
                        </Badge>
                        <Badge tone={d.inRoom ? 'primary' : 'neutral'}>{d.inRoom ? t('matches.connections.inRoom') : t('matches.connections.notInRoom')}</Badge>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
