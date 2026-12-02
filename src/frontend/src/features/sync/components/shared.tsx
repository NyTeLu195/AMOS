import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, type BadgeTone } from '@/components/ui';
import { useTournaments } from '@/features/tournaments/api';
import { useFormat } from '@/i18n/helpers';
import { serverNow } from '@/lib/time/serverClock';

/** Server-clock "now", re-rendered every `tickMs` (relative times, next attempt countdown). */
export function useServerNow(tickMs = 5000): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), tickMs);
    return () => window.clearInterval(id);
  }, [tickMs]);
  return now;
}

/** Absolute date/time with the relative time underneath ("Never" when null). */
export function When({ iso, now }: { iso: string | null | undefined; now: number }) {
  const fmt = useFormat();
  if (!iso) return <span className="subtle">{fmt.dateTime(iso)}</span>;
  return (
    <span className="nowrap" title={fmt.dateTime(iso)}>
      {fmt.dateTime(iso)}
      <span className="table__cell-sub">{fmt.relative(iso, now)}</span>
    </span>
  );
}

/** "Amos.Modules.Matches.Domain.Match" → "Match". */
export function shortTypeName(type: string): string {
  const i = type.lastIndexOf('.');
  return i >= 0 ? type.slice(i + 1) : type;
}

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '—';
}

/** Translates a stored error code (e.g. SYNC_CLOUD_UNREACHABLE) when known; otherwise shows it as received. */
export function useKnownErrorText(): (code: string | null | undefined) => ReactNode {
  const { t, i18n } = useTranslation();
  return (code) => {
    if (!code) return null;
    const key = `errors.${code}`;
    return i18n.exists(key) ? (
      <span>
        {t(key)}
        <span className="table__cell-sub mono">{code}</span>
      </span>
    ) : (
      <span className="mono">{code}</span>
    );
  };
}

/** Tournament id → name, from the tournaments list (falls back to lease names, then to the short id). */
export function useTournamentNames(extra: { tournamentId: string; tournamentName: string | null }[] = []) {
  const tournaments = useTournaments();
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const l of extra) if (l.tournamentName) map.set(l.tournamentId, l.tournamentName);
    for (const tr of tournaments.data ?? []) map.set(tr.id, tr.name);
    return { names: map, list: tournaments.data ?? [], isLoading: tournaments.isLoading, error: tournaments.error };
  }, [tournaments.data, tournaments.isLoading, tournaments.error, extra]);
}

export function Count({ value, tone }: { value: number | null | undefined; tone: BadgeTone }) {
  if (value === null || value === undefined) return <span className="subtle">—</span>;
  if (!value) return <span className="subtle">0</span>;
  return <Badge tone={tone}>{value}</Badge>;
}

export function Stat({ label, value, tone, hint }: { label: ReactNode; value: ReactNode; tone?: BadgeTone; hint?: ReactNode }) {
  return (
    <div className={`sync-stat${tone ? ` sync-stat--${tone}` : ''}`}>
      <div className="sync-stat__value">{value}</div>
      <div className="sync-stat__label">{label}</div>
      {hint && <div className="sync-stat__hint">{hint}</div>}
    </div>
  );
}
