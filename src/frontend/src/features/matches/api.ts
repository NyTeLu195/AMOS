import { api } from '@/lib/api/client';
import type { DesktopCommandAction, DesktopPolicy, SetDesktopPolicyRequest } from '@/lib/api/types';
import type {
  BanCheckDetail,
  BanCheckScan,
  BanCheckView,
  ConfirmBanCheckRequest,
  StrategyRoomDto,
  AttemptIdResponse,
  CreateOverrideRequest,
  CurrentMatchResponse,
  DraftSlotResult,
  EndGameRequest,
  Guid,
  HeroDto,
  LiveSnapshot,
  MatchListFilter,
  MatchResetPreview,
  MatchSummaryDto,
  MatchTeamRoster,
  OverrideDto,
  OverrideResponseRequest,
  PagedResult,
  PrepareMatchRequest,
  RefereeAssistRequest,
  RemakeRequest,
  ResetMatchRequest,
  ScheduleMatchRequest,
  ScreenshotUploadResponse,
  SetDraftSlotRequest,
  SideDecisionRequest,
  TeamViewRequest,
  StartMatchRequest,
  TeamConfirmRequest,
  TeamConnection,
  TeamSelectionRequest,
  TimerControlRequest,
  UpdateGameStatisticsRequest,
} from './types';

/**
 * Typed client for the Matches controllers (MatchControllers.cs): /api/matches, /api/games, /api/attempts,
 * /api/confirmations, /api/overrides. Change requests (/api/change-requests) live in the approvals feature.
 *
 * Idempotency: the backend declares the Idempotency-Key header but no endpoint of this module reads it;
 * double submission is prevented server-side by state checks + optimistic concurrency (409 / 422). Callers
 * may still pass `idempotencyKey` (forwarded as the header) on commands for future compatibility.
 * Errors: every call rejects with ApiError (code → errors.<CODE>, see the `errors` block of the matches i18n bundle).
 */
export interface CommandOptions {
  idempotencyKey?: string;
}

const enc = encodeURIComponent;

