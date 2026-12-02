using Amos.Modules.Competition.Domain.Engine;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record PointAdjustmentRequest(Guid TeamId, Guid? StageId, decimal Points, string Reason);
public sealed record PointAdjustmentDto(Guid Id, Guid SeasonId, Guid? StageId, TeamRef Team, decimal Points, string Reason, Guid? CreatedBy,
    DateTime CreatedAt, DateTime? RevokedAt, Guid? RevokedBy, string? RevokeReason);

public sealed record StageCompetitionSettingsDto(Guid StageId, bool AutoProgression, int? QualifiedCount, DateTime? UpdatedAt, Guid? UpdatedBy,
    int? SwissWinsToAdvance = null, int? SwissLossesToEliminate = null, int? SwissDecisiveBestOf = null,
    IReadOnlyDictionary<string, int>? BracketBestOf = null);
/// <param name="SwissWinsToAdvance">Swiss "first to N wins" (null = no limit).</param>
/// <param name="SwissLossesToEliminate">Swiss "N losses eliminated" (null = no limit).</param>
/// <param name="SwissDecisiveBestOf">Best Of suggested for decisive Swiss pairings.</param>
/// <param name="BracketBestOf">Best Of per bracket round key (UB-R1, LB-R1, GF, R1…).</param>
public sealed record StageCompetitionSettingsRequest(bool AutoProgression, int? QualifiedCount, string Reason,
    int? SwissWinsToAdvance = null, int? SwissLossesToEliminate = null, int? SwissDecisiveBestOf = null,
    IReadOnlyDictionary<string, int>? BracketBestOf = null);

