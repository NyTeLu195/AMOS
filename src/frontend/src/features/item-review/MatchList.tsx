import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { TeamLogo } from '@/features/matches';
import { VenueLine, WindowBadge } from '@/features/prematch/components';
import type { ReviewMatch } from '@/features/prematch/types';
import { useFormat } from '@/i18n/helpers';

/** Selectable match cards: code, teams, time, venue, pending count and the item request window. */
export function MatchList({ matches, selectedId, onSelect }: { matches: ReviewMatch[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const fmt = useFormat();
  return (
    <ul className="ir-matches">
      {matches.map(({ match: m, pending }) => {
        const selected = m.id === selectedId;
        return (
          <li key={m.id}>
            <button
              type="button"
              className={`ir-match${selected ? ' ir-match--selected' : ''}`}
              aria-current={selected ? 'true' : undefined}
              onClick={() => onSelect(m.id)}
            >
              <span className="ir-match__head">
                <span className="mono ir-match__code">{m.code}</span>
                {pending > 0 ? (
                  <Badge tone="warning" dot>
                    {t('itemReview.matches.pending', { count: pending })}
                  </Badge>
                ) : (
                  <span className="subtle ir-match__small">{t('itemReview.matches.noPending')}</span>
                )}
              </span>
              <span className="ir-match__teams">
                <span className="ir-match__team">
                  <TeamLogo src={m.teamALogo} name={m.teamAName} size={20} />
                  {m.teamAName}
                </span>
                <span className="subtle">vs</span>
                <span className="ir-match__team">
                  <TeamLogo src={m.teamBLogo} name={m.teamBName} size={20} />
                  {m.teamBName}
                </span>
              </span>
              <span className="ir-match__meta">
                <span>{m.scheduledStartTime ? fmt.dateTime(m.scheduledStartTime) : t('itemReview.matches.noTime')}</span>
                <VenueLine venue={m.venue} />
              </span>
              <span className="ir-match__meta">
                <WindowBadge window={m.itemWindow} label={t('itemReview.itemWindow')} />
                {m.items && (m.items.approved > 0 || m.items.rejected > 0) && (
                  <span className="subtle ir-match__small">
                    {t('itemReview.matches.counts', { approved: m.items.approved, rejected: m.items.rejected })}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
