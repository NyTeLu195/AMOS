import {
  DEADLINE_OFF,
  DEFAULT_EVENT_TIME_ZONE,
  REMINDERS_DEFAULT,
  REMINDERS_MAX_COUNT,
  REMINDERS_MAX_MINUTES,
  REMINDERS_MIN_MINUTES,
  type DraftStep,
  type MatchSettings,
  type SettingsOverride,
  type SubmissionDeadline,
  type SubmissionReminders,
} from './types';

/** Editor field ids (one row each in {@link MatchSettingsEditor}). */
export const SETTING_FIELDS = [
  'bestOf',
  'confirmationTimeLimitSeconds',
  'overrideConfirmationTimeLimitSeconds',
  'overridePasswordConfirmation',
  'teamConfirmationPassword',
  'campSignatureRequired',
  'globalBanPickEnabled',
  'draftValidationMode',
  'draftSequence',
  'hiddenDraftDurationSeconds',
  'decidingGame',
  'availableHeroIds',
  'disabledHeroIds',
  'substitutions',
  'gameStatistics',
  'ranking',
  'teamWebMatchAccess',
  'lineupDeadline',
  'itemDeadline',
  'eventTimeZone',
  'reminders',
] as const;
export type SettingField = (typeof SETTING_FIELDS)[number];

/** Validation messages per field, as i18n keys (+ params) under `tournaments.settings.validation`. */
export type SettingsErrors = Partial<Record<SettingField, { key: string; params?: Record<string, unknown> }>>;

const isSet = <T>(v: T | null | undefined): v is T => v !== null && v !== undefined;

/** Removes null/undefined members; returns null when nothing is overridden (= inherit everything). */
export function normalizeOverride(o: SettingsOverride | null | undefined): SettingsOverride | null {
  if (!o) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (isSet(v)) out[k] = v;
  return Object.keys(out).length > 0 ? (out as SettingsOverride) : null;
}

/** True when the field is overridden at this level. */
export function isOverridden(o: SettingsOverride, field: SettingField): boolean {
  if (field === 'substitutions') return isSet(o.unlimitedSubstitutions) || isSet(o.maxSubstitutionsPerGame) || isSet(o.maxSubstitutionsPerMatch);
  return isSet(o[field]);
}

/** Client-side mirror of SettingsOverride.ApplyTo (backend is authoritative). */
export function applyOverride(base: MatchSettings, o: SettingsOverride | null | undefined): MatchSettings {
  if (!o) return base;
  let maxGame = base.maxSubstitutionsPerGame;
  let maxMatch = base.maxSubstitutionsPerMatch;
  if (o.unlimitedSubstitutions === true) {
    maxGame = null;
    maxMatch = null;
  }
  if (isSet(o.maxSubstitutionsPerGame)) maxGame = o.maxSubstitutionsPerGame;
  if (isSet(o.maxSubstitutionsPerMatch)) maxMatch = o.maxSubstitutionsPerMatch;
  return {
    ...base,
    bestOf: o.bestOf ?? base.bestOf,
    confirmationTimeLimitSeconds: o.confirmationTimeLimitSeconds ?? base.confirmationTimeLimitSeconds,
    overrideConfirmationTimeLimitSeconds: o.overrideConfirmationTimeLimitSeconds ?? base.overrideConfirmationTimeLimitSeconds,
    overridePasswordConfirmation: o.overridePasswordConfirmation ?? base.overridePasswordConfirmation,
    teamConfirmationPassword: o.teamConfirmationPassword ?? base.teamConfirmationPassword,
    campSignatureRequired: o.campSignatureRequired ?? base.campSignatureRequired,
    globalBanPickEnabled: o.globalBanPickEnabled ?? base.globalBanPickEnabled,
    draftValidationMode: o.draftValidationMode ?? base.draftValidationMode,
    draftSequence: o.draftSequence ?? base.draftSequence,
    hiddenDraftDurationSeconds: o.hiddenDraftDurationSeconds ?? base.hiddenDraftDurationSeconds,
    decidingGame: o.decidingGame ?? base.decidingGame,
    availableHeroIds: o.availableHeroIds ?? base.availableHeroIds,
    disabledHeroIds: isSet(o.disabledHeroIds) ? Array.from(new Set([...base.disabledHeroIds, ...o.disabledHeroIds])) : base.disabledHeroIds,
    maxSubstitutionsPerGame: maxGame,
    maxSubstitutionsPerMatch: maxMatch,
    gameStatistics: isSet(o.gameStatistics) ? { ...base.gameStatistics, ...o.gameStatistics } : base.gameStatistics,
    ranking: o.ranking ?? base.ranking,
    teamWebMatchAccess: o.teamWebMatchAccess ?? base.teamWebMatchAccess ?? true,
    lineupDeadline: o.lineupDeadline ?? base.lineupDeadline ?? DEADLINE_OFF,
    itemDeadline: o.itemDeadline ?? base.itemDeadline ?? DEADLINE_OFF,
    eventTimeZone: o.eventTimeZone ?? base.eventTimeZone ?? DEFAULT_EVENT_TIME_ZONE,
    reminders: o.reminders ?? base.reminders ?? REMINDERS_DEFAULT,
    unlimitedSubstitutions: maxGame === null && maxMatch === null,
    winsRequired: Math.floor((o.bestOf ?? base.bestOf) / 2) + 1,
  };
}

