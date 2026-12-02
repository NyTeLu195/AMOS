import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, BadgeList } from '@/components/ui';
import { heroAssetSrc } from './api';
import { useHeroLabels } from './helpers';
import type { HeroDto } from './types';

/** Small presentational pieces shared by the hero list and the detail dialog. */
export function HeroAvatar({ hero, size }: { hero: HeroDto; size: number }) {
  const labels = useHeroLabels();
  const [failed, setFailed] = useState(false);
  const src = heroAssetSrc(hero.avatar?.url ?? hero.avatarUrl);
  const name = labels.name(hero);
  if (!src || failed) {
    return (
      <span className="hero-avatar hero-avatar--empty" style={{ width: size, height: size }} aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </span>
    );
  }
  return (
    <img
      className="hero-avatar"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function ClassBadges({ hero }: { hero: HeroDto }) {
  if (hero.classes.length === 0) return null;
  return (
    <BadgeList>
      {hero.classes.map((c) => (
        <Badge key={c.id}>{c.name}</Badge>
      ))}
    </BadgeList>
  );
}

export function PositionBadges({ hero, compact }: { hero: HeroDto; compact?: boolean }) {
  const { t } = useTranslation();
  const labels = useHeroLabels();
  if (hero.positions.length === 0) return compact ? null : <span className="subtle">{t('heroes.noPositions')}</span>;
  return (
    <BadgeList>
      {hero.positions.map((p) => (
        <Badge key={p.position} tone={p.isPrimary ? 'primary' : 'info'} title={p.isPrimary ? t('heroes.primaryPosition') : undefined}>
          {labels.lane(p.position)}
          {p.isPrimary && ' ★'}
        </Badge>
      ))}
    </BadgeList>
  );
}

export function StatusBadge({ hero }: { hero: HeroDto }) {
  const labels = useHeroLabels();
  return (
    <Badge tone={hero.status === 'Active' ? 'success' : 'danger'} dot title={hero.inactiveReason ?? undefined}>
      {labels.status(hero.status)}
    </Badge>
  );
}
