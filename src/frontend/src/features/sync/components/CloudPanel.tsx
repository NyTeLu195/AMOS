import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  BadgeList,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorAlert,
  Input,
  Modal,
  useToast,
  type Column,
} from '@/components/ui';
import { syncApi, useSyncMutation } from '../api';
import type { LeaseDto, NodeCredentialsDto, SyncNodeDto, SyncStatusDto } from '../types';
import { NodeCredentialsModal } from './NodeCredentialsModal';
import { Count, shortId, useServerNow, When } from './shared';

type NodeAction = { kind: 'rotate' | 'deactivate' | 'activate'; node: SyncNodeDto } | null;

/** Cloud view: registered Local Servers (keys, activation) and tournament leases (revoke). */
export function CloudPanel({ status }: { status: SyncStatusDto }) {
  const { t } = useTranslation();
  const toast = useToast();
  const now = useServerNow();
  const [registerOpen, setRegisterOpen] = useState(false);
  const [credentials, setCredentials] = useState<NodeCredentialsDto | null>(null);
  const [action, setAction] = useState<NodeAction>(null);
  const [revokeLease, setRevokeLease] = useState<LeaseDto | null>(null);

  const rotate = useSyncMutation((id: string) => syncApi.rotateKey(id));
  const setActive = useSyncMutation((a: { id: string; isActive: boolean; reason: string | null }) => syncApi.setActive(a.id, a.isActive, a.reason));
  const revoke = useSyncMutation((a: { tournamentId: string; reason: string }) => syncApi.revoke(a.tournamentId, a.reason));

  const nodeColumns: Column<SyncNodeDto>[] = [
    {
      key: 'name',
      header: t('sync.nodes.columns.name'),
      render: (n) => (
        <span>
          <strong>{n.name}</strong>
          <span className="table__cell-sub mono" title={n.id}>
            {shortId(n.id)}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: t('sync.nodes.columns.status'),
      sortValue: (n) => (n.isActive ? (n.stale ? `${t('sync.states.active')} ${t('sync.states.stale')}` : t('sync.states.active')) : t('sync.states.inactive')),
      render: (n) => (
        <BadgeList>
          <Badge tone={n.isActive ? 'success' : 'neutral'} dot>
            {n.isActive ? t('sync.states.active') : t('sync.states.inactive')}
          </Badge>
          {n.isActive && n.stale && <Badge tone="warning">{t('sync.states.stale')}</Badge>}
        </BadgeList>
      ),
    },
    { key: 'lastSeen', header: t('sync.nodes.columns.lastSeen'), sortValue: (n) => n.lastSeenAt, render: (n) => <When iso={n.lastSeenAt} now={now} /> },
    { key: 'lastPush', header: t('sync.nodes.columns.lastPush'), sortValue: (n) => n.lastPushAt, render: (n) => <When iso={n.lastPushAt} now={now} /> },
    { key: 'applied', header: t('sync.nodes.columns.lastApplied'), className: 'num', sortValue: (n) => n.lastAppliedSequence, render: (n) => <span className="mono">#{n.lastAppliedSequence}</span> },
    { key: 'pending', header: t('sync.nodes.columns.pending'), className: 'num', sortValue: (n) => n.reportedPendingCount, render: (n) => <Count value={n.reportedPendingCount} tone="warning" /> },
    { key: 'conflicts', header: t('sync.nodes.columns.conflicts'), className: 'num', sortValue: (n) => n.pendingConflicts, render: (n) => <Count value={n.pendingConflicts} tone="danger" /> },
    { key: 'leases', header: t('sync.nodes.columns.leases'), className: 'num', sortValue: (n) => n.leaseCount, render: (n) => <Count value={n.leaseCount} tone="info" /> },
    { key: 'version', header: t('sync.nodes.columns.version'), sortValue: (n) => n.reportedVersion, render: (n) => <span className="mono subtle">{n.reportedVersion ?? '—'}</span> },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (n) => (
        <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
          <Button size="sm" icon="key" onClick={() => setAction({ kind: 'rotate', node: n })}>
            {t('sync.nodes.rotateKey')}
          </Button>
          {n.isActive ? (
            <Button size="sm" variant="danger-ghost" icon="ban" onClick={() => setAction({ kind: 'deactivate', node: n })}>
              {t('sync.nodes.deactivate')}
            </Button>
          ) : (
            <Button size="sm" icon="check" onClick={() => setAction({ kind: 'activate', node: n })}>
              {t('sync.nodes.activate')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const ownerName = (l: LeaseDto) => l.ownerName ?? status.nodes.find((n) => n.id === l.ownerNodeId)?.name ?? shortId(l.ownerNodeId);
  const leaseName = (l: LeaseDto) => l.tournamentName ?? t('sync.leases.unknownTournament');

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
      sortValue: (l) => ownerName(l),
      render: (l) => {
        const node = status.nodes.find((n) => n.id === l.ownerNodeId);
        return (
          <span className="row">
            {ownerName(l)}
            {node?.stale && <Badge tone="warning">{t('sync.states.stale')}</Badge>}
          </span>
        );
      },
    },
    { key: 'acquiredAt', header: t('sync.leases.acquiredAt'), render: (l) => <When iso={l.acquiredAt} now={now} /> },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (l) => (
        <Button size="sm" variant="danger-ghost" icon="ban" onClick={() => setRevokeLease(l)}>
          {t('sync.leases.revoke')}
        </Button>
      ),
    },
  ];

  const node = action?.node;

  return (
    <>
      <Card
        title={t('sync.nodes.title')}
        subtitle={t('sync.nodes.subtitle')}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setRegisterOpen(true)}>
            {t('sync.nodes.register')}
          </Button>
        }
        flush
      >
        <DataTable
          columns={nodeColumns}
          rows={status.nodes}
          rowKey={(n) => n.id}
          rowClassName={(n) => (!n.isActive ? 'sync-row--inactive' : n.stale ? 'sync-row--stale' : undefined)}
          empty={<EmptyState icon="monitor" title={t('sync.nodes.empty')} description={t('sync.nodes.emptyHint')} />}
        />
      </Card>

      <Card title={t('sync.leases.title')} subtitle={t('sync.leases.cloudSubtitle')} flush>
        <DataTable
          columns={leaseColumns}
          rows={status.leases}
          rowKey={(l) => l.tournamentId}
          empty={<EmptyState icon="trophy" title={t('sync.leases.empty')} />}
        />
      </Card>

      <RegisterNodeModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onRegistered={(c) => {
          setRegisterOpen(false);
          toast.success(t('sync.nodes.registered', { name: c.name }));
          setCredentials(c);
        }}
      />
      <NodeCredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />

      <ConfirmDialog
        open={action?.kind === 'rotate'}
        title={t('sync.nodes.rotateTitle', { name: node?.name })}
        message={t('sync.nodes.rotateMessage')}
        confirmLabel={t('sync.nodes.rotateKey')}
        requireReason={false}
        onClose={() => setAction(null)}
        onConfirm={async () => {
          if (!node) return;
          const c = await rotate.mutateAsync(node.id);
          toast.success(t('sync.nodes.rotated', { name: node.name }));
          setCredentials(c);
        }}
      />
      <ConfirmDialog
        open={action?.kind === 'deactivate'}
        title={t('sync.nodes.deactivateTitle', { name: node?.name })}
        message={t('sync.nodes.deactivateMessage')}
        warning={node && node.leaseCount > 0 ? t('sync.nodes.deactivateLeasesWarning', { count: node.leaseCount }) : undefined}
        confirmLabel={t('sync.nodes.deactivate')}
        onClose={() => setAction(null)}
        onConfirm={async (reason) => {
          if (!node) return;
          await setActive.mutateAsync({ id: node.id, isActive: false, reason });
          toast.success(t('sync.nodes.deactivated', { name: node.name }));
        }}
      />
      <ConfirmDialog
        open={action?.kind === 'activate'}
        tone="primary"
        title={t('sync.nodes.activateTitle', { name: node?.name })}
        message={t('sync.nodes.activateMessage')}
        confirmLabel={t('sync.nodes.activate')}
        requireReason={false}
        onClose={() => setAction(null)}
        onConfirm={async () => {
          if (!node) return;
          await setActive.mutateAsync({ id: node.id, isActive: true, reason: null });
          toast.success(t('sync.nodes.activated', { name: node.name }));
        }}
      />
      <ConfirmDialog
        open={revokeLease !== null}
        title={t('sync.leases.revokeTitle', { name: revokeLease ? leaseName(revokeLease) : '' })}
        message={t('sync.leases.revokeMessage', { owner: revokeLease ? ownerName(revokeLease) : '' })}
        warning={t('sync.leases.revokeWarning', { owner: revokeLease ? ownerName(revokeLease) : '' })}
        confirmLabel={t('sync.leases.revoke')}
        onClose={() => setRevokeLease(null)}
        onConfirm={async (reason) => {
          if (!revokeLease) return;
          await revoke.mutateAsync({ tournamentId: revokeLease.tournamentId, reason });
          toast.success(t('sync.leases.revoked'));
        }}
      />
    </>
  );
}

function RegisterNodeModal({
  open,
  onClose,
  onRegistered,
}: {
  open: boolean;
  onClose: () => void;
  onRegistered: (c: NodeCredentialsDto) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const create = useSyncMutation((n: string) => syncApi.createNode(n));
  const missing = name.trim().length === 0;

  const reset = () => {
    setName('');
    setTouched(false);
    setError(null);
  };
  const close = () => {
    if (create.isPending) return;
    reset();
    onClose();
  };
  const submit = async () => {
    setTouched(true);
    if (missing) return;
    setError(null);
    try {
      const c = await create.mutateAsync(name.trim());
      reset();
      onRegistered(c);
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Modal
      open={open}
      title={t('sync.nodes.registerTitle')}
      onClose={close}
      busy={create.isPending}
      footer={
        <>
          <Button onClick={close} disabled={create.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={create.isPending} onClick={() => void submit()}>
            {t('sync.nodes.register')}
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
        <p className="muted">{t('sync.nodes.registerHint')}</p>
        <Input
          label={t('sync.nodes.name')}
          placeholder={t('sync.nodes.namePlaceholder')}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
          error={touched && missing ? t('sync.nodes.nameRequired') : undefined}
          required
        />
        <ErrorAlert error={error} />
      </form>
    </Modal>
  );
}
