import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorAlert,
  Modal,
  Select,
  useToast,
  type Column,
} from '@/components/ui';
import { useErrorText, useFormat } from '@/i18n/helpers';
import { syncApi, useSyncMutation } from '../api';
import type { LeaseDto, SyncStatusDto } from '../types';
import { shortId, Stat, useKnownErrorText, useServerNow, useTournamentNames, When } from './shared';

/** Local Server view: connection to Cloud, pending changes, Sync now / re-download, checked-out tournaments. */
export function LocalPanel({ status }: { status: SyncStatusDto }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  const toast = useToast();
  const now = useServerNow();
  const errorText = useKnownErrorText();
  const apiErrorText = useErrorText();
  const local = status.local;
  const [confirmSnapshot, setConfirmSnapshot] = useState(false);
  const [checkinLease, setCheckinLease] = useState<LeaseDto | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const run = useSyncMutation(() => syncApi.run());
  const snapshot = useSyncMutation(() => syncApi.snapshot());
  const checkin = useSyncMutation((tournamentId: string) => syncApi.checkin(tournamentId));

  const ownLeases = status.leases.filter((l) => l.ownerNodeId === status.nodeId);
  const otherLeases = status.leases.filter((l) => l.ownerNodeId !== status.nodeId);
  const leaseName = (l: LeaseDto) => l.tournamentName ?? t('sync.leases.unknownTournament');

  if (!local) return null;
  const pending = local.pendingCount > 0;

  const leaseColumns: Column<LeaseDto>[] = [
    {
      key: 'tournament',
      header: t('sync.leases.tournament'),
      sortValue: (l) => leaseName(l),
      render: (l) => (
        <span>
          {leaseName(l)}
          <span className="table__cell-sub mono">{shortId(l.tournamentId)}</span>
        </span>
      ),
    },
    {
      key: 'owner',
      header: t('sync.leases.owner'),
      sortValue: (l) => (l.ownerNodeId === status.nodeId ? t('sync.leases.thisServer') : t('sync.leases.otherServer')),
      render: (l) =>
        l.ownerNodeId === status.nodeId ? <Badge tone="primary">{t('sync.leases.thisServer')}</Badge> : <Badge>{t('sync.leases.otherServer')}</Badge>,
    },
    { key: 'acquiredAt', header: t('sync.leases.acquiredAt'), render: (l) => <When iso={l.acquiredAt} now={now} /> },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (l) =>
        l.ownerNodeId === status.nodeId ? (
          <Button size="sm" icon="cloud" onClick={() => setCheckinLease(l)}>
            {t('sync.leases.checkin')}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <Card
        title={
          <span className="row">
            <span>{t('sync.local.title')}</span>
            <Badge tone={local.online ? 'success' : 'danger'} dot>
              {local.online ? t('sync.states.connected') : t('sync.states.disconnected')}
            </Badge>
            <Badge tone={pending ? 'warning' : 'success'}>{pending ? t('sync.states.pending') : t('sync.states.upToDate')}</Badge>
          </span>
        }
        actions={
          <>
            <Button
              icon="sync"
              variant="primary"
              loading={run.isPending}
              onClick={() =>
                run.mutate(undefined, {
                  onSuccess: () => toast.success(t('sync.local.syncStarted')),
                  onError: (e) => toast.error(apiErrorText(e)),
                })
              }
            >
              {t('sync.local.syncNow')}
            </Button>
            <Button icon="refresh" variant="danger-ghost" onClick={() => setConfirmSnapshot(true)}>
              {t('sync.local.redownload')}
            </Button>
          </>
        }
      >
        <div className="stack">
          {!local.online && <Alert tone="warning">{t('sync.local.offlineHint')}</Alert>}
          {pending && <Alert tone="info">{t('sync.local.pendingHint', { count: local.pendingCount })}</Alert>}
          <div className="sync-stats">
            <Stat label={t('sync.local.pendingCount')} value={fmt.number(local.pendingCount)} tone={pending ? 'warning' : undefined} />
            <Stat
              label={t('sync.local.consecutiveFailures')}
              value={fmt.number(local.consecutiveFailures)}
              tone={local.consecutiveFailures > 0 ? 'danger' : undefined}
            />
            <Stat
              label={t('sync.local.cloudReportedConflicts')}
              value={fmt.number(local.cloudReportedConflicts)}
              tone={local.cloudReportedConflicts > 0 ? 'danger' : undefined}
              hint={local.cloudReportedConflicts > 0 ? t('sync.local.cloudReportedConflictsHint') : undefined}
            />
          </div>
          <dl className="kv">
            <dt>{t('sync.local.cloudUrl')}</dt>
            <dd className="mono">{local.cloudUrl ?? '—'}</dd>
            <dt>{t('sync.local.lastContactAt')}</dt>
            <dd>
              <When iso={local.lastContactAt} now={now} />
            </dd>
            <dt>{t('sync.local.lastPushAt')}</dt>
            <dd>
              <When iso={local.lastPushAt} now={now} />
            </dd>
            <dt>{t('sync.local.lastPullAt')}</dt>
            <dd>
              <When iso={local.lastPullAt} now={now} />
            </dd>
            <dt>{t('sync.local.nextAttemptAt')}</dt>
            <dd>{local.nextAttemptAt ? <When iso={local.nextAttemptAt} now={now} /> : <span className="subtle">—</span>}</dd>
            <dt>{t('sync.local.lastError')}</dt>
            <dd>{local.lastError ? <span className="sync-error">{errorText(local.lastError)}</span> : <span className="subtle">{t('sync.local.noError')}</span>}</dd>
            {local.lastError && (
              <>
                <dt>{t('sync.local.lastErrorAt')}</dt>
                <dd>
                  <When iso={local.lastErrorAt} now={now} />
                </dd>
              </>
            )}
            <dt>{t('sync.local.snapshotCompletedAt')}</dt>
            <dd>{local.snapshotCompletedAt ? fmt.dateTime(local.snapshotCompletedAt) : <Badge tone="warning">{t('sync.local.snapshotNever')}</Badge>}</dd>
            <dt>{t('sync.local.sequences')}</dt>
            <dd className="mono subtle">{t('sync.local.sequencesValue', { pushed: local.lastPushedSequence, cursor: local.cloudCursor })}</dd>
          </dl>
        </div>
      </Card>

      <Card
        title={t('sync.leases.title')}
        subtitle={t('sync.leases.localSubtitle')}
        actions={
          <Button icon="plus" onClick={() => setCheckoutOpen(true)}>
            {t('sync.leases.checkout')}
          </Button>
        }
        flush
      >
        <DataTable
          columns={leaseColumns}
          rows={[...ownLeases, ...otherLeases]}
          rowKey={(l) => l.tournamentId}
          rowClassName={(l) => (l.ownerNodeId === status.nodeId ? 'table__row--highlight' : undefined)}
          empty={<EmptyState icon="trophy" title={t('sync.leases.empty')} description={t('sync.leases.emptyLocalHint')} />}
        />
      </Card>

      <ConfirmDialog
        open={confirmSnapshot}
        title={t('sync.local.redownloadTitle')}
        message={t('sync.local.redownloadMessage')}
        warning={pending ? t('sync.local.redownloadPendingBlocked', { count: local.pendingCount }) : t('sync.local.redownloadWarning')}
        confirmLabel={t('sync.local.redownload')}
        requireReason={false}
        onClose={() => setConfirmSnapshot(false)}
        onConfirm={async () => {
          await snapshot.mutateAsync(undefined);
          toast.success(t('sync.local.redownloaded'));
        }}
      />

      <ConfirmDialog
        open={checkinLease !== null}
        tone="primary"
        title={t('sync.leases.checkinTitle', { name: checkinLease ? leaseName(checkinLease) : '' })}
        message={t('sync.leases.checkinMessage')}
        warning={t('sync.leases.checkinWarning')}
        confirmLabel={t('sync.leases.checkin')}
        requireReason={false}
        onClose={() => setCheckinLease(null)}
        onConfirm={async () => {
          if (!checkinLease) return;
          await checkin.mutateAsync(checkinLease.tournamentId);
          toast.success(t('sync.leases.checkedIn', { name: leaseName(checkinLease) }));
        }}
      />

      <CheckoutModal open={checkoutOpen} status={status} onClose={() => setCheckoutOpen(false)} />
    </>
  );
}

/** Pick a tournament and take its write lease from Cloud (requires a connection to Cloud). */
function CheckoutModal({ open, status, onClose }: { open: boolean; status: SyncStatusDto; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const tournaments = useTournamentNames(status.leases);
  const [tournamentId, setTournamentId] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const checkout = useSyncMutation((id: string) => syncApi.checkout(id));

  const close = () => {
    if (checkout.isPending) return;
    setTournamentId('');
    setTouched(false);
    setError(null);
    onClose();
  };

  const leaseOf = (id: string) => status.leases.find((l) => l.tournamentId === id);
  const options = [
    { value: '', label: t('sync.leases.checkoutPlaceholder') },
    ...tournaments.list.map((tr) => {
      const lease = leaseOf(tr.id);
      const suffix = lease ? ` (${lease.ownerNodeId === status.nodeId ? t('sync.leases.checkoutAlreadyHere') : t('sync.leases.checkoutHeldElsewhere')})` : '';
      return { value: tr.id, label: `${tr.name} · ${tr.code}${suffix}`, disabled: !!lease };
    }),
  ];

  const submit = async () => {
    setTouched(true);
    if (!tournamentId) return;
    setError(null);
    try {
      const lease = await checkout.mutateAsync(tournamentId);
      toast.success(t('sync.leases.checkedOut', { name: lease.tournamentName ?? tournaments.names.get(tournamentId) ?? tournamentId }));
      setTournamentId('');
      setTouched(false);
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Modal
      open={open}
      title={t('sync.leases.checkoutTitle')}
      onClose={close}
      busy={checkout.isPending}
      footer={
        <>
          <Button onClick={close} disabled={checkout.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon="cloud" loading={checkout.isPending} onClick={() => void submit()}>
            {t('sync.leases.checkout')}
          </Button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p>{t('sync.leases.checkoutMessage')}</p>
        {!status.local?.online && <Alert tone="warning">{t('sync.leases.checkoutOnlineHint')}</Alert>}
        {tournaments.error ? (
          <ErrorAlert error={tournaments.error} />
        ) : (
          <Select
            label={t('sync.leases.checkoutSelect')}
            value={tournamentId}
            onChange={(e) => setTournamentId(e.target.value)}
            options={options}
            disabled={tournaments.isLoading}
            error={touched && !tournamentId ? t('sync.leases.checkoutRequired') : undefined}
          />
        )}
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}

