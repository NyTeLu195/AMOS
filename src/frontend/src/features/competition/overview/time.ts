import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toUtcMs } from '@/features/matches';
import { intlLocale } from '@/i18n';

/**
 * Scheduled times of the overview in the viewer's local time zone and UI language.
 * `short`: "Thu 03/12 13:00" (cards), `full`: full date + time + zone (tooltips).
 */
export function useMatchTimeFormat() {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const locale = intlLocale(i18n.language);
    const short = new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const full = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' });
    const zone = new Intl.DateTimeFormat(locale, { timeZoneName: 'short' });
    const format = (f: Intl.DateTimeFormat, iso: string | null | undefined) => {
      const ms = toUtcMs(iso);
      return ms === null ? '' : f.format(new Date(ms));
    };
    return {
      short: (iso: string | null | undefined) => format(short, iso),
      full: (iso: string | null | undefined) => {
        const ms = toUtcMs(iso);
        if (ms === null) return '';
        const tz = zone.formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value;
        return tz ? `${full.format(new Date(ms))} (${tz})` : full.format(new Date(ms));
      },
    };
  }, [i18n.language]);
}
