using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Discipline.Contracts;
using Amos.Modules.Discipline.Domain;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Discipline.Application;

public static class DisciplineErrors
{
    public const string IncidentNotFound = "INCIDENT_NOT_FOUND";
    public const string IncidentInvalidTransition = "INCIDENT_INVALID_TRANSITION";
    public const string ViolationNotFound = "VIOLATION_NOT_FOUND";
    public const string PenaltyNotFound = "PENALTY_NOT_FOUND";
    public const string PenaltyNotRequested = "PENALTY_NOT_REQUESTED";
    public const string PenaltyNotActive = "PENALTY_NOT_ACTIVE";
    public const string PenaltyTypeDisabled = "PENALTY_TYPE_DISABLED_FOR_TOURNAMENT";
    public const string PenaltyParametersInvalid = "PENALTY_PARAMETERS_INVALID";
    public const string PenaltyTargetInvalid = "PENALTY_TARGET_INVALID";
    public const string PenaltyEditNotAllowed = "PENALTY_EDIT_NOT_ALLOWED_USE_REVOKE";
    public const string ScopeInvalid = "DISCIPLINE_SCOPE_INVALID";
}

internal static class Json
{
    public static readonly JsonSerializerOptions Options = SettingsJson.Options;
    public static List<string> Evidence(string json) => JsonSerializer.Deserialize<List<string>>(json, Options) ?? [];
    public static PenaltyParameters Params(string json) => JsonSerializer.Deserialize<PenaltyParameters>(json, Options) ?? new PenaltyParameters();
}

// ====================================================================== Incidents (§30)

public sealed record IncidentRequest(Guid SeasonId, Guid? MatchId, Guid? GameId, Guid? AttemptId, Guid? RelatedTeamId, Guid? RelatedPlayerId,
    IncidentType IncidentType, IncidentSeverity Severity, string Description, DateTime? StartedAt, IReadOnlyList<string>? Evidence);
public sealed record IncidentUpdateRequest(IncidentSeverity Severity, string Description, IReadOnlyList<string>? Evidence);
public sealed record IncidentStatusRequest(IncidentStatus Status, string? ResolutionNotes);
public sealed record IncidentDto(Guid Id, Guid TournamentId, Guid SeasonId, Guid? MatchId, Guid? GameId, Guid? AttemptId, Guid? RelatedTeamId, Guid? RelatedPlayerId,
    string IncidentType, string Severity, string Description, DateTime StartedAt, DateTime? ResolvedAt, double? DurationSeconds, IReadOnlyList<string> Evidence,
    Guid ReportedBy, Guid? ResolvedBy, string? ResolutionNotes, string Status, DateTime CreatedAt);

public sealed class IncidentService(AmosDbContext db, DisciplineScope scope, IAuditLogger audit, ICurrentUser currentUser, IClock clock)
{
    private static readonly Dictionary<IncidentStatus, IncidentStatus[]> Transitions = new()
    {
        [IncidentStatus.Open] = [IncidentStatus.Investigating, IncidentStatus.InProgress, IncidentStatus.Resolved, IncidentStatus.Cancelled],
        [IncidentStatus.Investigating] = [IncidentStatus.InProgress, IncidentStatus.Resolved, IncidentStatus.Cancelled],
        [IncidentStatus.InProgress] = [IncidentStatus.Resolved, IncidentStatus.Cancelled],
        [IncidentStatus.Resolved] = [IncidentStatus.Closed, IncidentStatus.InProgress],
        [IncidentStatus.Closed] = [],
        [IncidentStatus.Cancelled] = [],
    };

