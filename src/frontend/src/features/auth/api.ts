import { api } from '@/lib/api/client';
import { RequestHeaders } from '@/lib/api/config';
import type { AuthResult, ChangePasswordRequest, DeviceStatusResult, LoginRequest, MeResponse } from '@/lib/api/types';
import { getDeviceCredential } from '@/lib/auth/deviceCredential';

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
  me: () => api.get<MeResponse>('/api/auth/me'),
  changePassword: (request: ChangePasswordRequest) => api.post('/api/auth/me/password', request),
  setLanguage: (language: string) => api.put('/api/auth/me/language', { language }),
};
