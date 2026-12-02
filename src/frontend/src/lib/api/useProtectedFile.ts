import { useEffect, useState } from 'react';
import { apiBlob, type QueryValue } from './client';

/**
 * Object URL for a file that needs the bearer token (evidence, screenshots). Public images
 * (/api/files/logos|avatars/..., /api/hero-assets/...) can be used directly in <img src>.
 */
export function useProtectedFileUrl(path: string | null | undefined, query?: Record<string, QueryValue>) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const key = path ? `${path}?${JSON.stringify(query ?? {})}` : null;

  useEffect(() => {
    if (!path) {
      setUrl(null);
      return;
    }
    let revoked = false;
    let objectUrl: string | null = null;
    setError(null);
    apiBlob(path, query)
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((e) => !revoked && setError(e));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { url, error };
}

/** Opens a protected file in a new tab (download). */
export async function openProtectedFile(path: string, query?: Record<string, QueryValue>): Promise<void> {
  const blob = await apiBlob(path, query);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
