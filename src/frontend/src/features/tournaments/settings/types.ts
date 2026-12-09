/**
 * Match configuration (§10) mirrored from Amos.Modules.Tournaments/Settings/MatchSettings.cs.
 * Priority: Match > Stage > Season > System Default. A {@link SettingsOverride} field that is
 * absent/null inherits from the level above.
 */
import type { Guid } from '@/lib/api/types';
import type { SubmissionDeadline } from '@/features/prematch/types';

export type { SubmissionDeadline } from '@/features/prematch/types';

export const DEFAULT_EVENT_TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const DEADLINE_OFF: SubmissionDeadline = { mode: 'Disabled', time: null, daysBefore: 0, minutesBefore: 0 };

/** Deadline reminders of the lineup / item submissions (ADR-056): sent minutesBefore the deadline (or the start). */
export interface SubmissionReminders {
  lineup: boolean;
  items: boolean;
  minutesBefore: number[];
}

/** SubmissionReminders.Default: both kinds, a day and an hour before. */
export const REMINDERS_DEFAULT: SubmissionReminders = { lineup: true, items: true, minutesBefore: [1440, 60] };
export const REMINDERS_MAX_COUNT = 6;
export const REMINDERS_MIN_MINUTES = 5;
export const REMINDERS_MAX_MINUTES = 30 * 24 * 60;

export const DRAFT_SIDES = ['Blue', 'Red'] as const;
export type DraftSide = (typeof DRAFT_SIDES)[number];

export const DRAFT_ACTIONS = ['Ban', 'Pick'] as const;
export type DraftActionType = (typeof DRAFT_ACTIONS)[number];

export const DRAFT_VALIDATION_MODES = ['Strict', 'WarningOnly'] as const;
export type DraftValidationMode = (typeof DRAFT_VALIDATION_MODES)[number];

export const STATISTIC_REQUIREMENTS = ['Disabled', 'Optional', 'Required'] as const;
export type StatisticRequirement = (typeof STATISTIC_REQUIREMENTS)[number];

export const RANKING_POINTS_MODES = ['PerMatchWin', 'PerGameWin', 'PerScore'] as const;
export type RankingPointsMode = (typeof RANKING_POINTS_MODES)[number];

export const BEST_OF_VALUES = [1, 3, 5, 7] as const;

export const TIE_BREAKERS = [
  'MatchWins',
  'RankingPoints',
  'GameDifference',
  'HeadToHead',
  'TieBreakMatch',
  'GameWins',
  'TotalTowersDestroyed',
  'TotalTowersLost',
  'TowerDifference',
  'HeadToHeadTowersDestroyed',
  'HeadToHeadTowerDifference',
] as const;

export const STATISTIC_FIELDS = [
  'TowersDestroyed',
  'Duration',
  'Kills',
  'Gold',
  'PlayerKda',
  'Mvp',
  'Objectives',
  'ResultScreenshot',
  'RefereeNotes',
] as const;

export interface DraftStep {
  phase: number;
  side: DraftSide;
  action: DraftActionType;
}

export interface DecidingGameSettings {
  ignoreGlobalBanPick: boolean;
  allowMirrorPick: boolean;
  hiddenDraft: boolean;
  hiddenDraftDurationSeconds: number;
  /** null = same sequence as the other games. */
  draftSequence: DraftStep[] | null;
  /** null = same hero pool as the other games. */
  availableHeroIds: Guid[] | null;
  /**
   * The deciding-game rules apply only when the series Best Of is at least this value (3, 5 or 7);
   * null/absent = every Best Of.
   */
  minimumBestOf?: number | null;
}

export interface ScorePointsRule {
  bestOf: number;
  winnerGames: number;
  loserGames: number;
  winnerPoints: number;
  loserPoints: number;
}

export interface RankingSettings {
  mode: RankingPointsMode;
  pointsPerMatchWin: number;
  pointsPerGameWin: number;
  scoreRules: ScorePointsRule[];
  tieBreakers: string[];
}

/** Fully resolved configuration (System Default, effective preview, match snapshot). */
export interface MatchSettings {
  bestOf: number;
  confirmationTimeLimitSeconds: number;
  overrideConfirmationTimeLimitSeconds: number;
  overridePasswordConfirmation: boolean;
  /** Teams re-enter their password to Confirm side / lineup between games (§25.1). */
  teamConfirmationPassword: boolean;
  /** Both teams sign the camp selection of every game (ADR-049). */
  campSignatureRequired: boolean;
  globalBanPickEnabled: boolean;
  draftValidationMode: DraftValidationMode;
  draftSequence: DraftStep[];
  hiddenDraftDurationSeconds: number;
  decidingGame: DecidingGameSettings;
  /** null = every active hero. */
  availableHeroIds: Guid[] | null;
  disabledHeroIds: Guid[];
  /** null = no limit. */
  maxSubstitutionsPerGame: number | null;
  maxSubstitutionsPerMatch: number | null;
  gameStatistics: Record<string, StatisticRequirement>;
  ranking: RankingSettings;
  /** Teams may open the match room in a web browser; false = only in AMOS Team Desktop (ADR-055). Absent = true. */
  teamWebMatchAccess?: boolean;
  /** Game 1 lineup submission by the teams (ADR-055). Absent / null = off. */
  lineupDeadline?: SubmissionDeadline | null;
  /** Item requests by the teams (ADR-055). Absent / null = off. */
  itemDeadline?: SubmissionDeadline | null;
  /** Time zone of fixed-time deadlines; null = Asia/Ho_Chi_Minh. */
  eventTimeZone?: string | null;
  /** Deadline reminders (ADR-056). Absent / null = a day and an hour before, both kinds. */
  reminders?: SubmissionReminders | null;
  /** Computed by the server (read-only). */
  unlimitedSubstitutions?: boolean;
  winsRequired?: number;
}

