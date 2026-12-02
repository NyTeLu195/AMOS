import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { Permissions } from '@/lib/auth/permissions';

/** Link to a match in the Referee workspace (Matches.Operate) or the OBS workspace (Matches.ViewLive). */
export function MatchLink({ matchId, label }: { matchId: string; label: string }) {
  const { hasPermission } = useAuth();
  const base = hasPermission(Permissions.MatchesOperate) ? '/referee' : hasPermission(Permissions.MatchesViewLive) ? '/obs' : null;
  if (!base) return <span className="mono">{label}</span>;
  return (
    <Link className="mono" to={`${base}?matchId=${encodeURIComponent(matchId)}`}>
      {label}
    </Link>
  );
}