    public async Task<IReadOnlyList<IncidentDto>> ListAsync(Guid? seasonId, Guid? matchId, string? status, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.IncidentsManage);
        var q = db.Set<Incident>().AsNoTracking();
        if (seasonId is { } s) q = q.Where(i => i.SeasonId == s);
        if (matchId is { } m) q = q.Where(i => i.MatchId == m);
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<IncidentStatus>(status, out var st)) q = q.Where(i => i.Status == st);
        var list = await q.OrderByDescending(i => i.StartedAt).Take(500).ToListAsync(ct);
        var visible = new List<Incident>();
        foreach (var i in list) if (await scope.CanAccessTournamentAsync(i.TournamentId, ct)) visible.Add(i);
        return visible.Select(ToDto).ToList();
    }

    public async Task<IncidentDto> CreateAsync(IncidentRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.IncidentsManage);
        var tournamentId = await scope.ValidateAsync(r.SeasonId, r.MatchId, r.GameId, ct);
        var incident = new Incident
        {
            TournamentId = tournamentId, SeasonId = r.SeasonId, MatchId = r.MatchId, GameId = r.GameId, AttemptId = r.AttemptId,
            RelatedTeamId = r.RelatedTeamId, RelatedPlayerId = r.RelatedPlayerId, IncidentType = r.IncidentType, Severity = r.Severity,
            Description = Guard.NotBlank(r.Description, "description", 4000), StartedAt = r.StartedAt ?? clock.UtcNow,
            EvidenceJson = JsonSerializer.Serialize(r.Evidence ?? [], Json.Options), ReportedBy = currentUser.RequireUserId(), Status = IncidentStatus.Open,
        };
        db.Set<Incident>().Add(incident);
        audit.Log(AuditActions.Incident, nameof(Incident), incident.Id, null, ToDto(incident), scope: new AuditScope(tournamentId, r.MatchId, r.GameId));
        await scope.NotifyMatchAsync(r.MatchId, NotificationCategory.Incident, "notifications.incident.opened", new { type = r.IncidentType.ToString() }, false, ct);
        await db.SaveChangesAsync(ct);
        return ToDto(incident);
    }

    public async Task<IncidentDto> UpdateAsync(Guid id, IncidentUpdateRequest r, CancellationToken ct)
    {
        var incident = await GetAsync(id, ct);
        var old = ToDto(incident);
        incident.Severity = r.Severity;
        incident.Description = Guard.NotBlank(r.Description, "description", 4000);
        if (r.Evidence is not null) incident.EvidenceJson = JsonSerializer.Serialize(r.Evidence, Json.Options);
        audit.Log(AuditActions.Incident, nameof(Incident), incident.Id, old, ToDto(incident), scope: new AuditScope(incident.TournamentId, incident.MatchId, incident.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(incident);
    }

    public async Task<IncidentDto> ChangeStatusAsync(Guid id, IncidentStatusRequest r, CancellationToken ct)
    {
        var incident = await GetAsync(id, ct);
        if (!Transitions[incident.Status].Contains(r.Status))
            throw new BusinessRuleException(DisciplineErrors.IncidentInvalidTransition, new Dictionary<string, object?> { ["from"] = incident.Status.ToString(), ["to"] = r.Status.ToString() });
        var old = incident.Status;
        incident.Status = r.Status;
        if (r.Status == IncidentStatus.Resolved)
        {
            incident.ResolvedAt = clock.UtcNow;
            incident.ResolvedBy = currentUser.UserId;
            incident.ResolutionNotes = Guard.NotBlank(r.ResolutionNotes, "resolutionNotes", 4000);
        }
        else if (r.Status == IncidentStatus.InProgress && old == IncidentStatus.Resolved)
        {
            incident.ResolvedAt = null;
            incident.ResolvedBy = null;
        }
        audit.Log(AuditActions.Incident, nameof(Incident), incident.Id, new { status = old.ToString() }, new { status = r.Status.ToString() }, r.ResolutionNotes,
            new AuditScope(incident.TournamentId, incident.MatchId, incident.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(incident);
    }

    private async Task<Incident> GetAsync(Guid id, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.IncidentsManage);
        var incident = await db.Set<Incident>().FirstOrDefaultAsync(i => i.Id == id, ct) ?? throw new NotFoundException(DisciplineErrors.IncidentNotFound);
        if (!await scope.CanAccessTournamentAsync(incident.TournamentId, ct)) throw new ForbiddenException();
        return incident;
    }

    private static IncidentDto ToDto(Incident i) => new(i.Id, i.TournamentId, i.SeasonId, i.MatchId, i.GameId, i.AttemptId, i.RelatedTeamId, i.RelatedPlayerId,
        i.IncidentType.ToString(), i.Severity.ToString(), i.Description, i.StartedAt, i.ResolvedAt, i.DurationSeconds, Json.Evidence(i.EvidenceJson),
        i.ReportedBy, i.ResolvedBy, i.ResolutionNotes, i.Status.ToString(), i.CreatedAt);
}

// ====================================================================== Violations (§31.1)

public sealed record ViolationRequest(Guid SeasonId, Guid? StageId, Guid? MatchId, Guid? GameId, Guid? TeamId, Guid? PlayerId, string ViolationType,
    string? RuleReference, string Description, IncidentSeverity Severity, IReadOnlyList<string>? Evidence);
public sealed record ViolationStatusRequest(ViolationStatus Status, string Reason);
public sealed record ViolationDto(Guid Id, Guid TournamentId, Guid SeasonId, Guid? StageId, Guid? MatchId, Guid? GameId, Guid? TeamId, Guid? PlayerId,
    string ViolationType, string? RuleReference, string Description, string Severity, IReadOnlyList<string> Evidence, Guid ReportedBy, DateTime ReportedAt, string Status);

public sealed class ViolationService(AmosDbContext db, DisciplineScope scope, IAuditLogger audit, ICurrentUser currentUser, IClock clock)
{
    public async Task<IReadOnlyList<ViolationDto>> ListAsync(Guid? seasonId, Guid? matchId, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.ViolationsRecord);
        var q = db.Set<Violation>().AsNoTracking();
        if (seasonId is { } s) q = q.Where(v => v.SeasonId == s);
        if (matchId is { } m) q = q.Where(v => v.MatchId == m);
        var list = await q.OrderByDescending(v => v.ReportedAt).Take(500).ToListAsync(ct);
        var visible = new List<Violation>();
        foreach (var v in list) if (await scope.CanAccessTournamentAsync(v.TournamentId, ct)) visible.Add(v);
        return visible.Select(ToDto).ToList();
    }

    public async Task<ViolationDto> CreateAsync(ViolationRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.ViolationsRecord);
        var tournamentId = await scope.ValidateAsync(r.SeasonId, r.MatchId, r.GameId, ct);
        var v = new Violation
        {
            TournamentId = tournamentId, SeasonId = r.SeasonId, StageId = r.StageId, MatchId = r.MatchId, GameId = r.GameId, TeamId = r.TeamId, PlayerId = r.PlayerId,
            ViolationType = Guard.NotBlank(r.ViolationType, "violationType", 128), RuleReference = Guard.Optional(r.RuleReference, "ruleReference", 256),
            Description = Guard.NotBlank(r.Description, "description", 4000), Severity = r.Severity,
            EvidenceJson = JsonSerializer.Serialize(r.Evidence ?? [], Json.Options), ReportedBy = currentUser.RequireUserId(), ReportedAt = clock.UtcNow, Status = ViolationStatus.Open,
        };
        db.Set<Violation>().Add(v);
        audit.Log(AuditActions.Violation, nameof(Violation), v.Id, null, ToDto(v), scope: new AuditScope(tournamentId, r.MatchId, r.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(v);
    }

    public async Task<ViolationDto> ChangeStatusAsync(Guid id, ViolationStatusRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var reason = Guard.Reason(r.Reason);
        var v = await db.Set<Violation>().FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw new NotFoundException(DisciplineErrors.ViolationNotFound);
        var old = v.Status;
        v.Status = r.Status;
        audit.Log(AuditActions.Violation, nameof(Violation), v.Id, new { status = old.ToString() }, new { status = r.Status.ToString() }, reason, new AuditScope(v.TournamentId, v.MatchId, v.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(v);
    }

    private static ViolationDto ToDto(Violation v) => new(v.Id, v.TournamentId, v.SeasonId, v.StageId, v.MatchId, v.GameId, v.TeamId, v.PlayerId,
        v.ViolationType, v.RuleReference, v.Description, v.Severity.ToString(), Json.Evidence(v.EvidenceJson), v.ReportedBy, v.ReportedAt, v.Status.ToString());
}

// ====================================================================== Shared scope helper

/// <summary>Tournament scope and assignment checks for discipline records (Referees only on assigned tournaments).</summary>
public sealed class DisciplineScope(
    AmosDbContext db,
    ITournamentDirectory tournaments,
    IMatchResultService matches,
    MatchAccess matchAccess,
    ICurrentUser currentUser)
{
    public async Task<bool> CanAccessTournamentAsync(Guid tournamentId, CancellationToken ct) =>
        currentUser is SystemUser || currentUser.IsLeadOrAdmin() || await tournaments.IsRefereeAssignedAsync(currentUser.RequireUserId(), tournamentId, ct);

    /// <summary>Validates that match/game belong to the season; returns the tournament id.</summary>
    public async Task<Guid> ValidateAsync(Guid seasonId, Guid? matchId, Guid? gameId, CancellationToken ct)
    {
        var season = await tournaments.GetSeasonAsync(seasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        if (matchId is { } mid)
        {
            var m = await matches.GetScopeAsync(mid, ct) ?? throw new NotFoundException(MatchErrors.MatchNotFound);
            if (m.SeasonId != seasonId) throw new BusinessRuleException(DisciplineErrors.ScopeInvalid);
            if (gameId is { } gid && !await db.Set<Game>().AnyAsync(g => g.Id == gid && g.MatchId == mid, ct)) throw new BusinessRuleException(DisciplineErrors.ScopeInvalid);
        }
        else if (gameId is not null) throw new BusinessRuleException(DisciplineErrors.ScopeInvalid);
        if (!await CanAccessTournamentAsync(season.TournamentId, ct)) throw new ForbiddenException();
        return season.TournamentId;
    }

    public async Task NotifyMatchAsync(Guid? matchId, NotificationCategory category, string key, object? parameters, bool obsAck, CancellationToken ct)
    {
        if (matchId is not { } mid) return;
        var match = await matchAccess.GetMatchAsync(mid, ct);
        if (!match.IsActive && match.Status != MatchStatus.Completed) return;
        await matchAccess.NotifyAsync(match, category, obsAck ? NotificationSeverity.Critical : NotificationSeverity.Important, key, parameters, obsAck, match.IsActive, ct);
        matchAccess.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = mid, reason = "discipline" });
    }
}
