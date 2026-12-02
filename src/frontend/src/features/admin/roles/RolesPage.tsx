import { Fragment, useEffect, useMemo, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Card, ConfirmDialog, ErrorState, LoadingState, PageHeader, useToast } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLabels } from '@/i18n/helpers';
import { ROLES } from '@/lib/api/types';
import { PERMISSION_GROUP_ORDER, permissionGroup, Permissions } from '@/lib/auth/permissions';
import { identityAdminApi, identityKeys, useInvalidatingMutation, usePermissionCatalog, useRoles } from '../api';

type Matrix = Record<string, Set<string>>;

function toMatrix(rows: { role: string; permissions: string[] }[]): Matrix {
  const m: Matrix = {};
  for (const role of ROLES) m[role] = new Set();
  for (const r of rows) m[r.role] = new Set(r.permissions);
  return m;
}

const IDENTITY_CRITICAL = new Set<string>([Permissions.RolesManage, Permissions.UsersManage]);

/** Role → permission matrix editor (§39). Every save requires a reason (audit log). */
export default function RolesPage() {
  const { t } = useTranslation();
  const labels = useLabels();
  const toast = useToast();
  const { hasPermission, reloadMe } = useAuth();
  const canEdit = hasPermission(Permissions.RolesManage);
  const roles = useRoles();
  const catalog = usePermissionCatalog();
  const [draft, setDraft] = useState<Matrix | null>(null);
  const [confirming, setConfirming] = useState(false);

  // `saved` follows the latest server snapshot (refetched on resync); the draft is compared against it.
  const saved = useMemo(() => (roles.data ? toMatrix(roles.data) : null), [roles.data]);
  const current = draft ?? saved;

  const dirtyRoles = useMemo(() => {
    if (!draft || !saved) return [] as string[];
    return ROLES.filter((role) => {
      const a = draft[role];
      const b = saved[role];
      return a.size !== b.size || [...a].some((p) => !b.has(p));
    });
  }, [draft, saved]);

  const changeCount = useMemo(() => {
    if (!draft || !saved) return 0;
    let n = 0;
    for (const role of ROLES) {
      for (const p of draft[role]) if (!saved[role].has(p)) n++;
      for (const p of saved[role]) if (!draft[role].has(p)) n++;
    }
    return n;
  }, [draft, saved]);

  const blocker = useBlocker(changeCount > 0);
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (window.confirm(t('admin.roles.leaveConfirm'))) blocker.proceed();
      else blocker.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocker.state]);

  const permissions = useMemo(() => {
    const list = catalog.data ?? [];
    const groups = new Map<string, string[]>();
    for (const g of PERMISSION_GROUP_ORDER) groups.set(g, []);
    for (const p of list) groups.get(permissionGroup(p))!.push(p);
    return [...groups.entries()].filter(([, ps]) => ps.length > 0);
  }, [catalog.data]);

  const save = useInvalidatingMutation(
    async ({ reason }: { reason: string }) => {
      for (const role of dirtyRoles) {
        await identityAdminApi.setRolePermissions(role, [...draft![role]].sort(), reason);
      }
    },
    [identityKeys.roles],
  );

  const toggle = (role: string, permission: string, checked: boolean) => {
    if (!current) return;
    const next: Matrix = {};
    for (const r of ROLES) next[r] = new Set(current[r]);
    if (checked) next[role].add(permission);
    else next[role].delete(permission);
    setDraft(next);
  };

  const adminLosesCritical =
    !!draft && !!saved && [...IDENTITY_CRITICAL].some((p) => saved.Admin.has(p) && !draft.Admin.has(p));

  if (roles.error || catalog.error) {
    return (
      <div className="page">
        <PageHeader title={t('nav.roles')} subtitle={t('admin.roles.subtitle')} />
        <Card>
          <ErrorState
            error={roles.error ?? catalog.error}
            onRetry={() => {
              void roles.refetch();
              void catalog.refetch();
            }}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title={t('nav.roles')}
        subtitle={t('admin.roles.subtitle')}
        actions={
          <Button icon="refresh" disabled={changeCount > 0} onClick={() => void roles.refetch()} loading={roles.isFetching && !roles.isLoading}>
            {t('common.refresh')}
          </Button>
        }
      />
      {canEdit ? <Alert tone="info">{t('admin.roles.editHint')}</Alert> : <Alert tone="info">{t('ui.states.readOnly')}</Alert>}
      {adminLosesCritical && <Alert tone="danger">{t('admin.roles.adminWarning')}</Alert>}
      <Card flush>
        {!current || roles.isLoading || catalog.isLoading ? (
          <LoadingState />
        ) : (
          <>
            <div className="table-wrap">
              <table className="table matrix">
                <thead>
                  <tr>
                    <th scope="col">{t('admin.roles.permission')}</th>
                    {ROLES.map((role) => (
                      <th key={role} scope="col" className="matrix__role">
                        {labels.role(role)}
                        {dirtyRoles.includes(role) && (
                          <>
                            {' '}
                            <Badge tone="warning">•</Badge>
                          </>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {permissions.map(([group, list]) => (
                    <Fragment key={group}>
                      <tr className="matrix__group">
                        <td colSpan={ROLES.length + 1}>{t(`admin.roles.groups.${group}`)}</td>
                      </tr>
                      {list.map((p) => (
                        <tr key={p}>
                          <td>
                            {labels.permission(p)}
                            <span className="table__cell-sub mono">{p}</span>
                          </td>
                          {ROLES.map((role) => {
                            const checked = current[role]?.has(p) ?? false;
                            const dirty = !!saved && saved[role].has(p) !== checked;
                            return (
                              <td key={role} className={`matrix__cell${dirty ? ' matrix__cell--dirty' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canEdit || save.isPending}
                                  aria-label={`${labels.role(role)} – ${labels.permission(p)}`}
                                  onChange={(e) => toggle(role, p, e.target.checked)}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {canEdit && changeCount > 0 && (
              <div className="sticky-actions">
                <span>{t('admin.roles.changes', { count: changeCount })}</span>
                <div className="row">
                  <Button onClick={() => setDraft(null)} disabled={save.isPending}>
                    {t('admin.roles.discard')}
                  </Button>
                  <Button variant="primary" onClick={() => setConfirming(true)}>
                    {t('admin.roles.saveChanges')}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <ConfirmDialog
        open={confirming}
        tone="primary"
        title={t('admin.roles.confirmTitle')}
        message={t('admin.roles.confirmMessage', { roles: dirtyRoles.map(labels.role).join(', ') })}
        warning={adminLosesCritical ? t('admin.roles.adminWarning') : undefined}
        confirmLabel={t('admin.roles.saveChanges')}
        onClose={() => setConfirming(false)}
        onConfirm={async (reason) => {
          await save.mutateAsync({ reason });
          setDraft(null);
          toast.success(t('admin.roles.saved'));
          await reloadMe().catch(() => undefined);
        }}
      />
    </div>
  );
}
