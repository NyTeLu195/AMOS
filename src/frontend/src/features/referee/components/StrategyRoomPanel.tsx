import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, EmptyState, ErrorState, LoadingState, Segmented, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { matchKeys, matchesApi, teamName, type Guid, type LiveSnapshot } from '@/features/matches';
import { useErrorText } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';

const NONE = 'none';

/**
 * Strategy-room machines (AMOS Team Desktop, ADR-047): the referee picks which team of this match each machine signs in
 * as. The machine then opens the team workspace by itself, without the team password; changing the choice ends the
 * session on the machine. Completion / reset of the match puts the machines back to waiting.
 */
export function StrategyRoomPanel({ snapshot }: { snapshot: LiveSnapshot }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const match = snapshot.match;
  const key = matchKeys.strategyRooms(match.id);
  const rooms = useQuery({ queryKey: key, queryFn: () => matchesApi.strategyRooms(match.id), refetchInterval: 5_000 });
  const [busy, setBusy] = useState<Guid | null>(null);
  const canEdit = hasPermission(Permissions.MatchesOperate) && match.status !== 'Completed' && match.status !== 'Cancelled';

  const assign = async (deviceId: Guid, value: string) => {
    setBusy(deviceId);
    try {
      await matchesApi.assignStrategyRoom(match.id, deviceId, value === NONE ? null : value);
      toast.success(t(value === NONE ? 'referee.strategyRooms.cleared' : 'referee.strategyRooms.saved'));
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
      await queryClient.invalidateQueries({ queryKey: key });
    }
  };

  const options = [
    { value: NONE, label: t('referee.strategyRooms.none') },
    { value: match.teamAId, label: teamName(match, match.teamAId) },
    { value: match.teamBId, label: teamName(match, match.teamBId) },
  ];

  return (
    <Card title={t('referee.strategyRooms.title')} subtitle={t('referee.strategyRooms.subtitle')}>
      {rooms.isLoading ? (
        <LoadingState />
      ) : rooms.error ? (
        <ErrorState error={rooms.error} onRetry={() => void rooms.refetch()} />
      ) : !rooms.data?.length ? (
        <EmptyState icon="monitor" title={t('referee.strategyRooms.empty')} description={t('referee.strategyRooms.emptyHint')} />
      ) : (
        <ul className="ref-rooms">
          {rooms.data.map((d) => (
            <li key={d.deviceId} className="ref-room">
              <div className="ref-room__head">
                <span className={`ref-room__dot${d.online || d.appOpen ? ' is-online' : ''}`} aria-hidden="true" />
                <span className="ref-room__name">{d.room || d.name}</span>
                <span className="subtle ref-room__state">
                  {d.online
                    ? t('referee.strategyRooms.online')
                    : d.appOpen
                      ? t(d.teamId || d.assignedElsewhere ? 'referee.strategyRooms.signingIn' : 'referee.strategyRooms.appOpen')
                      : t('referee.strategyRooms.offline')}
                </span>
              </div>
              {d.assignedElsewhere && (
                <div className="ref-room__note">{t('referee.strategyRooms.elsewhere', { name: d.assignedTo ?? '—' })}</div>
              )}
              <Segmented
                size="sm"
                value={d.teamId ?? NONE}
                options={options}
                disabled={!canEdit || busy !== null}
                onChange={(v) => void assign(d.deviceId, v)}
                aria-label={t('referee.strategyRooms.assignLabel', { room: d.room || d.name })}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
