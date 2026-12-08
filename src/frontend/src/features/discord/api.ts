import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { Guid } from '@/lib/api/types';

/** Discord bot of the tournament servers (ADR-056). */
export interface DiscordStatus {
  configured: boolean;
  connected: boolean;
  botName: string | null;
  inviteUrl: string | null;
  lastError: string | null;
  guilds: { id: string; name: string }[];
  publicBaseUrl: string | null;
}

export interface DiscordMention {
  kind: 'user' | 'role';
  id: string;
  name: string;
}

export interface DiscordTeamLink {
  teamId: Guid;
  teamCode: string;
  teamName: string;
  teamLogo: string | null;
  linkId: Guid | null;
  guildId: string | null;
  guildName: string | null;
  channelId: string | null;
  channelName: string | null;
  language: 'en' | 'vi' | null;
  mentions: DiscordMention[];
  status: 'Active' | 'Error' | null;
  lastError: string | null;
  lastErrorAt: string | null;
  lastDeliveredAt: string | null;
  connectedAt: string | null;
  connectedBy: string | null;
  codeExpiresAt: string | null;
}

export interface DiscordCode {
  code: string;
  expiresAt: string;
  command: string;
}

export const DISCORD_CHANGED = 'discord.changed';

export const discordKeys = {
  status: ['discord', 'status'] as const,
  teams: (tournamentId: Guid) => ['discord', 'teams', tournamentId] as const,
};

const enc = encodeURIComponent;

export const discordApi = {
  status: () => api.get<DiscordStatus>('/api/discord/status'),
  teams: (tournamentId: Guid) => api.get<DiscordTeamLink[]>(`/api/discord/tournaments/${enc(tournamentId)}/teams`),
  createCode: (tournamentId: Guid, teamId: Guid) => api.post<DiscordCode>('/api/discord/codes', { tournamentId, teamId }),
  test: (linkId: Guid) => api.post<void>(`/api/discord/links/${enc(linkId)}/test`),
  removeMention: (linkId: Guid, mentionId: string) => api.delete(`/api/discord/links/${enc(linkId)}/mentions/${enc(mentionId)}`),
  disconnect: (linkId: Guid) => api.delete(`/api/discord/links/${enc(linkId)}`),
};

export function useDiscordStatus() {
  return useQuery({ queryKey: discordKeys.status, queryFn: discordApi.status, refetchInterval: 15_000 });
}

export function useDiscordTeams(tournamentId: Guid | undefined) {
  return useQuery({ queryKey: discordKeys.teams(tournamentId ?? ''), queryFn: () => discordApi.teams(tournamentId!), enabled: !!tournamentId });
}
