import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  BadgeList,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Icon,
  PageHeader,
  useToast,
  type BadgeTone,
  type Column,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat, useLabels } from '@/i18n/helpers';
import type { DeviceDto, DeviceRegistrationResult, DeviceStatus } from '@/lib/api/types';
import { clearDeviceCredential, saveDeviceCredential } from '@/lib/auth/deviceCredential';
import { Permissions } from '@/lib/auth/permissions';
import { useDeviceCredential } from '@/lib/auth/useDeviceCredential';
import { identityAdminApi, identityKeys, useDevices, useInvalidatingMutation } from '../api';
import { DeviceFormModal, type DeviceFormValues } from './DeviceFormModal';
import { DesktopPinCard } from './DesktopPinCard';
import { DesktopPolicyCard } from './DesktopPolicyCard';
import { DevicePolicyCard } from './DevicePolicyCard';
import { DeviceSecretModal } from './DeviceSecretModal';

export const DEVICE_STATUS_TONE: Record<DeviceStatus, BadgeTone> = {
  Pending: 'warning',
  Active: 'success',
  Rejected: 'danger',
  Disabled: 'neutral',
  Revoked: 'danger',
};

type Transition = 'approve' | 'enable' | 'reject' | 'disable' | 'revoke';

/** Allowed transitions per status (mirrors DeviceService.TransitionAsync). */
const TRANSITIONS: Record<DeviceStatus, Transition[]> = {
  Pending: ['approve', 'reject', 'revoke'],
  Active: ['disable', 'revoke'],
  Disabled: ['enable', 'revoke'],
  Rejected: [],
  Revoked: [],
};

