import { api } from '@/lib/api/client';
import { RequestHeaders } from '@/lib/api/config';
import type { AuthResult, ChangePasswordRequest, DeviceAssignmentResult, DeviceStatusResult, LoginRequest, MeResponse } from '@/lib/api/types';
import { getDeviceCredential } from '@/lib/auth/deviceCredential';

function credentialHeaders(c: { deviceId: string; deviceSecret: string }): Record<string, string> {
  return { [RequestHeaders.deviceId]: c.deviceId, [RequestHeaders.deviceSecret]: c.deviceSecret };
}

function deviceHeaders(): Record<string, string> {
  const device = getDeviceCredential();
  return device ? { [RequestHeaders.deviceId]: device.deviceId, [RequestHeaders.deviceSecret]: device.deviceSecret } : {};
}

export const authApi = {
  /** Anonymous check of this browser's device credential (valid/active, name, code). */
  deviceStatus: () => api.post<DeviceStatusResult>('/api/auth/device-status', {}, { auth: false, headers: deviceHeaders() }),
  /** Sends the device credential of this browser (if any) as X-Device-Id / X-Device-Secret. */
  login(request: LoginRequest): Promise<AuthResult> {
    return api.post<AuthResult>('/api/auth/login', request, { auth: false, headers: deviceHeaders() });
  },
  logout: () => api.post('/api/auth/logout'),
  /** Strategy-room machine (ADR-047): current assignment, authenticated by the machine credential. */
  /** Strategy-room machine: assignment, reminder / lock policy and desk command; `window` = state of the app window. */
  deviceAssignment: (credential: { deviceId: string; deviceSecret: string }, window?: string | null) =>
    api.get<DeviceAssignmentResult>('/api/auth/device-assignment', window ? { window } : undefined, {
      auth: false,
      headers: credentialHeaders(credential),
    }),
  /** Strategy-room machine: signs in as the assigned team account, without a password. */
  deviceLogin: (credential: { deviceId: string; deviceSecret: string }) =>
    api.post<AuthResult>('/api/auth/device-login', {}, { auth: false, headers: credentialHeaders(credential) }),
  me: () => api.get<MeResponse>('/api/auth/me'),
  changePassword: (request: ChangePasswordRequest) => api.post('/api/auth/me/password', request),
  setLanguage: (language: string) => api.put('/api/auth/me/language', { language }),
};
