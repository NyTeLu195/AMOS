import type { LocaleBundle } from '@/i18n/types';
import { en } from './en';
import { id } from './id';
import { th } from './th';
import { vi } from './vi';
import { zhHans } from './zh-Hans';
import { zhHant } from './zh-Hant';

export const bundle: LocaleBundle = { vi, en, th, id, 'zh-Hant': zhHant, 'zh-Hans': zhHans };
