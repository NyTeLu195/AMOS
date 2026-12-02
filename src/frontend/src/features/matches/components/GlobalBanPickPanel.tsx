import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import { teamName } from '../selectors';
import type { GlobalBanPickView, Guid, LiveSettings, MatchSummaryDto } from '../types';
import { HeroAvatar, HeroChips } from './HeroAvatar';

export interface GlobalBanPickPanelProps {
  globalBanPick: GlobalBanPickView;
  match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'>;
  catalog?: HeroCatalog;
  /** List the available hero pool when it is restricted (default true). */
  showAvailable?: boolean;
  /** Show the current game's banned / picked heroes (default true). */
  showCurrent?: boolean;
  /** Match not prepared yet: the status comes from the current configuration and is frozen at preparation. */
  planned?: boolean;
  /** Match settings (Best Of, deciding-game rules) to explain when Global Ban/Pick is reset. */
  settings?: Pick<LiveSettings, 'bestOf' | 'decidingGame'> | null;
  /** Number of the current / next game, when known. */
  gameNumber?: number | null;
}

/** Hero tiles sorted by name: large enough to compare with the in-game lobby. */
function HeroTiles({ ids, catalog, empty }: { ids: readonly Guid[]; catalog: HeroCatalog; empty: string }) {
  const sorted = useMemo(
    () => [...ids].sort((a, b) => (catalog.get(a)?.name ?? '').localeCompare(catalog.get(b)?.name ?? '')),
    [ids, catalog],
  );
  if (sorted.length === 0) return <div className="gbp-check__empty">{empty}</div>;
  return (
    <ul className="gbp-check__tiles">
      {sorted.map((id) => {
        const hero = catalog.get(id);
        return (
          <li key={id} className="gbp-check__tile">
            <HeroAvatar hero={hero} size={40} />
            <span className="gbp-check__tile-name">{hero?.name ?? '?'}</span>
          </li>
        );
      })}
    </ul>
  );
}

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={copied ? 'check' : 'copy'}
      onClick={() =>
        void copyText(text).then((ok) => {
          if (!ok) return;
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        })
      }
    >
      {copied ? t('matches.globalBanPick.copied') : t('matches.globalBanPick.copy')}
    </Button>
  );
}

/**
 * Global Ban/Pick checklist (§21) for OBS, teams and referees: whether the rule applies to the current game, the heroes
 * each team may no longer pick, the heroes locked for both teams, and the current draft. Lists can be copied to set up
 * or verify the in-game lobby. Read-only.
 */
export function GlobalBanPickPanel({
  globalBanPick: g,
  match,
  catalog,
  showAvailable = true,
  showCurrent = true,
  planned = false,
  settings,
  gameNumber,
}: GlobalBanPickPanelProps) {
  const { t } = useTranslation();
  const own = useHeroCatalog({ enabled: !catalog });
  const heroes = catalog ?? own;
  const teams: Guid[] = [match.teamAId, match.teamBId];
  const names = (ids: readonly Guid[]) =>
    [...ids].map((id) => heroes.get(id)?.name ?? '?').sort((a, b) => a.localeCompare(b)).join(', ');
  const ids = (rows: { teamId: Guid; heroId: Guid }[] | null, teamId: Guid) => (rows ?? []).filter((r) => r.teamId === teamId).map((r) => r.heroId);

  const reset = g.enabled && g.ignoredInCurrentGame;
  const status = !g.enabled
    ? { tone: 'neutral' as const, text: t('matches.globalBanPick.statusOff') }
    : reset
      ? { tone: 'info' as const, text: t('matches.globalBanPick.statusReset', { game: gameNumber ?? '' }) }
      : { tone: 'success' as const, text: gameNumber ? t('matches.globalBanPick.statusOn', { game: gameNumber }) : t('matches.globalBanPick.statusOnNoGame') };

  // When does the deciding game reset Global Ban/Pick? (decidingGame.minimumBestOf, e.g. only game 7 of a BO7)
  let decidingRule: string | null = null;
  if (g.enabled && settings?.decidingGame.ignoreGlobalBanPick) {
    const min = settings.decidingGame.minimumBestOf ?? null;
    const bo = settings.bestOf;
    if (bo > 1 && (min === null || bo >= min)) {
      const w = Math.floor(bo / 2);
      decidingRule = t('matches.globalBanPick.ruleDeciding', { game: bo, score: `${w}–${w}` });
    } else {
      decidingRule = t('matches.globalBanPick.ruleNoReset', { bestOf: bo });
    }
  }

  return (
    <div className="gbp gbp-check">
      <div className="gbp-check__head">
        <span className={`gbp-check__status gbp-check__status--${status.tone}`}>{status.text}</span>
        {planned && <Badge tone="neutral">{t('matches.globalBanPick.planned')}</Badge>}
      </div>
      {g.enabled && (
        <ul className="gbp-check__rules">
          <li>{t('matches.globalBanPick.ruleOn')}</li>
          {decidingRule && <li>{decidingRule}</li>}
        </ul>
      )}

      {g.enabled && (
        <div className="gbp-check__teams">
          {teams.map((teamId) => {
            const used = g.previouslyUsed[teamId] ?? [];
            const team = teamName(match, teamId);
            return (
              <section key={teamId} className="gbp-check__card">
                <header className="gbp-check__card-head">
                  <span className="gbp-check__card-title">
                    {t('matches.globalBanPick.cannotPick', { team })} <span className="gbp-check__count">{used.length}</span>
                  </span>
                  {used.length > 0 && !reset && (
                    <CopyButton text={t('matches.globalBanPick.copyTeam', { team, count: used.length, heroes: names(used) })} />
                  )}
                </header>
                {reset ? (
                  <div className="gbp-check__empty">{t('matches.globalBanPick.resetNote')}</div>
                ) : (
                  <HeroTiles ids={used} catalog={heroes} empty={t('matches.globalBanPick.noneYet')} />
                )}
              </section>
            );
          })}
        </div>
      )}

      <section className="gbp-check__card gbp-check__card--locked">
        <header className="gbp-check__card-head">
          <span className="gbp-check__card-title">
            {t('matches.globalBanPick.lockedAll')} <span className="gbp-check__count">{g.disabledHeroIds.length}</span>
          </span>
          {g.disabledHeroIds.length > 0 && (
            <CopyButton text={t('matches.globalBanPick.copyLocked', { count: g.disabledHeroIds.length, heroes: names(g.disabledHeroIds) })} />
          )}
        </header>
        <HeroTiles ids={g.disabledHeroIds} catalog={heroes} empty={t('matches.globalBanPick.none')} />
      </section>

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

      {showAvailable && g.availableHeroIds !== null && (
        <div>
          <div className="gbp__section-title">{t('matches.globalBanPick.availableHeroes')}</div>
          <div className="subtle" style={{ marginBottom: 4 }}>
            {t('matches.globalBanPick.availableCount', { count: g.availableHeroIds.length })}
          </div>
          <HeroChips heroIds={g.availableHeroIds} catalog={heroes} />
        </div>
      )}
    </div>
  );
}
