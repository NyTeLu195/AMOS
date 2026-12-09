import i18next, { type TFunction } from 'i18next';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BadgeTone } from '@/components/ui';
import type { ToastTone } from '@/components/ui/Toast';
import type { NotificationParams, NotificationSeverity } from './types';

/**
 * Notification texts (§43): the backend stores a message key + parameters and every client renders them in the
 * reader's language. Backend keys look like `notifications.<group>.<event>` (e.g. `notifications.penalty.issued`);
 * they are resolved under this module's namespace: `notificationCenter.messages.<group>.<event>`.
 * Enum-valued parameters (penalty type, remake type, timer action…) are translated before interpolation.
 */
const BACKEND_PREFIX = 'notifications.';
const MESSAGE_ROOT = 'notificationCenter.messages.';

/** Which enum dictionary (notificationCenter.enums.<name>) translates a parameter, per message group. */
function enumFor(group: string, param: string): string | null {
  switch (param) {
    case 'type':
      switch (group) {
        case 'penalty':
          return 'penaltyType';
        case 'incident':
          return 'incidentType';
        case 'approval':
          return 'changeRequestType';
        case 'game':
          return 'remakeType';
        default:
          return null;
      }
    case 'status':
      return group === 'approval' ? 'changeRequestStatus' : null;
    case 'action':
      return group === 'timer' ? 'timerAction' : null;
    case 'resultType':
      return 'matchResultType';
    default:
      return null;
  }
}

/** Keys the backend emits with different parameter sets get a dedicated text per variant. */
function variant(relative: string, params: NotificationParams): string {
  // MatchResultService revokes a match-loss result with {matchCode}; PenaltyService revokes a penalty with {type}.
  if (relative === 'penalty.revoked' && params.matchCode !== undefined && params.type === undefined) return 'penalty.revokedResult';
  // Side / lineup changes carry the team name since the opposing team acknowledges them.
  if ((relative === 'confirmation.sideChanged' || relative === 'confirmation.substitution') && typeof params.teamName === 'string' && params.teamName)
    return `${relative}By`;
  // Detailed OBS notifications (ADR-044); older notifications without these parameters keep their short text.
  if (relative === 'match.started' && typeof params.blueTeamName === 'string') return 'match.startedSides';
  if (relative === 'match.completed' && typeof params.teamAName === 'string') return 'match.completedTeams';
  if (relative === 'lineup.substituted' && params.byReferee === true) return 'lineup.substitutedReferee';
  // The referee chose on a team's behalf (assisted confirmation): name that team and the side it took. Without a
  // chooser (override) the text names the team now on Blue.
  if (relative === 'sides.refereeChanged' && typeof params.teamName === 'string' && params.teamName && typeof params.side === 'string')
    return 'sides.refereeAssisted';
  // Item deadline reminder (ADR-056): a team with nothing registered gets its own text.
  if (relative === 'items.reminder' && params.total === 0) return 'items.reminderNone';
  return relative;
}

interface SubstitutionChange {
  position?: string;
  playerOut?: string | null;
  playerIn?: string | null;
}

/** Values derived from structured parameters: side label, substitution list ("Jungle: B in for A; …"). */
function derivedValues(t: TFunction, params: NotificationParams): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  if (typeof params.side === 'string') values.side = t(`matches.sideShort.${params.side}`, { defaultValue: params.side });
  // Deadline reminders (ADR-056): the deadline in the reader's language, and "(vs FPL)" when the opponent is known.
  if (typeof params.deadline === 'string') {
    const at = new Date(params.deadline);
    if (!Number.isNaN(at.getTime()))
      values.deadline = new Intl.DateTimeFormat(i18next.language, { dateStyle: 'short', timeStyle: 'short' }).format(at);
  }
  values.vsOpponent = typeof params.opponent === 'string' && params.opponent ? t(`${MESSAGE_ROOT}lineup.vsOpponent`, { opponent: params.opponent }) : '';
  if (Array.isArray(params.changes)) {
    values.details = (params.changes as SubstitutionChange[])
      .map((c) =>
        t(`${MESSAGE_ROOT}lineup.item`, {
          position: c.position ? t(`matches.position.${c.position}`, { defaultValue: c.position }) : '?',
          playerIn: c.playerIn ?? '?',
          playerOut: c.playerOut ?? '?',
        }),
      )
      .join('; ');
  }
  return values;
}

export function notificationTranslationKey(messageKey: string, params?: NotificationParams | null): string {
  const relative = messageKey.startsWith(BACKEND_PREFIX) ? messageKey.slice(BACKEND_PREFIX.length) : messageKey;
  return `${MESSAGE_ROOT}${variant(relative, params ?? {})}`;
}

/**
 * Translates a notification message key + parameters into the current language (falls back to a generic text).
 * `overrides` replaces interpolated values after translation of the parameters (rich rendering uses placeholders).
 */
export function formatNotificationMessage(
  t: TFunction,
  messageKey: string,
  params: NotificationParams | null | undefined,
  overrides?: Record<string, unknown>,
): string {
  // A referee adjustment carries no chooser: the text names the team now on Blue.
  if (messageKey === 'notifications.sides.refereeChanged' && typeof params?.side !== 'string') params = { ...params, side: 'Blue' };
  const key = notificationTranslationKey(messageKey, params);
  const group = key.slice(MESSAGE_ROOT.length).split('.')[0] ?? '';
  const values: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(params ?? {})) {
    const dictionary = typeof value === 'string' ? enumFor(group, name) : null;
    values[name] = dictionary
      ? t(`notificationCenter.enums.${dictionary}.${value as string}`, { defaultValue: value as string })
      : value;
  }
  Object.assign(values, derivedValues(t, params ?? {}), overrides);
  const text = t(key, { ...values, defaultValue: '' });
  if (text) return text;
  const direct = t(messageKey, { ...values, defaultValue: '' });
  if (direct && direct !== messageKey) return direct;
  return t('notificationCenter.unknownMessage', { key: messageKey });
}

export function severityTone(severity: NotificationSeverity | string): BadgeTone {
  return severity === 'Critical' ? 'danger' : severity === 'Important' ? 'warning' : 'info';
}

export function severityToastTone(severity: NotificationSeverity | string): ToastTone {
  return severity === 'Critical' ? 'error' : severity === 'Important' ? 'warning' : 'info';
}

/** Hook form: `text(messageKey, params)`, `severity(s)`, `category(c)`, `recipientState(s)` labels. */
export function useNotificationText() {
  const { t } = useTranslation();
  const text = useCallback(
    (messageKey: string, params: NotificationParams | null | undefined) => formatNotificationMessage(t, messageKey, params),
    [t],
  );
  return useMemo(
    () => ({
      text,
      severity: (s: string) => t(`notificationCenter.severity.${s}`, { defaultValue: s }),
      category: (c: string) => t(`notificationCenter.category.${c}`, { defaultValue: c }),
      recipientState: (s: string) => t(`notificationCenter.recipientState.${s}`, { defaultValue: s }),
    }),
    [t, text],
  );
}
