using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using Amos.Modules.Competition.Domain.Standings;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Application;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record GroupDrawPreviewRequest(GroupDrawMethod Method, IReadOnlyList<Guid>? TeamIds, int? RandomSeed);
public sealed record GroupAssignment(Guid GroupId, IReadOnlyList<Guid> TeamIds);
public sealed record GroupAssignmentDto(Guid GroupId, string GroupName, IReadOnlyList<TeamRef> Teams);
public sealed record GroupDrawPreviewDto(GroupDrawMethod Method, int RandomSeed, IReadOnlyList<GroupAssignmentDto> Groups);
public sealed record GroupDrawApplyRequest(IReadOnlyList<GroupAssignment> Assignments, string Reason);

public sealed record RoundRobinRequest(Guid? GroupId, IReadOnlyList<Guid>? TeamIds, int? Legs, string? Reason);
public sealed record PairingDto(TeamRef TeamA, TeamRef TeamB);
public sealed record PairingRoundDto(int Round, IReadOnlyList<PairingDto> Pairings, TeamRef? Bye);
public sealed record GroupScheduleDto(Guid? GroupId, int Legs, IReadOnlyList<TeamRef> Teams, IReadOnlyList<PairingRoundDto> Rounds, int MatchCount);
public sealed record SchedulePreviewDto(Guid StageId, IReadOnlyList<GroupScheduleDto> Schedules);
public sealed record ScheduleApplyResult(Guid StageId, IReadOnlyList<Guid> MatchIds);

/// <param name="TeamIds">Only pair these teams (one record pool of the overview); null = every active team.</param>
public sealed record SwissPreviewRequest(Guid? GroupId, int? Round, IReadOnlyList<Guid>? TeamIds = null);
/// <param name="BestOf">Suggested Best Of: the stage's decisive Best Of when the pairing can decide advancement/elimination, else null (stage default).</param>
public sealed record SwissPairDto(TeamRef TeamA, TeamRef TeamB, bool IsRematch, bool IsFloat, int? BestOf = null);
/// <param name="Status">Active, Advanced (reached the wins limit) or Eliminated (reached the losses limit). Only Active teams are paired.</param>
public sealed record SwissTeamRecordDto(TeamRef Team, int MatchWins, int GameDifference, int? Seed, bool HadBye, int MatchLosses = 0, string Status = "Active");
/// <param name="Candidates">Teams that can be paired in this round (active, not paired yet, in the requested pool).</param>
public sealed record SwissPreviewDto(Guid StageId, Guid? GroupId, int Round, IReadOnlyList<SwissTeamRecordDto> Standings,
    IReadOnlyList<SwissPairDto> Pairs, TeamRef? Bye, IReadOnlyList<string> Warnings, IReadOnlyList<Guid>? Candidates = null);
/// <param name="BestOf">Best Of of this pairing's match (null = stage/season setting).</param>
public sealed record SwissPairingInput(Guid TeamAId, Guid TeamBId, int? BestOf = null);
public sealed record SwissApplyRequest(Guid? GroupId, int Round, IReadOnlyList<SwissPairingInput> Pairings, Guid? ByeTeamId, bool AllowRematches, string Reason);