/** Sequence check of MatchSettings.ValidateSequence: 1–40 steps, exactly 5 picks per side, phase ≥ 1. */
export function sequenceStats(steps: DraftStep[]) {
  const count = (side: string, action: string) => steps.filter((s) => s.side === side && s.action === action).length;
  const stats = {
    total: steps.length,
    blueBans: count('Blue', 'Ban'),
    redBans: count('Red', 'Ban'),
    bluePicks: count('Blue', 'Pick'),
    redPicks: count('Red', 'Pick'),
  };
  const valid = stats.total > 0 && stats.total <= 40 && stats.bluePicks === 5 && stats.redPicks === 5 && steps.every((s) => Number.isInteger(s.phase) && s.phase >= 1);
  return { ...stats, valid };
}

/** Mirror of SubmissionDeadline.Problem(): HH:mm and 0–30 days (fixed time), 0–43200 minutes (before start). */
export function deadlineValid(d: SubmissionDeadline | null | undefined): boolean {
  if (!d) return true;
  if (d.mode === 'FixedTime') return /^([01]\d|2[0-3]):[0-5]\d$/.test(d.time ?? '') && inRange(d.daysBefore ?? 0, 0, 30);
  if (d.mode === 'BeforeStart') return inRange(d.minutesBefore ?? 0, 0, 30 * 24 * 60);
  return true;
}

/** Mirror of SubmissionReminders.Problem(): at most 6 distinct times of 5 min – 30 days; at least one when a kind is on. */
export function remindersValid(r: SubmissionReminders | null | undefined): boolean {
  if (!r) return true;
  const m = r.minutesBefore ?? [];
  return (
    m.length <= REMINDERS_MAX_COUNT &&
    new Set(m).size === m.length &&
    m.every((v) => inRange(v, REMINDERS_MIN_MINUTES, REMINDERS_MAX_MINUTES)) &&
    (m.length > 0 || (!r.lineup && !r.items))
  );
}

const inRange = (v: number, min: number, max: number) => Number.isFinite(v) && Number.isInteger(v) && v >= min && v <= max;

/** Client-side mirror of MatchSettings.Validate on the merged result (so inherited values are checked too). */
export function validateSettings(merged: MatchSettings): SettingsErrors {
  const e: SettingsErrors = {};
  if (![1, 3, 5, 7].includes(merged.bestOf)) e.bestOf = { key: 'bestOf' };
  if (!inRange(merged.confirmationTimeLimitSeconds, 10, 3600)) e.confirmationTimeLimitSeconds = { key: 'range', params: { min: 10, max: 3600 } };
  if (!inRange(merged.overrideConfirmationTimeLimitSeconds, 10, 3600)) e.overrideConfirmationTimeLimitSeconds = { key: 'range', params: { min: 10, max: 3600 } };
  if (!inRange(merged.hiddenDraftDurationSeconds, 5, 3600)) e.hiddenDraftDurationSeconds = { key: 'range', params: { min: 5, max: 3600 } };
  if (!sequenceStats(merged.draftSequence).valid) e.draftSequence = { key: 'sequence' };
  if (merged.availableHeroIds !== null && merged.availableHeroIds.length === 0) e.availableHeroIds = { key: 'emptyPool' };
  const dg = merged.decidingGame;
  if (!inRange(dg.hiddenDraftDurationSeconds, 5, 3600)) e.decidingGame = { key: 'decidingDuration', params: { min: 5, max: 3600 } };
  else if (dg.draftSequence && !sequenceStats(dg.draftSequence).valid) e.decidingGame = { key: 'sequence' };
  else if (dg.minimumBestOf != null && ![3, 5, 7].includes(dg.minimumBestOf)) e.decidingGame = { key: 'decidingMinimumBestOf' };
  const sub = [merged.maxSubstitutionsPerGame, merged.maxSubstitutionsPerMatch];
  if (sub.some((v) => v !== null && (!Number.isInteger(v) || v < 0))) e.substitutions = { key: 'nonNegative' };
  const r = merged.ranking;
  if (r.tieBreakers.length !== new Set(r.tieBreakers).size) e.ranking = { key: 'tieBreakers' };
  else if (r.scoreRules.some((x) => x.winnerGames !== Math.floor(x.bestOf / 2) + 1 || x.loserGames < 0 || x.loserGames >= x.winnerGames))
    e.ranking = { key: 'scoreRules' };
  else if (![r.pointsPerMatchWin, r.pointsPerGameWin, ...r.scoreRules.flatMap((x) => [x.winnerPoints, x.loserPoints])].every(Number.isFinite))
    e.ranking = { key: 'number' };
  if (!deadlineValid(merged.lineupDeadline)) e.lineupDeadline = { key: 'deadline' };
  if (!deadlineValid(merged.itemDeadline)) e.itemDeadline = { key: 'deadline' };
  if (merged.eventTimeZone != null && merged.eventTimeZone.trim() === '') e.eventTimeZone = { key: 'timeZone' };
  if (!remindersValid(merged.reminders)) e.reminders = { key: 'reminders', params: { max: REMINDERS_MAX_COUNT } };
  return e;
}

export function hasErrors(e: SettingsErrors): boolean {
  return Object.keys(e).length > 0;
}

/** Validation of an override against the settings it inherits from. */
export function validateOverride(inherited: MatchSettings, o: SettingsOverride): SettingsErrors {
  return validateSettings(applyOverride(inherited, o));
}

/** Server MatchSettings may carry computed members; strip them before sending (System Default PUT). */
export function toMatchSettingsPayload(s: MatchSettings): MatchSettings {
  const { unlimitedSubstitutions: _u, winsRequired: _w, ...rest } = s;
  void _u;
  void _w;
  return rest;
}
