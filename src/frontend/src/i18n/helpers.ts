import type { TFunction } from 'i18next';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toApiError } from '@/lib/api/errors';
import i18n, { intlLocale } from './index';

/**
 * Translates an error (usually an ApiError) to the current language: `errors.<CODE>` with the backend
 * parameters; unknown codes fall back to a generic message that still shows the code (§43, ADR-015).
 */
export function translateError(t: TFunction, error: unknown): string {
  const e = toApiError(error);
  const params: Record<string, unknown> = { ...e.params };
  // Parameters that are themselves keys are translated before interpolation.
  if (typeof params.field === 'string') {
    params.field = t(`fields.${params.field}`, { defaultValue: params.field });
  }
  if (typeof params.status === 'string') {
    params.status = t(`statuses.device.${params.status}`, { defaultValue: params.status });
  }
  const key = `errors.${e.code}`;
  return i18n.exists(key) ? t(key, params) : t('errors.generic', { code: e.code });
}

export function useErrorText(): (error: unknown) => string {
  const { t } = useTranslation();
  return useCallback((error: unknown) => translateError(t, error), [t]);
}

/** Permission catalog keys contain dots ("Users.Manage"), which i18next uses as separators. */
export function permissionKey(permission: string): string {
  return `permissionNames.${permission.replace(/\./g, '_')}`;
}

export function useLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      role: (role: string) => t(`roles.${role}`, { defaultValue: role }),
      permission: (p: string) => t(permissionKey(p), { defaultValue: p }),
      language: (lang: string) => t(`languages.${lang}`, { defaultValue: lang }),
      userStatus: (s: string) => t(`statuses.user.${s}`, { defaultValue: s }),
      deviceStatus: (s: string) => t(`statuses.device.${s}`, { defaultValue: s }),
      deviceType: (s: string) => t(`deviceTypes.${s}`, { defaultValue: s }),
    }),
    [t],
  );
}

const ZONE_SUFFIX = /([zZ]|[+-]\d{2}:?\d{2})$/;

/** The API returns database timestamps without a zone designator although they are UTC. */
export function parseServerDate(iso: string): Date {
  return new Date(ZONE_SUFFIX.test(iso) ? iso : `${iso}Z`);
}

/** Date/time formatting in the active UI language. Times are shown in the local time zone. */
export function useFormat() {
  const { i18n, t } = useTranslation();
  return useMemo(() => {
    const locale = intlLocale(i18n.language);
    const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' });
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' });
    const number = new Intl.NumberFormat(locale);
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    return {
      /** "3 minutes ago" / "in 10 seconds" relative to `nowMs` (pass serverNow() for server timestamps). */
      relative: (iso: string | null | undefined, nowMs: number) => {
        if (!iso) return t('common.never');
        const d = parseServerDate(iso);
        if (Number.isNaN(d.getTime())) return iso;
        const seconds = Math.round((d.getTime() - nowMs) / 1000);
        const abs = Math.abs(seconds);
        if (abs < 60) return relative.format(seconds, 'second');
        if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
        if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
        return relative.format(Math.round(seconds / 86400), 'day');
      },
      dateTime: (iso: string | null | undefined) => {
        if (!iso) return t('common.never');
        const d = parseServerDate(iso);
        return Number.isNaN(d.getTime()) ? iso : dateTime.format(d);
      },
      time: (ms: number) => time.format(new Date(ms)),
      number: (n: number) => number.format(n),
    };
  }, [i18n.language, t]);
}
