/**
 * Bridge to AMOS Team Desktop, the Windows app of the strategy rooms (ADR-047). The app hosts this web app in WebView2
 * (user agent contains "AmosTeamDesktop") and exchanges JSON messages through `window.chrome.webview`:
 *
 *   page → app  { type: 'credential.request' }                     ask for the machine credential (kept in memory only)
 *   app → page  { type: 'credential', deviceId, deviceSecret, machineName }
 *   page → app  { type: 'attention', required, reasons, since, deadline, context }
 *                                                                   the team must act: the app brings the window up and
 *                                                                   reminds, then locks (policy); since / deadline: local
 *                                                                   epoch ms of the task start / time limit (or null);
 *                                                                   context: match code, game number, team (recording
 *                                                                   name and label, ADR-050)
 *   page → app  { type: 'policy', enforceLock, lockAfterSeconds, recordScreen }
 *                                                                   reminder / lock / screen recording policy (server setting)
 *   page → app  { type: 'command', id, action }                     referee desk: 'release' (unlock) / 'hide' (unlock + hide)
 *   page → app  { type: 'state', team, machine }                    tray tooltip (who is signed in on the machine)
 *   page → app  { type: 'window.request' }                          ask for the current window state
 *   app → page  { type: 'window', state }                           locked | reminding | shown | minimized | hidden
 *
 * In a normal browser every function is a no-op.
 */

interface WebViewBridge {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

import type { DesktopCommandAction, DesktopWindowState } from '@/lib/api/types';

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

/** Match / game / team of the current tasks: names the app's screen recordings (ADR-050). */
export interface AttentionContext {
  matchCode: string | null;
  gameNumber: number | null;
  team: string | null;
}

/** When the current tasks started and must be done by (local epoch ms, this machine's clock); null when unknown. */
export interface AttentionTiming {
  since: number | null;
  deadline: number | null;
}

let lastAttention = '';

/**
 * Tells the app whether the team must act now (window up, reminder, then lock per policy) or the machine can be used
 * freely again.
 */
export function setAttention(
  required: boolean,
  reasons: readonly AttentionReason[] = [],
  timing: AttentionTiming = { since: null, deadline: null },
  context: AttentionContext | null = null,
): void {
  if (!isDesktopHost()) return;
  const key = required ? `${reasons.join(',') || 'required'}|${timing.since ?? ''}|${timing.deadline ?? ''}|${JSON.stringify(context)}` : '';
  if (key === lastAttention) return;
  lastAttention = key;
  post({
    type: 'attention',
    required,
    reasons,
    since: required ? timing.since : null,
    deadline: required ? timing.deadline : null,
    context: required ? context : null,
  });
}

let lastPolicy = '';

/** Reminder / lock / screen recording policy of the strategy-room apps (server setting, from the assignment poll). */
export function sendPolicy(policy: { enforceLock: boolean; lockAfterSeconds: number; recordScreen: boolean }): void {
  if (!isDesktopHost()) return;
  const key = `${policy.enforceLock}|${policy.lockAfterSeconds}|${policy.recordScreen}`;
  if (key === lastPolicy) return;
  lastPolicy = key;
  post({ type: 'policy', enforceLock: policy.enforceLock, lockAfterSeconds: policy.lockAfterSeconds, recordScreen: policy.recordScreen });
}

const sentCommands = new Set<string>();

/** Referee desk command (realtime or poll; the same id twice is sent once, the app also ignores repeats). */
export function sendCommand(command: { id: string; action: DesktopCommandAction }): void {
  if (!isDesktopHost() || sentCommands.has(command.id)) return;
  sentCommands.add(command.id);
  post({ type: 'command', id: command.id, action: command.action });
}

const WINDOW_STATES: readonly DesktopWindowState[] = ['locked', 'reminding', 'shown', 'minimized', 'hidden'];

/** Window state the app reports (it sends it on every change). Returns an unsubscribe function. */
export function onWindowState(listener: (state: DesktopWindowState) => void): () => void {
  const b = bridge();
  if (!b || !isDesktopHost()) return () => undefined;
  const onMessage = (event: { data: unknown }) => {
    const data = event.data as { type?: string; state?: string };
    if (data?.type === 'window' && WINDOW_STATES.includes(data.state as DesktopWindowState)) listener(data.state as DesktopWindowState);
  };
  b.addEventListener('message', onMessage);
  post({ type: 'window.request' });
  return () => b.removeEventListener('message', onMessage);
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
