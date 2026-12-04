import type { DeepStrings } from '@/i18n/types';

/** English source for the `matchReport` namespace (printed reports, ADR-048). Other locales are typed against it. */
export const en = {
  matchReport: {
    title: 'Match reports',
    contents: 'Match Report of {{teams}} teams · Replacement Report: {{replacements}}',
    back: 'Back to referee desk',
    print: 'Print',
    download: 'Download PDF',
    notCompleted: 'The match is not completed yet: the reports are incomplete.',
    open: 'Match reports',
    openHint: 'Match Report of both teams and the Replacement Report of teams that substituted: print or download a PDF.',
  },
};

export type Messages = DeepStrings<typeof en>;
