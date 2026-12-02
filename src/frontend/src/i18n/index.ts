import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { LANGUAGES, type Language } from '@/lib/api/types';
import { readString, StorageKeys, writeString } from '@/lib/storage';
import { en } from './locales/en';
import { vi } from './locales/vi';
import { th } from './locales/th';
import { id } from './locales/id';
import { zhHant } from './locales/zh-Hant';
import { zhHans } from './locales/zh-Hans';
import { moduleBundles } from './modules';

type Tree = { [key: string]: unknown };

function deepMerge(target: Tree, source: object): Tree {
  for (const [key, value] of Object.entries(source)) {
    const existing = target[key];
    if (value && typeof value === 'object' && existing && typeof existing === 'object') {
      target[key] = deepMerge({ ...(existing as Tree) }, value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function withModules(language: Language, core: object): Tree {
  return moduleBundles.reduce<Tree>((acc, bundle) => deepMerge(acc, bundle[language]), deepMerge({}, core));
}

/**
 * Bundled (not fetched) so translations work when the local server has no Internet (§43).
 * Core keys live in ./locales; each feature area contributes its namespace (and error codes) via ./modules.
 */
const resources = {
  vi: { translation: withModules('vi', vi) },
  en: { translation: withModules('en', en) },
  th: { translation: withModules('th', th) },
  id: { translation: withModules('id', id) },
  'zh-Hant': { translation: withModules('zh-Hant', zhHant) },
  'zh-Hans': { translation: withModules('zh-Hans', zhHans) },
};

export const DEFAULT_LANGUAGE: Language = 'vi';

export function isSupportedLanguage(value: string | null | undefined): value is Language {
  return !!value && (LANGUAGES as readonly string[]).includes(value);
}

/** Maps a BCP-47 browser tag to one of the six supported languages. */
function fromBrowser(tag: string): Language | null {
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) {
    return lower.includes('hant') || lower.endsWith('-tw') || lower.endsWith('-hk') || lower.endsWith('-mo') ? 'zh-Hant' : 'zh-Hans';
  }
  const base = lower.split('-')[0];
  return isSupportedLanguage(base) ? base : null;
}

function initialLanguage(): Language {
  const stored = readString(localStorage, StorageKeys.language);
  if (isSupportedLanguage(stored)) return stored;
  for (const tag of navigator.languages ?? [navigator.language]) {
    const lang = fromBrowser(tag);
    if (lang) return lang;
  }
  return DEFAULT_LANGUAGE;
}

/** Locale tag for Intl formatting. */
export function intlLocale(language: string): string {
  switch (language) {
    case 'zh-Hant':
      return 'zh-Hant-TW';
    case 'zh-Hans':
      return 'zh-Hans-CN';
    default:
      return language;
  }
}

/** Changes the UI language and remembers it for this browser (account preference is saved by the caller). */
export async function setUiLanguage(language: string): Promise<void> {
  const lang = isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE;
  writeString(localStorage, StorageKeys.language, lang);
  document.documentElement.lang = lang;
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
}

const lng = initialLanguage();
document.documentElement.lang = lng;

void i18n.use(initReactI18next).init({
  resources,
  lng,
  fallbackLng: ['en', 'vi'],
  supportedLngs: [...LANGUAGES],
  // Keys such as "zh-Hant" must not be split into language + region.
  load: 'currentOnly',
  nonExplicitSupportedLngs: false,
  interpolation: { escapeValue: false },
  returnNull: false,
  react: { useSuspense: false },
});

export default i18n;
