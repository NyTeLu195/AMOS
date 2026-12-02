import type { Language } from '@/lib/api/types';

/** Turns an object literal's leaf types into `string` so translations are typed against English. */
export type DeepStrings<T> = { [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> };

/** Translations contributed by one feature area (merged into the core resources at startup). */
export type LocaleBundle = Record<Language, object>;
