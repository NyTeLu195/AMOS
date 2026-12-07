import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/** Venue or venue area: Vietnamese name plus an optional English one for international teams (ADR-055). */
export interface Named {
  name: string;
  nameEn?: string | null;
}

/** Name to show: the English name in every UI language except Vietnamese, when there is one. */
export function localName(x: Named, language: string): string {
  const en = x.nameEn?.trim();
  return en && !language.toLowerCase().startsWith('vi') ? en : x.name;
}

/** "Phòng chờ / Waiting room": both names, for printed sheets read by venue staff and teams alike. */
export function bilingualName(x: Named): string {
  const en = x.nameEn?.trim();
  return en && en.toLocaleLowerCase() !== x.name.trim().toLocaleLowerCase() ? `${x.name} / ${en}` : x.name;
}

/** `localName` bound to the current UI language. */
export function useLocalName() {
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  return useCallback((x: Named) => localName(x, language), [language]);
}