export const matchesApi = {
  // ---------------------------------------------------------------- Schedule (Matches.ViewSchedule / Matches.Schedule)
  /** GET /api/matches — paged schedule list. Referees only see matches of their assigned tournaments. */
  list: (filter: MatchListFilter = {}) =>
    api.get<PagedResult<MatchSummaryDto>>('/api/matches', {
      tournamentId: filter.tournamentId,
      seasonId: filter.seasonId,
      stageId: filter.stageId,
      teamId: filter.teamId,
      status: typeof filter.status === 'string' ? filter.status : filter.status?.join(','),
      from: filter.from,
      to: filter.to,
      page: filter.page ?? 1,
      pageSize: filter.pageSize ?? 100,
      sortBy: filter.sortBy,
      sortDir: filter.sortDir,
    }),
  /** GET /api/matches/{id}. */
  get: (id: Guid) => api.get<MatchSummaryDto>(`/api/matches/${enc(id)}`),
  /** GET /api/matches/current — the active match the caller should land on (auto-join, §17.1). */
  current: () => api.get<CurrentMatchResponse>('/api/matches/current'),
  /** POST /api/matches — manual scheduling (§9). TieBreak kind needs Matches.CreateTieBreak. */
  create: (body: ScheduleMatchRequest, options?: CommandOptions) => api.post<MatchSummaryDto>('/api/matches', body, options),
  /** PUT /api/matches/{id} — only Scheduled / Postponed; season cannot change. */
  update: (id: Guid, match: ScheduleMatchRequest, reason: string | null, options?: CommandOptions) =>
    api.put<MatchSummaryDto>(`/api/matches/${enc(id)}`, { match, reason }, options),
  /** POST /api/matches/{id}/postpone — Scheduled only; reason mandatory. */
  postpone: (id: Guid, reason: string, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/postpone`, { reason }, options),
  /** POST /api/matches/{id}/cancel — Scheduled / Postponed; reason mandatory. */
  cancel: (id: Guid, reason: string, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/cancel`, { reason }, options),

  /** GET /api/matches/{id}/reset-preview — Matches.Reset (test support): what a reset removes and what blocks it. */
  resetPreview: (id: Guid) => api.get<MatchResetPreview>(`/api/matches/${enc(id)}/reset-preview`),
  /** POST /api/matches/{id}/reset — Matches.Reset + Matches:ResetEnabled; reason and typed match code mandatory → 204. */
  reset: (id: Guid, body: ResetMatchRequest, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/reset`, body, options),

  // ---------------------------------------------------------------- Live
  /** GET /api/matches/{id}/live — authoritative, role-filtered snapshot. */
  live: (id: Guid, signal?: AbortSignal) => api.get<LiveSnapshot>(`/api/matches/${enc(id)}/live`, undefined, { signal }),
  /** GET /api/matches/{id}/connections — Referee (Matches.Operate, assigned). */
  connections: (id: Guid) => api.get<TeamConnection[]>(`/api/matches/${enc(id)}/connections`),
  /** GET /api/matches/{id}/rosters — active season rosters with eligibility/suspension (Team: own team only). */
  rosters: (id: Guid) => api.get<MatchTeamRoster[]>(`/api/matches/${enc(id)}/rosters`),

  // ---------------------------------------------------------------- Lifecycle (Matches.Operate)
  /** POST /api/matches/{id}/prepare — Scheduled → Preparing ("Prepared"); creates Game 1 + settings snapshot. */
  prepare: (id: Guid, body: PrepareMatchRequest, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/prepare`, body, options),
  /** PUT /api/matches/{id}/prepare — Prepared, selection not locked: change the Game 1 side and lineups (ADR-054). */
  updatePreparation: (id: Guid, body: PrepareMatchRequest, options?: CommandOptions) => api.put(`/api/matches/${enc(id)}/prepare`, body, options),
  /** POST /api/matches/{id}/ready — Preparing → WaitingForTeams; takes the single-active lock (ADR-049). */
  readyToStart: (id: Guid, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/ready`, {}, options),
  /** POST /api/matches/{id}/confirm-selection — Preparing: locks Game 1 selection + signatures; not blocked by another match (ADR-051). */
  confirmSelection: (id: Guid, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/confirm-selection`, {}, options),
  /** POST /api/matches/{id}/unlock-selection — Preparing: undoes the confirmation; reason mandatory (audited). */
  unlockSelection: (id: Guid, reason: string, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/unlock-selection`, { reason }, options),
  /** POST /api/matches/{id}/start — WaitingForTeams → InProgress. `force` needs Matches.ForceStart + reason. */
  start: (id: Guid, body: StartMatchRequest, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/start`, body, options),
  /** POST /api/matches/{id}/next-game — starts the next attempt once the confirmation window is closed. */
  nextGame: (id: Guid, options?: CommandOptions) => api.post<AttemptIdResponse>(`/api/matches/${enc(id)}/next-game`, {}, options),
  /** POST /api/matches/{id}/end — PendingFinalization → Completed (closes the room, revokes team sessions). */
  end: (id: Guid, options?: CommandOptions) => api.post(`/api/matches/${enc(id)}/end`, {}, options),
  /** PUT /api/matches/{id}/team-view — referee shows / hides Global Ban/Pick and the games table on the team workspace. */
  setTeamView: (id: Guid, body: TeamViewRequest, options?: CommandOptions) => api.put(`/api/matches/${enc(id)}/team-view`, body, options),
  /** GET /api/matches/{id}/strategy-rooms — strategy-room machines and the team each one signs in as (ADR-047). */
  strategyRooms: (id: Guid) => api.get<StrategyRoomDto[]>(`/api/matches/${enc(id)}/strategy-rooms`),
  /** PUT /api/matches/{id}/strategy-rooms/{deviceId} — teamId null leaves the machine waiting. */
  assignStrategyRoom: (id: Guid, deviceId: Guid, teamId: Guid | null) =>
    api.put(`/api/matches/${enc(id)}/strategy-rooms/${enc(deviceId)}`, { teamId }),
  /** POST /api/matches/{id}/strategy-rooms/{deviceId}/command — unlock (`release`) or unlock and hide (`hide`) the app window. */
  strategyRoomCommand: (id: Guid, deviceId: Guid, action: DesktopCommandAction) =>
    api.post(`/api/matches/${enc(id)}/strategy-rooms/${enc(deviceId)}/command`, { action }),
  /** GET /api/matches/{id}/strategy-rooms/policy — reminder / lock policy of every strategy-room app. */
  strategyRoomPolicy: (id: Guid) => api.get<DesktopPolicy>(`/api/matches/${enc(id)}/strategy-rooms/policy`),
  setStrategyRoomPolicy: (id: Guid, body: SetDesktopPolicyRequest) =>
    api.put<DesktopPolicy>(`/api/matches/${enc(id)}/strategy-rooms/policy`, body),
  /** POST /api/matches/{id}/screenshots — result screenshot (image ≤ 10 MB) → private path for EndGameRequest. */
  uploadScreenshot: (id: Guid, file: File | Blob) => api.upload<ScreenshotUploadResponse>(`/api/matches/${enc(id)}/screenshots`, file),
  /** POST /api/matches/{id}/ban-checks — screenshots (1–4, ≤ 10 MB) of one team's in-game ban list → recognised tiles. */
  scanBanCheck: (id: Guid, teamId: Guid, files: readonly (File | Blob)[]) => {
    const form = new FormData();
    form.append('teamId', teamId);
    for (const f of files) form.append('files', f);
    return api.post<BanCheckScan>(`/api/matches/${enc(id)}/ban-checks`, form);
  },
  /** POST /api/matches/{id}/ban-checks/{checkId}/confirm — saves the check with the confirmed heroes (shown to referees). */
  confirmBanCheck: (id: Guid, checkId: Guid, body: ConfirmBanCheckRequest) =>
    api.post<BanCheckView>(`/api/matches/${enc(id)}/ban-checks/${enc(checkId)}/confirm`, body),
  /** GET /api/matches/{id}/ban-checks/{checkId} — a saved check as it was reviewed (tiles, heroes chosen / suggested). */
  banCheckDetail: (id: Guid, checkId: Guid) => api.get<BanCheckDetail>(`/api/matches/${enc(id)}/ban-checks/${enc(checkId)}`),
  /** GET a screenshot kept with a saved check (evidence). */
  banCheckScreenshot: (id: Guid, checkId: Guid, index: number) => api.blob(`/api/matches/${enc(id)}/ban-checks/${enc(checkId)}/screenshots/${index}`),

  /** POST /api/games/{id}/end — needs a saved draft; statistics validated against settings.gameStatistics. */
  endGame: (gameId: Guid, body: EndGameRequest, options?: CommandOptions) => api.post(`/api/games/${enc(gameId)}/end`, body, options),
  /** GET /api/games/{id}/statistics/import — the game summary export row the statistics were imported from (staff). */
  importedSummary: (gameId: Guid) => api.get<unknown>(`/api/games/${enc(gameId)}/statistics/import`),
  /** PUT /api/games/{id}/statistics — supplement / correct the statistics of a completed game (result unchanged). */
  updateGameStatistics: (gameId: Guid, body: UpdateGameStatisticsRequest, options?: CommandOptions) =>
    api.put(`/api/games/${enc(gameId)}/statistics`, body, options),
  /** POST /api/games/{id}/remake — Matches.Remake; in-progress games only (completed → change request). */
  remake: (gameId: Guid, body: RemakeRequest, options?: CommandOptions) =>
    api.post<AttemptIdResponse>(`/api/games/${enc(gameId)}/remake`, body, options),
  /** POST /api/games/{id}/side-decision — after a penalty Game Loss (§24). */
  sideDecision: (gameId: Guid, body: SideDecisionRequest, options?: CommandOptions) =>
    api.post(`/api/games/${enc(gameId)}/side-decision`, body, options),

  // ---------------------------------------------------------------- Draft
  /** PUT /api/attempts/{id}/draft/slots/{order} — enter/clear one slot before Save Draft. */
  setDraftSlot: (attemptId: Guid, actionOrder: number, body: SetDraftSlotRequest, options?: CommandOptions) =>
    api.put<DraftSlotResult>(`/api/attempts/${enc(attemptId)}/draft/slots/${actionOrder}`, body, options),
  /** POST /api/attempts/{id}/draft/save — official draft (all picks filled). */
  saveDraft: (attemptId: Guid, options?: CommandOptions) => api.post(`/api/attempts/${enc(attemptId)}/draft/save`, {}, options),
  /** POST /api/attempts/{id}/hidden-timer — Matches.ControlTimer; reason mandatory. */
  controlHiddenTimer: (attemptId: Guid, body: TimerControlRequest, options?: CommandOptions) =>
    api.post(`/api/attempts/${enc(attemptId)}/hidden-timer`, body, options),

  // ---------------------------------------------------------------- Confirmation window
  /** PUT /api/confirmations/{windowId}/selection — Team: unconfirmed working selection (private to the team). */
  saveSelection: (windowId: Guid, body: TeamSelectionRequest, options?: CommandOptions) =>
    api.put(`/api/confirmations/${enc(windowId)}/selection`, body, options),
  /** POST /api/confirmations/{windowId}/confirm — Team Confirm with password re-authentication (rate limited). */
  confirm: (windowId: Guid, body: TeamConfirmRequest, options?: CommandOptions) =>
    api.post(`/api/confirmations/${enc(windowId)}/confirm`, body, options),
  /** PUT /api/games/{gameId}/camp-signatures/{teamId} — Referee desk: a team signs the camp selection (ADR-049). */
  signCamp: (gameId: Guid, teamId: Guid, signature: string, options?: CommandOptions) =>
    api.put(`/api/games/${enc(gameId)}/camp-signatures/${enc(teamId)}`, { signature }, options),
  /** PUT /api/games/{gameId}/camp-signature — Team: "Ký nhận màu", signs the side the opponent chose (ADR-053). */
  signReceivedSide: (gameId: Guid, signature: string, options?: CommandOptions) =>
    api.put(`/api/games/${enc(gameId)}/camp-signature`, { signature }, options),
  /** GET /api/games/{gameId}/camp-signatures/{teamId} — the signature PNG (protected). */
  campSignature: (gameId: Guid, teamId: Guid) => api.blob(`/api/games/${enc(gameId)}/camp-signatures/${enc(teamId)}`),
  /** POST /api/confirmations/{windowId}/assist — Referee Override Case 1 (Matches.Override). */
  assist: (windowId: Guid, body: RefereeAssistRequest, options?: CommandOptions) =>
    api.post(`/api/confirmations/${enc(windowId)}/assist`, body, options),
  /** POST /api/confirmations/{windowId}/timer — Matches.ControlTimer; reason mandatory. */
  controlConfirmationTimer: (windowId: Guid, body: TimerControlRequest, options?: CommandOptions) =>
    api.post(`/api/confirmations/${enc(windowId)}/timer`, body, options),

  // ---------------------------------------------------------------- Overrides (Case 2)
  /** GET /api/matches/{id}/overrides — history, newest first. */
  listOverrides: (matchId: Guid) => api.get<OverrideDto[]>(`/api/matches/${enc(matchId)}/overrides`),
  /** POST /api/matches/{id}/overrides — Matches.Override; reason mandatory. */
  createOverride: (matchId: Guid, body: CreateOverrideRequest, options?: CommandOptions) =>
    api.post<OverrideDto>(`/api/matches/${enc(matchId)}/overrides`, body, options),
  /** POST /api/overrides/{id}/accept — opponent Team (password when settings.overridePasswordConfirmation). */
  acceptOverride: (id: Guid, body: OverrideResponseRequest, options?: CommandOptions) =>
    api.post(`/api/overrides/${enc(id)}/accept`, body, options),
  /** POST /api/overrides/{id}/reject — opponent Team. */
  rejectOverride: (id: Guid, body: OverrideResponseRequest, options?: CommandOptions) =>
    api.post(`/api/overrides/${enc(id)}/reject`, body, options),
  /** POST /api/overrides/{id}/cancel — Matches.Override; reason mandatory. */
  cancelOverride: (id: Guid, reason: string, options?: CommandOptions) => api.post(`/api/overrides/${enc(id)}/cancel`, { reason }, options),

  // ---------------------------------------------------------------- Heroes (catalog for draft display)
  /** GET /api/heroes — Heroes.View (granted to Team, OBS, Referee…). */
  heroes: () => api.get<HeroDto[]>('/api/heroes'),
};
