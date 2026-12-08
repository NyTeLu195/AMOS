import type { LocaleBundle } from '@/i18n/types';
import { en } from './en';
import { vi } from './vi';

/** The Discord messages are English or Vietnamese only (ADR-056); other interface languages use the English page. */
export const bundle: LocaleBundle = { vi, en, th: en, id: en, 'zh-Hant': en, 'zh-Hans': en };