/// <summary>
/// Ranking Point Adjustments (§32, §34): stored separately from results and penalty deductions, reasoned,
/// audited, revoked (never deleted). Affected persisted standings are recalculated in the same transaction.
/// </summary>
public sealed class RankingAdjustmentService(
    AmosDbContext db,
    CompetitionAccess access,
    StandingsService standings,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    public const decimal MaxAbsolutePoints = 1000m;

    public async Task<IReadOnlyList<PointAdjustmentDto>> ListAsync(Guid seasonId, CancellationToken ct)
    {
        var season = await access.SeasonAsync(seasonId, ct);
        await access.EnsureCanViewAsync(season.TournamentId, ct);
        var rows = await db.Set<RankingPointAdjustment>().AsNoTracking().Where(a => a.SeasonId == seasonId).OrderByDescending(a => a.CreatedAt).ToListAsync(ct);
        var teams = await access.TeamsAsync(rows.Select(r => r.TeamId), ct);
        return rows.Select(a => ToDto(a, teams)).ToList();
    }

    public async Task<PointAdjustmentDto> CreateAsync(Guid seasonId, PointAdjustmentRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsAdjustPoints);
        var reason = Guard.Reason(r.Reason);
        if (r.Points == 0 || Math.Abs(r.Points) > MaxAbsolutePoints || decimal.Round(r.Points, 4) != r.Points)
            throw new ValidationException(CompetitionErrors.AdjustmentPointsInvalid);
        var season = await access.SeasonAsync(seasonId, ct);
        if (!await db.Set<SeasonTeam>().AnyAsync(x => x.SeasonId == seasonId && x.TeamId == r.TeamId, ct))
            throw new BusinessRuleException(TournamentErrors.TeamNotInSeason);
        if (r.StageId is { } stageId && !await db.Set<Stage>().AnyAsync(s => s.Id == stageId && s.SeasonId == seasonId, ct))
            throw new BusinessRuleException(TournamentErrors.StageNotInSeason);

        var adjustment = new RankingPointAdjustment
        {
            TournamentId = season.TournamentId, SeasonId = seasonId, StageId = r.StageId, TeamId = r.TeamId, Points = r.Points,
            Reason = reason, CreatedBy = currentUser.UserId,
        };
        db.Set<RankingPointAdjustment>().Add(adjustment);
        audit.Log(AuditActions.RankingPointAdjustment, nameof(RankingPointAdjustment), adjustment.Id, null,
            new { r.TeamId, r.StageId, r.Points }, reason, new AuditScope(season.TournamentId));

        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            await standings.RecalculateSeasonTablesAsync(seasonId, r.StageId, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
        return ToDto(adjustment, await access.TeamsAsync([r.TeamId], ct));
    }

    public async Task<PointAdjustmentDto> RevokeAsync(Guid adjustmentId, string reason, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsAdjustPoints);
        reason = Guard.Reason(reason);
        var adjustment = await db.Set<RankingPointAdjustment>().FirstOrDefaultAsync(a => a.Id == adjustmentId, ct)
                         ?? throw new NotFoundException(CompetitionErrors.AdjustmentNotFound);
        if (adjustment.RevokedAt is not null) throw new BusinessRuleException(CompetitionErrors.AdjustmentAlreadyRevoked);
        adjustment.RevokedAt = clock.UtcNow;
        adjustment.RevokedBy = currentUser.UserId;
        adjustment.RevokeReason = reason;
        audit.Log(AuditActions.RankingPointAdjustment, nameof(RankingPointAdjustment), adjustment.Id,
            new { adjustment.TeamId, adjustment.StageId, adjustment.Points, Revoked = false }, new { Revoked = true }, reason, new AuditScope(adjustment.TournamentId));

        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            await standings.RecalculateSeasonTablesAsync(adjustment.SeasonId, adjustment.StageId, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
        return ToDto(adjustment, await access.TeamsAsync([adjustment.TeamId], ct));
    }

    // ------------------------------------------------------------------ stage competition settings
    public async Task<StageCompetitionSettingsDto> GetStageSettingsAsync(Guid stageId, CancellationToken ct)
    {
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        await access.EnsureCanViewAsync(season.TournamentId, ct);
        var s = await access.StageSettingsAsync(stageId, ct);
        return ToSettingsDto(stageId, s);
    }

    private static StageCompetitionSettingsDto ToSettingsDto(Guid stageId, StageCompetitionSettings? s) =>
        new(stageId, s?.AutoProgression ?? false, s?.QualifiedCount, s?.UpdatedAt, s?.UpdatedBy, s?.SwissWinsToAdvance, s?.SwissLossesToEliminate,
            s?.SwissDecisiveBestOf, s is null ? null : FormatRules.ParseBracketBestOf(s.BracketBestOfJson));

    public async Task<StageCompetitionSettingsDto> UpdateStageSettingsAsync(Guid stageId, StageCompetitionSettingsRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        if (r.QualifiedCount is < 0 or > 1024) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "qualifiedCount" });
        if (r.SwissWinsToAdvance is < 1 or > 20) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "swissWinsToAdvance" });
        if (r.SwissLossesToEliminate is < 1 or > 20) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "swissLossesToEliminate" });
        if (!FormatRules.IsValidBestOf(r.SwissDecisiveBestOf)) throw new ValidationException(ErrorCodes.FieldInvalid, new Dictionary<string, object?> { ["field"] = "swissDecisiveBestOf" });
        if (!FormatRules.IsValidBracketBestOf(r.BracketBestOf)) throw new ValidationException(CompetitionErrors.BracketBestOfInvalid);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var s = await db.Set<StageCompetitionSettings>().FirstOrDefaultAsync(x => x.StageId == stageId, ct);
        var old = s is null ? null : new { s.AutoProgression, s.QualifiedCount, s.SwissWinsToAdvance, s.SwissLossesToEliminate, s.SwissDecisiveBestOf, s.BracketBestOfJson };
        if (s is null)
        {
            s = new StageCompetitionSettings { StageId = stageId };
            db.Set<StageCompetitionSettings>().Add(s);
        }
        s.AutoProgression = r.AutoProgression;
        s.QualifiedCount = r.QualifiedCount;
        s.SwissWinsToAdvance = r.SwissWinsToAdvance;
        s.SwissLossesToEliminate = r.SwissLossesToEliminate;
        s.SwissDecisiveBestOf = r.SwissDecisiveBestOf;
        s.BracketBestOfJson = r.BracketBestOf is { Count: > 0 } map ? System.Text.Json.JsonSerializer.Serialize(map) : null;
        s.UpdatedAt = clock.UtcNow;
        s.UpdatedBy = currentUser.UserId;
        audit.Log(AuditActions.RankingConfiguration, nameof(StageCompetitionSettings), stageId, old, new { r.AutoProgression, r.QualifiedCount, r.SwissWinsToAdvance, r.SwissLossesToEliminate, r.SwissDecisiveBestOf, r.BracketBestOf }, reason,
            new AuditScope(season.TournamentId));

        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            // Qualification rule changed: refresh automatic qualification of this stage's tables.
            var tables = await db.Set<StandingsTable>().Where(t => t.StageId == stageId).ToListAsync(ct);
            foreach (var table in tables) await standings.RecalculateTableAsync(table, await standings.EntriesAsync(table.Id, true, ct), ct);
            await db.SaveChangesAsync(ct);
        }, ct);
        return ToSettingsDto(stageId, s);
    }

    private static PointAdjustmentDto ToDto(RankingPointAdjustment a, IReadOnlyDictionary<Guid, TeamInfo> teams) =>
        new(a.Id, a.SeasonId, a.StageId, TeamRef.Of(a.TeamId, teams), a.Points, a.Reason, a.CreatedBy, a.CreatedAt, a.RevokedAt, a.RevokedBy, a.RevokeReason);
}
