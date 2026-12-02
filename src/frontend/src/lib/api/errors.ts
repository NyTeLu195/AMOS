import type { ErrorResponse } from './types';

/** Client-side codes for failures that never reach the backend error contract. */
export const ClientErrorCodes = {
  Network: 'NETWORK_ERROR',
  Unknown: 'UNKNOWN_ERROR',
} as const;

/** Shared backend codes (Amos.BuildingBlocks/Errors/ErrorCodes.cs). */
export const ErrorCodes = {
  Unauthorized: 'AUTH_UNAUTHORIZED',
  Forbidden: 'AUTH_FORBIDDEN',
  ValidationFailed: 'VALIDATION_FAILED',
  FieldRequired: 'VALIDATION_FIELD_REQUIRED',
  FieldTooLong: 'VALIDATION_FIELD_TOO_LONG',
  FieldInvalid: 'VALIDATION_FIELD_INVALID',
  ConcurrencyConflict: 'CONCURRENCY_CONFLICT',
  DuplicateRequest: 'DUPLICATE_REQUEST',
  NotFound: 'NOT_FOUND',
  Internal: 'INTERNAL_ERROR',
  RateLimited: 'RATE_LIMITED',
  /** Cloud: the tournament is checked out to a venue Local Server (read-only here). */
  SyncTournamentReadOnly: 'SYNC_TOURNAMENT_READ_ONLY',
  /** Local Server: the tournament is not checked out to this server. */
  SyncLeaseRequired: 'SYNC_LEASE_REQUIRED',
} as const;

/** Identity module codes (Amos.Modules.Identity/Application/IdentityContracts.cs). */
export const IdentityErrorCodes = {
  InvalidCredentials: 'AUTH_INVALID_CREDENTIALS',
  UserDisabled: 'AUTH_USER_DISABLED',
  DeviceRequired: 'AUTH_DEVICE_REQUIRED',
  DeviceInvalid: 'AUTH_DEVICE_INVALID',
  DeviceNotActive: 'AUTH_DEVICE_NOT_ACTIVE',
  DeviceRoleNotAllowed: 'AUTH_DEVICE_ROLE_NOT_ALLOWED',
  RefreshTokenInvalid: 'AUTH_REFRESH_TOKEN_INVALID',
  SessionRevoked: 'AUTH_SESSION_REVOKED',
  PasswordIncorrect: 'AUTH_PASSWORD_INCORRECT',
  PasswordTooWeak: 'AUTH_PASSWORD_TOO_WEAK',
  UserNameTaken: 'IAM_USERNAME_TAKEN',
  UserNotFound: 'IAM_USER_NOT_FOUND',
  RoleInvalid: 'IAM_ROLE_INVALID',
  PermissionInvalid: 'IAM_PERMISSION_INVALID',
  LanguageInvalid: 'IAM_LANGUAGE_INVALID',
  DeviceNotFound: 'DEVICE_NOT_FOUND',
  DeviceCodeTaken: 'DEVICE_CODE_TAKEN',
  DeviceInvalidState: 'DEVICE_INVALID_STATE',
  SessionNotFound: 'SESSION_NOT_FOUND',
  CannotRemoveLastAdmin: 'IAM_CANNOT_REMOVE_LAST_ADMIN',
} as const;

/** Error raised by the API layer. `code` is a translation key suffix (errors.<code>). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly params: Record<string, unknown>;
  readonly fieldErrors: Record<string, string[]> | null;
  readonly correlationId: string | null;

  constructor(
    status: number,
    code: string,
    params: Record<string, unknown> = {},
    fieldErrors: Record<string, string[]> | null = null,
    correlationId: string | null = null,
  ) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.params = params;
    this.fieldErrors = fieldErrors;
    this.correlationId = correlationId;
  }

  get isNetwork(): boolean {
    return this.code === ClientErrorCodes.Network;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isValidation(): boolean {
    return this.status === 400;
  }

  static network(): ApiError {
    return new ApiError(0, ClientErrorCodes.Network);
  }

  static fromResponse(status: number, body: unknown, correlationId: string | null): ApiError {
    if (isErrorResponse(body)) {
      return new ApiError(
        status,
        body.code,
        (body.parameters ?? {}) as Record<string, unknown>,
        body.fieldErrors ?? null,
        body.correlationId ?? correlationId,
      );
    }
    // No error contract: the request never reached the AMOS host (reverse proxy / dev proxy failure).
    if (status === 500 || status === 502 || status === 503 || status === 504) {
      return new ApiError(status, ClientErrorCodes.Network, {}, null, correlationId);
    }
    return new ApiError(status, codeForStatus(status), {}, null, correlationId);
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  return new ApiError(0, ClientErrorCodes.Unknown);
}

function isErrorResponse(body: unknown): body is ErrorResponse {
  return typeof body === 'object' && body !== null && typeof (body as { code?: unknown }).code === 'string';
}

/** Some responses (JWT challenge, authorization policy failure) carry no body: derive a code from the status. */
function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return ErrorCodes.ValidationFailed;
    case 401:
      return ErrorCodes.Unauthorized;
    case 403:
      return ErrorCodes.Forbidden;
    case 404:
      return ErrorCodes.NotFound;
    case 409:
      return ErrorCodes.ConcurrencyConflict;
    case 429:
      return ErrorCodes.RateLimited;
    default:
      return ErrorCodes.Internal;
  }
}
