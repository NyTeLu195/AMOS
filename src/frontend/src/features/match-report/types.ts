import type { Guid, IsoDateTime } from '@/lib/api/types';

/** GET /api/matches/{id}/report (MatchReportService.cs, ADR-048). */
export interface MatchReportDto {
  matchId: Guid;
  code: string;
  status: string;
  bestOf: number;
  scheduledStartTime: IsoDateTime | null;
  actualStartTime: IsoDateTime | null;
  actualEndTime: IsoDateTime | null;
  header: ReportHeaderDto;
  teamA: ReportTeamDto;
  teamB: ReportTeamDto;
  teamAScore: number;
  teamBScore: number;
  winnerTeamId: Guid | null;
  resultType: string;
  games: ReportGameDto[];
  incidents: ReportIncidentDto[];
  behavior: ReportBehaviorDto[];
  substitutions: ReportSubstitutionDto[];
}

export interface ReportHeaderDto {
  /** Report title of the tournament, else its name. */
  title: string;
  /** Report header image, else the tournament logo. */
  logoPath: string | null;
  /** Null = default text. */
  replacementNote: string | null;
  seasonName: string | null;
  /** Null for the default stage of manual scheduling. */
  stageName: string | null;
}

export interface ReportTeamDto {
  id: Guid;
  code: string;
  fullName: string;
  shortName: string;
  logoPath: string | null;
}

export interface ReportDraftActionDto {
  teamId: Guid;
  action: 'Ban' | 'Pick';
  order: number;
  heroName: string | null;
  forfeited: boolean;
}

export interface ReportGameDto {
  gameNumber: number;
  status: string;
  blueTeamId: Guid;
  redTeamId: Guid;
  winnerTeamId: Guid | null;
  loserTeamId: Guid | null;
  resultSource: string | null;
  attempts: number;
  draft: ReportDraftActionDto[];
}

export interface ReportIncidentDto {
  gameNumber: number | null;
  /** Null = concerns both teams. */
  teamId: Guid | null;
  type: string;
  description: string;
  startedAt: IsoDateTime;
  durationSeconds: number | null;
  resolution: string | null;
}

export interface ReportBehaviorDto {
  gameNumber: number | null;
  teamId: Guid;
  kind: 'Violation' | 'Penalty';
  type: string;
  description: string;
  playerName: string | null;
}

export interface ReportSubstitutionDto {
  teamId: Guid;
  gameNumber: number;
  position: string;
  outPlayer: string;
  inPlayer: string;
}
