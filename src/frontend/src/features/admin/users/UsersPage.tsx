import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  BadgeList,
  Button,
  Card,
  DataTable,
  EmptyState,
  Input,
  PageHeader,
  Pagination,
  Select,
  useToast,
  type Column,
  toSortParams,
  type SortState,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat, useLabels } from '@/i18n/helpers';
import { ROLES, type UserDto } from '@/lib/api/types';
import { Permissions } from '@/lib/auth/permissions';
import { identityAdminApi, identityKeys, useInvalidatingMutation, useUsers } from '../api';
import { ResetPasswordModal } from './ResetPasswordModal';
import { UserFormModal, type UserFormValues } from './UserFormModal';

const PAGE_SIZE = 50;
/** Columns the users API sorts by (UserService.ListAsync). */
const SORT_KEYS = ['userName', 'displayName', 'status', 'language', 'lastLogin', 'createdAt'];

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export default function UsersPage() {
  const { t } = useTranslation();
  const labels = useLabels();
  const fmt = useFormat();
  const toast = useToast();
  const { me, hasPermission, reloadMe } = useAuth();
  const [searchInput, setSearchInput] = useState('');
  const search = useDebounced(searchInput.trim());
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [editing, setEditing] = useState<UserDto | null | undefined>(undefined); // undefined = closed, null = create
  const [resetting, setResetting] = useState<UserDto | null>(null);

  useEffect(() => setPage(1), [search, role]);

  const query = useUsers({ search: search || undefined, role: role || undefined, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });
  const create = useInvalidatingMutation(identityAdminApi.createUser, [identityKeys.usersRoot]);
  const update = useInvalidatingMutation(
    ({ id, values }: { id: string; values: UserFormValues }) =>
      identityAdminApi.updateUser(id, {
        displayName: values.displayName.trim(),
        roles: values.roles,
        status: values.status,
        preferredLanguage: values.preferredLanguage,
      }),
    [identityKeys.usersRoot, identityKeys.sessionsRoot],
  );
  const reset = useInvalidatingMutation(
    ({ id, newPassword, reason }: { id: string; newPassword: string; reason: string }) =>
      identityAdminApi.resetPassword(id, { newPassword, reason }),
    [identityKeys.sessionsRoot],
  );

  const canReset = hasPermission(Permissions.PasswordReset);
  const canSessions = hasPermission(Permissions.SessionsView);

  const submitForm = async (values: UserFormValues) => {
    if (editing) {
      const updated = await update.mutateAsync({ id: editing.id, values });
      toast.success(t('admin.users.updated', { userName: updated.userName }));
      if (updated.id === me?.id) await reloadMe().catch(() => undefined);
    } else {
      const created = await create.mutateAsync({
        userName: values.userName.trim(),
        displayName: values.displayName.trim(),
        password: values.password,
        roles: values.roles,
        preferredLanguage: values.preferredLanguage,
      });
      toast.success(t('admin.users.created', { userName: created.userName }));
    }
  };

  const columns: Column<UserDto>[] = [
    {
      key: 'userName',
      header: t('admin.users.columns.userName'),
      render: (u) => (
        <span className="mono">
          {u.userName}
          {u.id === me?.id && (
            <>
              {' '}
              <Badge tone="primary">{t('common.you')}</Badge>
            </>
          )}
        </span>
      ),
    },
    { key: 'displayName', header: t('admin.users.columns.displayName'), render: (u) => u.displayName },
    {
      key: 'roles',
      header: t('admin.users.columns.roles'),
      sortValue: (u) => u.roles.map((r) => labels.role(r)).join(', '),
      render: (u) => (
        <BadgeList>
          {u.roles.map((r) => (
            <Badge key={r} tone="info">
              {labels.role(r)}
            </Badge>
          ))}
        </BadgeList>
      ),
    },
    {
      key: 'status',
      header: t('admin.users.columns.status'),
      sortValue: (u) => labels.userStatus(u.status),
      render: (u) => (
        <Badge tone={u.status === 'Active' ? 'success' : 'danger'} dot>
          {labels.userStatus(u.status)}
        </Badge>
      ),
    },
    { key: 'language', header: t('admin.users.columns.language'), render: (u) => labels.language(u.preferredLanguage), sortValue: (u) => labels.language(u.preferredLanguage) },
    { key: 'lastLogin', header: t('admin.users.columns.lastLogin'), className: 'nowrap', render: (u) => fmt.dateTime(u.lastLoginAt), sortValue: (u) => u.lastLoginAt },
    { key: 'createdAt', header: t('admin.users.columns.createdAt'), className: 'nowrap', render: (u) => fmt.dateTime(u.createdAt) },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (u) => (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {canSessions && (
            <Link className="btn btn--ghost btn--sm" to={`/admin/sessions?userId=${u.id}&userName=${encodeURIComponent(u.userName)}`}>
              {t('admin.users.viewSessions')}
            </Link>
          )}
          {canReset && (
            <Button size="sm" variant="ghost" icon="key" onClick={() => setResetting(u)}>
              {t('admin.users.resetPassword')}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(u)}>
            {t('common.edit')}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title={t('nav.users')}
        subtitle={t('admin.users.subtitle')}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing(null)}>
            {t('admin.users.create')}
          </Button>
        }
      />
      <Card flush>
        <div className="toolbar">
          <div className="toolbar__search">
            <Input
              type="search"
              label={t('common.search')}
              placeholder={t('admin.users.searchPlaceholder')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <Select
            label={t('admin.users.roleFilter')}
            value={role}
            onChange={(e) => setRole(e.target.value)}
            options={[{ value: '', label: t('admin.users.allRoles') }, ...ROLES.map((r) => ({ value: r, label: labels.role(r) }))]}
          />
          <div className="grow" />
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          rowKey={(u) => u.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          empty={<EmptyState icon="users" title={t('admin.users.empty')} />}
        />
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>

      <UserFormModal
        open={editing !== undefined}
        user={editing ?? null}
        isSelf={!!editing && editing.id === me?.id}
        onClose={() => setEditing(undefined)}
        onSubmit={submitForm}
      />
      <ResetPasswordModal
        user={resetting}
        onClose={() => setResetting(null)}
        onSubmit={async (u, newPassword, reason) => {
          await reset.mutateAsync({ id: u.id, newPassword, reason });
          toast.success(t('admin.users.resetDone', { userName: u.userName }));
        }}
      />
    </div>
  );
}
