using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Standings;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record StandingRowDto(
    Guid TeamId, TeamRef Team,
    int MatchesPlayed, int MatchesWon, int MatchesLost, int GamesWon, int GamesLost, int GameDifference,
    decimal BasePoints, decimal DeductionPoints, decimal AdjustmentPoints, decimal RankingPoints,
    int? TowersDestroyed, int? TowersLost, int? TowerDifference, bool TowerDataComplete, bool IsDisqualified,
    int CalculatedRank, int? ManualRank, string? ManualRankReason, int EffectiveRank, int? OfficialRank, bool OfficialRankIsManual,
    bool RankWarning, bool IsPendingTieBreak, int? TieGroup,
    string QualificationStatus, string QualificationSource, string? QualificationReason,
    RankingExplanation? Explanation);

public sealed record StandingsTableDto(
    Guid? Id, bool IsPersisted, Guid TournamentId, Guid SeasonId, Guid? StageId, Guid? GroupId, int Version,
    DateTime? CalculatedAt, bool IsPublished, int PublishedVersion, DateTime? PublishedAt,
    bool TowerDataComplete, bool HasPendingTieBreak, bool HasRankWarning, bool ScopeCompleted,
    RankingSettings? Ranking, IReadOnlyList<StandingsWarning> Warnings, IReadOnlyList<StandingRowDto> Rows);

public sealed record ManualRankItem(Guid TeamId, int? ManualRank);
public sealed record ManualRankingRequest(IReadOnlyList<ManualRankItem> Ranks, string Reason, bool Preview = false, int? ExpectedVersion = null);
public sealed record RankImpact(Guid TeamId, int CalculatedRank, int? PreviousManualRank, int? NewManualRank, int PreviousEffectiveRank,
    int NewEffectiveRank, string PreviousQualification, string ProjectedQualification);
public sealed record RankingChangeResult(bool Applied, StandingsTableDto Table, IReadOnlyList<RankImpact> Impact, IReadOnlyList<string> Warnings);

public sealed record RestoreAutomaticRankRequest(IReadOnlyList<Guid>? TeamIds, string Reason, int? ExpectedVersion = null);
public sealed record PublishStandingsRequest(string? Reason, bool AllowPendingTieBreak = false, int? ExpectedVersion = null);
public sealed record QualificationItem(Guid TeamId, QualificationStatus Status);
public sealed record QualificationRequest(IReadOnlyList<QualificationItem> Items, string Reason, int? ExpectedVersion = null);
public sealed record RestoreQualificationRequest(IReadOnlyList<Guid>? TeamIds, string Reason);
public sealed record TieBreakMatchRequest(Guid TeamAId, Guid TeamBId, int? BestOf, string Reason);
public sealed record PublicationDto(Guid Id, int Version, DateTime PublishedAt, Guid? PublishedBy, bool IsAutomatic, string? Reason, JsonElement Rows);
public sealed record PublishedRow(Guid TeamId, int OfficialRank, bool IsManual, int CalculatedRank, decimal RankingPoints, int MatchesWon, int GameDifference, string QualificationStatus);

