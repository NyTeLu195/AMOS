import type { DeepStrings } from '@/i18n/types';

/** English source for the `obs` namespace (+ module error codes under `errors`). Other locales are typed against it. */
export const en = {
  obs: {
    title: 'OBS workspace',
    subtitle: 'Read-only live view for production and broadcast monitors.',
    followingCurrent: 'Following the current match automatically.',
    pinned: 'Showing a selected match.',
    followCurrent: 'Follow current match',
    otherActive: 'Another match is currently active. Select “Follow current match” to switch to it.',
    tabs: {
      live: 'Live',
      history: 'Match history',
      schedule: 'Upcoming schedule',
    },
    noMatch: {
      title: 'No active match',
      description: 'The live view starts automatically when a match is prepared. You can also open a match from the schedule or history.',
    },
    stale: {
      title: 'DATA MAY BE OUTDATED.',
      description: 'The realtime connection is lost. Do not use this screen for broadcast until the connection is restored.',
    },
    presentation: {
      enter: 'Presentation mode',
      exit: 'Exit presentation',
      active: 'Presentation mode · press Esc to exit',
    },
    notifications: {
      title: 'Notifications',
      pending: '{{n}} to acknowledge',
      onlyMatch: 'This match only',
      empty: 'No notifications.',
    },
    list: {
      code: 'Match',
      teams: 'Teams',
      format: 'Format',
      endedAt: 'Ended',
      scheduledAt: 'Scheduled',
      view: 'View',
      emptyHistory: 'No completed matches.',
      emptySchedule: 'No scheduled matches.',
    },
    confirmation: 'Confirmation · Game {{number}}',
    assisted: 'Entered by referee',
    sideChooser: 'Chooses side',
    pendingOverride: 'Referee change waiting for the opponent',
    overrideLine: 'Change for {{team}} · waiting for {{opponent}}',
    lineups: 'Starting lineups',
    substitutedHint: 'Highlighted players were substituted in compared with the previous game.',
    revealIn: 'Reveal in',
    changes: {
      title: 'Recent changes',
      empty: 'No changes since this screen was opened.',
      confirmed: '{{team}} confirmed · {{side}}',
      confirmedAssisted: '{{team}} confirmed by the referee · {{side}}',
      confirmationOpened: 'Confirmation window opened for game {{number}}',
      confirmationClosed: 'Confirmation window closed · {{reason}}',
      timer: 'Confirmation timer: {{action}}',
      overrideRequested: 'Referee proposed a change for {{team}} (game {{number}})',
      overrideResolved: 'Referee change for {{team}}: {{status}}',
      gameStarted: 'Game {{number}} started',
      gameEnded: 'Game {{number}} won by {{team}} · {{a}} – {{b}}',
      remade: 'Remake: {{type}}',
      revealed: 'Hidden draft revealed',
      draftSaved: 'Draft saved',
      resultChanged: 'Match result changed',
      completed: 'Match completed',
    },
  },
  errors: {},
};

export type ObsMessages = DeepStrings<typeof en>;
