export const en = {
  discord: {
    subtitle: 'Discord bot of the tournament servers: each team channel receives reminders and item review results, tagging the team managers.',
    bot: {
      title: 'Bot',
      notConfigured: 'The bot is off on this server: set DISCORD_BOT_TOKEN (Discord:BotToken) and restart the backend.',
      connected: 'Connected as {{name}}',
      disconnected: 'Not connected to Discord',
      invite: 'Invite the bot to a server',
      inviteHint: 'Permissions asked: View Channel, Send Messages, Embed Links.',
      servers: 'Servers ({{count}})',
      noServers: 'The bot is in no server yet.',
      noPublicUrl: 'Discord:PublicBaseUrl is not set: messages have no "Open in AMOS" link.',
    },
    tournament: 'Tournament',
    pickTournament: 'Choose a tournament',
    columns: {
      team: 'Team',
      channel: 'Server · channel',
      language: 'Language',
      mentions: 'Tagged',
      status: 'Status',
      lastDelivered: 'Last message',
    },
    language: { en: 'English', vi: 'Tiếng Việt' },
    status: { Active: 'Active', Error: 'Error', none: 'Not connected', codePending: 'Code valid until {{time}}' },
    noMentions: 'Nobody',
    removeMention: 'Stop tagging {{name}}',
    actions: {
      code: 'Link code',
      newCode: 'New code',
      test: 'Send test',
      disconnect: 'Disconnect',
    },
    code: {
      title: 'Link code – {{team}}',
      intro: 'In the team channel of the Discord server, a member with the Manage Channels permission types:',
      copy: 'Copy command',
      copied: 'Command copied.',
      expires: 'Valid once, until {{time}}. A new code replaces this one.',
      steps:
        'Then: /amos mention add to tag more people or roles · /amos status · /amos test · /amos language · /amos disconnect.',
    },
    done: {
      test: 'Test message queued: it appears in the channel within seconds.',
      disconnected: 'Channel of {{team}} disconnected.',
      mentionRemoved: '{{name}} is no longer tagged.',
    },
    confirmDisconnect: {
      title: 'Disconnect {{team}}?',
      message: 'The channel #{{channel}} stops receiving AMOS notifications. The team can connect again with a new code.',
    },
    emptyTeams: 'This tournament has no team yet.',
  },
  errors: {
    DISCORD_TEAM_NOT_IN_TOURNAMENT: 'The team does not play in this tournament.',
    DISCORD_LINK_NOT_FOUND: 'The channel is no longer connected.',
  },
};

export type DiscordMessages = typeof en;
