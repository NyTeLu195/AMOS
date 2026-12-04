using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Discipline.Domain;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record ReportHeaderDto(string Title, string? LogoPath, string? ReplacementNote, string? SeasonName, string? StageName);

public sealed record ReportTeamDto(Guid Id, string Code, string FullName, string ShortName, string? LogoPath);

public sealed record ReportDraftActionDto(Guid TeamId, string Action, int Order, string? HeroName, bool Forfeited);

/// <summary>
/// "Sign for Camp Selection" of one team in one game (ADR-049): Signed → the PNG is at
/// GET /api/games/{gameId}/camp-signatures/{teamId}. Unsigned: Confirmation tells why (RefereeAssisted / TimedOut / null).
/// </summary>
public sealed record ReportCampSignDto(Guid TeamId, bool Signed, string? Source, DateTime? SignedAt, string? Confirmation);

public sealed record ReportGameDto(
    Guid GameId,
    int GameNumber,
    string Status,
    Guid BlueTeamId,
    Guid RedTeamId,
    Guid? WinnerTeamId,
    Guid? LoserTeamId,
    string? ResultSource,
    int Attempts,
    IReadOnlyList<ReportDraftActionDto> Draft,
    IReadOnlyList<ReportCampSignDto> CampSigns);

/// <summary>Technical problem (incident) of the match; TeamId null = concerns both teams.</summary>
public sealed record ReportIncidentDto(int? GameNumber, Guid? TeamId, string Type, string Description, DateTime StartedAt, double? DurationSeconds, string? Resolution);

/// <summary>Behaviour entry of a team: a recorded violation or a penalty in force.</summary>
public sealed record ReportBehaviorDto(int? GameNumber, Guid TeamId, string Kind, string Type, string Description, string? PlayerName);

public sealed record ReportSubstitutionDto(Guid TeamId, int GameNumber, string Position, string OutPlayer, string InPlayer);

/// <summary>Data of the printed Match Report (one per team) and Replacement Report (teams that substituted) – ADR-048.</summary>
public sealed record MatchReportDto(
    Guid MatchId,
    string Code,
    string Status,
    int BestOf,
    DateTime? ScheduledStartTime,
    DateTime? ActualStartTime,
    DateTime? ActualEndTime,
    ReportHeaderDto Header,
    ReportTeamDto TeamA,
    ReportTeamDto TeamB,
    int TeamAScore,
    int TeamBScore,
    Guid? WinnerTeamId,
    string ResultType,
    IReadOnlyList<ReportGameDto> Games,
    IReadOnlyList<ReportIncidentDto> Incidents,
    IReadOnlyList<ReportBehaviorDto> Behavior,
    IReadOnlyList<ReportSubstitutionDto> Substitutions);

/// <summary>
/// Collects everything the match reports print (ADR-048): header (tournament report title / logo, stage), both teams,
/// per official game the sides, bans / picks with hero names and the result, incidents, violations / penalties and the
/// substitutions. Rendering (A4 pages, print, PDF) is done by the web client.
/// </summary>
public sealed class MatchReportService(AmosDbContext db, MatchAccess access, IHeroCatalog heroes)
{
    private static readonly PenaltyStatus[] ShownPenalties = [PenaltyStatus.Active, PenaltyStatus.Expired];
    private static readonly ViolationStatus[] HiddenViolations = [ViolationStatus.Dismissed];

