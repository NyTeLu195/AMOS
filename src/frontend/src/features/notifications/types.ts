/** DTOs of Amos.Modules.Notifications/Notifications.cs (camelCase JSON, enums as strings, ISO UTC dates). */

export const NOTIFICATION_SEVERITIES = ['Info', 'Important', 'Critical'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

/** NotificationCategory (§37 event groups). */
export const NOTIFICATION_CATEGORIES = [
  'MatchPreparation',
  'TeamConnection',
  'MatchStart',
  'GameStart',
  'DraftUpdate',
  'DraftSave',
  'HiddenDraftReveal',
  'GameEnd',
  'SideSelection',
  'Substitution',
  'TeamConfirmation',
  'ConfirmationTimeout',
  'TimerAdjustment',
  'RefereeOverride',
  'Approval',
  'Incident',
  'Remake',
  'Penalty',
  'ResultModification',
  'MatchCompletion',
  'SessionRevocation',
  'ForceLogout',
  'StartingLineup',
  'ItemRequest',
  'System',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type NotificationParams = Record<string, unknown>;

/** GET /api/notifications item (per-recipient view). */
export interface NotificationDto {
  id: string;
  category: NotificationCategory | string;
  severity: NotificationSeverity;
  messageKey: string;
  parameters: NotificationParams | null;
  tournamentId: string | null;
  matchId: string | null;
  requiresAcknowledgement: boolean;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
}

/** Realtime `notification.created` payload (sent to each recipient's user group). */
export interface NotificationCreatedEvent {
  id: string;
  category: NotificationCategory | string;
  severity: NotificationSeverity;
  messageKey: string;
  parameters: NotificationParams | null;
  matchId: string | null;
  requiresAcknowledgement: boolean;
  createdAt: string;
}

/** Realtime `notification.acknowledged` payload (recipient + match referees / operations). */
export interface NotificationAcknowledgedEvent {
  notificationId: string;
  userId: string;
  acknowledgedAt: string;
}

export type RecipientState = 'Pending' | 'Delivered' | 'Read' | 'Acknowledged';

export interface RecipientStatusDto {
  userId: string;
  userName: string;
  deliveredAt: string | null;
  readAt: string | null;
  acknowledgedAt: string | null;
  state: RecipientState;
}

/** GET /api/notifications/acknowledgements item (Notifications.Monitor): OBS acknowledgement per account (§37.1). */
export interface AcknowledgementStatusDto {
  notificationId: string;
  messageKey: string;
  parameters: NotificationParams | null;
  createdAt: string;
  recipients: RecipientStatusDto[];
  allAcknowledged: boolean;
}

export const NotificationRealtimeEvents = {
  created: 'notification.created',
  acknowledged: 'notification.acknowledged',
} as const;

/** NotificationErrors (backend). */
export const NotificationErrorCodes = {
  NotFound: 'NOTIFICATION_NOT_FOUND',
  AcknowledgementNotRequired: 'NOTIFICATION_ACK_NOT_REQUIRED',
} as const;
