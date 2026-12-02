import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';
import type {
  AttemptStatus,
  ConfirmationCloseReason,
  ConfirmationWindowStatus,
  DraftActionType,
  DraftSide,
  DraftSlotViewStatus,
  DraftStatus,
  DraftValidationMode,
  GameResultSource,
  GameStatus,
  MatchKind,
  MatchResultType,
  MatchStatus,
  MatchViewerRole,
  OverrideStatus,
  PlayerPosition,
  RemakeType,
  StatisticField,
  StatisticRequirement,
  TeamConfirmationStatus,
  TimerAction,
  TimerStatus,
} from './types';

/** Badge tones per status (shared by every match screen). */
export const MATCH_STATUS_TONE: Record<MatchStatus, BadgeTone> = {
  Scheduled: 'info',
  Preparing: 'warning',
  WaitingForTeams: 'warning',
  InProgress: 'success',
  PendingFinalization: 'primary',
  Completed: 'neutral',
  Postponed: 'warning',
  Cancelled: 'danger',
};

export const GAME_STATUS_TONE: Record<GameStatus, BadgeTone> = {
  AwaitingConfirmation: 'warning',
  Ready: 'info',
  InProgress: 'success',
  Completed: 'neutral',
  NotPlayed: 'danger',
};

export const RESULT_TYPE_TONE: Record<MatchResultType, BadgeTone> = {
  Normal: 'neutral',
  MatchLoss: 'danger',
  Forfeit: 'danger',
  Walkover: 'warning',
  Disqualification: 'danger',
  Adjusted: 'warning',
  Voided: 'danger',
};

export const TIMER_STATUS_TONE: Record<TimerStatus, BadgeTone> = {
  Running: 'success',
  Paused: 'warning',
  Expired: 'danger',
  Ended: 'neutral',
};

export const TEAM_CONFIRMATION_TONE: Record<TeamConfirmationStatus, BadgeTone> = {
  Pending: 'warning',
  Confirmed: 'success',
  TimedOut: 'danger',
};

export const OVERRIDE_STATUS_TONE: Record<OverrideStatus, BadgeTone> = {
  Pending: 'warning',
  Accepted: 'success',
  Rejected: 'danger',
  Expired: 'neutral',
  Cancelled: 'neutral',
  Applied: 'info',
};

/**
 * Translated labels for every Matches enum (namespace `matches`). Unknown values fall back to the raw value.
 * Usage: `const l = useMatchLabels(); l.matchStatus(m.status)`.
 */
export function useMatchLabels() {
  const { t } = useTranslation();
  return useMemo(() => {
    const label = (group: string) => (value: string | null | undefined) =>
      value ? t(`matches.${group}.${value}`, { defaultValue: value }) : '—';
    return {
      matchStatus: label('status') as (v: MatchStatus | string | null | undefined) => string,
      matchKind: label('kind') as (v: MatchKind | string | null | undefined) => string,
      resultType: label('resultType') as (v: MatchResultType | string | null | undefined) => string,
      gameStatus: label('gameStatus') as (v: GameStatus | string | null | undefined) => string,
      gameResultSource: label('gameResultSource') as (v: GameResultSource | string | null | undefined) => string,
      attemptStatus: label('attemptStatus') as (v: AttemptStatus | string | null | undefined) => string,
      draftStatus: label('draftStatus') as (v: DraftStatus | string | null | undefined) => string,
      remakeType: label('remakeType') as (v: RemakeType | string | null | undefined) => string,
      timerStatus: label('timerStatus') as (v: TimerStatus | string | null | undefined) => string,
      timerAction: label('timerAction') as (v: TimerAction | string | null | undefined) => string,
      /** "Blue side" / "Red side". */
      side: label('side') as (v: DraftSide | string | null | undefined) => string,
      /** "Blue" / "Red". */
      sideShort: label('sideShort') as (v: DraftSide | string | null | undefined) => string,
      actionType: label('actionType') as (v: DraftActionType | string | null | undefined) => string,
      slotStatus: label('slotStatus') as (v: DraftSlotViewStatus | string | null | undefined) => string,
      validationMode: label('validationMode') as (v: DraftValidationMode | string | null | undefined) => string,
      statRequirement: label('statRequirement') as (v: StatisticRequirement | string | null | undefined) => string,
      statField: label('statField') as (v: StatisticField | string | null | undefined) => string,
      position: label('position') as (v: PlayerPosition | string | null | undefined) => string,
      positionShort: label('positionShort') as (v: PlayerPosition | string | null | undefined) => string,
      teamConfirmationStatus: label('teamConfirmationStatus') as (v: TeamConfirmationStatus | string | null | undefined) => string,
      windowStatus: label('windowStatus') as (v: ConfirmationWindowStatus | string | null | undefined) => string,
      closeReason: label('closeReason') as (v: ConfirmationCloseReason | string | null | undefined) => string,
      overrideStatus: label('overrideStatus') as (v: OverrideStatus | string | null | undefined) => string,
      viewerRole: label('viewerRole') as (v: MatchViewerRole | string | null | undefined) => string,
      /** "BO3". */
      bestOf: (n: number) => t('matches.bestOf', { count: n }),
      /** "Best of 3". */
      bestOfLong: (n: number) => t('matches.bestOfLong', { count: n }),
      gameNumber: (n: number) => t('matches.gameNumber', { number: n }),
      attemptNumber: (n: number) => t('matches.attemptNumber', { number: n }),
    };
  }, [t]);
}

export type MatchLabels = ReturnType<typeof useMatchLabels>;
