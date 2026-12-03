import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, Segmented, useToast, type BadgeTone } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { DesktopPolicyForm, usePolicySummary } from '@/features/desktop/DesktopPolicyForm';
import { matchKeys, matchesApi, teamName, type Guid, type LiveSnapshot, type StrategyRoomDto } from '@/features/matches';
import { useErrorText } from '@/i18n/helpers';
import type { DesktopCommandAction, DesktopWindowState, SetDesktopPolicyRequest } from '@/lib/api/types';
import { Permissions } from '@/lib/auth/permissions';

const NONE = 'none';

const WINDOW_TONE: Record<DesktopWindowState, BadgeTone> = {
  locked: 'danger',
  reminding: 'warning',
  shown: 'neutral',
  minimized: 'neutral',
  hidden: 'neutral',
};

/**
 * Strategy-room machines (AMOS Team Desktop, ADR-047): the referee picks which team of this match each machine signs in
 * as. The machine then opens the team workspace by itself, without the team password; changing the choice ends the
 * session on the machine. Completion / reset of the match puts the machines back to waiting. The referee also sees the
 * app window (locked / reminding / hidden), can unlock it or hide it remotely, and sets the reminder / lock policy.
 */
export function StrategyRoomPanel({ snapshot }: { snapshot: LiveSnapshot }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const summary = usePolicySummary();
  const match = snapshot.match;
  const key = matchKeys.strategyRooms(match.id);
  const policyKey = matchKeys.strategyRoomPolicy(match.id);
  const rooms = useQuery({ queryKey: key, queryFn: () => matchesApi.strategyRooms(match.id), refetchInterval: 3_000 });
  const policy = useQuery({ queryKey: policyKey, queryFn: () => matchesApi.strategyRoomPolicy(match.id), refetchInterval: 30_000 });
  const [busy, setBusy] = useState<Guid | null>(null);
  const [policyOpen, setPolicyOpen] = useState(false);
  const canOperate = hasPermission(Permissions.MatchesOperate);
  const canEdit = canOperate && match.status !== 'Completed' && match.status !== 'Cancelled';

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

  const command = async (d: StrategyRoomDto, action: DesktopCommandAction) => {
    setBusy(d.deviceId);
    try {
      await matchesApi.strategyRoomCommand(match.id, d.deviceId, action);
      toast.success(t(action === 'hide' ? 'referee.strategyRooms.hideSent' : 'referee.strategyRooms.releaseSent', { room: d.room || d.name }));
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
      // The app reports its new window state with its next poll (≤ 3 s).
      window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: key }), 3_500);
    }
  };

  const savePolicy = async (body: SetDesktopPolicyRequest) => {
    try {
      const saved = await matchesApi.setStrategyRoomPolicy(match.id, body);
      queryClient.setQueryData(policyKey, saved);
      toast.success(t('desktopPolicy.saved'));
    } catch (error) {
      toast.error(errorText(error));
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
          {rooms.data.map((d) => {
            const open = d.online || d.appOpen;
            const room = d.room || d.name;
            return (
              <li key={d.deviceId} className="ref-room">
                <div className="ref-room__head">
                  <span className={`ref-room__dot${open ? ' is-online' : ''}`} aria-hidden="true" />
                  <span className="ref-room__name">{room}</span>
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
                  aria-label={t('referee.strategyRooms.assignLabel', { room })}
                />
                {open && (
                  <div className="ref-room__window">
                    {d.windowState && (
                      <Badge tone={WINDOW_TONE[d.windowState]} dot={d.windowState === 'locked' || d.windowState === 'reminding'}>
                        {t(`referee.strategyRooms.window.${d.windowState}`)}
                      </Badge>
                    )}
                    <span className="ref-room__spacer" />
                    <Button
                      size="sm"
                      variant={d.windowState === 'locked' ? 'primary' : 'secondary'}
                      icon="unlock"
                      disabled={!canOperate || busy !== null}
                      title={t('referee.strategyRooms.releaseHint')}
                      onClick={() => void command(d, 'release')}
                    >
                      {t('referee.strategyRooms.release')}
                    </Button>
                    <Button
                      size="sm"
                      icon="eyeOff"
                      disabled={!canOperate || busy !== null || d.windowState === 'hidden'}
                      title={t('referee.strategyRooms.hideHint')}
                      onClick={() => void command(d, 'hide')}
                    >
                      {t('referee.strategyRooms.hide')}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {policy.data && (
        <div className="ref-rooms__policy">
          <button type="button" className="ref-rooms__policy-toggle" aria-expanded={policyOpen} onClick={() => setPolicyOpen((v) => !v)}>
            <span className="ref-rooms__policy-title">{t('desktopPolicy.short')}</span>
            <span className="subtle">{summary(policy.data)}</span>
            <span className="ref-rooms__chevron" aria-hidden="true">
              {policyOpen ? '▴' : '▾'}
            </span>
          </button>
          {policyOpen && (
            <div className="ref-rooms__policy-body">
              <p className="subtle">{t('desktopPolicy.subtitle')}</p>
              <DesktopPolicyForm
                policy={policy.data}
                canEdit={canOperate}
                onSave={savePolicy}
                confirmationSeconds={snapshot.settings?.confirmationTimeLimitSeconds ?? null}
              />
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
