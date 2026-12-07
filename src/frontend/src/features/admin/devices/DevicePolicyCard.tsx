import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ConfirmDialog, DataTable, useToast, type Column } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLabels } from '@/i18n/helpers';
import { ROLES, type DevicePolicyDto } from '@/lib/api/types';
import { Permissions } from '@/lib/auth/permissions';
import { identityAdminApi, identityKeys, useDevicePolicies, useInvalidatingMutation } from '../api';

/** Device policy per role (§18.3). Viewing needs Devices.View; changing needs System.Configure. */
export function DevicePolicyCard() {
  const { t } = useTranslation();
  const labels = useLabels();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(Permissions.SystemConfigure);
  const query = useDevicePolicies();
  const [pending, setPending] = useState<DevicePolicyDto | null>(null);
  const mutation = useInvalidatingMutation(
    ({ role, required, reason }: { role: string; required: boolean; reason: string }) =>
      identityAdminApi.setDevicePolicy(role, required, reason),
    [identityKeys.devicePolicies],
  );

  // Every role is listed even when the server has no row for it yet (treated as "not required").
  const rows: DevicePolicyDto[] | undefined = query.data
    ? ROLES.map((role) => query.data!.find((p) => p.role === role) ?? { role, requireRegisteredDevice: false })
    : undefined;

  const columns: Column<DevicePolicyDto>[] = [
    { key: 'role', header: t('fields.role'), render: (p) => labels.role(p.role), sortValue: (p) => labels.role(p.role) },
    {
      key: 'policy',
      header: t('common.status'),
      sortValue: (p) => (p.requireRegisteredDevice ? t('admin.devices.policy.required') : t('admin.devices.policy.notRequired')),
      render: (p) =>
        p.requireRegisteredDevice ? (
          <Badge tone="warning" dot>
            {t('admin.devices.policy.required')}
          </Badge>
        ) : (
          <Badge dot>{t('admin.devices.policy.notRequired')}</Badge>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (p) =>
        canEdit ? (
          <Button size="sm" variant="ghost" onClick={() => setPending(p)}>
            {p.requireRegisteredDevice ? t('admin.devices.policy.relax') : t('admin.devices.policy.require')}
          </Button>
        ) : null,
    },
  ];

  const nextRequired = pending ? !pending.requireRegisteredDevice : false;
  const roleLabel = pending ? labels.role(pending.role) : '';

  return (
    <Card
      title={t('admin.devices.policy.title')}
      subtitle={canEdit ? t('admin.devices.policy.subtitle') : `${t('admin.devices.policy.subtitle')} ${t('admin.devices.policy.readOnly')}`}
      flush
    >
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(p) => p.role}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
      />
      <ConfirmDialog
        open={pending !== null}
        tone={nextRequired ? 'danger' : 'primary'}
        title={t('admin.devices.policy.confirmTitle', { role: roleLabel })}
        message={
          nextRequired
            ? t('admin.devices.policy.requireMessage', { role: roleLabel })
            : t('admin.devices.policy.relaxMessage', { role: roleLabel })
        }
        confirmLabel={nextRequired ? t('admin.devices.policy.require') : t('admin.devices.policy.relax')}
        onClose={() => setPending(null)}
        onConfirm={async (reason) => {
          if (!pending) return;
          await mutation.mutateAsync({ role: pending.role, required: nextRequired, reason });
          toast.success(t('admin.devices.policy.saved'));
        }}
      />
    </Card>
  );
}
