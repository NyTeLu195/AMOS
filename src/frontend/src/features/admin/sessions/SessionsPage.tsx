import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  BadgeList,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  useToast,
  type Column,
  toSortParams,
  type SortState,
} from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat, useLabels } from '@/i18n/helpers';
import type { SessionDto } from '@/lib/api/types';
import { Permissions } from '@/lib/auth/permissions';
import { identityAdminApi, identityKeys, useInvalidatingMutation, useSessions } from '../api';

const PAGE_SIZE = 100;
/** Columns the sessions API sorts by (SessionService.ListAsync). */
const SORT_KEYS = ['user', 'device', 'loginAt', 'lastActivity', 'ip', 'connection', 'expiresAt'];

type PendingAction = { kind: 'session'; session: SessionDto } | { kind: 'user'; session: SessionDto } | null;

/** Session management (§38): list sessions and force logout one session or every session of a user. */
export default function SessionsPage() {
  const { t } = useTranslation();
  const labels = useLabels();
  const fmt = useFormat();
  const toast = useToast();
  const { me, hasPermission } = useAuth();
  const [params, setParams] = useSearchParams();
  const userId = params.get('userId') ?? undefined;
  const userName = params.get('userName') ?? userId;
  const [activeOnly, setActiveOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);

  const query = useSessions({ userId, activeOnly, page, pageSize: PAGE_SIZE, ...toSortParams(sort) });
  const canForce = hasPermission(Permissions.SessionsForceLogout);

  const forceSession = useInvalidatingMutation(
    ({ id, reason }: { id: string; reason: string }) => identityAdminApi.forceLogoutSession(id, reason),
    [identityKeys.sessionsRoot, identityKeys.devices],
  );
  const forceUser = useInvalidatingMutation(
    ({ id, reason }: { id: string; reason: string }) => identityAdminApi.forceLogoutUser(id, reason),
    [identityKeys.sessionsRoot, identityKeys.devices],
  );

  const columns: Column<SessionDto>[] = [
    {
      key: 'user',
      header: t('admin.sessions.columns.user'),
      sortValue: (s) => s.userName,
      render: (s) => (
        <span>
          <span className="mono">{s.userName}</span>
          {s.id === me?.sessionId && (
            <>
              {' '}
              <Badge tone="primary">{t('admin.sessions.current')}</Badge>
            </>
          )}
        </span>
      ),
    },
    {
      key: 'roles',
      header: t('admin.sessions.columns.roles'),
      sortValue: (s) => s.roles.map((r) => labels.role(r)).join(', '),
      render: (s) => (
        <BadgeList>
          {s.roles.map((r) => (
            <Badge key={r} tone="info">
              {labels.role(r)}
            </Badge>
          ))}
        </BadgeList>
      ),
    },
    {
      key: 'device',
      header: t('admin.sessions.columns.device'),
      sortValue: (s) => s.deviceName,
      render: (s) => (s.deviceName ? s.deviceName : <span className="subtle">{t('admin.sessions.noDevice')}</span>),
    },
    { key: 'loginAt', header: t('admin.sessions.columns.loginAt'), className: 'nowrap', render: (s) => fmt.dateTime(s.loginAt) },
    { key: 'lastActivity', header: t('admin.sessions.columns.lastActivity'), className: 'nowrap', render: (s) => fmt.dateTime(s.lastActivityAt), sortValue: (s) => s.lastActivityAt },
    { key: 'ip', header: t('admin.sessions.columns.ip'), render: (s) => <span className="mono">{s.ipAddress ?? '—'}</span>, sortValue: (s) => s.ipAddress },
    {
      key: 'connection',
      header: t('admin.sessions.columns.connection'),
      sortValue: (s) => t(`statuses.connection.${s.connectionStatus}`),
      render: (s) => (
        <Badge tone={s.connectionStatus === 'Online' ? 'success' : 'neutral'} dot>
          {t(`statuses.connection.${s.connectionStatus}`)}
        </Badge>
      ),
    },
    { key: 'expiresAt', header: t('admin.sessions.columns.expiresAt'), className: 'nowrap', render: (s) => fmt.dateTime(s.expiresAt) },
    {
      key: 'state',
      header: t('admin.sessions.columns.state'),
      sortValue: (s) => (s.isActive ? t('statuses.session.active') : t('statuses.session.ended')),
      render: (s) =>
        s.isActive ? (
          <Badge tone="success">{t('statuses.session.active')}</Badge>
        ) : (
          <span>
            <Badge tone="neutral">{t('statuses.session.ended')}</Badge>
            {s.revokedReason && <span className="table__cell-sub">{t('admin.sessions.revokedReason', { reason: s.revokedReason })}</span>}
          </span>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('common.actions')}</span>,
      className: 'table__actions',
      render: (s) =>
        canForce && s.isActive ? (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button size="sm" variant="danger-ghost" icon="logout" onClick={() => setPending({ kind: 'session', session: s })}>
              {t('admin.sessions.forceLogout')}
            </Button>
            <Button size="sm" variant="danger-ghost" onClick={() => setPending({ kind: 'user', session: s })}>
              {t('admin.sessions.forceLogoutUser')}
            </Button>
          </div>
        ) : null,
    },
  ];

  const target = pending?.session;
  const affectsSelf = !!target && (pending?.kind === 'session' ? target.id === me?.sessionId : target.userId === me?.id);

  return (
    <div className="page">
      <PageHeader title={t('nav.sessions')} subtitle={t('admin.sessions.subtitle')} />
      <Card flush>
        <div className="toolbar" style={{ alignItems: 'center' }}>
          <Checkbox
            label={t('admin.sessions.activeOnly')}
            checked={activeOnly}
            onChange={(e) => {
              setActiveOnly(e.target.checked);
              setPage(1);
            }}
          />
          {userId && (
            <span className="row">
              <span className="muted">{t('admin.sessions.filteredByUser')}:</span>
              <Badge tone="primary">{userName}</Badge>
              <Button
                size="sm"
                variant="ghost"
                icon="x"
                onClick={() => {
                  setParams({});
                  setPage(1);
                }}
              >
                {t('admin.sessions.clearUserFilter')}
              </Button>
            </span>
          )}
          <div className="grow" />
          <span className="subtle">{t('admin.sessions.autoRefresh')}</span>
          <Button icon="refresh" onClick={() => void query.refetch()} loading={query.isFetching && !query.isLoading}>
            {t('common.refresh')}
          </Button>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items}
          serverSort={{ sort, onSort: (s) => { setSort(s); setPage(1); }, keys: SORT_KEYS }}
          rowKey={(s) => s.id}
          loading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          rowClassName={(s) => (s.id === me?.sessionId ? 'table__row--highlight' : undefined)}
          empty={<EmptyState icon="key" title={t('admin.sessions.empty')} />}
        />
        {query.data && query.data.totalCount > 0 && (
          <Pagination page={query.data.page} pageSize={query.data.pageSize} total={query.data.totalCount} onPage={setPage} />
        )}
      </Card>

      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.kind === 'user'
            ? t('admin.sessions.forceLogoutUserTitle', { userName: target?.userName })
            : t('admin.sessions.forceLogoutTitle')
        }
        message={
          pending?.kind === 'user'
            ? t('admin.sessions.forceLogoutUserMessage', { userName: target?.userName })
            : t('admin.sessions.forceLogoutMessage', { userName: target?.userName })
        }
        warning={affectsSelf ? t('admin.sessions.ownSessionWarning') : undefined}
        confirmLabel={pending?.kind === 'user' ? t('admin.sessions.forceLogoutUser') : t('admin.sessions.forceLogout')}
        onClose={() => setPending(null)}
        onConfirm={async (reason) => {
          if (!pending) return;
          if (pending.kind === 'session') {
            await forceSession.mutateAsync({ id: pending.session.id, reason });
            toast.success(t('admin.sessions.loggedOut'));
          } else {
            const result = await forceUser.mutateAsync({ id: pending.session.userId, reason });
            toast.success(t('admin.sessions.userLoggedOut', { count: result.revoked }));
          }
        }}
      />
    </div>
  );
}
