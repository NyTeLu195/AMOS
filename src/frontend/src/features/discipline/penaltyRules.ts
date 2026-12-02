import type { DisqualificationPolicy, PenaltyParameters, PenaltyScope, PenaltyTargetType, PenaltyType } from './types';

/** Parameters a penalty type uses (mirrors PenaltyService.ValidateAsync / ApplyEffectsAsync). */
export type ParamKey =
  | 'gameNumber'
  | 'banSlots'
  | 'maxSubstitutions'
  | 'points'
  | 'stageId'
  | 'amount'
  | 'currency'
  | 'countGlobalBanPick'
  | 'countStatistics'
  | 'disqualificationPolicy';

export interface PenaltyRule {
  /** Allowed target type ('Any' = Team or Player). */
  target: PenaltyTargetType | 'Any';
  match: 'required' | 'optional' | 'none';
  game: 'required' | 'none';
  params: ParamKey[];
  defaultScope: PenaltyScope;
  /** Changes official results; cannot be edited in place (revoke and issue again). */
  resultAffecting: boolean;
  /** Has a natural duration (Expired At is meaningful). */
  timed: boolean;
}

export const PENALTY_RULES: Record<PenaltyType, PenaltyRule> = {
  Warning: { target: 'Any', match: 'optional', game: 'none', params: [], defaultScope: 'Match', resultAffecting: false, timed: false },
  FormalWarning: { target: 'Any', match: 'optional', game: 'none', params: [], defaultScope: 'Season', resultAffecting: false, timed: false },
  Fine: { target: 'Any', match: 'optional', game: 'none', params: ['amount', 'currency'], defaultScope: 'Season', resultAffecting: false, timed: false },
  BanSlotDeduction: { target: 'Team', match: 'required', game: 'none', params: ['banSlots', 'gameNumber'], defaultScope: 'Match', resultAffecting: false, timed: false },
  SideSelectionLoss: { target: 'Team', match: 'required', game: 'none', params: ['gameNumber'], defaultScope: 'Match', resultAffecting: false, timed: false },
  SubstitutionRestriction: { target: 'Team', match: 'optional', game: 'none', params: ['maxSubstitutions'], defaultScope: 'Match', resultAffecting: false, timed: true },
  GameLoss: { target: 'Team', match: 'required', game: 'required', params: ['countGlobalBanPick', 'countStatistics'], defaultScope: 'Game', resultAffecting: true, timed: false },
  MatchLoss: { target: 'Team', match: 'required', game: 'none', params: [], defaultScope: 'Match', resultAffecting: true, timed: false },
  Forfeit: { target: 'Team', match: 'required', game: 'none', params: [], defaultScope: 'Match', resultAffecting: true, timed: false },
  Walkover: { target: 'Team', match: 'required', game: 'none', params: [], defaultScope: 'Match', resultAffecting: true, timed: false },
  PlayerSuspension: { target: 'Player', match: 'optional', game: 'none', params: [], defaultScope: 'Season', resultAffecting: false, timed: true },
  TeamSuspension: { target: 'Team', match: 'optional', game: 'none', params: [], defaultScope: 'Season', resultAffecting: false, timed: true },
  RankingPointDeduction: { target: 'Team', match: 'none', game: 'none', params: ['points', 'stageId'], defaultScope: 'Season', resultAffecting: false, timed: false },
  PrizeDeduction: { target: 'Any', match: 'optional', game: 'none', params: ['amount', 'currency'], defaultScope: 'Season', resultAffecting: false, timed: false },
  Disqualification: { target: 'Team', match: 'none', game: 'none', params: ['disqualificationPolicy'], defaultScope: 'Season', resultAffecting: true, timed: false },
};

/** Form values of the type-specific parameters (inputs are strings). */
export interface ParamValues {
  gameNumber: string;
  banSlots: string;
  maxSubstitutions: string;
  points: string;
  stageId: string;
  amount: string;
  currency: string;
  countGlobalBanPick: boolean;
  countStatistics: boolean;
  disqualificationPolicy: DisqualificationPolicy | '';
}

export const EMPTY_PARAMS: ParamValues = {
  gameNumber: '',
  banSlots: '1',
  maxSubstitutions: '0',
  points: '',
  stageId: '',
  amount: '',
  currency: '',
  countGlobalBanPick: false,
  countStatistics: false,
  disqualificationPolicy: '',
};

