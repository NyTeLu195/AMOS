import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Icon, type IconName } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import { teamName } from '../selectors';
import { useMatchLabels } from '../labels';
import { PLAYER_POSITIONS, type DraftSide, type GlobalBanPickView, type Guid, type LiveSettings, type MatchSummaryDto, type PreviousPick } from '../types';
import { SideBadge } from './Badges';
import { HeroAvatar, HeroChips } from './HeroAvatar';
import { TeamLogo } from './TeamLogo';

export interface GlobalBanPickPanelProps {
  globalBanPick: GlobalBanPickView;
  match: Pick<MatchSummaryDto, 'teamAId' | 'teamAName' | 'teamBId' | 'teamBName'> & Partial<Pick<MatchSummaryDto, 'teamALogo' | 'teamBLogo'>>;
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
  /** `lg`: bigger hero tiles for production monitors (OBS). */
  size?: 'md' | 'lg';
  /** Hero class filter (Fighter, Support…) over the hero lists (default true). */
  classFilter?: boolean;
  /**
   * Team cards with logo, large name and side colour (as the OBS lineup cards); `sideOf(teamId)` gives the current
   * side. Without it, a one-line "Team cannot pick" title is shown.
   */
  teamHeader?: { sideOf: (teamId: Guid) => DraftSide | null };
}

