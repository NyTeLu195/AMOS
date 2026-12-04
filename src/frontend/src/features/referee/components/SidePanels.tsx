import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, Checkbox, ErrorState, Icon } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { CreateChangeRequestDialog } from '@/features/approvals';
import { CreateIncidentDialog, CreatePenaltyDialog, RecordViolationDialog } from '@/features/discipline';
import { useFormat } from '@/i18n/helpers';
import { Permissions } from '@/lib/auth/permissions';
import { NotificationText, useAcknowledgements, type AcknowledgementStatusDto, type RecipientState } from '@/features/notifications';
import { matchesApi, type Guid, type LiveSnapshot, type TeamViewRequest } from '@/features/matches';
import { useRefereeCommand } from '../hooks';

type QuickDialog = 'incident' | 'violation' | 'penalty' | 'changeRequest' | 'directEdit' | null;

/** Incident / Violation / Penalty Request / Change Request for the current match (§30–§31, §28). */
export function QuickActions({ matchId, gameId, attemptId }: { matchId: Guid; gameId: Guid | null; attemptId: Guid | null }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const [dialog, setDialog] = useState<QuickDialog>(null);
  const close = () => setDialog(null);
  const context = { matchId, gameId: gameId ?? undefined };
  const canPenalty = hasPermission(Permissions.PenaltiesRequest) || hasPermission(Permissions.PenaltiesWarn) || hasPermission(Permissions.PenaltiesManage);

  return (
    <Card title={t('referee.quick.title')}>
      <div className="ref-quick">
        <Button size="sm" icon="alert" disabled={!hasPermission(Permissions.IncidentsManage)} onClick={() => setDialog('incident')}>
          {t('referee.quick.incident')}
        </Button>
        <Button size="sm" icon="flag" disabled={!hasPermission(Permissions.ViolationsRecord)} onClick={() => setDialog('violation')}>
          {t('referee.quick.violation')}
        </Button>
        <Button size="sm" icon="gavel" disabled={!canPenalty} onClick={() => setDialog('penalty')}>
          {t('referee.quick.penalty')}
        </Button>
        <Button size="sm" icon="edit" disabled={!hasPermission(Permissions.ChangeRequestsCreate)} onClick={() => setDialog('changeRequest')}>
          {t('referee.quick.changeRequest')}
        </Button>
        {hasPermission(Permissions.MatchesDirectEdit) && (
          <Button size="sm" icon="edit" variant="ghost" onClick={() => setDialog('directEdit')}>
            {t('referee.quick.directEdit')}
          </Button>
        )}
      </div>
      <CreateIncidentDialog open={dialog === 'incident'} onClose={close} context={context} lockScope />
      <RecordViolationDialog open={dialog === 'violation'} onClose={close} context={context} lockScope />
      <CreatePenaltyDialog open={dialog === 'penalty'} onClose={close} context={context} lockScope />
      <CreateChangeRequestDialog
        open={dialog === 'changeRequest' || dialog === 'directEdit'}
        onClose={close}
        matchId={matchId}
        gameId={gameId ?? undefined}
        attemptId={attemptId ?? undefined}
        mode={dialog === 'directEdit' ? 'direct' : 'request'}
      />
    </Card>
  );
}

/**
 * Team screen panels (both teams): the referee shows / hides Global Ban/Pick and the games table. Display only — the
 * rules and the data are unchanged; OBS and referees always see both.
 */
export function TeamViewPanel({ snapshot }: { snapshot: LiveSnapshot }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const matchId = snapshot.match.id;
  const view: TeamViewRequest = { showGlobalBanPick: true, showGames: true, showDraft: true, ...snapshot.teamView };
  const save = useRefereeCommand(matchId, (body: TeamViewRequest) => matchesApi.setTeamView(matchId, body), 'referee.teamView.saved');
  const disabled = save.isPending || !hasPermission(Permissions.MatchesOperate);
  return (
    <Card title={t('referee.teamView.title')} subtitle={t('referee.teamView.subtitle')}>
      <div className="stack-sm">
        <Checkbox
          label={t('referee.teamView.globalBanPick')}
          checked={view.showGlobalBanPick}
          disabled={disabled}
          onChange={(e) => void save.run({ ...view, showGlobalBanPick: e.target.checked })}
        />
        <Checkbox
          label={t('referee.teamView.games')}
          checked={view.showGames}
          disabled={disabled}
          onChange={(e) => void save.run({ ...view, showGames: e.target.checked })}
        />
        <Checkbox
          label={t('referee.teamView.draft')}
          checked={view.showDraft}
          disabled={disabled}
          onChange={(e) => void save.run({ ...view, showDraft: e.target.checked })}
        />
      </div>
    </Card>
  );
}

const STATE_TONE: Record<RecipientState, 'neutral' | 'info' | 'primary' | 'success'> = {
  Pending: 'neutral',
  Delivered: 'info',
  Read: 'primary',
  Acknowledged: 'success',
};

/**
 * OBS acknowledgement monitor (§37): per OBS account state of the notifications that require acknowledgement.
 * Non-blocking: a warning only, operations continue.
 */
export function AckMonitor({ matchId }: { matchId: Guid }) {
  const { t } = useTranslation();
  const { hasPermission } = useAuth();
  const fmt = useFormat();
  const enabled = hasPermission(Permissions.NotificationsMonitor);
  const query = useAcknowledgements({ matchId, take: 30 }, { enabled, refetchInterval: 15_000 });
  const [showAll, setShowAll] = useState(false);

  if (!enabled) return null;
  const items = query.data ?? [];
  const pending = items.filter((n) => !n.allAcknowledged && n.recipients.length > 0);
  const visible: AcknowledgementStatusDto[] = showAll ? items : pending;

  return (
    <Card
      title={t('referee.ack.title')}
      actions={
        pending.length > 0 ? <Badge tone="warning">{t('referee.ack.pendingCount', { count: pending.length })}</Badge> : <Badge tone="success">{t('referee.ack.allDone')}</Badge>
      }
    >
      <div className="stack-sm">
        {query.error && !query.data ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <>
            {pending.length > 0 && <Alert tone="warning">{t('referee.ack.warning')}</Alert>}
            {visible.length === 0 ? (
              <div className="subtle">{items.length === 0 ? t('referee.ack.none') : t('referee.ack.nonePending')}</div>
            ) : (
              <ul className="ref-ack">
                {visible.map((n) => (
                  <li key={n.notificationId}>
                    <div className="row-between" style={{ gap: 6 }}>
                      <span className="ref-ack__message">
                        <NotificationText messageKey={n.messageKey} parameters={n.parameters} matchId={matchId} />
                      </span>
                      {n.allAcknowledged ? <Icon name="check" size={14} /> : <Icon name="alert" size={14} />}
                    </div>
                    <div className="subtle">{fmt.dateTime(n.createdAt)}</div>
                    <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                      {n.recipients.length === 0 && <span className="subtle">{t('referee.ack.noObs')}</span>}
                      {n.recipients.map((r) => (
                        <Badge key={r.userId} tone={STATE_TONE[r.state]} title={r.acknowledgedAt ? fmt.dateTime(r.acknowledgedAt) : undefined}>
                          {r.userName}: {t(`referee.ack.state.${r.state}`)}
                        </Badge>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {items.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
                {showAll ? t('referee.ack.showPending') : t('referee.ack.showAll', { count: items.length })}
              </Button>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
