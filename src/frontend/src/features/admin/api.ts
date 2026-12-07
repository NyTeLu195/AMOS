import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type {
  CreateUserRequest,
  DeviceDto,
  DesktopPinStatus,
  DesktopPolicy,
  DevicePolicyDto,
  DeviceRegistrationResult,
  PagedResult,
  RegisterDeviceRequest,
  ResetPasswordRequest,
  RolePermissionsDto,
  SessionDto,
  SetDesktopPolicyRequest,
  UpdateDeviceRequest,
  UpdateUserRequest,
  UserDto,
} from '@/lib/api/types';
import type { ServerSortParams } from '@/components/ui/tableSort';

/** Minimal user shape returned by GET /api/admin/users/lookup (active users only). */
export interface UserLookupDto {
  id: string;
  userName: string;
  displayName: string;
  roles: string[];
}

/** Typed client + React Query hooks for the Identity admin endpoints (IdentityControllers.cs). */

export interface UserListParams extends ServerSortParams {
  search?: string;
  role?: string;
  page: number;
  pageSize: number;
}

export interface SessionListParams extends ServerSortParams {
  userId?: string;
  activeOnly: boolean;
  page: number;
  pageSize: number;
}

export const identityKeys = {
  all: ['identity'] as const,
  users: (p: UserListParams) => ['identity', 'users', p] as const,
  usersRoot: ['identity', 'users'] as const,
  roles: ['identity', 'roles'] as const,
  permissionCatalog: ['identity', 'permissions'] as const,
  sessions: (p: SessionListParams) => ['identity', 'sessions', p] as const,
  sessionsRoot: ['identity', 'sessions'] as const,
  devices: ['identity', 'devices'] as const,
  devicePolicies: ['identity', 'device-policies'] as const,
  desktopPin: ['identity', 'desktop-pin'] as const,
  desktopPolicy: ['identity', 'desktop-policy'] as const,
};

export const identityAdminApi = {
  listUsers: (p: UserListParams) =>
    api.get<PagedResult<UserDto>>('/api/admin/users', { search: p.search, role: p.role, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  getUser: (id: string) => api.get<UserDto>(`/api/admin/users/${id}`),
  /**
   * Active-user lookup for pickers (referee assignment, team account). Requires Referees.Assign,
   * Teams.Manage or Users.Manage. Returns a plain array.
   */
  lookupUsers: (p: { search?: string; role?: string }) => api.get<UserLookupDto[]>('/api/admin/users/lookup', p),
  createUser: (body: CreateUserRequest) => api.post<UserDto>('/api/admin/users', body),
  updateUser: (id: string, body: UpdateUserRequest) => api.put<UserDto>(`/api/admin/users/${id}`, body),
  resetPassword: (id: string, body: ResetPasswordRequest) => api.post(`/api/admin/users/${id}/reset-password`, body),

  listRoles: () => api.get<RolePermissionsDto[]>('/api/admin/roles'),
  permissionCatalog: () => api.get<string[]>('/api/admin/roles/permissions'),
  setRolePermissions: (role: string, permissions: string[], reason: string) =>
    api.put(`/api/admin/roles/${encodeURIComponent(role)}`, { permissions, reason }),

  listSessions: (p: SessionListParams) =>
    api.get<PagedResult<SessionDto>>('/api/admin/sessions', { userId: p.userId, activeOnly: p.activeOnly, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  forceLogoutSession: (id: string, reason: string) => api.post(`/api/admin/sessions/${id}/force-logout`, { reason }),
  forceLogoutUser: (userId: string, reason: string) =>
    api.post<{ revoked: number }>(`/api/admin/sessions/users/${userId}/force-logout`, { reason }),

  listDevices: () => api.get<DeviceDto[]>('/api/admin/devices'),
  registerDevice: (body: RegisterDeviceRequest) => api.post<DeviceRegistrationResult>('/api/admin/devices', body),
  updateDevice: (id: string, body: UpdateDeviceRequest) => api.put<DeviceDto>(`/api/admin/devices/${id}`, body),
  approveDevice: (id: string) => api.post(`/api/admin/devices/${id}/approve`),
  rejectDevice: (id: string, reason: string) => api.post(`/api/admin/devices/${id}/reject`, { reason }),
  disableDevice: (id: string, reason: string) => api.post(`/api/admin/devices/${id}/disable`, { reason }),
  revokeDevice: (id: string, reason: string) => api.post(`/api/admin/devices/${id}/revoke`, { reason }),
  devicePolicies: () => api.get<DevicePolicyDto[]>('/api/admin/devices/policies'),
  desktopPin: () => api.get<DesktopPinStatus>('/api/admin/devices/desktop-pin'),
  /** Shared referee PIN of the strategy-room desktop app (ADR-047); null removes it. */
  setDesktopPin: (pin: string | null, reason: string) => api.put('/api/admin/devices/desktop-pin', { pin, reason }),
  /** Reminder / lock policy of the strategy-room apps (ADR-047); also editable from the referee desk. */
  desktopPolicy: () => api.get<DesktopPolicy>('/api/admin/devices/desktop-policy'),
  setDesktopPolicy: (body: SetDesktopPolicyRequest) => api.put<DesktopPolicy>('/api/admin/devices/desktop-policy', body),
  setDevicePolicy: (role: string, requireRegisteredDevice: boolean, reason: string) =>
    api.put(`/api/admin/devices/policies/${encodeURIComponent(role)}`, { requireRegisteredDevice, reason }),
};

// ------------------------------------------------------------------ Query hooks

export function useUsers(p: UserListParams) {
  return useQuery({ queryKey: identityKeys.users(p), queryFn: () => identityAdminApi.listUsers(p), placeholderData: keepPreviousData });
}

export function useUserLookup(p: { search?: string; role?: string }, enabled = true) {
  return useQuery({ queryKey: ['identity', 'user-lookup', p], queryFn: () => identityAdminApi.lookupUsers(p), enabled, placeholderData: keepPreviousData });
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: identityKeys.roles, queryFn: identityAdminApi.listRoles, enabled });
}

export function usePermissionCatalog(enabled = true) {
  return useQuery({ queryKey: identityKeys.permissionCatalog, queryFn: identityAdminApi.permissionCatalog, enabled, staleTime: 10 * 60_000 });
}

/** Session online/offline changes are not pushed as events yet, so the list polls. */
export function useSessions(p: SessionListParams) {
  return useQuery({
    queryKey: identityKeys.sessions(p),
    queryFn: () => identityAdminApi.listSessions(p),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
}

export function useDevices() {
  return useQuery({ queryKey: identityKeys.devices, queryFn: identityAdminApi.listDevices, refetchInterval: 15_000 });
}

export function useDesktopPin() {
  return useQuery({ queryKey: identityKeys.desktopPin, queryFn: identityAdminApi.desktopPin });
}

export function useDesktopPolicy() {
  return useQuery({ queryKey: identityKeys.desktopPolicy, queryFn: identityAdminApi.desktopPolicy });
}

export function useDevicePolicies() {
  return useQuery({ queryKey: identityKeys.devicePolicies, queryFn: identityAdminApi.devicePolicies });
}

/** Mutation that invalidates the given query roots on success. */
export function useInvalidatingMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  invalidate: readonly (readonly unknown[])[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
  });
}
