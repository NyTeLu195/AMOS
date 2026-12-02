import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { identityAdminApi, identityKeys } from '@/features/admin/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';

/** Action names contain dots, which i18next uses as key separators. */
export function actionKey(action: string): string {
  return `audit.actions.${action.replace(/\./g, '_')}`;
}

const USER_PAGE = { page: 1, pageSize: 500 };

/**
 * Audit entries only carry the actor's user id. Users with Users.Manage can resolve names (one cached call);
 * everyone else sees the id.
 */
export function useActors() {
  const { hasPermission } = useAuth();
  const enabled = hasPermission(Permissions.UsersManage);
  const users = useQuery({
    queryKey: identityKeys.users(USER_PAGE),
    queryFn: () => identityAdminApi.listUsers(USER_PAGE),
    enabled,
    staleTime: 5 * 60_000,
  });
  const map = useMemo(() => {
    const m = new Map<string, string>();
    users.data?.items.forEach((u) => m.set(u.id, `${u.displayName} (${u.userName})`));
    return m;
  }, [users.data]);
  const name = useCallback((id: string | null | undefined) => (id ? map.get(id) ?? null : null), [map]);
  return { name, users: enabled ? users.data?.items : undefined };
}
