import { useSyncExternalStore } from 'react';

/**
 * Critical-notification sound (§37 "Sound Notification"), generated with WebAudio so there is no asset file
 * and nothing to fetch offline. Browsers may block audio until the user has interacted with the page; in that
 * case the beep is skipped silently (the toast is still shown).
 */
const STORAGE_KEY = 'amos.notifications.sound';
let audioContext: AudioContext | null = null;
const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

let enabled = readEnabled();

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(value: boolean): void {
  enabled = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? 'on' : 'off');
  } catch {
    // Storage unavailable (private mode): the preference lasts for this tab only.
  }
  listeners.forEach((l) => l());
}

export function useSoundEnabled(): [boolean, (value: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => enabled,
  );
  return [value, setSoundEnabled];
}

function context(): AudioContext | null {
  if (audioContext) return audioContext;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioContext = new Ctor();
  return audioContext;
}

/** Two short descending tones (~0.45 s). */
export function playCriticalBeep(force = false): void {
  if (!enabled && !force) return;
  try {
    const ctx = context();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const start = ctx.currentTime + 0.01;
    [
      { freq: 880, at: 0 },
      { freq: 660, at: 0.22 },
    ].forEach(({ freq, at }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.25, start + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + at);
      osc.stop(start + at + 0.21);
    });
  } catch (error) {
    console.warn('Notification sound unavailable', error);
  }
}
