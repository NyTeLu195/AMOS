import { lazy, type ComponentType } from 'react';

/**
 * After a deploy, a tab opened on the previous build still asks for that build's code-split chunks
 * (assets/Page-<oldhash>.js), which no longer exist: "Failed to fetch dynamically imported module".
 * Loading the page again gets the new index.html and its chunks. Done once per short window, so a
 * real outage (server down, chunk really missing) shows the error instead of reloading in a loop.
 */
const KEY = 'amos.staleBuildReloadAt';
const WINDOW_MS = 30_000;

export function reloadForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false; // no sessionStorage: cannot guard against a loop, so do not reload
  }
  window.location.reload();
  return true;
}

/** React.lazy that reloads the page once when the chunk belongs to a build that was replaced. */
export function lazyPage<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(() =>
    factory().catch((error: unknown) => {
      // Keep Suspense waiting while the page reloads; otherwise let the route error show.
      if (reloadForNewBuild()) return new Promise<never>(() => {});
      throw error;
    }),
  );
}

/** Vite reports a failed preload of a chunk's dependencies (CSS / shared JS) with this event. */
export function installStaleBuildHandler() {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadForNewBuild()) event.preventDefault();
  });
}