    public async Task<MatchReportDto> GetAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);

        var tournament = await db.Set<Tournament>().AsNoTracking().FirstAsync(t => t.Id == match.TournamentId, ct);
        var season = await db.Set<Season>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == match.SeasonId, ct);
        var stage = match.StageId is { } stageId ? await db.Set<Stage>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == stageId, ct) : null;
        var header = new ReportHeaderDto(
            tournament.ReportTitle ?? tournament.Name,
            tournament.ReportLogoPath ?? tournament.LogoPath,
            tournament.ReplacementNote,
            season?.Name,
            stage is { IsDefault: false } ? stage.Name : null);

        var teamA = await TeamAsync(match.TeamAId, match.TeamASnapshotJson, ct);
        var teamB = await TeamAsync(match.TeamBId, match.TeamBSnapshotJson, ct);

        var games = await db.Set<Game>().AsNoTracking().Where(g => g.MatchId == matchId).OrderBy(g => g.GameNumber).ToListAsync(ct);
        var attempts = await db.Set<GameAttempt>().AsNoTracking().Where(a => a.MatchId == matchId).ToListAsync(ct);
        // The attempt a game's result comes from: the official one, else the last attempt not cancelled (remakes stay history).
        var shown = games.ToDictionary(g => g.Id, g =>
            attempts.FirstOrDefault(a => a.Id == g.OfficialAttemptId)
            ?? attempts.Where(a => a.GameId == g.Id && a.Status != AttemptStatus.Cancelled).MaxBy(a => a.AttemptNumber));
        var shownIds = shown.Values.Where(a => a is not null).Select(a => a!.Id).ToList();
        var slots = await db.Set<DraftSlot>().AsNoTracking().Where(s => shownIds.Contains(s.AttemptId)).ToListAsync(ct);
        var heroIds = slots.Where(s => s.HeroId is not null).Select(s => s.HeroId!.Value).Distinct().ToList();
        var heroNames = heroIds.Count == 0 ? new Dictionary<Guid, HeroSummary>() : await heroes.GetManyAsync(heroIds, ct);

        var signatures = await db.Set<CampSignature>().AsNoTracking().Where(s => s.MatchId == matchId).ToListAsync(ct);
        var confirmations = await (from w in db.Set<ConfirmationWindow>().AsNoTracking()
                                   join t in db.Set<TeamConfirmation>().AsNoTracking() on w.Id equals t.WindowId
                                   where w.MatchId == matchId
                                   select new { w.GameId, t.TeamId, t.Status, t.RefereeAssisted }).ToListAsync(ct);
        IReadOnlyList<ReportCampSignDto> CampSigns(Guid gameId) => new[] { match.TeamAId, match.TeamBId }.Select(teamId =>
        {
            var sig = signatures.FirstOrDefault(s => s.GameId == gameId && s.TeamId == teamId);
            var conf = confirmations.FirstOrDefault(c => c.GameId == gameId && c.TeamId == teamId);
            var why = conf is null ? null : conf.Status == TeamConfirmationStatus.TimedOut ? "TimedOut" : conf.RefereeAssisted ? "RefereeAssisted" : null;
            return new ReportCampSignDto(teamId, sig is not null, sig?.Source.ToString(), sig?.SignedAt, why);
        }).ToList();

        var gameViews = games.Select(g =>
        {
            var attempt = shown[g.Id];
            var draft = attempt is null ? [] : slots.Where(s => s.AttemptId == attempt.Id).OrderBy(s => s.ActionOrder)
                .Select(s => new ReportDraftActionDto(s.TeamId, s.ActionType.ToString(), s.ActionOrder,
                    s.HeroId is { } h && heroNames.TryGetValue(h, out var hero) ? hero.DefaultName : null, s.Status == DraftSlotStatus.Forfeited))
                .ToList();
            return new ReportGameDto(g.Id, g.GameNumber, g.Status.ToString(), attempt?.BlueTeamId ?? g.BlueTeamId, attempt?.RedTeamId ?? g.RedTeamId,
                g.OfficialWinnerTeamId, g.OfficialLoserTeamId, g.OfficialResultSource?.ToString(),
                attempts.Count(a => a.GameId == g.Id), draft, CampSigns(g.Id));
        }).ToList();
        var gameNumber = games.ToDictionary(g => g.Id, g => g.GameNumber);
        int? NumberOf(Guid? gameId) => gameId is { } id && gameNumber.TryGetValue(id, out var n) ? n : null;

        // Player names as they played this match (lineups keep the in-game name of the time).
        var attemptIds = attempts.Select(a => a.Id).ToList();
        var gameIds = games.Select(g => g.Id).ToList();
        var lineups = await db.Set<AttemptLineup>().AsNoTracking().Where(l => attemptIds.Contains(l.AttemptId))
            .Select(l => new { l.TeamId, l.PlayerId, l.PlayerName }).ToListAsync(ct);
        var planned = await db.Set<GameLineup>().AsNoTracking().Where(l => gameIds.Contains(l.GameId))
            .Select(l => new { l.TeamId, l.PlayerId, l.PlayerName }).ToListAsync(ct);
        var players = lineups.Concat(planned).GroupBy(l => l.PlayerId).ToDictionary(g => g.Key, g => g.First());
        string PlayerName(Guid id) => players.TryGetValue(id, out var p) ? p.PlayerName : "?";

        var substitutions = (await db.Set<SubstitutionRecord>().AsNoTracking().Where(s => s.MatchId == matchId).ToListAsync(ct))
            .Where(s => gameNumber.ContainsKey(s.GameId))
            .OrderBy(s => gameNumber[s.GameId]).ThenBy(s => s.TeamId).ThenBy(s => s.Position)
            .Select(s => new ReportSubstitutionDto(s.TeamId, gameNumber[s.GameId], s.Position.ToString(), PlayerName(s.OutPlayerId), PlayerName(s.InPlayerId)))
            .ToList();

        var incidents = (await db.Set<Incident>().AsNoTracking()
                .Where(i => i.MatchId == matchId && i.Status != IncidentStatus.Cancelled).OrderBy(i => i.StartedAt).ToListAsync(ct))
            .Select(i => new ReportIncidentDto(NumberOf(i.GameId), i.RelatedTeamId, i.IncidentType.ToString(), i.Description, i.StartedAt, i.DurationSeconds, i.ResolutionNotes))
            .ToList();

        var teamOfPlayer = players.ToDictionary(p => p.Key, p => p.Value.TeamId);
        var violations = await db.Set<Violation>().AsNoTracking()
            .Where(v => v.MatchId == matchId && !HiddenViolations.Contains(v.Status)).OrderBy(v => v.ReportedAt).ToListAsync(ct);
        var penalties = await db.Set<Penalty>().AsNoTracking()
            .Where(p => p.MatchId == matchId && ShownPenalties.Contains(p.Status)).OrderBy(p => p.EffectiveAt).ToListAsync(ct);
        var behavior = new List<ReportBehaviorDto>();
        foreach (var v in violations)
        {
            var team = v.TeamId ?? (v.PlayerId is { } pid && teamOfPlayer.TryGetValue(pid, out var tp) ? tp : null);
            if (team is { } id)
                behavior.Add(new ReportBehaviorDto(NumberOf(v.GameId), id, "Violation", v.ViolationType, v.Description, v.PlayerId is { } p ? PlayerName(p) : null));
        }
        foreach (var p in penalties)
        {
            Guid? team = p.TargetType == PenaltyTargetType.Team ? p.TargetId : teamOfPlayer.TryGetValue(p.TargetId, out var tp) ? tp : null;
            if (team is { } id && (id == match.TeamAId || id == match.TeamBId))
                behavior.Add(new ReportBehaviorDto(NumberOf(p.GameId), id, "Penalty", p.PenaltyType.ToString(), p.Reason,
                    p.TargetType == PenaltyTargetType.Player ? PlayerName(p.TargetId) : null));
        }

        return new MatchReportDto(match.Id, match.Code, match.Status.ToString(), await access.BestOfAsync(match, ct),
            match.ScheduledStartTime, match.ActualStartTime, match.ActualEndTime, header, teamA, teamB,
            match.TeamAScore, match.TeamBScore, match.WinnerTeamId, match.ResultType.ToString(),
            gameViews, incidents, behavior, substitutions);
    }

    /// <summary>The team as it was when the match was prepared (snapshot), else the current team.</summary>
    private async Task<ReportTeamDto> TeamAsync(Guid teamId, string? snapshotJson, CancellationToken ct)
    {
        if (snapshotJson is not null && SettingsJson.Deserialize<TeamSnapshot>(snapshotJson) is { } s)
            return new ReportTeamDto(s.Id, s.Code, s.FullName, s.ShortName, s.LogoPath);
        var t = await db.Set<Team>().AsNoTracking().FirstAsync(x => x.Id == teamId, ct);
        return new ReportTeamDto(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath);
    }
}
