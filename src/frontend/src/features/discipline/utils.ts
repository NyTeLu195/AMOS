import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFormat } from '@/i18n/helpers';
import { useMatchList, useRoster, useSeasonTeams, useStaffNames } from './api';
import type { MatchLite } from './types';

/**
 * The API returns some DateTime values without a zone designator (values read back from the database). They are
 * UTC, so append "Z" before parsing — otherwise the browser would treat them as local time.
 */
export function asUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

/** ISO (UTC) → value for <input type="datetime-local"> in the local time zone. */
export function toLocalInput(iso: string | null | undefined): string {
  const utc = asUtc(iso);
  if (!utc) return '';
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** <input type="datetime-local"> value (local time) → ISO UTC, or null when empty/invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Date formatting that tolerates zone-less UTC values. */
export function useDateFormat() {
  const fmt = useFormat();
  return useCallback((iso: string | null | undefined) => fmt.dateTime(asUtc(iso)), [fmt]);
}

/** Duration in seconds → "1h 02m 03s" / "2m 05s" / "12s". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}h ${pad(m)}m ${pad(s)}s`;
  if (m > 0) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '';
}

export function matchLabel(m: Pick<MatchLite, 'code' | 'teamAName' | 'teamBName'>): string {
  return `${m.code} · ${m.teamAName} – ${m.teamBName}`;
}

/** File name shown for an evidence path ("evidence/ab/<hash>.png" → "<hash 8>….png"). */
export function evidenceName(path: string): string {
  const file = path.split('/').pop() ?? path;
  const dot = file.lastIndexOf('.');
  const ext = dot > 0 ? file.slice(dot) : '';
  const base = dot > 0 ? file.slice(0, dot) : file;
  return base.length > 12 ? `${base.slice(0, 8)}…${ext}` : file;
}

/**
 * Resolves team / player / match / user ids to display names for one season (season teams, roster and matches
 * are cached lookups). Unknown ids fall back to a short id.
 */
export function useNameLookup(seasonId: string | undefined, tournamentId?: string) {
  const { t } = useTranslation();
  const { me } = useAuth();
  const teams = useSeasonTeams(seasonId);
  const roster = useRoster(seasonId);
  const matches = useMatchList({ seasonId, tournamentId: seasonId ? undefined : tournamentId });
  const staff = useStaffNames();

  return useMemo(() => {
    const teamMap = new Map((teams.data ?? []).map((x) => [x.teamId, x]));
    const playerMap = new Map((roster.data ?? []).map((x) => [x.playerId, x]));
    const matchMap = new Map((matches.data ?? []).map((x) => [x.id, x]));
    for (const m of matches.data ?? []) {
      if (!teamMap.has(m.teamAId)) teamMap.set(m.teamAId, { teamId: m.teamAId, code: '', fullName: m.teamAName, shortName: m.teamAName, logoPath: null, seed: null });
      if (!teamMap.has(m.teamBId)) teamMap.set(m.teamBId, { teamId: m.teamBId, code: '', fullName: m.teamBName, shortName: m.teamBName, logoPath: null, seed: null });
    }
    return {
      team: (id: string | null | undefined) => (id ? (teamMap.get(id)?.fullName ?? shortId(id)) : ''),
      player: (id: string | null | undefined) => {
        if (!id) return '';
        const p = playerMap.get(id);
        return p ? `${p.inGameName} (${p.fullName})` : shortId(id);
      },
      playerTeamId: (id: string | null | undefined) => (id ? playerMap.get(id)?.teamId : undefined),
      match: (id: string | null | undefined) => (id ? (matchMap.get(id)?.code ?? shortId(id)) : ''),
      matchInfo: (id: string | null | undefined) => (id ? matchMap.get(id) : undefined),
      user: (id: string | null | undefined) => (!id ? '' : id === me?.id ? t('common.you') : (staff.data?.[id] ?? shortId(id))),
    };
  }, [teams.data, roster.data, matches.data, staff.data, me?.id, t]);
}

export type NameLookup = ReturnType<typeof useNameLookup>;
