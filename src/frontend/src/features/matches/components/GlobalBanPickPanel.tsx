import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import { teamName } from '../selectors';
import type { GlobalBanPickView, Guid, MatchSummaryDto } from '../types';
import { HeroChips } from './HeroAvatar';

export interface GlobalBanPickPanelProps {
  globalBanPick: GlobalBanPickView;
  match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'>;
  catalog?: HeroCatalog;
  /** List the available hero pool when it is restricted (default true). */
  showAvailable?: boolean;
  /** Show the current game's banned / picked heroes (default true). */
  showCurrent?: boolean;
}

/**
 * Global Ban/Pick overview (§21): status, heroes previously used by each team, disabled heroes, available pool,
 * current bans / picks. Read-only.
 */
export function GlobalBanPickPanel({ globalBanPick: g, match, catalog, showAvailable = true, showCurrent = true }: GlobalBanPickPanelProps) {
  const { t } = useTranslation();
  const own = useHeroCatalog({ enabled: !catalog });
  const heroes = catalog ?? own;
  const teams: Guid[] = [match.teamAId, match.teamBId];
  const ids = (rows: { teamId: Guid; heroId: Guid }[] | null, teamId: Guid) => (rows ?? []).filter((r) => r.teamId === teamId).map((r) => r.heroId);

  return (
    <div className="gbp">
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <Badge tone={g.enabled ? 'success' : 'neutral'}>
          {t('matches.globalBanPick.title')}: {g.enabled ? t('matches.globalBanPick.enabled') : t('matches.globalBanPick.disabled')}
        </Badge>
        {g.enabled && g.ignoredInCurrentGame && <Badge tone="info">{t('matches.globalBanPick.ignored')}</Badge>}
      </div>

      {g.enabled &&
        teams.map((teamId) => (
          <div key={teamId}>
            <div className="gbp__section-title">{t('matches.globalBanPick.previouslyUsed', { team: teamName(match, teamId) })}</div>
            <HeroChips heroIds={g.previouslyUsed[teamId] ?? []} catalog={heroes} />
          </div>
        ))}

      {showCurrent && (
        <div className="grid-2">
          {(['currentBanned', 'currentPicked'] as const).map((key) => (
            <div key={key}>
              <div className="gbp__section-title">{t(`matches.globalBanPick.${key}`)}</div>
              {g[key] === null ? (
                <span className="subtle">{t('matches.globalBanPick.currentHidden')}</span>
              ) : (
                <div className="stack-sm">
                  {teams.map((teamId) => (
                    <div key={teamId}>
                      <span className="subtle">{teamName(match, teamId)}: </span>
                      <HeroChips heroIds={ids(g[key], teamId)} catalog={heroes} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="gbp__section-title">{t('matches.globalBanPick.disabledHeroes')}</div>
        <HeroChips heroIds={g.disabledHeroIds} catalog={heroes} />
      </div>

      {showAvailable && (
        <div>
          <div className="gbp__section-title">{t('matches.globalBanPick.availableHeroes')}</div>
          {g.availableHeroIds === null ? (
            <span className="subtle">{t('matches.globalBanPick.allAvailable')}</span>
          ) : (
            <>
              <div className="subtle" style={{ marginBottom: 4 }}>
                {t('matches.globalBanPick.availableCount', { count: g.availableHeroIds.length })}
              </div>
              <HeroChips heroIds={g.availableHeroIds} catalog={heroes} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