/** Device management (§18): this browser's credential, registered devices, device policy. */
export default function DevicesPage() {
  const { t } = useTranslation();
  const labels = useLabels();
  const fmt = useFormat();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(Permissions.DevicesManage);
  const credential = useDeviceCredential();
  const query = useDevices();

  const [form, setForm] = useState<{ device: DeviceDto | null } | null>(null);
  const [secret, setSecret] = useState<DeviceRegistrationResult | null>(null);
  const [transition, setTransition] = useState<{ device: DeviceDto; action: Transition } | null>(null);
  const [forgetting, setForgetting] = useState(false);

  const register = useInvalidatingMutation(identityAdminApi.registerDevice, [identityKeys.devices]);
  const update = useInvalidatingMutation(
    ({ id, values }: { id: string; values: DeviceFormValues }) =>
      identityAdminApi.updateDevice(id, {
        name: values.name.trim(),
        deviceType: values.deviceType,
        allowedRoles: values.allowedRoles,
        assignedRoom: values.assignedRoom.trim() || null,
      }),
    [identityKeys.devices],
  );
  const transitionMutation = useInvalidatingMutation(
    async ({ id, action, reason }: { id: string; action: Transition; reason: string }) => {
      switch (action) {
        case 'approve':
        case 'enable':
          return identityAdminApi.approveDevice(id);
        case 'reject':
          return identityAdminApi.rejectDevice(id, reason);
        case 'disable':
          return identityAdminApi.disableDevice(id, reason);
        case 'revoke':
          return identityAdminApi.revokeDevice(id, reason);
      }
    },
    [identityKeys.devices, identityKeys.sessionsRoot],
  );

  const thisDevice = credential ? query.data?.find((d) => d.id === credential.deviceId) : undefined;

  const submitForm = async (values: DeviceFormValues) => {
    if (form?.device) {
      const updated = await update.mutateAsync({ id: form.device.id, values });
      toast.success(t('admin.devices.updated', { code: updated.code }));
      return;
    }
    const result = await register.mutateAsync({
      code: values.code.trim(),
      name: values.name.trim(),
      deviceType: values.deviceType,
      allowedRoles: values.allowedRoles,
      assignedRoom: values.assignedRoom.trim() || null,
      approveImmediately: values.approveImmediately,
    });
    // Store the credential before showing it: the secret is never returned again.
    saveDeviceCredential({
      deviceId: result.device.id,
      deviceSecret: result.deviceSecret,
      code: result.device.code,
      name: result.device.name,
    });
    setSecret(result);
  };

  const columns: Column<DeviceDto>[] = [
    {
      key: 'code',
      header: t('admin.devices.columns.code'),
      render: (d) => (
        <span className="mono">
          {d.code}
          {credential?.deviceId === d.id && (
            <>
              {' '}
              <Badge tone="primary">{t('admin.devices.thisBrowser.title')}</Badge>
            </>
          )}
        </span>
      ),
    },
    { key: 'name', header: t('admin.devices.columns.name'), render: (d) => d.name },
    { key: 'type', header: t('admin.devices.columns.type'), render: (d) => labels.deviceType(d.deviceType), sortValue: (d) => labels.deviceType(d.deviceType) },
    {
      key: 'allowedRoles',
      header: t('admin.devices.columns.allowedRoles'),
      sortValue: (d) => (d.allowedRoles.length === 0 ? t('admin.devices.anyRole') : d.allowedRoles.map((r) => labels.role(r)).join(', ')),
      render: (d) =>
        d.allowedRoles.length === 0 ? (
          <span className="subtle">{t('admin.devices.anyRole')}</span>
        ) : (
          <BadgeList>
            {d.allowedRoles.map((r) => (
              <Badge key={r} tone="info">
                {labels.role(r)}
              </Badge>
            ))}
          </BadgeList>
        ),
    },
    { key: 'room', header: t('admin.devices.columns.room'), render: (d) => d.assignedRoom ?? '—', sortValue: (d) => d.assignedRoom },
    {
      key: 'status',
      header: t('admin.devices.columns.status'),
      sortValue: (d) => labels.deviceStatus(d.status),
      render: (d) => (
        <span>
          <Badge tone={DEVICE_STATUS_TONE[d.status]}>{labels.deviceStatus(d.status)}</Badge>
          {d.revokedReason && <span className="table__cell-sub">{t('admin.sessions.revokedReason', { reason: d.revokedReason })}</span>}
        </span>
      ),
    },
    {
      key: 'connection',
      header: t('admin.devices.columns.connection'),
      sortValue: (d) => (d.online ? t('statuses.connection.Online') : t('statuses.connection.Offline')),
      render: (d) => (
        <Badge tone={d.online ? 'success' : 'neutral'} dot>
          {d.online ? t('statuses.connection.Online') : t('statuses.connection.Offline')}
        </Badge>
      ),
    },
    { key: 'sessions', header: t('admin.devices.columns.sessions'), render: (d) => fmt.number(d.activeSessions), sortValue: (d) => d.activeSessions },
    { key: 'lastConnected', header: t('admin.devices.columns.lastConnected'), className: 'nowrap', render: (d) => fmt.dateTime(d.lastConnectedAt), sortValue: (d) => d.lastConnectedAt },
    { key: 'registeredAt', header: t('admin.devices.columns.registeredAt'), className: 'nowrap', render: (d) => fmt.dateTime(d.registeredAt) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (d) =>
        canManage ? (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {TRANSITIONS[d.status].map((action) => (
              <Button
                key={action}
                size="sm"
                variant={action === 'revoke' || action === 'reject' || action === 'disable' ? 'danger-ghost' : 'ghost'}
                onClick={() => setTransition({ device: d, action })}
              >
                {t(`admin.devices.${action}`)}
              </Button>
            ))}
            {d.status !== 'Revoked' && d.status !== 'Rejected' && (
              <Button size="sm" variant="ghost" icon="edit" onClick={() => setForm({ device: d })}>
                {t('common.edit')}
              </Button>
            )}
          </div>
        ) : null,
    },
  ];

  const tr = transition;
  const code = tr?.device.code ?? '';
  const confirmCopy = tr
    ? {
        approve: { title: t('admin.devices.confirm.approveTitle', { code }), message: t('admin.devices.confirm.approveMessage') },
        enable: { title: t('admin.devices.confirm.enableTitle', { code }), message: t('admin.devices.confirm.enableMessage') },
        reject: { title: t('admin.devices.confirm.rejectTitle', { code }), message: t('admin.devices.confirm.rejectMessage') },
        disable: { title: t('admin.devices.confirm.disableTitle', { code }), message: t('admin.devices.confirm.disableMessage') },
        revoke: { title: t('admin.devices.confirm.revokeTitle', { code }), message: t('admin.devices.confirm.revokeMessage') },
      }[tr.action]
    : null;

  return (
    <div className="page">
      <PageHeader
        title={t('nav.devices')}
        subtitle={t('admin.devices.subtitle')}
        actions={
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        }
      />

      <Card
        title={t('admin.devices.thisBrowser.title')}
        actions={
          <>
            {canManage && (
              <Button variant="primary" icon="monitor" onClick={() => setForm({ device: null })}>
                {t('admin.devices.thisBrowser.register')}
              </Button>
            )}
            {credential && (
              <Button variant="danger-ghost" icon="x" onClick={() => setForgetting(true)}>
                {t('admin.devices.thisBrowser.forget')}
              </Button>
            )}
          </>
        }
      >
        {credential ? (
          <div className="stack-sm">
            <div className="row">
              <Icon name="check" style={{ color: 'var(--color-success)' }} />
              <span>{t('admin.devices.thisBrowser.registered', { code: credential.code, name: credential.name })}</span>
              {thisDevice && <Badge tone={DEVICE_STATUS_TONE[thisDevice.status]}>{labels.deviceStatus(thisDevice.status)}</Badge>}
            </div>
            <div className="subtle mono">
              {t('auth.device.id')}: {credential.deviceId}
            </div>
            {query.data && !thisDevice && <Alert tone="warning">{t('admin.devices.thisBrowser.notInList')}</Alert>}
          </div>
        ) : (
          <div className="row muted">
            <Icon name="info" />
            <span>{t('admin.devices.thisBrowser.none')}</span>
          </div>
        )}
      </Card>

      <Card title={t('nav.devices')} flush>
        <DataTable
          columns={columns}
          rows={query.data}
          rowKey={(d) => d.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowClassName={(d) => (credential?.deviceId === d.id ? 'table__row--highlight' : undefined)}
          empty={<EmptyState icon="monitor" title={t('admin.devices.empty')} />}
        />
      </Card>

      <DesktopPinCard />

      <DesktopPolicyCard />

      <DevicePolicyCard />

      <DeviceFormModal
        open={form !== null}
        device={form?.device ?? null}
        replacesCredential={!!credential}
        canApprove={canManage}
        onClose={() => setForm(null)}
        onSubmit={submitForm}
      />
      <DeviceSecretModal result={secret} onClose={() => setSecret(null)} />

      <ConfirmDialog
        open={tr !== null}
        tone={tr && (tr.action === 'approve' || tr.action === 'enable') ? 'primary' : 'danger'}
        title={confirmCopy?.title}
        message={confirmCopy?.message}
        irreversible={tr?.action === 'revoke'}
        requireReason={tr ? tr.action !== 'approve' && tr.action !== 'enable' : true}
        confirmLabel={tr ? t(`admin.devices.${tr.action}`) : undefined}
        onClose={() => setTransition(null)}
        onConfirm={async (reason) => {
          if (!tr) return;
          await transitionMutation.mutateAsync({ id: tr.device.id, action: tr.action, reason });
          const done = { approve: 'approved', enable: 'approved', reject: 'rejected', disable: 'disabled', revoke: 'revoked' }[tr.action];
          toast.success(t(`admin.devices.done.${done}`, { code: tr.device.code }));
        }}
      />

      <ConfirmDialog
        open={forgetting}
        title={t('admin.devices.thisBrowser.forgetTitle')}
        message={t('admin.devices.thisBrowser.forgetMessage')}
        requireReason={false}
        confirmLabel={t('admin.devices.thisBrowser.forget')}
        onClose={() => setForgetting(false)}
        onConfirm={() => {
          clearDeviceCredential();
          toast.success(t('admin.devices.thisBrowser.forgotten'));
        }}
      />
    </div>
  );
}
