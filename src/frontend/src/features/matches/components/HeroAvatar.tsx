import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHeroCatalog, type HeroCatalog } from '../hooks';
import type { Guid, HeroInfo } from '../types';

/** Square hero portrait (public asset URL) with initials fallback. Inactive heroes are greyed out. */
export function HeroAvatar({ hero, size = 32, title }: { hero: HeroInfo | null | undefined; size?: number; title?: string }) {
  const [broken, setBroken] = useState(false);
  const label = title ?? hero?.name ?? '';
  return (
    <span
      className={`hero-avatar${hero?.status === 'Inactive' ? ' hero-avatar--inactive' : ''}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size / 3)) }}
      title={label || undefined}
    >
      {hero?.avatarUrl && !broken ? (
        <img src={hero.avatarUrl} alt={label} loading="lazy" onError={() => setBroken(true)} />
      ) : (
        (hero?.name ?? '?').slice(0, 2).toUpperCase()
      )}
    </span>
  );
}

/** Hero avatar + localized name in a pill. Unknown ids show "Unknown hero". */
export function HeroChip({ heroId, catalog, size = 22 }: { heroId: Guid; catalog?: HeroCatalog; size?: number }) {
  const { t } = useTranslation();
  const own = useHeroCatalog({ enabled: !catalog });
  const hero = (catalog ?? own).get(heroId);
  const name = hero?.name ?? t('matches.draft.unknownHero');
  return (
    <span className="hero-chip" title={name}>
      <HeroAvatar hero={hero} size={size} title={name} />
      <span className="hero-chip__name">{name}</span>
    </span>
  );
}

/** Wrapping list of hero chips, or `empty` (default "None") when the list is empty. */
export function HeroChips({ heroIds, catalog, empty }: { heroIds: readonly Guid[]; catalog?: HeroCatalog; empty?: string }) {
  const { t } = useTranslation();
  const own = useHeroCatalog({ enabled: !catalog });
  const cat = catalog ?? own;
  if (heroIds.length === 0) return <span className="subtle">{empty ?? t('matches.globalBanPick.none')}</span>;
  return (
    <div className="hero-chips">
      {heroIds.map((id) => (
        <HeroChip key={id} heroId={id} catalog={cat} />
      ))}
    </div>
  );
}