/// <summary>
/// Competition Engine (§8): group draw, Round Robin and Swiss pairing. Every operation has a preview that
/// changes nothing; apply re-validates, is audited and never schedules dates (dates and order stay manual).
/// The engine is optional: nothing here is required to schedule or operate matches manually (§7.4).
/// </summary>
public sealed class CompetitionEngineService(
    AmosDbContext db,
    CompetitionAccess access,
    StandingsDataLoader loader,
    CompetitionMatchFactory matchFactory,
    StructureService structure,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    IRealtimePublisher realtime)
{
    // ------------------------------------------------------------------ group draw
    public async Task<GroupDrawPreviewDto> PreviewGroupDrawAsync(Guid stageId, GroupDrawPreviewRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var stage = await access.StageAsync(stageId, ct);
        var groups = await db.Set<Group>().AsNoTracking().Where(g => g.StageId == stageId).OrderBy(g => g.Order).ThenBy(g => g.Name).ToListAsync(ct);
        if (groups.Count == 0) throw new BusinessRuleException(CompetitionErrors.GroupsRequired);
        var seasonTeams = await access.SeasonTeamsInSeedOrderAsync(stage.SeasonId, ct);
        var teams = r.TeamIds is { Count: > 0 } ids ? ids.ToList() : seasonTeams.ToList();
        if (teams.Any(t => !seasonTeams.Contains(t))) throw new BusinessRuleException(CompetitionErrors.TeamNotInScope);

        var seed = r.RandomSeed ?? Random.Shared.Next();
        var drawn = GroupDrawGenerator.Draw(teams, groups.Count, r.Method, new Random(seed));
        var refs = await access.TeamsAsync(teams, ct);
        return new GroupDrawPreviewDto(r.Method, seed,
            groups.Select((g, i) => new GroupAssignmentDto(g.Id, g.Name, drawn[i].Select(t => TeamRef.Of(t, refs)).ToList())).ToList());
    }

    /// <summary>Applies a (previewed or manual) group assignment. Groups that already have matches cannot be redrawn.</summary>
    public async Task ApplyGroupDrawAsync(Guid stageId, GroupDrawApplyRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        if (r.Assignments is not { Count: > 0 }) throw new BusinessRuleException(CompetitionErrors.GroupsRequired);
        var stageGroups = await db.Set<Group>().Where(g => g.StageId == stageId).Select(g => g.Id).ToListAsync(ct);
        if (r.Assignments.Any(a => !stageGroups.Contains(a.GroupId)) || r.Assignments.Select(a => a.GroupId).Distinct().Count() != r.Assignments.Count)
            throw new BusinessRuleException(CompetitionErrors.GroupNotInStage);
        var allTeams = r.Assignments.SelectMany(a => a.TeamIds).ToList();
        if (allTeams.Distinct().Count() != allTeams.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        // A team may belong to only one group of the stage, including groups not part of this request.
        var otherGroups = stageGroups.Except(r.Assignments.Select(a => a.GroupId)).ToList();
        if (await db.Set<GroupTeam>().AnyAsync(g => otherGroups.Contains(g.GroupId) && allTeams.Contains(g.TeamId), ct))
            throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        var targetGroups = r.Assignments.Select(a => (Guid?)a.GroupId).ToList();
        if (await db.Set<Match>().AnyAsync(m => targetGroups.Contains(m.GroupId) && m.Status != MatchStatus.Cancelled, ct))
            throw new BusinessRuleException(CompetitionErrors.GroupHasMatches);

        await db.InTransactionAsync(async () =>
        {
            foreach (var a in r.Assignments) await structure.SetGroupTeamsAsync(a.GroupId, a.TeamIds, reason, ct);
            audit.Log(AuditActions.TournamentConfiguration, "GroupDraw", stageId, null, r.Assignments, reason, new AuditScope(season.TournamentId));
            await db.SaveChangesAsync(ct);
        }, ct);
    }

    // ------------------------------------------------------------------ round robin
    public async Task<SchedulePreviewDto> PreviewRoundRobinAsync(Guid stageId, RoundRobinRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var stage = await access.StageAsync(stageId, ct);
        var plans = await PlanRoundRobinAsync(stage, r, ct);
        var refs = await access.TeamsAsync(plans.SelectMany(p => p.Teams), ct);
        return new SchedulePreviewDto(stageId, plans.Select(p => ToDto(p, refs)).ToList());
    }

    public async Task<ScheduleApplyResult> ApplyRoundRobinAsync(Guid stageId, RoundRobinRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var plans = await PlanRoundRobinAsync(stage, r, ct);
        foreach (var plan in plans)
        {
            var scope = StandingsDataLoader.ScopeMatches(db, new StandingsScope(stage.SeasonId, stageId, plan.GroupId));
            if (await scope.AnyAsync(m => m.Status != MatchStatus.Cancelled && m.Kind == MatchKind.Regular, ct))
                throw new BusinessRuleException(CompetitionErrors.ScheduleAlreadyGenerated, new Dictionary<string, object?> { ["groupId"] = plan.GroupId });
        }

        var specs = plans.SelectMany(plan => plan.Rounds.SelectMany(round => round.Pairings.Select((p, i) =>
            new NewMatchSpec(p.TeamAId, p.TeamBId, stageId, plan.GroupId, round.Round, i + 1, null)))).ToList();
        var created = await db.InTransactionAsync(async () =>
        {
            var matches = await matchFactory.CreateAsync(season, specs, reason, ct);
            audit.Log(AuditActions.MatchScheduling, "RoundRobin", stageId, null,
                plans.Select(p => new { p.GroupId, p.Legs, Teams = p.Teams, Matches = p.Rounds.Sum(x => x.Pairings.Count) }), reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.ScheduleGenerated, new { stageId, count = matches.Count }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
            return matches;
        }, ct);
        return new ScheduleApplyResult(stageId, created.Select(m => m.Id).ToList());
    }

    private sealed record RoundRobinPlan(Guid? GroupId, int Legs, IReadOnlyList<Guid> Teams, IReadOnlyList<PairingRound> Rounds);

    private async Task<List<RoundRobinPlan>> PlanRoundRobinAsync(Stage stage, RoundRobinRequest r, CancellationToken ct)
    {
        var legs = r.Legs ?? (stage.Type == StageType.DoubleRoundRobin ? 2 : 1);
        var plans = new List<RoundRobinPlan>();
        if (r.GroupId is { } groupId)
        {
            await access.GroupInStageAsync(stage.Id, groupId, ct);
            var members = await access.GroupTeamsInSeedOrderAsync(groupId, ct);
            var teams = r.TeamIds is { Count: > 0 } ids ? ids.ToList() : members.ToList();
            if (teams.Any(t => !members.Contains(t))) throw new BusinessRuleException(CompetitionErrors.TeamNotInScope);
            plans.Add(new RoundRobinPlan(groupId, legs, teams, RoundRobinGenerator.Generate(teams, legs)));
            return plans;
        }

        var groups = await db.Set<Group>().AsNoTracking().Where(g => g.StageId == stage.Id).OrderBy(g => g.Order).ThenBy(g => g.Name).ToListAsync(ct);
        if (groups.Count > 0 && r.TeamIds is not { Count: > 0 })
        {
            // One schedule per group of the stage.
            foreach (var g in groups)
            {
                var members = await access.GroupTeamsInSeedOrderAsync(g.Id, ct);
                if (members.Count < 2) throw new BusinessRuleException(CompetitionErrors.NotEnoughTeams, new Dictionary<string, object?> { ["groupId"] = g.Id });
                plans.Add(new RoundRobinPlan(g.Id, legs, members, RoundRobinGenerator.Generate(members, legs)));
            }
            return plans;
        }

        var seasonTeams = await access.SeasonTeamsInSeedOrderAsync(stage.SeasonId, ct);
        var selected = r.TeamIds is { Count: > 0 } chosen ? chosen.ToList() : seasonTeams.ToList();
        if (selected.Any(t => !seasonTeams.Contains(t))) throw new BusinessRuleException(CompetitionErrors.TeamNotInScope);
        plans.Add(new RoundRobinPlan(null, legs, selected, RoundRobinGenerator.Generate(selected, legs)));
        return plans;
    }

    private static GroupScheduleDto ToDto(RoundRobinPlan p, IReadOnlyDictionary<Guid, Tournaments.TeamInfo> refs) =>
        new(p.GroupId, p.Legs, p.Teams.Select(t => TeamRef.Of(t, refs)).ToList(),
            p.Rounds.Select(round => new PairingRoundDto(round.Round,
                round.Pairings.Select(x => new PairingDto(TeamRef.Of(x.TeamAId, refs), TeamRef.Of(x.TeamBId, refs))).ToList(),
                TeamRef.OfNullable(round.ByeTeamId, refs))).ToList(),
            p.Rounds.Sum(x => x.Pairings.Count));

    // ------------------------------------------------------------------ swiss
    /// <summary>Automatic suggestion only (§8: manual Swiss pairing is preferred). Nothing is saved.</summary>
    public async Task<SwissPreviewDto> PreviewSwissAsync(Guid stageId, SwissPreviewRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var stage = await access.StageAsync(stageId, ct);
        if (r.GroupId is { } gid) await access.GroupInStageAsync(stageId, gid, ct);
        var scope = new StandingsScope(stage.SeasonId, stageId, r.GroupId);
        var regular = StandingsDataLoader.ScopeMatches(db, scope).AsNoTracking().Where(m => m.Kind == MatchKind.Regular && m.Status != MatchStatus.Cancelled);
        var round = r.Round ?? (await regular.MaxAsync(m => (int?)m.Round, ct) ?? 0) + 1;
        if (round < 1) throw new ValidationException(CompetitionErrors.RoundInvalid);

        var warnings = new List<string>();
        // A round can be paired pool by pool: teams that already play (or have a bye) in this round are left out.
        var pairedInRound = (await regular.Where(m => m.Round == round).Select(m => new { m.TeamAId, m.TeamBId }).ToListAsync(ct))
            .SelectMany(m => new[] { m.TeamAId, m.TeamBId })
            .Concat(await db.Set<SwissBye>().AsNoTracking().Where(b => b.StageId == stageId && b.GroupId == r.GroupId && b.Round == round).Select(b => b.TeamId).ToListAsync(ct))
            .ToHashSet();

        var data = await loader.LoadAsync(scope, ct);
        var result = StandingsCalculator.Calculate(data.Input with { DisqualifiedTeams = new HashSet<Guid>() });
        var disqualified = data.Input.DisqualifiedTeams ?? new HashSet<Guid>();
        var seeds = await db.Set<SeasonTeam>().AsNoTracking().Where(s => s.SeasonId == stage.SeasonId).ToDictionaryAsync(s => s.TeamId, s => s.Seed, ct);
        var byes = await db.Set<SwissBye>().AsNoTracking().Where(b => b.StageId == stageId && b.GroupId == r.GroupId).Select(b => b.TeamId).ToListAsync(ct);
        var previous = await regular.Select(m => new { m.TeamAId, m.TeamBId }).ToListAsync(ct);

        var format = await access.StageSettingsAsync(stageId, ct);
        var records = result.Standings.Where(s => !disqualified.Contains(s.TeamId))
            .ToDictionary(s => s.TeamId, s => (Wins: s.MatchesWon, Losses: s.MatchesLost, s.GameDifference));
        SwissTeamStatus StatusOf(Guid team) => FormatRules.SwissStatus(records[team].Wins, records[team].Losses, format?.SwissWinsToAdvance, format?.SwissLossesToEliminate);
        var all = records.Select(kv => new SwissTeam(kv.Key, kv.Value.Wins, kv.Value.GameDifference, seeds.GetValueOrDefault(kv.Key) ?? int.MaxValue, byes.Contains(kv.Key))).ToList();
        // Teams that already advanced or were eliminated ("first to N") are not paired again.
        var teams = all.Where(t => StatusOf(t.TeamId) == SwissTeamStatus.Active && !pairedInRound.Contains(t.TeamId)).ToList();
        if (r.TeamIds is { Count: > 0 } only) teams = teams.Where(t => only.Contains(t.TeamId)).ToList();
        if (teams.Count == 0 && pairedInRound.Count > 0) warnings.Add(CompetitionErrors.RoundAlreadyPaired);
        var suggestion = SwissPairingGenerator.Suggest(teams, previous.Select(p => (p.TeamAId, p.TeamBId)).ToList());
        warnings.AddRange(suggestion.Warnings);

        var refs = await access.TeamsAsync(all.Select(t => t.TeamId), ct);
        return new SwissPreviewDto(stageId, r.GroupId, round,
            all.OrderByDescending(t => t.MatchWins).ThenByDescending(t => t.GameDifference).ThenBy(t => t.Seed)
                .Select(t => new SwissTeamRecordDto(TeamRef.Of(t.TeamId, refs), t.MatchWins, t.GameDifference, seeds.GetValueOrDefault(t.TeamId), t.HadBye,
                    records[t.TeamId].Losses, StatusOf(t.TeamId).ToString())).ToList(),
            suggestion.Pairs.Select(p => new SwissPairDto(TeamRef.Of(p.TeamAId, refs), TeamRef.Of(p.TeamBId, refs), p.IsRematch, p.IsFloat,
                FormatRules.SwissPairBestOf((records[p.TeamAId].Wins, records[p.TeamAId].Losses), (records[p.TeamBId].Wins, records[p.TeamBId].Losses),
                    format?.SwissWinsToAdvance, format?.SwissLossesToEliminate, format?.SwissDecisiveBestOf))).ToList(),
            TeamRef.OfNullable(suggestion.ByeTeamId, refs), warnings.Distinct().ToList(), teams.Select(t => t.TeamId).ToList());
    }

    /// <summary>Creates the matches of one Swiss round from manual (or accepted suggested) pairings.</summary>
    public async Task<ScheduleApplyResult> ApplySwissAsync(Guid stageId, SwissApplyRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Reason(r.Reason);
        if (r.Round < 1) throw new ValidationException(CompetitionErrors.RoundInvalid);
        if (r.Pairings is not { Count: > 0 }) throw new BusinessRuleException(CompetitionErrors.PairingIncomplete);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        IReadOnlyList<Guid> scopeTeams;
        if (r.GroupId is { } gid)
        {
            await access.GroupInStageAsync(stageId, gid, ct);
            scopeTeams = await access.GroupTeamsInSeedOrderAsync(gid, ct);
        }
        else
        {
            scopeTeams = await access.SeasonTeamsInSeedOrderAsync(stage.SeasonId, ct);
        }

        if (r.Pairings.Any(p => p.TeamAId == p.TeamBId)) throw new BusinessRuleException(CompetitionErrors.PairingTeamsMustDiffer);
        if (r.Pairings.Any(p => !FormatRules.IsValidBestOf(p.BestOf))) throw new ValidationException(MatchErrors.BestOfInvalid);
        var used = r.Pairings.SelectMany(p => new[] { p.TeamAId, p.TeamBId }).Concat(r.ByeTeamId is { } bye ? [bye] : []).ToList();
        if (used.Distinct().Count() != used.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        if (used.Any(t => !scopeTeams.Contains(t))) throw new BusinessRuleException(CompetitionErrors.TeamNotInScope);

        var scope = new StandingsScope(stage.SeasonId, stageId, r.GroupId);
        var regular = StandingsDataLoader.ScopeMatches(db, scope).Where(m => m.Kind == MatchKind.Regular && m.Status != MatchStatus.Cancelled);
        // The round may already be partly paired (pool by pool); a team plays at most once per round.
        var inRound = await regular.Where(m => m.Round == r.Round).Select(m => new { m.TeamAId, m.TeamBId, m.MatchOrder }).ToListAsync(ct);
        var alreadyPaired = inRound.SelectMany(m => new[] { m.TeamAId, m.TeamBId })
            .Concat(await db.Set<SwissBye>().AsNoTracking().Where(b => b.StageId == stageId && b.GroupId == r.GroupId && b.Round == r.Round).Select(b => b.TeamId).ToListAsync(ct))
            .ToHashSet();
        var clash = used.Where(alreadyPaired.Contains).ToList();
        if (clash.Count > 0)
            throw new BusinessRuleException(CompetitionErrors.SwissTeamAlreadyPaired, new Dictionary<string, object?> { ["teams"] = clash, ["round"] = r.Round });
        var firstOrder = inRound.Select(m => m.MatchOrder ?? 0).DefaultIfEmpty(0).Max() + 1;
        var previous = (await regular.Select(m => new { m.TeamAId, m.TeamBId }).ToListAsync(ct))
            .Select(p => SwissPairingGenerator.Normalize(p.TeamAId, p.TeamBId)).ToHashSet();
        var rematches = r.Pairings.Where(p => previous.Contains(SwissPairingGenerator.Normalize(p.TeamAId, p.TeamBId))).ToList();
        if (rematches.Count > 0 && !r.AllowRematches)
            throw new BusinessRuleException(CompetitionErrors.PairingRematch, new Dictionary<string, object?> { ["pairs"] = rematches });

        // "First to N" Swiss: teams that already advanced or were eliminated cannot be paired again.
        var format = await access.StageSettingsAsync(stageId, ct);
        if (format?.SwissWinsToAdvance is not null || format?.SwissLossesToEliminate is not null)
        {
            var data = await loader.LoadAsync(scope, ct);
            var standing = StandingsCalculator.Calculate(data.Input with { DisqualifiedTeams = new HashSet<Guid>() }).Standings.ToDictionary(s => s.TeamId);
            var finished = used.Where(t => standing.TryGetValue(t, out var s) &&
                FormatRules.SwissStatus(s.MatchesWon, s.MatchesLost, format.SwissWinsToAdvance, format.SwissLossesToEliminate) != SwissTeamStatus.Active).ToList();
            if (finished.Count > 0)
                throw new BusinessRuleException(CompetitionErrors.SwissTeamFinished, new Dictionary<string, object?> { ["teams"] = finished });
        }

        var specs = r.Pairings.Select((p, i) => new NewMatchSpec(p.TeamAId, p.TeamBId, stageId, r.GroupId, r.Round, firstOrder + i, null, BestOf: p.BestOf)).ToList();
        var created = await db.InTransactionAsync(async () =>
        {
            var matches = await matchFactory.CreateAsync(season, specs, reason, ct);
            if (r.ByeTeamId is { } byeTeam)
                db.Set<SwissBye>().Add(new SwissBye { StageId = stageId, GroupId = r.GroupId, Round = r.Round, TeamId = byeTeam, CreatedAt = clock.UtcNow });
            audit.Log(AuditActions.MatchScheduling, "SwissRound", stageId, null,
                new { r.GroupId, r.Round, r.Pairings, r.ByeTeamId, Rematches = rematches.Count }, reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.ScheduleGenerated, new { stageId, round = r.Round, count = matches.Count }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
            return matches;
        }, ct);
        return new ScheduleApplyResult(stageId, created.Select(m => m.Id).ToList());
    }
}
