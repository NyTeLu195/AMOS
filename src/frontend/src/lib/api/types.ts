/**
 * DTOs mirrored from the ASP.NET Core backend (JSON camelCase, enums as strings, DateTime as ISO string).
 * Source of truth: src/backend/Amos.Modules.Identity/Application/*.cs and Api/IdentityControllers.cs.
 */

export type Guid = string;
/** ISO-8601 UTC timestamp. */
export type IsoDateTime = string;

export const ROLES = ['Team', 'OBS', 'Referee', 'RefereeLead', 'Admin'] as const;
export type Role = (typeof ROLES)[number];

export const LANGUAGES = ['vi', 'en', 'th', 'id', 'zh-Hant', 'zh-Hans'] as const;
export type Language = (typeof LANGUAGES)[number];

export const USER_STATUSES = ['Active', 'Disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const DEVICE_TYPES = ['StrategyRoom', 'TeamDesktop', 'RefereeStation', 'ObsStation', 'AdminStation', 'Other'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

export const DEVICE_STATUSES = ['Pending', 'Active', 'Rejected', 'Disabled', 'Revoked'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export type ConnectionStatus = 'Online' | 'Offline';

export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

/** Error contract: { code, parameters, fieldErrors, correlationId } (AmosControllerBase.ErrorResponse). */
export interface ErrorResponse {
  code: string;
  parameters?: Record<string, unknown> | null;
  fieldErrors?: Record<string, string[]> | null;
  correlationId?: string | null;
}

// ------------------------------------------------------------------ Auth

export interface MeResponse {
  id: Guid;
  userName: string;
  displayName: string;
  roles: string[];
  permissions: string[];
  preferredLanguage: string;
  deviceId: Guid | null;
  sessionId: Guid;
}

export interface AuthResult {
  accessToken: string;
  accessTokenExpiresAt: IsoDateTime;
  refreshToken: string;
  refreshTokenExpiresAt: IsoDateTime;
  sessionId: Guid;
  user: MeResponse;
}

export interface LoginRequest {
  userName: string;
  password: string;
  /** "Keep me signed in": the session is extended on every use instead of ending 12 h after sign-in. */
  rememberMe?: boolean;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// ------------------------------------------------------------------ Users

export interface UserDto {
  id: Guid;
  userName: string;
  displayName: string;
  roles: string[];
  status: UserStatus;
  preferredLanguage: string;
  lastLoginAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export interface CreateUserRequest {
  userName: string;
  displayName: string;
  password: string;
  roles: string[];
  preferredLanguage: string | null;
}

export interface UpdateUserRequest {
  displayName: string;
  roles: string[];
  status: UserStatus;
  preferredLanguage: string | null;
}

export interface ResetPasswordRequest {
  newPassword: string;
  reason: string;
}

// ------------------------------------------------------------------ Roles & permissions

export interface RolePermissionsDto {
  role: string;
  permissions: string[];
}

export interface SetRolePermissionsRequest {
  permissions: string[];
  reason: string;
}

// ------------------------------------------------------------------ Sessions

export interface SessionDto {
  id: Guid;
  userId: Guid;
  userName: string;
  roles: string[];
  deviceId: Guid | null;
  deviceName: string | null;
  loginAt: IsoDateTime;
  lastActivityAt: IsoDateTime;
  ipAddress: string | null;
  connectionStatus: ConnectionStatus;
  expiresAt: IsoDateTime;
  revokedAt: IsoDateTime | null;
  revokedBy: Guid | null;
  revokedReason: string | null;
  isActive: boolean;
}

export interface ReasonRequest {
  reason: string;
}

// ------------------------------------------------------------------ Devices

export interface DeviceDto {
  id: Guid;
  code: string;
  name: string;
  deviceType: DeviceType;
  allowedRoles: string[];
  assignedRoom: string | null;
  registeredAt: IsoDateTime;
  registeredBy: Guid | null;
  approvedBy: Guid | null;
  approvedAt: IsoDateTime | null;
  lastConnectedAt: IsoDateTime | null;
  status: DeviceStatus;
  revokedReason: string | null;
  activeSessions: number;
  online: boolean;
}

export interface RegisterDeviceRequest {
  code: string;
  name: string;
  deviceType: DeviceType;
  allowedRoles: string[];
  assignedRoom: string | null;
  approveImmediately: boolean;
}

export interface UpdateDeviceRequest {
  name: string;
  deviceType: DeviceType;
  allowedRoles: string[];
  assignedRoom: string | null;
}

export interface DeviceRegistrationResult {
  device: DeviceDto;
  deviceSecret: string;
}

/** GET /api/auth/device-assignment — what a strategy-room machine should do now (ADR-047). */
export interface DeviceAssignmentResult {
  valid: boolean;
  status: DeviceStatus | null;
  name: string | null;
  code: string | null;
  room: string | null;
  assigned: boolean;
  userId: string | null;
  displayName: string | null;
  assignedAt: string | null;
  pinConfigured: boolean;
  /** Lock the machine once `lockAfterSeconds` have passed since the team got something to do (else only remind). */
  enforceLock: boolean;
  lockAfterSeconds: number;
  /** Record the screen on the machine while the team confirms / answers a proposal (ADR-050). */
  recordScreen: boolean;
  /** Last referee desk command (unlock / hide) for the app, handed out for a few seconds. */
  command: DesktopCommand | null;
}

/** Referee desk command to the strategy-room app (ADR-047). */
export type DesktopCommandAction = 'release' | 'hide';

export interface DesktopCommand {
  id: string;
  action: DesktopCommandAction;
  issuedAt: string;
}

/** Window of the strategy-room app as it reports it. */
export type DesktopWindowState = 'locked' | 'reminding' | 'shown' | 'minimized' | 'hidden';

/** GET/PUT /api/admin/devices/desktop-policy (also /api/matches/{id}/strategy-rooms/policy) — reminder / lock of the apps. */
export interface DesktopPolicy {
  enforceLock: boolean;
  lockAfterSeconds: number;
  /** Screen recording of confirmations on the strategy-room machines (ADR-050). */
  recordScreen: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface SetDesktopPolicyRequest {
  enforceLock: boolean;
  lockAfterSeconds: number;
  recordScreen: boolean;
}

/** GET /api/admin/devices/desktop-pin — shared referee PIN of the desktop app. */
export interface DesktopPinStatus {
  configured: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface DeviceStatusResult {
  valid: boolean;
  status: DeviceStatus | null;
  name: string | null;
  code: string | null;
}

export interface DevicePolicyDto {
  role: string;
  requireRegisteredDevice: boolean;
}

export interface SetDevicePolicyRequest {
  requireRegisteredDevice: boolean;
  reason: string;
}

// ------------------------------------------------------------------ System

export interface ServerTimeResponse {
  utcNow: IsoDateTime;
}
