using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record BracketRequest(BracketFormat Format, IReadOnlyList<Guid>? SeedTeamIds, bool CreateMatches = true, string? Reason = null);
public sealed record BracketNodeDto(
    Guid? Id, string Code, string Section, int Round, int Position, int? SeedA, int? SeedB, TeamRef? TeamA, TeamRef? TeamB,
    string? WinnerToCode, string? WinnerToSlot, string? LoserToCode, string? LoserToSlot, string State,
    Guid? MatchId, string? MatchCode, string? MatchStatus, int? TeamAScore, int? TeamBScore, TeamRef? Winner, string? Warning,
    DateTime? ScheduledStartTime = null, int? BestOf = null);
public sealed record BracketDto(Guid StageId, string? Format, bool IsPersisted, bool AutoProgression, IReadOnlyList<BracketNodeDto> Nodes, IReadOnlyList<BracketWarning> Warnings);
public sealed record BracketNodeTeamsRequest(Guid? TeamAId, Guid? TeamBId, string Reason);
public sealed record OptionalReasonRequest(string? Reason);

/// <summary>
/// Elimination brackets (§8): generation from manual seeds (preview, then apply), progression of winners /
/// losers to the next slots, manual slot correction and match creation per node. Automatic progression runs
/// only when the season is in Automatic mode or the stage enables it, and never changes a match that has
/// already started or completed – a warning is raised instead (§7.4).
/// </summary>
public sealed class BracketService(
    AmosDbContext db,
    CompetitionAccess access,
    CompetitionMatchFactory matchFactory,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IRealtimePublisher realtime,
    Amos.Modules.Tournaments.IMatchSettingsResolver settingsResolver)
{
    public async Task<BracketDto> GetAsync(Guid stageId, CancellationToken ct)
    {
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        await access.EnsureCanViewAsync(season.TournamentId, ct);
        var nodes = await db.Set<BracketNode>().AsNoTracking().Where(n => n.StageId == stageId).ToListAsync(ct);
        if (nodes.Count == 0) throw new NotFoundException(CompetitionErrors.BracketNotFound);
        return await ToDtoAsync(stageId, nodes, true, [], ct);
    }

    public async Task<BracketDto> PreviewAsync(Guid stageId, BracketRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var (stage, _, seeds) = await PrepareAsync(stageId, r, ct);
        var nodes = BracketGenerator.Generate(r.Format, seeds, stage.SeasonId, stageId);
        var result = BracketEngine.Propagate(nodes, _ => false);
        return await ToDtoAsync(stageId, nodes, false, result.Warnings, ct);
    }

    public async Task<BracketDto> ApplyAsync(Guid stageId, BracketRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        var (stage, season, seeds) = await PrepareAsync(stageId, r, ct);
        if (await db.Set<BracketNode>().AnyAsync(n => n.StageId == stageId, ct)) throw new ConflictException(CompetitionErrors.BracketAlreadyExists);

        var nodes = BracketGenerator.Generate(r.Format, seeds, stage.SeasonId, stageId);
        BracketEngine.Propagate(nodes, _ => false);
        await db.InTransactionAsync(async () =>
        {
            db.Set<BracketNode>().AddRange(nodes);
            if (r.CreateMatches) await CreateReadyMatchesAsync(season, nodes, reason, ct);
            audit.Log(AuditActions.TournamentConfiguration, "Bracket", stageId, null,
                new { Format = r.Format.ToString(), Seeds = seeds, r.CreateMatches }, reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
        }, ct);
        return await ToDtoAsync(stageId, nodes, true, [], ct);
    }

    /// <summary>Manual progression run (Manual / Hybrid modes): applies completed match results and creates matches for ready nodes.</summary>
    public async Task<BracketDto> ProgressAsync(Guid stageId, OptionalReasonRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var (nodes, warnings) = await db.InTransactionAsync(async () =>
        {
            var outcome = await SyncAsync(season, stageId, createMatches: true, reason, ct);
            await db.SaveChangesAsync(ct);
            return outcome;
        }, ct);
        if (nodes.Count == 0) throw new NotFoundException(CompetitionErrors.BracketNotFound);
        return await ToDtoAsync(stageId, nodes, true, warnings, ct);
    }

    /// <summary>Called by the automation worker after a match result; only acts when automatic progression is enabled.</summary>
    internal async Task OnMatchResultAsync(Match match, SeasonInfo season, CancellationToken ct)
    {
        if (match.StageId is not { } stageId) return;
        if (!await db.Set<BracketNode>().AnyAsync(n => n.StageId == stageId && n.MatchId == match.Id, ct)) return;
        var settings = await access.StageSettingsAsync(stageId, ct);
        if (season.ManagementMode != ManagementMode.Automatic && settings?.AutoProgression != true) return;
        await SyncAsync(season, stageId, createMatches: true, reason: null, ct);
    }

    public async Task<BracketDto> SetNodeTeamsAsync(Guid nodeId, BracketNodeTeamsRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        var node = await db.Set<BracketNode>().FirstOrDefaultAsync(n => n.Id == nodeId, ct) ?? throw new NotFoundException(CompetitionErrors.BracketNodeNotFound);
        var season = await access.SeasonAsync(node.SeasonId, ct);
        if (r.TeamAId is not null && r.TeamAId == r.TeamBId) throw new BusinessRuleException(MatchErrors.TeamsMustDiffer);
        var teamIds = new[] { r.TeamAId, r.TeamBId }.Where(t => t is not null).Select(t => t!.Value).ToList();
        var registered = await db.Set<SeasonTeam>().CountAsync(x => x.SeasonId == node.SeasonId && teamIds.Contains(x.TeamId), ct);
        if (registered != teamIds.Count) throw new BusinessRuleException(TournamentErrors.TeamNotInSeason);
        // Completed results and byes already propagated are corrected through match results, not slot edits.
        if (node.State is BracketNodeState.Completed or BracketNodeState.Bye) throw new BusinessRuleException(CompetitionErrors.BracketNodeLocked);

        Match? match = null;
        if (node.MatchId is { } mid)
        {
            match = await db.Set<Match>().FirstAsync(m => m.Id == mid, ct);
            if (match.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed)) throw new BusinessRuleException(CompetitionErrors.BracketNodeLocked);
            if (r.TeamAId is null || r.TeamBId is null) throw new BusinessRuleException(CompetitionErrors.BracketNodeHasMatch);
        }

        var old = new { node.TeamAId, node.TeamBId };
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == node.StageId).ToListAsync(ct);
        node = nodes.First(n => n.Id == nodeId);
        node.TeamAId = r.TeamAId;
        node.TeamBId = r.TeamBId;
        node.Warning = null;
        if (node.State is BracketNodeState.Void or BracketNodeState.Ready) node.State = BracketNodeState.Pending;
        if (match is not null)
        {
            audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, new { match.TeamAId, match.TeamBId }, new { r.TeamAId, r.TeamBId }, reason,
                new AuditScope(match.TournamentId, match.Id));
            match.TeamAId = r.TeamAId!.Value;
            match.TeamBId = r.TeamBId!.Value;
        }
        audit.Log(AuditActions.TournamentConfiguration, nameof(BracketNode), node.Id, old, new { r.TeamAId, r.TeamBId, node.Code }, reason, new AuditScope(season.TournamentId));

        var lockedMatches = await LockedMatchIdsAsync(nodes, ct);
        var result = BracketEngine.Propagate(nodes, lockedMatches.Contains);
        realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId = node.StageId }, RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(node.StageId, nodes, true, result.Warnings, ct);
    }

    public async Task<BracketDto> CreateNodeMatchAsync(Guid nodeId, OptionalReasonRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        var target = await db.Set<BracketNode>().FirstOrDefaultAsync(n => n.Id == nodeId, ct) ?? throw new NotFoundException(CompetitionErrors.BracketNodeNotFound);
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == target.StageId).ToListAsync(ct);
        var node = nodes.First(n => n.Id == nodeId);
        if (node.MatchId is not null) throw new BusinessRuleException(CompetitionErrors.BracketNodeHasMatch);
        if (node.State != BracketNodeState.Ready) throw new BusinessRuleException(CompetitionErrors.BracketNodeNotReady);
        var season = await access.SeasonAsync(node.SeasonId, ct);
        await CreateReadyMatchesAsync(season, [node], reason, ct);
        realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId = node.StageId }, RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(node.StageId, nodes, true, [], ct);
    }

    // ------------------------------------------------------------------ core
    private async Task<(List<BracketNode> Nodes, List<BracketWarning> Warnings)> SyncAsync(SeasonInfo season, Guid stageId, bool createMatches, string? reason, CancellationToken ct)
    {
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == stageId).ToListAsync(ct);
        var warnings = new List<BracketWarning>();
        if (nodes.Count == 0) return (nodes, warnings);
        var matchIds = nodes.Where(n => n.MatchId is not null).Select(n => n.MatchId!.Value).ToList();
        var matches = await db.Set<Match>().Where(m => matchIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        bool Locked(Guid id) => matches.TryGetValue(id, out var m) && m.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed);

        foreach (var node in nodes.Where(n => n.MatchId is not null))
        {
            var m = matches[node.MatchId!.Value];
            if (m.Status != MatchStatus.Completed) continue;
            if (m.ResultType == MatchResultType.Voided || m.WinnerTeamId is not { } winner)
            {
                node.Warning = CompetitionWarnings.BracketMatchWithoutWinner;
                warnings.Add(new BracketWarning(node.Code, CompetitionWarnings.BracketMatchWithoutWinner));
                continue;
            }
            if (winner != node.TeamAId && winner != node.TeamBId)
            {
                node.Warning = CompetitionWarnings.BracketMatchTeamsMismatch;
                warnings.Add(new BracketWarning(node.Code, CompetitionWarnings.BracketMatchTeamsMismatch));
                continue;
            }
            if (node.State != BracketNodeState.Completed || node.WinnerTeamId != winner) BracketEngine.SetResult(node, winner);
        }

        var result = BracketEngine.Propagate(nodes, Locked);
        warnings.AddRange(result.Warnings);

        foreach (var node in result.TeamsChangedWithMatch)
        {
            var m = matches[node.MatchId!.Value];
            if (Locked(m.Id) || node.TeamAId is not { } a || node.TeamBId is not { } b || a == b)
            {
                node.Warning = CompetitionWarnings.BracketMatchAlreadyStarted;
                warnings.Add(new BracketWarning(node.Code, CompetitionWarnings.BracketMatchAlreadyStarted));
                continue;
            }
            audit.Log(AuditActions.MatchScheduling, nameof(Match), m.Id, new { m.TeamAId, m.TeamBId }, new { TeamAId = a, TeamBId = b, Source = "BracketProgression" },
                reason, new AuditScope(m.TournamentId, m.Id));
            m.TeamAId = a;
            m.TeamBId = b;
        }

        var created = createMatches ? await CreateReadyMatchesAsync(season, nodes, reason, ct) : 0;
        if (result.Changed || created > 0 || warnings.Count > 0)
            realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId }, RealtimeGroups.Operations);
        if (warnings.Count > 0)
            realtime.Publish(CompetitionEvents.BracketWarning, new { stageId, warnings }, RealtimeGroups.Role(Roles.RefereeLead), RealtimeGroups.Role(Roles.Admin));
        return (nodes, warnings);
    }

    private async Task<int> CreateReadyMatchesAsync(SeasonInfo season, IReadOnlyList<BracketNode> nodes, string? reason, CancellationToken ct)
    {
        var ready = nodes.Where(n => n.State == BracketNodeState.Ready && n.MatchId is null && n.TeamAId is not null && n.TeamBId is not null)
            .OrderBy(n => n.Section).ThenBy(n => n.Round).ThenBy(n => n.Position).ToList();
        if (ready.Count == 0) return 0;
        // Best Of per bracket round (stage setting), e.g. UB-R1 / LB-R1 = BO5, others BO7.
        var bestOfByRound = FormatRules.ParseBracketBestOf((await access.StageSettingsAsync(ready[0].StageId, ct))?.BracketBestOfJson);
        var matches = await matchFactory.CreateAsync(season,
            ready.Select(n => new NewMatchSpec(n.TeamAId!.Value, n.TeamBId!.Value, n.StageId, null, n.Round, n.Position + 1, n.Code,
                BestOf: bestOfByRound.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : null)).ToList(), reason, ct);
        for (var i = 0; i < ready.Count; i++)
        {
            ready[i].MatchId = matches[i].Id;
            ready[i].State = BracketNodeState.Scheduled;
        }
        return ready.Count;
    }

    private async Task<HashSet<Guid>> LockedMatchIdsAsync(IReadOnlyList<BracketNode> nodes, CancellationToken ct)
    {
        var ids = nodes.Where(n => n.MatchId is not null).Select(n => n.MatchId!.Value).ToList();
        return (await db.Set<Match>().Where(m => ids.Contains(m.Id) && m.Status != MatchStatus.Scheduled && m.Status != MatchStatus.Postponed)
            .Select(m => m.Id).ToListAsync(ct)).ToHashSet();
    }

    private async Task<(Stage Stage, SeasonInfo Season, IReadOnlyList<Guid> Seeds)> PrepareAsync(Guid stageId, BracketRequest r, CancellationToken ct)
    {
        if (!Enum.IsDefined(r.Format)) throw new ValidationException(CompetitionErrors.BracketFormatInvalid);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var seasonTeams = await access.SeasonTeamsInSeedOrderAsync(stage.SeasonId, ct);
        var seeds = r.SeedTeamIds is { Count: > 0 } ids ? ids : seasonTeams;
        if (seeds.Any(t => !seasonTeams.Contains(t))) throw new BusinessRuleException(CompetitionErrors.TeamNotInScope);
        return (stage, season, seeds);
    }

    private async Task<BracketDto> ToDtoAsync(Guid stageId, IReadOnlyList<BracketNode> nodes, bool persisted, IReadOnlyList<BracketWarning> warnings, CancellationToken ct)
    {
        var matchIds = nodes.Where(n => n.MatchId is not null).Select(n => n.MatchId!.Value).ToList();
        var matches = await db.Set<Match>().AsNoTracking().Where(m => matchIds.Contains(m.Id))
            .Select(m => new { m.Id, m.Code, m.Status, m.TeamAScore, m.TeamBScore, m.ScheduledStartTime, m.BestOfOverride }).ToDictionaryAsync(m => m.Id, ct);
        var teamIds = nodes.SelectMany(n => new[] { n.TeamAId, n.TeamBId, n.WinnerTeamId }).Where(t => t is not null).Select(t => t!.Value);
        var teams = await access.TeamsAsync(teamIds, ct);
        var settings = await access.StageSettingsAsync(stageId, ct);
        // Best Of shown for every node, including future ones: match override → bracket round setting → stage/season Best Of.
        var bestOfByRound = FormatRules.ParseBracketBestOf(settings?.BracketBestOfJson);
        var stageBestOf = nodes.Count == 0 ? (int?)null : (await settingsResolver.ResolveAsync(nodes[0].SeasonId, stageId, null, ct)).BestOf;
        var dtos = nodes.OrderBy(n => n.Section).ThenBy(n => n.Round).ThenBy(n => n.Position).Select(n =>
        {
            var m = n.MatchId is { } id && matches.TryGetValue(id, out var x) ? x : null;
            return new BracketNodeDto(persisted ? n.Id : null, n.Code, n.Section.ToString(), n.Round, n.Position, n.SeedA, n.SeedB,
                TeamRef.OfNullable(n.TeamAId, teams), TeamRef.OfNullable(n.TeamBId, teams), n.WinnerToCode, n.WinnerToSlot?.ToString(),
                n.LoserToCode, n.LoserToSlot?.ToString(), n.State.ToString(), n.MatchId, m?.Code, m?.Status.ToString(), m?.TeamAScore, m?.TeamBScore,
                TeamRef.OfNullable(n.WinnerTeamId, teams), n.Warning, m?.ScheduledStartTime,
                m?.BestOfOverride ?? (bestOfByRound.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : stageBestOf));
        }).ToList();
        return new BracketDto(stageId, nodes.FirstOrDefault()?.Format.ToString(), persisted, settings?.AutoProgression ?? false, dtos, warnings);
    }
}
