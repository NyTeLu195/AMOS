import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useMatchLabels } from '../labels';
import { sortLineup } from '../selectors';
import type { DraftSide, Guid, HeroInfo, LineupEntry, LineupPlayer } from '../types';
import { SideBadge } from './Badges';
import { HeroAvatar } from './HeroAvatar';

export interface LineupViewProps {
  /** Rows with names (snapshot lineups) or ids only (confirmation lineups; resolve with `playerNames`). */
  lineup: readonly (LineupPlayer | LineupEntry)[] | null | undefined;
  /** player id → name, used for rows without `playerName`. */
  playerNames?: Record<Guid, string>;
  title?: ReactNode;
  side?: DraftSide | null;
  /** Rows to highlight (e.g. substituted players). */
  highlightPlayerIds?: readonly Guid[];
  /** Substitutions: incoming player id → name of the player replaced; highlighted as "John IN · DucTiep OUT". */
  replacements?: Record<Guid, string>;
  /** Hero picked by each player (draft mapping) → small avatar next to the name. */
  heroByPlayer?: Record<Guid, HeroInfo | undefined>;
  /** Full position names instead of DSL/JGL/MID/ADL/SUP. */
  longPositions?: boolean;
}

/** Five players ordered by lane, with position labels. Read-only. */
export function LineupView({ lineup, playerNames, title, side, highlightPlayerIds, replacements, heroByPlayer, longPositions }: LineupViewProps) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const rows = sortLineup(lineup ?? []);
  return (
    <div>
      {(title || side) && (
        <div className="lineup__title">
          <span>{title ?? t('matches.lineup.title')}</span>
          <SideBadge side={side} />
        </div>
      )}
      {rows.length === 0 ? (
        <div className="subtle">{t('matches.lineup.empty')}</div>
      ) : (
        <table className="lineup">
          <tbody>
            {rows.map((row) => {
              const name = 'playerName' in row ? row.playerName : (playerNames?.[row.playerId] ?? '?');
              const hero = heroByPlayer?.[row.playerId];
              const replaced = replacements?.[row.playerId];
              const highlight = replaced !== undefined || highlightPlayerIds?.includes(row.playerId);
              return (
                <tr key={`${row.position}-${row.playerId}`} className={highlight ? 'lineup__row--highlight' : undefined}>
                  <td className="lineup__pos" title={labels.position(row.position)}>
                    {longPositions ? labels.position(row.position) : labels.positionShort(row.position)}
                  </td>
                  <td className="lineup__player">
                    {replaced === undefined ? (
                      name
                    ) : (
                      <span className="lineup__sub">
                        <span className="lineup__chip lineup__chip--in">
                          {name} {t('matches.lineup.in')}
                        </span>
                        <span className="lineup__chip lineup__chip--out">
                          {replaced} {t('matches.lineup.out')}
                        </span>
                      </span>
                    )}
                  </td>
                  {heroByPlayer && <td style={{ width: 32 }}>{hero && <HeroAvatar hero={hero} size={24} />}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