/** Hero tiles sorted by name: large enough to compare with the in-game lobby. */
function HeroTiles({
  ids,
  catalog,
  empty,
  avatarSize,
  emptyFiltered,
}: {
  ids: readonly Guid[];
  catalog: HeroCatalog;
  empty: string;
  avatarSize: number;
  /** Shown when the list has heroes but none of the filtered class. */
  emptyFiltered?: string | null;
}) {
  const sorted = useMemo(
    () => [...ids].sort((a, b) => (catalog.get(a)?.name ?? '').localeCompare(catalog.get(b)?.name ?? '')),
    [ids, catalog],
  );
  if (sorted.length === 0) return <div className="gbp-check__empty">{emptyFiltered ?? empty}</div>;
  return (
    <ul className="gbp-check__tiles">
      {sorted.map((id) => {
        const hero = catalog.get(id);
        return (
          <li key={id} className="gbp-check__tile">
            <HeroAvatar hero={hero} size={avatarSize} />
            <span className="gbp-check__tile-name">{hero?.name ?? '?'}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Heroes a team used, one column per lane (DSL · JUG · MID · ADL · SP) and one row per game, when the picks were
 * entered with their player. Picks without a player are listed after the grid. Heroes outside the class filter leave
 * their cell empty so the columns stay aligned.
 */
function LaneTiles({
  picks,
  catalog,
  avatarSize,
  visible,
  emptyFiltered,
}: {
  picks: readonly PreviousPick[];
  catalog: HeroCatalog;
  avatarSize: number;
  visible: (heroId: Guid) => boolean;
  emptyFiltered: string | null;
}) {
  const { t } = useTranslation();
  const labels = useMatchLabels();
  const { rows, unassigned } = useMemo(() => {
    const games = [...new Set(picks.filter((p) => p.position).map((p) => p.gameNumber))].sort((a, b) => a - b);
    const placed = new Set<PreviousPick>();
    const rows = games.map((game) =>
      PLAYER_POSITIONS.map((pos) => {
        const p = picks.find((x) => x.gameNumber === game && x.position === pos && !placed.has(x)) ?? null;
        if (p) placed.add(p);
        return p;
      }),
    );
    return { rows, unassigned: picks.filter((p) => !placed.has(p)).map((p) => p.heroId) };
  }, [picks]);

  const shownRows = rows.filter((row) => row.some((p) => p && visible(p.heroId)));
  const shownUnassigned = unassigned.filter(visible);
  if (shownRows.length === 0 && shownUnassigned.length === 0) return <div className="gbp-check__empty">{emptyFiltered}</div>;
  return (
    <>
      {shownRows.length > 0 && (
        <div className="gbp-check__lanes">
          {PLAYER_POSITIONS.map((pos) => (
            <div key={pos} className="gbp-check__lane" title={labels.position(pos)}>
              {labels.positionShort(pos)}
            </div>
          ))}
          {shownRows.flatMap((row, r) =>
            row.map((p, c) => {
              const hero = p && visible(p.heroId) ? catalog.get(p.heroId) : undefined;
              if (!p || !visible(p.heroId)) return <div key={`${r}-${c}`} className="gbp-check__tile gbp-check__tile--empty" aria-hidden="true" />;
              return (
                <div key={`${r}-${c}`} className="gbp-check__tile" title={p.playerName ?? undefined}>
                  <HeroAvatar hero={hero} size={avatarSize} />
                  <span className="gbp-check__tile-name">{hero?.name ?? '?'}</span>
                </div>
              );
            }),
          )}
        </div>
      )}
      {shownUnassigned.length > 0 && (
        <>
          {shownRows.length > 0 && <div className="gbp-check__lane-note">{t('matches.globalBanPick.noPlayer')}</div>}
          <HeroTiles ids={shownUnassigned} catalog={catalog} empty="" avatarSize={avatarSize} />
        </>
      )}
    </>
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
  size = 'md',
  classFilter = true,
  teamHeader,
}: GlobalBanPickPanelProps) {
  const { t } = useTranslation();
  const own = useHeroCatalog({ enabled: !catalog });
  const heroes = catalog ?? own;
  const teams: Guid[] = [match.teamAId, match.teamBId];
  const avatarSize = size === 'lg' ? 64 : 40;

  // Hero class filter, as in the draft hero picker: every class present in the catalog.
  const [heroClass, setHeroClass] = useState('');
  const classes = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of heroes.heroes) for (const c of h.classes ?? []) map.set(c.id, c.name);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [heroes.heroes]);
  const inClass = (id: Guid) => !heroClass || (heroes.get(id)?.classes ?? []).some((c) => c.id === heroClass);
  const shown = (list: readonly Guid[]) => (heroClass ? list.filter(inClass) : list);
  const noneOfClass = heroClass ? t('matches.globalBanPick.noneOfClass', { heroClass: classes.find(([id]) => id === heroClass)?.[1] ?? '' }) : null;
  const count = (list: readonly Guid[]) => (heroClass && list.length > 0 ? `${shown(list).length}/${list.length}` : list.length);
  const hasHeroes =
    g.disabledHeroIds.length > 0 || (g.enabled && teams.some((id) => (g.previouslyUsed[id] ?? []).length > 0)) || (showAvailable && !!g.availableHeroIds?.length);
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

  const lg = size === 'lg';
  const logoOf = (teamId: Guid) => (teamId === match.teamAId ? match.teamALogo : match.teamBLogo);

  return (
    <div className={`gbp gbp-check${lg ? ' gbp-check--lg' : ''}`}>
      <div className={`gbp-check__summary gbp-check__summary--${status.tone}`}>
        <div className="gbp-check__head">
          <span className={`gbp-check__status gbp-check__status--${status.tone}`}>
            <span className="gbp-check__dot" aria-hidden="true" />
            {status.text}
          </span>
          {planned && <Badge tone="neutral">{t('matches.globalBanPick.planned')}</Badge>}
        </div>
        {g.enabled && (
          <ul className="gbp-check__rules">
            <li>
              <Icon name="info" size={14} aria-hidden="true" />
              <span>{t('matches.globalBanPick.ruleOn')}</span>
            </li>
            {decidingRule && (
              <li>
                <Icon name="refresh" size={14} aria-hidden="true" />
                <span>{decidingRule}</span>
              </li>
            )}
          </ul>
        )}
      </div>

      {classFilter && hasHeroes && classes.length > 0 && (
        <div className="gbp-check__filter" role="group" aria-label={t('matches.globalBanPick.classFilter')}>
          {[['', t('matches.globalBanPick.allClasses')] as const, ...classes].map(([id, label]) => (
            <button
              key={id || 'all'}
              type="button"
              className={`gbp-check__chip${heroClass === id ? ' gbp-check__chip--active' : ''}`}
              aria-pressed={heroClass === id}
              onClick={() => setHeroClass(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {g.enabled && (
        <div className="gbp-check__teams">
          {teams.map((teamId) => {
            const used = g.previouslyUsed[teamId] ?? [];
            const team = teamName(match, teamId);
            const side = teamHeader?.sideOf(teamId) ?? null;
            return (
              <section key={teamId} className={`gbp-check__card gbp-check__card--team${side ? ` gbp-check__card--${side.toLowerCase()}` : ''}`}>
                <header className="gbp-check__card-head">
                  <TeamLogo src={logoOf(teamId)} name={team} size={lg ? 52 : 32} />
                  <div className="gbp-check__card-text">
                    <span className="gbp-check__team-name">
                      {team} <SideBadge side={side} />
                    </span>
                    <span className="gbp-check__card-sub">{t('matches.globalBanPick.cannotPickAgain')}</span>
                  </div>
                  <span className="gbp-check__count" title={t('matches.globalBanPick.cannotPick', { team })}>
                    {count(used)}
                  </span>
                </header>
                {reset ? (
                  <div className="gbp-check__empty">{t('matches.globalBanPick.resetNote')}</div>
                ) : g.previousPicks?.[teamId]?.some((p) => p.position) ? (
                  <LaneTiles picks={g.previousPicks[teamId]} catalog={heroes} avatarSize={avatarSize} visible={inClass} emptyFiltered={noneOfClass} />
                ) : (
                  <HeroTiles
                    ids={shown(used)}
                    catalog={heroes}
                    empty={t('matches.globalBanPick.noneYet')}
                    emptyFiltered={used.length > 0 ? noneOfClass : null}
                    avatarSize={avatarSize}
                  />
                )}
                {used.length > 0 && !reset && (
                  <div className="gbp-check__card-foot">
                    <CopyButton text={t('matches.globalBanPick.copyTeam', { team, count: used.length, heroes: names(used) })} />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <section className="gbp-check__card gbp-check__card--locked">
        <header className="gbp-check__card-head">
          <span className="gbp-check__card-icon" aria-hidden="true">
            <Icon name="lock" size={lg ? 24 : 16} />
          </span>
          <div className="gbp-check__card-text">
            <span className="gbp-check__card-title">{t('matches.globalBanPick.lockedAll')}</span>
          </div>
          <span className="gbp-check__count">{count(g.disabledHeroIds)}</span>
        </header>
        <HeroTiles
          ids={shown(g.disabledHeroIds)}
          catalog={heroes}
          empty={t('matches.globalBanPick.none')}
          emptyFiltered={g.disabledHeroIds.length > 0 ? noneOfClass : null}
          avatarSize={avatarSize}
        />
        {g.disabledHeroIds.length > 0 && (
          <div className="gbp-check__card-foot">
            <CopyButton text={t('matches.globalBanPick.copyLocked', { count: g.disabledHeroIds.length, heroes: names(g.disabledHeroIds) })} />
          </div>
        )}
      </section>

      {showCurrent && (
        <div className="gbp-check__current">
          {([
            ['currentBanned', 'ban', 'danger'],
            ['currentPicked', 'check', 'success'],
          ] as const satisfies readonly (readonly [string, IconName, string])[]).map(([key, icon, tone]) => (
            <section key={key} className={`gbp-check__mini gbp-check__mini--${tone}`}>
              <header className="gbp-check__mini-head">
                <span className="gbp-check__mini-icon" aria-hidden="true">
                  <Icon name={icon} size={14} />
                </span>
                {t(`matches.globalBanPick.${key}`)}
              </header>
              {g[key] === null ? (
                <span className="gbp-check__muted">{t('matches.globalBanPick.currentHidden')}</span>
              ) : (
                <div className="gbp-check__mini-rows">
                  {teams.map((teamId) => (
                    <div key={teamId} className="gbp-check__mini-row">
                      <span className="gbp-check__mini-team">
                        <TeamLogo src={logoOf(teamId)} name={teamName(match, teamId)} size={20} />
                        <span className="gbp-check__mini-name">{teamName(match, teamId)}</span>
                      </span>
                      <HeroChips heroIds={ids(g[key], teamId)} catalog={heroes} empty="—" />
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {showAvailable && g.availableHeroIds !== null && (
        <section className="gbp-check__mini">
          <header className="gbp-check__mini-head">
            <span className="gbp-check__mini-icon" aria-hidden="true">
              <Icon name="users" size={14} />
            </span>
            {t('matches.globalBanPick.availableHeroes')}
            <span className="gbp-check__count">{t('matches.globalBanPick.availableCount', { count: g.availableHeroIds.length })}</span>
          </header>
          <HeroChips heroIds={shown(g.availableHeroIds)} catalog={heroes} />
        </section>
      )}
    </div>
  );
}
