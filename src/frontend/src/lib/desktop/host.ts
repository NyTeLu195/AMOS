/**
 * Bridge to AMOS Team Desktop, the Windows app of the strategy rooms (ADR-047). The app hosts this web app in WebView2
 * (user agent contains "AmosTeamDesktop") and exchanges JSON messages through `window.chrome.webview`:
 *
 *   page → app  { type: 'credential.request' }                     ask for the machine credential (kept in memory only)
 *   app → page  { type: 'credential', deviceId, deviceSecret, machineName }
 *   page → app  { type: 'attention', required, reasons }            the team must act: the app goes full screen on top
 *   page → app  { type: 'state', team, machine }                    tray tooltip (who is signed in on the machine)
 *
 * In a normal browser every function is a no-op.
 */

interface WebViewBridge {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

export interface DesktopCredential {
  deviceId: string;
  deviceSecret: string;
  machineName: string;
}

/** Why the team has to look at the screen now. */
export type AttentionReason = 'confirmation' | 'override' | 'notice';

function bridge(): WebViewBridge | null {
  const w = window as unknown as { chrome?: { webview?: WebViewBridge } };
  return w.chrome?.webview ?? null;
}

export function isDesktopHost(): boolean {
  return bridge() !== null && navigator.userAgent.includes('AmosTeamDesktop');
}

function post(message: unknown): void {
  try {
    bridge()?.postMessage(message);
  } catch {
    /* the host went away (app closing) */
  }
}

/** Asks the app for the machine credential; null outside the app or when the machine is not registered yet. */
export function requestCredential(timeoutMs = 5_000): Promise<DesktopCredential | null> {
  const b = bridge();
  if (!b || !isDesktopHost()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const onMessage = (event: { data: unknown }) => {
      const data = event.data as Partial<DesktopCredential> & { type?: string };
      if (data?.type !== 'credential') return;
      cleanup();
      resolve(data.deviceId && data.deviceSecret ? { deviceId: data.deviceId, deviceSecret: data.deviceSecret, machineName: data.machineName ?? '' } : null);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, timeoutMs);
    const cleanup = () => {
      window.clearTimeout(timer);
      b.removeEventListener('message', onMessage);
    };
    b.addEventListener('message', onMessage);
    post({ type: 'credential.request' });
  });
}

let lastAttention = '';

/** Tells the app whether the team must act now (full screen, on top) or the machine can be used freely again. */
export function setAttention(required: boolean, reasons: readonly AttentionReason[] = []): void {
  if (!isDesktopHost()) return;
  const key = required ? reasons.join(',') || 'required' : '';
  if (key === lastAttention) return;
  lastAttention = key;
  post({ type: 'attention', required, reasons });
}

let lastState = '';

/** Who is signed in on the machine (tray tooltip / app title). */
export function reportState(state: { team: string | null; machine: string | null }): void {
  if (!isDesktopHost()) return;
  const key = JSON.stringify(state);
  if (key === lastState) return;
  lastState = key;
  post({ type: 'state', ...state });
}
