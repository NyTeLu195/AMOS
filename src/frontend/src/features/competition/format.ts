import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SelectOption } from '@/components/ui';

/**
 * Stage format helpers (FormatRules.cs): Swiss "first to N" with decisive Best Of, Best Of per bracket round.
 * The backend is authoritative; these mirrors only drive the UI.
 */

export const BEST_OF_OPTIONS = [1, 3, 5, 7] as const;

/** Stage types that use an elimination bracket (Best Of per round applies). */
export const BRACKET_STAGE_TYPES: readonly string[] = ['SingleElimination', 'DoubleElimination', 'Playoffs', 'UpperBracket', 'LowerBracket', 'GrandFinal'];

const ROUND_KEY = /^(GF|R[1-9][0-9]?|UB-R[1-9][0-9]?|LB-R[1-9][0-9]?)$/;

/** Valid keys: GF, R{n}, UB-R{n}, LB-R{n} (n = 1–99). */
export function isValidBracketRoundKey(key: string): boolean {
  return ROUND_KEY.test(key);
}

/** "Default" + BO1/3/5/7 options; value '' = default (null). */
export function useBestOfOptions(defaultLabel: string): SelectOption[] {
  const { t } = useTranslation();
  return useMemo(
    () => [{ value: '', label: defaultLabel }, ...BEST_OF_OPTIONS.map((n) => ({ value: String(n), label: t('competition.tieBreak.bestOfN', { n }) }))],
    [t, defaultLabel],
  );
}

/** Mirror of FormatRules.SwissPairBestOf: decisive when a team is one win from advancing or one loss from elimination. */
export function swissPairBestOf(
  a: { wins: number; losses: number } | undefined,
  b: { wins: number; losses: number } | undefined,
  winsToAdvance: number | null | undefined,
  lossesToEliminate: number | null | undefined,
  decisiveBestOf: number | null | undefined,
): number | null {
  if (decisiveBestOf == null || !a || !b) return null;
  const decisive =
    (winsToAdvance != null && (a.wins === winsToAdvance - 1 || b.wins === winsToAdvance - 1)) ||
    (lossesToEliminate != null && (a.losses === lossesToEliminate - 1 || b.losses === lossesToEliminate - 1));
  return decisive ? decisiveBestOf : null;
}
