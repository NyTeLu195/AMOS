import { useState } from 'react';
import { apiBase } from '@/lib/api/config';

/** Public file URL (/api/files/logos/...) → absolute src for <img>. */
export function publicFileSrc(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  return /^https?:\/\//.test(path) ? path : `${apiBase}${path}`;
}

/** Team logo with initials fallback (missing logo or broken image). */
export function TeamLogo({ src, name, size = 36 }: { src: string | null | undefined; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const url = publicFileSrc(src);
  const initials = name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 3).toUpperCase() || '?';
  return (
    <span className="team-logo" style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size / 3)) }} aria-hidden="true">
      {url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : initials}
    </span>
  );
}
