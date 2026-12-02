import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '@/i18n/helpers';
import type { HeroDto } from './types';

/**
 * The API serializes database timestamps without a zone designator ("2026-12-01T18:20:48.219") although they
 * are UTC. Append "Z" so they are not parsed as local time.
 */
export function asUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

export function useUtcFormat() {
  const fmt = useFormat();
  return useMemo(() => ({ ...fmt, dateTime: (iso: string | null | undefined) => fmt.dateTime(asUtc(iso)) }), [fmt]);
}

/** Display name: UI language → English → default name (hero-synchronization.md §6.6). */
export function heroDisplayName(hero: Pick<HeroDto, 'defaultName' | 'localizedNames'>, language: string): string {
  return (
    hero.localizedNames.find((n) => n.languageCode === language)?.name ??
    hero.localizedNames.find((n) => n.languageCode === 'en')?.name ??
    hero.defaultName
  );
}

export function useHeroLabels() {
  const { t, i18n } = useTranslation();
  return useMemo(
    () => ({
      language: i18n.language,
      name: (hero: Pick<HeroDto, 'defaultName' | 'localizedNames'>) => heroDisplayName(hero, i18n.language),
      lane: (lane: string) => t(`heroes.lanes.${lane}`, { defaultValue: lane }),
      status: (s: string) => t(`heroes.status.${s}`, { defaultValue: s }),
      valueSource: (s: string) => t(`heroes.valueSource.${s}`, { defaultValue: s }),
      assetType: (s: string) => t(`heroes.assetTypes.${s}`, { defaultValue: s }),
      runStatus: (s: string) => t(`heroes.sync.runStatus.${s}`, { defaultValue: s }),
      itemResult: (s: string) => t(`heroes.sync.itemResult.${s}`, { defaultValue: s }),
    }),
    [t, i18n.language],
  );
}

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}
