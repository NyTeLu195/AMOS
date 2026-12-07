import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { PagedResult } from '@/lib/api/types';
import type {
  PlayerDto,
  PlayerRequest,
  TeamDto,
  TeamHistoryDto,
  TeamRequest,
  TransferDto,
  TransferRequest,
  UploadedAvatar,
  UploadedLogo,
} from './types';
import type { ServerSortParams } from '@/components/ui/tableSort';

/** Typed client + React Query hooks for teams, players and transfers (TournamentControllers.cs). */

export interface TeamListParams extends ServerSortParams {
  search?: string;
  page: number;
  pageSize: number;
}

export interface PlayerListParams extends ServerSortParams {
  search?: string;
  teamId?: string;
  page: number;
  pageSize: number;
}

export interface TransferListParams {
  playerId?: string;
  teamId?: string;
}

export const teamKeys = {
  all: ['teams'] as const,
  teams: (p: TeamListParams) => ['teams', 'list', p] as const,
  team: (id: string) => ['teams', 'team', id] as const,
  history: (id: string) => ['teams', 'history', id] as const,
  players: (p: PlayerListParams) => ['teams', 'players', p] as const,
  player: (id: string) => ['teams', 'player', id] as const,
  transfers: (p: TransferListParams) => ['teams', 'transfers', p] as const,
};

/** Team and player data is also shown inside tournaments (season teams, rosters). */
export const participantRoots = [teamKeys.all, ['tournaments']] as const;

export const teamsApi = {
  listTeams: (p: TeamListParams) => api.get<PagedResult<TeamDto>>('/api/teams', { search: p.search, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  getTeam: (id: string) => api.get<TeamDto>(`/api/teams/${id}`),
  teamHistory: (id: string) => api.get<TeamHistoryDto[]>(`/api/teams/${id}/history`),
  createTeam: (body: TeamRequest) => api.post<TeamDto>('/api/teams', body),
  updateTeam: (id: string, body: TeamRequest) => api.put<TeamDto>(`/api/teams/${id}`, body),
  uploadTeamLogo: (id: string, file: File) => api.upload<UploadedLogo>(`/api/teams/${id}/logo`, file),

  listPlayers: (p: PlayerListParams) =>
    api.get<PagedResult<PlayerDto>>('/api/players', { search: p.search, teamId: p.teamId, page: p.page, pageSize: p.pageSize, sortBy: p.sortBy, sortDir: p.sortDir }),
  getPlayer: (id: string) => api.get<PlayerDto>(`/api/players/${id}`),
  createPlayer: (body: PlayerRequest) => api.post<PlayerDto>('/api/players', body),
  updatePlayer: (id: string, body: PlayerRequest) => api.put<PlayerDto>(`/api/players/${id}`, body),
  uploadPlayerAvatar: (id: string, file: File) => api.upload<UploadedAvatar>(`/api/players/${id}/avatar`, file),

  /** Latest 500 transfers, optionally for one player or involving one team (previous or new). */
  listTransfers: (p: TransferListParams) => api.get<TransferDto[]>('/api/players/transfers', { playerId: p.playerId, teamId: p.teamId }),
  recordTransfer: (body: TransferRequest) => api.post<TransferDto>('/api/players/transfers', body),
};

// ------------------------------------------------------------------ Query hooks

export function useTeams(p: TeamListParams, enabled = true) {
  return useQuery({ queryKey: teamKeys.teams(p), queryFn: () => teamsApi.listTeams(p), placeholderData: keepPreviousData, enabled });
}

export function useTeam(id: string | undefined) {
  return useQuery({ queryKey: teamKeys.team(id ?? ''), queryFn: () => teamsApi.getTeam(id!), enabled: !!id });
}

export function useTeamHistory(id: string | undefined) {
  return useQuery({ queryKey: teamKeys.history(id ?? ''), queryFn: () => teamsApi.teamHistory(id!), enabled: !!id });
}

export function usePlayers(p: PlayerListParams, enabled = true) {
  return useQuery({ queryKey: teamKeys.players(p), queryFn: () => teamsApi.listPlayers(p), placeholderData: keepPreviousData, enabled });
}

export function usePlayer(id: string | undefined) {
  return useQuery({ queryKey: teamKeys.player(id ?? ''), queryFn: () => teamsApi.getPlayer(id!), enabled: !!id });
}

export function useTransfers(p: TransferListParams, enabled = true) {
  return useQuery({ queryKey: teamKeys.transfers(p), queryFn: () => teamsApi.listTransfers(p), enabled });
}
