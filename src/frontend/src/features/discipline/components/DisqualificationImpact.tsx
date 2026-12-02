import { useTranslation } from 'react-i18next';
import { Alert, Badge, ErrorState, Spinner, type BadgeTone } from '@/components/ui';
import { useDisqualificationImpact } from '../api';
import { useDisciplineLabels } from '../labels';
import type { DisqualificationPolicy } from '../types';
import type { NameLookup } from '../utils';

const EFFECT_TONE: Record<string, BadgeTone> = { None: 'neutral', Keep: 'success', Forfeit: 'danger', Void: 'warning', Cancel: 'warning' };

/** Preview of what a disqualification policy changes (§31.7) — GET /penalties/disqualification-impact (Penalties.Manage). */
export function DisqualificationImpact({
  seasonId,
  teamId,
  policy,
  names,
}: {
  seasonId: string | undefined;
  teamId: string | undefined;
  policy: DisqualificationPolicy | '' | null | undefined;
  names: NameLookup;
}) {
  const { t } = useTranslation();
  const labels = useDisciplineLabels();
  const impact = useDisqualificationImpact(seasonId, teamId, policy || undefined, true);

  if (!seasonId || !teamId || !policy) return <Alert tone="info">{t('discipline.impact.selectFirst')}</Alert>;
  if (impact.isLoading) return <Spinner />;
  if (impact.error) return <ErrorState error={impact.error} onRetry={() => void impact.refetch()} />;
  const rows = impact.data?.matches ?? [];
  const changed = rows.filter((m) => m.effect !== 'None' && m.effect !== 'Keep').length;

  return (
    <div className="stack-sm">
      <div className="row-between">
        <strong>{t('discipline.impact.title', { team: names.team(teamId) })}</strong>
        <span className="subtle">{t('discipline.impact.summary', { changed, total: rows.length })}</span>
      </div>
      {rows.length === 0 ? (
        <span className="subtle">{t('discipline.impact.empty')}</span>
      ) : (
        <div className="table-wrap discipline-impact">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{t('discipline.impact.match')}</th>
                <th scope="col">{t('discipline.impact.matchStatus')}</th>
                <th scope="col">{t('discipline.impact.effect')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const info = names.matchInfo(m.matchId);
                return (
                  <tr key={m.matchId}>
                    <td>
                      <span className="mono">{names.match(m.matchId)}</span>
                      {info && <div className="table__cell-sub">{`${info.teamAName} – ${info.teamBName}`}</div>}
                    </td>
                    <td>{labels.matchStatus(m.status)}</td>
                    <td>
                      <Badge tone={EFFECT_TONE[m.effect] ?? 'neutral'}>{labels.effect(m.effect)}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Alert tone="warning">{t('discipline.impact.standingsWarning')}</Alert>
    </div>
  );
}