const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function paramValuesFrom(p: PenaltyParameters | null | undefined, fallback: ParamValues = EMPTY_PARAMS): ParamValues {
  if (!p) return { ...fallback };
  return {
    gameNumber: str(p.gameNumber) || fallback.gameNumber,
    banSlots: str(p.banSlots) || fallback.banSlots,
    maxSubstitutions: str(p.maxSubstitutions) || fallback.maxSubstitutions,
    points: str(p.points) || fallback.points,
    stageId: p.stageId ?? fallback.stageId,
    amount: str(p.amount) || fallback.amount,
    currency: p.currency ?? fallback.currency,
    countGlobalBanPick: p.countGlobalBanPick ?? fallback.countGlobalBanPick,
    countStatistics: p.countStatistics ?? fallback.countStatistics,
    disqualificationPolicy: p.disqualificationPolicy ?? fallback.disqualificationPolicy,
  };
}

const num = (v: string) => (v.trim() === '' ? null : Number(v));

/** Builds the PenaltyParameters payload for a type; unused fields stay null. */
export function buildParameters(type: PenaltyType, v: ParamValues, base: { matchId?: string | null; gameId?: string | null }): PenaltyParameters {
  const rule = PENALTY_RULES[type];
  const has = (k: ParamKey) => rule.params.includes(k);
  return {
    matchId: rule.match === 'none' ? null : base.matchId || null,
    gameId: rule.game === 'none' ? null : base.gameId || null,
    gameNumber: has('gameNumber') ? num(v.gameNumber) : null,
    banSlots: has('banSlots') ? num(v.banSlots) : null,
    maxSubstitutions: has('maxSubstitutions') ? num(v.maxSubstitutions) : null,
    points: has('points') ? num(v.points) : null,
    stageId: has('stageId') ? v.stageId || null : null,
    amount: has('amount') ? num(v.amount) : null,
    currency: has('amount') ? v.currency.trim().toUpperCase() || null : null,
    countGlobalBanPick: has('countGlobalBanPick') ? v.countGlobalBanPick : null,
    countStatistics: has('countStatistics') ? v.countStatistics : null,
    disqualificationPolicy: has('disqualificationPolicy') ? v.disqualificationPolicy || null : null,
  };
}

/** Catalog defaults never carry match / game / stage references. */
export function buildDefaultParameters(type: PenaltyType, v: ParamValues): PenaltyParameters | null {
  const p = buildParameters(type, v, {});
  const cleaned: PenaltyParameters = { ...p, matchId: null, gameId: null, stageId: null, gameNumber: null };
  return Object.values(cleaned).some((x) => x !== null && x !== undefined) ? cleaned : null;
}

const isInt = (s: string) => /^\d+$/.test(s.trim());

/** Client-side mirror of the backend parameter validation; returns the invalid fields. */
export function validateParams(type: PenaltyType, v: ParamValues): Partial<Record<ParamKey, 'required' | 'range'>> {
  const out: Partial<Record<ParamKey, 'required' | 'range'>> = {};
  const rule = PENALTY_RULES[type];
  if (rule.params.includes('banSlots')) {
    if (!isInt(v.banSlots)) out.banSlots = 'required';
    else if (Number(v.banSlots) < 1 || Number(v.banSlots) > 10) out.banSlots = 'range';
  }
  if (rule.params.includes('maxSubstitutions')) {
    if (!isInt(v.maxSubstitutions)) out.maxSubstitutions = 'required';
    else if (Number(v.maxSubstitutions) > 50) out.maxSubstitutions = 'range';
  }
  if (rule.params.includes('points') && !(Number(v.points) > 0)) out.points = v.points.trim() ? 'range' : 'required';
  if (rule.params.includes('amount') && !(Number(v.amount) > 0)) out.amount = v.amount.trim() ? 'range' : 'required';
  if (rule.params.includes('gameNumber') && v.gameNumber.trim() && (!isInt(v.gameNumber) || Number(v.gameNumber) < 1)) out.gameNumber = 'range';
  if (rule.params.includes('disqualificationPolicy') && !v.disqualificationPolicy) out.disqualificationPolicy = 'required';
  return out;
}

export function allowedTargets(type: PenaltyType): PenaltyTargetType[] {
  const target = PENALTY_RULES[type].target;
  return target === 'Any' ? ['Team', 'Player'] : [target];
}