/** Partial configuration at Season / Stage / Match level. Absent or null = inherit. */
export interface SettingsOverride {
  bestOf?: number | null;
  confirmationTimeLimitSeconds?: number | null;
  overrideConfirmationTimeLimitSeconds?: number | null;
  overridePasswordConfirmation?: boolean | null;
  teamConfirmationPassword?: boolean | null;
  campSignatureRequired?: boolean | null;
  globalBanPickEnabled?: boolean | null;
  draftValidationMode?: DraftValidationMode | null;
  draftSequence?: DraftStep[] | null;
  hiddenDraftDurationSeconds?: number | null;
  decidingGame?: DecidingGameSettings | null;
  availableHeroIds?: Guid[] | null;
  /** Added to the inherited disabled heroes (union): a lower level cannot re-enable a hero. */
  disabledHeroIds?: Guid[] | null;
  /** true = clear inherited substitution limits at this level (then the max values below apply, if any). */
  unlimitedSubstitutions?: boolean | null;
  maxSubstitutionsPerGame?: number | null;
  maxSubstitutionsPerMatch?: number | null;
  /** Merged per statistic with the inherited map. */
  gameStatistics?: Record<string, StatisticRequirement> | null;
  ranking?: RankingSettings | null;
  teamWebMatchAccess?: boolean | null;
  lineupDeadline?: SubmissionDeadline | null;
  itemDeadline?: SubmissionDeadline | null;
  eventTimeZone?: string | null;
  reminders?: SubmissionReminders | null;
}

const B = 'Blue' as const;
const R = 'Red' as const;
const step = (phase: number, side: DraftSide, action: DraftActionType): DraftStep => ({ phase, side, action });

/** MatchSettings.StandardSequence (18 steps: 4+4 bans, 5+5 picks in two phases). */
export const STANDARD_SEQUENCE: DraftStep[] = [
  step(1, B, 'Ban'), step(1, R, 'Ban'), step(1, B, 'Ban'), step(1, R, 'Ban'),
  step(1, B, 'Pick'), step(1, R, 'Pick'), step(1, R, 'Pick'), step(1, B, 'Pick'), step(1, B, 'Pick'), step(1, R, 'Pick'),
  step(2, R, 'Ban'), step(2, B, 'Ban'), step(2, R, 'Ban'), step(2, B, 'Ban'),
  step(2, R, 'Pick'), step(2, B, 'Pick'), step(2, B, 'Pick'), step(2, R, 'Pick'),
];

/** MatchSettings.TechnicalDefault: used only as a fallback when no inherited settings are loaded. */
export const TECHNICAL_DEFAULT: MatchSettings = {
  bestOf: 3,
  confirmationTimeLimitSeconds: 120,
  overrideConfirmationTimeLimitSeconds: 60,
  overridePasswordConfirmation: true,
  teamConfirmationPassword: true,
  campSignatureRequired: false,
  globalBanPickEnabled: false,
  draftValidationMode: 'Strict',
  draftSequence: STANDARD_SEQUENCE,
  hiddenDraftDurationSeconds: 60,
  decidingGame: {
    ignoreGlobalBanPick: true,
    allowMirrorPick: true,
    hiddenDraft: true,
    hiddenDraftDurationSeconds: 60,
    draftSequence: null,
    availableHeroIds: null,
    minimumBestOf: null,
  },
  availableHeroIds: null,
  disabledHeroIds: [],
  maxSubstitutionsPerGame: null,
  maxSubstitutionsPerMatch: null,
  gameStatistics: Object.fromEntries(STATISTIC_FIELDS.map((f) => [f, 'Optional' as StatisticRequirement])),
  ranking: {
    mode: 'PerMatchWin',
    pointsPerMatchWin: 1,
    pointsPerGameWin: 0,
    scoreRules: [],
    tieBreakers: ['MatchWins', 'RankingPoints', 'GameDifference', 'HeadToHead', 'TieBreakMatch'],
  },
  teamWebMatchAccess: true,
  lineupDeadline: DEADLINE_OFF,
  itemDeadline: DEADLINE_OFF,
  eventTimeZone: DEFAULT_EVENT_TIME_ZONE,
  reminders: REMINDERS_DEFAULT,
};