/// <summary>
/// Standings, Manual Ranking, publication and qualification (§32–§34). Calculated values are refreshed by
/// recalculation; manual and published decisions only change through explicit, reasoned, audited actions.
/// </summary>
public sealed class StandingsService(
    AmosDbContext db,
    StandingsDataLoader loader,
    CompetitionAccess access,
    CompetitionMatchFactory matchFactory,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    IRealtimePublisher realtime)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    // ------------------------------------------------------------------ queries
    /// <summary>Persisted table of the scope, or a live (not persisted) calculation when none exists yet.</summary>
    public async Task<StandingsTableDto> GetAsync(StandingsScope scope, CancellationToken ct)
    {
        var table = await FindTableAsync(scope, tracked: false, ct);
        if (table is not null)
        {
            await access.EnsureCanViewAsync(table.TournamentId, ct);
            return await ToDtoAsync(table, await EntriesAsync(table.Id, false, ct), ct);
        }

        var data = await loader.LoadAsync(scope, ct);
        await access.EnsureCanViewAsync(data.Season.TournamentId, ct);
        var result = StandingsCalculator.Calculate(data.Input);
        var transient = new StandingsTable
        {
            TournamentId = data.Season.TournamentId, SeasonId = scope.SeasonId, StageId = scope.StageId, GroupId = scope.GroupId,
            CalculatedAt = clock.UtcNow, ScopeCompleted = data.ScopeCompleted, TowerDataComplete = result.TowerDataComplete,
            HasPendingTieBreak = result.HasPendingTieBreak,
            RankingSettingsJson = SettingsJson.Serialize(data.Ranking),
            WarningsJson = JsonSerializer.Serialize(data.Warnings.Concat(result.Warnings), JsonOptions),
        };
        var entries = new List<StandingEntry>();
        StandingsRanking.ApplyCalculation(Guid.Empty, entries, result);
        return await ToDtoAsync(transient, entries, ct, persisted: false);
    }

    public async Task<StandingsTableDto> GetByIdAsync(Guid tableId, CancellationToken ct)
    {
        var table = await TableAsync(tableId, tracked: false, ct);
        await access.EnsureCanViewAsync(table.TournamentId, ct);
        return await ToDtoAsync(table, await EntriesAsync(tableId, false, ct), ct);
    }

    public async Task<IReadOnlyList<PublicationDto>> ListPublicationsAsync(Guid tableId, CancellationToken ct)
    {
        var table = await TableAsync(tableId, tracked: false, ct);
        await access.EnsureCanViewAsync(table.TournamentId, ct);
        var rows = await db.Set<StandingsPublication>().AsNoTracking().Where(p => p.TableId == tableId).OrderByDescending(p => p.Version).ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    public async Task<PublicationDto> GetPublicationAsync(Guid tableId, int version, CancellationToken ct)
    {
        var table = await TableAsync(tableId, tracked: false, ct);
        await access.EnsureCanViewAsync(table.TournamentId, ct);
        var p = await db.Set<StandingsPublication>().AsNoTracking().FirstOrDefaultAsync(x => x.TableId == tableId && x.Version == version, ct)
                ?? throw new NotFoundException(CompetitionErrors.PublicationNotFound);
        return ToDto(p);
    }

    // ------------------------------------------------------------------ recalculation
    /// <summary>Creates (if needed) and recalculates the persisted table of a scope.</summary>
    public async Task<StandingsTableDto> RecalculateAsync(StandingsScope scope, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        // The background worker may recalculate the same table at the same moment (after a result change).
        // Recalculation is idempotent, so one retry on a concurrency conflict is safe.
        for (var attempt = 1; ; attempt++)
        {
            var (table, entries) = await RecalculateScopeAsync(scope, createIfMissing: true, ct);
            try
            {
                await db.SaveChangesAsync(ct);
                return await ToDtoAsync(table!, entries, ct);
            }
            catch (Exception ex) when (attempt < 3 && (ex is ConflictException || ex is DbUpdateException du && du.IsUniqueViolation()))
            {
                db.ChangeTracker.Clear();
                await Task.Delay(100 * attempt, ct);
            }
            catch (DbUpdateException ex) when (ex.IsUniqueViolation())
            {
                throw new ConflictException(ErrorCodes.ConcurrencyConflict);
            }
        }
    }

    /// <summary>Recalculates (and optionally creates) a table; changes are left in the unit of work.</summary>
    internal async Task<(StandingsTable? Table, List<StandingEntry> Entries)> RecalculateScopeAsync(StandingsScope scope, bool createIfMissing, CancellationToken ct)
    {
        var table = await FindTableAsync(scope, tracked: true, ct);
        if (table is null)
        {
            if (!createIfMissing) return (null, []);
            var season = await access.SeasonAsync(scope.SeasonId, ct);
            table = new StandingsTable { TournamentId = season.TournamentId, SeasonId = scope.SeasonId, StageId = scope.StageId, GroupId = scope.GroupId };
            db.Set<StandingsTable>().Add(table);
        }
        var entries = await EntriesAsync(table.Id, true, ct);
        await RecalculateTableAsync(table, entries, ct);
        return (table, entries);
    }

    internal async Task RecalculateTableAsync(StandingsTable table, List<StandingEntry> entries, CancellationToken ct)
    {
        var scope = new StandingsScope(table.SeasonId, table.StageId, table.GroupId);
        var data = await loader.LoadAsync(scope, ct);
        var result = StandingsCalculator.Calculate(data.Input);
        var merge = StandingsRanking.ApplyCalculation(table.Id, entries, result);
        db.Set<StandingEntry>().AddRange(merge.Added);
        db.Set<StandingEntry>().RemoveRange(merge.Removed);

        table.CalculatedAt = clock.UtcNow;
        table.RankingSettingsJson = SettingsJson.Serialize(data.Ranking);
        table.WarningsJson = JsonSerializer.Serialize(data.Warnings.Concat(result.Warnings), JsonOptions);
        table.TowerDataComplete = result.TowerDataComplete;
        table.HasPendingTieBreak = result.HasPendingTieBreak;
        table.ScopeCompleted = data.ScopeCompleted;

        var settings = await access.StageSettingsAsync(table.StageId, ct);
        StandingsRanking.ApplyAutomaticQualification(entries, settings?.QualifiedCount, table.ScopeCompleted);

        // Automatic mode publishes the automatic ranking only while nothing in the table is manual (§7.3, §34).
        if (data.Season.ManagementMode == ManagementMode.Automatic && StandingsRanking.CanAutoPublish(entries)
            && (!table.IsPublished || entries.Any(e => e.OfficialRank != e.CalculatedRank)))
            PublishCore(table, entries, reason: null, automatic: true);

        table.HasRankWarning = entries.Any(e => e.RankWarning);
        table.Version++;

        var payload = new { tableId = table.Id, table.SeasonId, table.StageId, table.GroupId, table.Version };
        realtime.Publish(CompetitionEvents.StandingsUpdated, payload, RealtimeGroups.Operations);
        if (merge.NewPendingTieGroups.Count > 0)
        {
            var groups = merge.NewPendingTieGroups.Select(g => new { tieGroup = g, teamIds = entries.Where(e => e.TieGroup == g).Select(e => e.TeamId).ToList() }).ToList();
            realtime.Publish(CompetitionEvents.PendingTieBreak, new { tableId = table.Id, table.SeasonId, table.StageId, table.GroupId, groups },
                RealtimeGroups.Role(Roles.RefereeLead), RealtimeGroups.Role(Roles.Admin));
        }
        if (merge.CalculatedRankChanged.Count > 0 && (table.IsPublished || entries.Any(e => e.ManualRank is not null)))
            realtime.Publish(CompetitionEvents.CalculatedRankChanged, new { tableId = table.Id, teamIds = merge.CalculatedRankChanged },
                RealtimeGroups.Role(Roles.RefereeLead), RealtimeGroups.Role(Roles.Admin));
    }

    /// <summary>
    /// Recalculates persisted tables affected by an adjustment / deduction: <paramref name="stageId"/> null
    /// affects every table of the season, otherwise the season table and the tables of that stage.
    /// </summary>
    internal async Task RecalculateSeasonTablesAsync(Guid seasonId, Guid? stageId, CancellationToken ct)
    {
        var tables = await db.Set<StandingsTable>()
            .Where(t => t.SeasonId == seasonId && (stageId == null || t.StageId == null || t.StageId == stageId))
            .ToListAsync(ct);
        foreach (var table in tables) await RecalculateTableAsync(table, await EntriesAsync(table.Id, true, ct), ct);
    }

    /// <summary>Recalculates the persisted tables whose scope contains a match (season, its stage, its group).</summary>
    internal async Task RecalculateTablesForMatchAsync(Guid seasonId, Guid? stageId, Guid? groupId, CancellationToken ct)
    {
        var tables = await db.Set<StandingsTable>()
            .Where(t => t.SeasonId == seasonId
                        && (t.StageId == null || (stageId != null && t.StageId == stageId && (t.GroupId == null || t.GroupId == groupId))))
            .ToListAsync(ct);
        foreach (var table in tables) await RecalculateTableAsync(table, await EntriesAsync(table.Id, true, ct), ct);
    }

    /// <summary>Creates an empty table for the scope when missing (filled by the next recalculation).</summary>
    internal async Task EnsureTableAsync(StandingsScope scope, CancellationToken ct)
    {
        if (await FindTableAsync(scope, tracked: true, ct) is not null) return;
        var season = await access.SeasonAsync(scope.SeasonId, ct);
        db.Set<StandingsTable>().Add(new StandingsTable { TournamentId = season.TournamentId, SeasonId = scope.SeasonId, StageId = scope.StageId, GroupId = scope.GroupId });
    }

    // ------------------------------------------------------------------ manual ranking (§34)
    public async Task<RankingChangeResult> SetManualRanksAsync(Guid tableId, ManualRankingRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsManualRank);
        var reason = Guard.Reason(r.Reason);
        if (r.Ranks is not { Count: > 0 }) throw new ValidationException(CompetitionErrors.ManualRankEmpty);
        var table = await TableAsync(tableId, tracked: true, ct);
        EnsureVersion(table, r.ExpectedVersion);
        var entries = await EntriesAsync(tableId, true, ct);
        var byTeam = entries.ToDictionary(e => e.TeamId);
        if (r.Ranks.Select(x => x.TeamId).Distinct().Count() != r.Ranks.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        foreach (var item in r.Ranks)
        {
            if (!byTeam.ContainsKey(item.TeamId)) throw new BusinessRuleException(CompetitionErrors.StandingsTeamNotInTable, new Dictionary<string, object?> { ["teamId"] = item.TeamId });
            if (item.ManualRank is { } rank && (rank < 1 || rank > entries.Count))
                throw new BusinessRuleException(CompetitionErrors.ManualRankOutOfRange, new Dictionary<string, object?> { ["max"] = entries.Count });
        }

        var before = Snapshot(entries);
        var beforeEffective = StandingsRanking.EffectiveRanks(entries);
        foreach (var item in r.Ranks)
        {
            var e = byTeam[item.TeamId];
            e.ManualRank = item.ManualRank;
            e.ManualRankReason = item.ManualRank is null ? null : reason;
            e.ManualRankAt = item.ManualRank is null ? null : clock.UtcNow;
            e.ManualRankBy = item.ManualRank is null ? null : currentUser.UserId;
        }
        var manualRanks = entries.Where(e => e.ManualRank is not null).Select(e => e.ManualRank!.Value).ToList();
        if (manualRanks.Distinct().Count() != manualRanks.Count) throw new BusinessRuleException(CompetitionErrors.ManualRankDuplicate);

        return await FinishRankingChangeAsync(table, entries, before, beforeEffective, r.Preview, reason, AuditActions.ManualRanking, ct);
    }

    public async Task<RankingChangeResult> RestoreAutomaticRankAsync(Guid tableId, RestoreAutomaticRankRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsRestoreAutomaticRank);
        var reason = Guard.Reason(r.Reason);
        var table = await TableAsync(tableId, tracked: true, ct);
        EnsureVersion(table, r.ExpectedVersion);
        var entries = await EntriesAsync(tableId, true, ct);
        var targets = r.TeamIds is { Count: > 0 } ids ? entries.Where(e => ids.Contains(e.TeamId)).ToList() : entries;
        if (r.TeamIds is { Count: > 0 } && targets.Count != r.TeamIds.Distinct().Count()) throw new BusinessRuleException(CompetitionErrors.StandingsTeamNotInTable);

        var before = Snapshot(entries);
        var beforeEffective = StandingsRanking.EffectiveRanks(entries);
        foreach (var e in targets)
        {
            e.ManualRank = null;
            e.ManualRankReason = null;
            e.ManualRankAt = null;
            e.ManualRankBy = null;
        }
        return await FinishRankingChangeAsync(table, entries, before, beforeEffective, preview: false, reason, AuditActions.ManualRanking, ct);
    }

    private async Task<RankingChangeResult> FinishRankingChangeAsync(StandingsTable table, List<StandingEntry> entries, List<EntrySnapshot> before,
        IReadOnlyDictionary<Guid, int> beforeEffective, bool preview, string reason, string auditAction, CancellationToken ct)
    {
        var previousQualification = entries.ToDictionary(e => e.TeamId, e => e.QualificationStatus);
        var previousManual = before.ToDictionary(s => s.TeamId, s => s.ManualRank);
        StandingsRanking.RefreshWarnings(entries);
        var settings = await access.StageSettingsAsync(table.StageId, ct);
        StandingsRanking.ApplyAutomaticQualification(entries, settings?.QualifiedCount, table.ScopeCompleted);
        var effective = StandingsRanking.EffectiveRanks(entries);

        var impact = entries.OrderBy(e => effective[e.TeamId]).Select(e => new RankImpact(e.TeamId, e.CalculatedRank, previousManual.GetValueOrDefault(e.TeamId),
            e.ManualRank, beforeEffective[e.TeamId], effective[e.TeamId], previousQualification[e.TeamId].ToString(), e.QualificationStatus.ToString())).ToList();
        var warnings = await ImpactWarningsAsync(table, impact, ct);

        if (preview)
        {
            var dto = await ToDtoAsync(table, entries, ct);
            db.ChangeTracker.Clear();
            return new RankingChangeResult(false, dto, impact, warnings);
        }

        table.HasRankWarning = entries.Any(e => e.RankWarning);
        table.Version++;
        audit.Log(auditAction, nameof(StandingsTable), table.Id, before, Snapshot(entries), reason, new AuditScope(table.TournamentId));
        realtime.Publish(CompetitionEvents.StandingsUpdated, new { tableId = table.Id, table.SeasonId, table.StageId, table.GroupId, table.Version }, RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
        return new RankingChangeResult(true, await ToDtoAsync(table, entries, ct), impact, warnings);
    }

    /// <summary>§34 "check impact on Bracket and Qualification".</summary>
    private async Task<IReadOnlyList<string>> ImpactWarningsAsync(StandingsTable table, IReadOnlyList<RankImpact> impact, CancellationToken ct)
    {
        var warnings = new List<string>();
        if (impact.Any(i => i.PreviousQualification != i.ProjectedQualification)) warnings.Add(CompetitionWarnings.QualificationChanged);
        if (impact.Any(i => i.NewEffectiveRank != i.CalculatedRank)) warnings.Add(CompetitionWarnings.CalculatedRankChanged);
        var order = table.StageId is { } sid
            ? await db.Set<Stage>().Where(s => s.Id == sid).Select(s => (int?)s.Order).FirstOrDefaultAsync(ct)
            : null;
        var laterStages = db.Set<Stage>().Where(s => s.SeasonId == table.SeasonId && (order == null || s.Order > order)).Select(s => s.Id);
        if (await db.Set<BracketNode>().AnyAsync(n => laterStages.Contains(n.StageId) && n.StageId != table.StageId, ct))
            warnings.Add(CompetitionWarnings.BracketExistsInLaterStage);
        return warnings;
    }

    // ------------------------------------------------------------------ publication
    public async Task<StandingsTableDto> PublishAsync(Guid tableId, PublishStandingsRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsPublish);
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        var table = await TableAsync(tableId, tracked: true, ct);
        EnsureVersion(table, r.ExpectedVersion);
        var entries = await EntriesAsync(tableId, true, ct);
        if (!r.AllowPendingTieBreak && entries.Any(e => e.ManualRank is null && e.IsPendingTieBreak))
            throw new BusinessRuleException(CompetitionErrors.PendingTieBreak);

        var before = Snapshot(entries);
        PublishCore(table, entries, reason, automatic: false);
        table.HasRankWarning = entries.Any(e => e.RankWarning);
        table.Version++;
        audit.Log(AuditActions.ManualRanking, nameof(StandingsTable), table.Id, before, Snapshot(entries), reason ?? "Publish", new AuditScope(table.TournamentId));
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(table, entries, ct);
    }

    private void PublishCore(StandingsTable table, List<StandingEntry> entries, string? reason, bool automatic)
    {
        StandingsRanking.Publish(entries);
        table.IsPublished = true;
        table.PublishedVersion++;
        table.PublishedAt = clock.UtcNow;
        table.PublishedBy = automatic ? null : currentUser.UserId;
        var rows = entries.OrderBy(e => e.OfficialRank).Select(e => new PublishedRow(e.TeamId, e.OfficialRank!.Value, e.OfficialRankIsManual,
            e.CalculatedRank, e.RankingPoints, e.MatchesWon, e.GameDifference, e.QualificationStatus.ToString())).ToList();
        db.Set<StandingsPublication>().Add(new StandingsPublication
        {
            TableId = table.Id, Version = table.PublishedVersion, PublishedAt = clock.UtcNow, PublishedBy = table.PublishedBy,
            IsAutomatic = automatic, Reason = reason, SnapshotJson = JsonSerializer.Serialize(rows, JsonOptions),
        });
        if (automatic)
            audit.Log(AuditActions.ManualRanking, nameof(StandingsTable), table.Id, null, rows, "AutomaticPublication", new AuditScope(table.TournamentId));
        realtime.Publish(CompetitionEvents.StandingsPublished, new { tableId = table.Id, table.SeasonId, table.StageId, table.GroupId, version = table.PublishedVersion, automatic },
            RealtimeGroups.Operations);
    }

    // ------------------------------------------------------------------ qualification
    public async Task<StandingsTableDto> SetQualificationAsync(Guid tableId, QualificationRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsManageQualification);
        var reason = Guard.Reason(r.Reason);
        if (r.Items is not { Count: > 0 }) throw new ValidationException(CompetitionErrors.QualificationEmpty);
        if (r.Items.Select(i => i.TeamId).Distinct().Count() != r.Items.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        var table = await TableAsync(tableId, tracked: true, ct);
        EnsureVersion(table, r.ExpectedVersion);
        var entries = await EntriesAsync(tableId, true, ct);
        var byTeam = entries.ToDictionary(e => e.TeamId);
        if (r.Items.Any(i => !byTeam.ContainsKey(i.TeamId))) throw new BusinessRuleException(CompetitionErrors.StandingsTeamNotInTable);

        var before = r.Items.Select(i => new { i.TeamId, Status = byTeam[i.TeamId].QualificationStatus.ToString(), Source = byTeam[i.TeamId].QualificationSource.ToString() }).ToList();
        foreach (var item in r.Items)
        {
            var e = byTeam[item.TeamId];
            e.QualificationStatus = item.Status;
            e.QualificationSource = DecisionSource.Manual;
            e.QualificationReason = reason;
            e.QualificationDecidedAt = clock.UtcNow;
            e.QualificationDecidedBy = currentUser.UserId;
        }
        table.Version++;
        audit.Log(AuditActions.QualificationOverride, nameof(StandingsTable), table.Id, before,
            r.Items.Select(i => new { i.TeamId, Status = i.Status.ToString(), Source = nameof(DecisionSource.Manual) }), reason, new AuditScope(table.TournamentId));
        realtime.Publish(CompetitionEvents.StandingsUpdated, new { tableId = table.Id, table.SeasonId, table.StageId, table.GroupId, table.Version }, RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(table, entries, ct);
    }

    public async Task<StandingsTableDto> RestoreAutomaticQualificationAsync(Guid tableId, RestoreQualificationRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.StandingsManageQualification);
        var reason = Guard.Reason(r.Reason);
        var table = await TableAsync(tableId, tracked: true, ct);
        var entries = await EntriesAsync(tableId, true, ct);
        var targets = r.TeamIds is { Count: > 0 } ids ? entries.Where(e => ids.Contains(e.TeamId)).ToList() : entries;
        var before = targets.Select(e => new { e.TeamId, Status = e.QualificationStatus.ToString(), Source = e.QualificationSource.ToString() }).ToList();
        foreach (var e in targets)
        {
            e.QualificationSource = DecisionSource.Automatic;
            e.QualificationReason = null;
            e.QualificationDecidedAt = null;
            e.QualificationDecidedBy = null;
            e.QualificationStatus = QualificationStatus.Pending;
        }
        var settings = await access.StageSettingsAsync(table.StageId, ct);
        StandingsRanking.ApplyAutomaticQualification(entries, settings?.QualifiedCount, table.ScopeCompleted);
        table.Version++;
        audit.Log(AuditActions.QualificationOverride, nameof(StandingsTable), table.Id, before,
            targets.Select(e => new { e.TeamId, Status = e.QualificationStatus.ToString(), Source = nameof(DecisionSource.Automatic) }), reason, new AuditScope(table.TournamentId));
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(table, entries, ct);
    }

    // ------------------------------------------------------------------ tie-break match (manual only, §33.1)
    public async Task<Guid> CreateTieBreakMatchAsync(Guid tableId, TieBreakMatchRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesCreateTieBreak);
        var reason = Guard.Reason(r.Reason);
        var table = await TableAsync(tableId, tracked: false, ct);
        var entries = await EntriesAsync(tableId, false, ct);
        var a = entries.FirstOrDefault(e => e.TeamId == r.TeamAId);
        var b = entries.FirstOrDefault(e => e.TeamId == r.TeamBId);
        if (a is null || b is null) throw new BusinessRuleException(CompetitionErrors.StandingsTeamNotInTable);
        if (!a.IsPendingTieBreak || !b.IsPendingTieBreak || a.TieGroup != b.TieGroup) throw new BusinessRuleException(CompetitionErrors.TieBreakTeamsNotTied);
        var season = await access.SeasonAsync(table.SeasonId, ct);
        var created = await matchFactory.CreateAsync(season,
            [new NewMatchSpec(r.TeamAId, r.TeamBId, table.StageId, table.GroupId, null, null, null, MatchKind.TieBreak, r.BestOf)], reason, ct);
        await db.SaveChangesAsync(ct);
        return created[0].Id;
    }

    // ------------------------------------------------------------------ helpers
    private Task<StandingsTable?> FindTableAsync(StandingsScope scope, bool tracked, CancellationToken ct)
    {
        var q = tracked ? db.Set<StandingsTable>() : db.Set<StandingsTable>().AsNoTracking();
        return q.FirstOrDefaultAsync(t => t.SeasonId == scope.SeasonId && t.StageId == scope.StageId && t.GroupId == scope.GroupId, ct);
    }

    private async Task<StandingsTable> TableAsync(Guid tableId, bool tracked, CancellationToken ct)
    {
        var q = tracked ? db.Set<StandingsTable>() : db.Set<StandingsTable>().AsNoTracking();
        return await q.FirstOrDefaultAsync(t => t.Id == tableId, ct) ?? throw new NotFoundException(CompetitionErrors.StandingsTableNotFound);
    }

    internal async Task<List<StandingEntry>> EntriesAsync(Guid tableId, bool tracked, CancellationToken ct)
    {
        var q = tracked ? db.Set<StandingEntry>() : db.Set<StandingEntry>().AsNoTracking();
        return await q.Where(e => e.TableId == tableId).ToListAsync(ct);
    }

    private static void EnsureVersion(StandingsTable table, int? expected)
    {
        if (expected is { } v && v != table.Version) throw new ConflictException(ErrorCodes.ConcurrencyConflict, new Dictionary<string, object?> { ["currentVersion"] = table.Version });
    }

    private sealed record EntrySnapshot(Guid TeamId, int CalculatedRank, int? ManualRank, int? OfficialRank, bool OfficialRankIsManual, string QualificationStatus, string QualificationSource);

    private static List<EntrySnapshot> Snapshot(IEnumerable<StandingEntry> entries) =>
        entries.OrderBy(e => e.CalculatedRank).Select(e => new EntrySnapshot(e.TeamId, e.CalculatedRank, e.ManualRank, e.OfficialRank, e.OfficialRankIsManual,
            e.QualificationStatus.ToString(), e.QualificationSource.ToString())).ToList();

    private static PublicationDto ToDto(StandingsPublication p) =>
        new(p.Id, p.Version, p.PublishedAt, p.PublishedBy, p.IsAutomatic, p.Reason, JsonSerializer.Deserialize<JsonElement>(p.SnapshotJson));

    private async Task<StandingsTableDto> ToDtoAsync(StandingsTable t, IReadOnlyCollection<StandingEntry> entries, CancellationToken ct, bool persisted = true)
    {
        var teams = await access.TeamsAsync(entries.Select(e => e.TeamId), ct);
        var effective = StandingsRanking.EffectiveRanks(entries);
        var rows = entries.OrderBy(e => effective[e.TeamId]).ThenBy(e => e.CalculatedRank).Select(e => new StandingRowDto(
            e.TeamId, TeamRef.Of(e.TeamId, teams), e.MatchesPlayed, e.MatchesWon, e.MatchesLost, e.GamesWon, e.GamesLost, e.GameDifference,
            e.BasePoints, e.DeductionPoints, e.AdjustmentPoints, e.RankingPoints, e.TowersDestroyed, e.TowersLost, e.TowerDifference,
            e.TowerDataComplete, e.IsDisqualified, e.CalculatedRank, e.ManualRank, e.ManualRankReason, effective[e.TeamId], e.OfficialRank,
            e.OfficialRankIsManual, e.RankWarning, e.IsPendingTieBreak, e.TieGroup, e.QualificationStatus.ToString(), e.QualificationSource.ToString(),
            e.QualificationReason, JsonSerializer.Deserialize<RankingExplanation>(e.ExplanationJson, JsonOptions))).ToList();
        var warnings = string.IsNullOrEmpty(t.WarningsJson) ? [] : JsonSerializer.Deserialize<List<StandingsWarning>>(t.WarningsJson, JsonOptions) ?? [];
        return new StandingsTableDto(persisted ? t.Id : null, persisted, t.TournamentId, t.SeasonId, t.StageId, t.GroupId, t.Version, t.CalculatedAt,
            t.IsPublished, t.PublishedVersion, t.PublishedAt, t.TowerDataComplete, t.HasPendingTieBreak, entries.Any(e => e.RankWarning), t.ScopeCompleted,
            SettingsJson.Deserialize<RankingSettings>(t.RankingSettingsJson), warnings, rows);
    }
}
