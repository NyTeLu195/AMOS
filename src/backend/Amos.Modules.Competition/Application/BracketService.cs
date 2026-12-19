using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using Amos.Modules.Matches.Application;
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
    DateTime? ScheduledStartTime = null, int? BestOf = null, string? Name = null, int? NodeBestOf = null,
    string? SidePriorityTeam = null, int? SidePriorityGames = null);
public sealed record BracketDto(Guid StageId, string? Format, bool IsPersisted, bool AutoProgression, IReadOnlyList<BracketNodeDto> Nodes, IReadOnlyList<BracketWarning> Warnings,
    bool AwaitingEntries = false);
/// <summary>Template layout of a format for a number of teams (not saved).</summary>
public sealed record BracketTemplateRequest(BracketFormat Format, int TeamCount);
public sealed record BracketLayoutNodeRequest(
    string Code, BracketSection Section, int Round, int Position, string? Name, int? BestOf, int? SeedA, int? SeedB,
    string? WinnerToCode, BracketSlot? WinnerToSlot, string? LoserToCode, BracketSlot? LoserToSlot, DateTime? ScheduledStartTime = null,
    MatchTeamSlot? SidePriorityTeam = null, int? SidePriorityGames = null);
public sealed record BracketLayoutRequest(BracketFormat Format, IReadOnlyList<BracketLayoutNodeRequest> Nodes, string? Reason = null);
public sealed record BracketEntryRequest(string Code, BracketSlot Slot, Guid? TeamId);
public sealed record BracketEntriesRequest(IReadOnlyList<BracketEntryRequest> Entries, bool CreateMatches = true, string? Reason = null);
public sealed record BracketNodeTeamsRequest(Guid? TeamAId, Guid? TeamBId, string Reason);
/// <summary>Side-selection privilege of a match: Team (slot) chooses the side of games 1 to Games; Team null = normal rules.</summary>
public sealed record BracketSidePriority(MatchTeamSlot? Team, int? Games);
/// <summary>Planned time of a node; SidePriority null = unchanged.</summary>
public sealed record BracketNodeScheduleRequest(DateTime? ScheduledStartTime, string? Reason = null, BracketSidePriority? SidePriority = null);
public sealed record OptionalReasonRequest(string? Reason);
/// <summary>Where a still empty slot gets its team from: the winner (or loser) of another node.</summary>
public sealed record BracketFeedRef(string Code, bool Loser);
/// <summary>A bracket node that has no match yet (one or both teams still unknown), listed with the scheduled matches.</summary>
public sealed record PendingBracketMatchDto(
    Guid NodeId, Guid TournamentId, Guid SeasonId, Guid StageId, string StageName, string Code, string? Name,
    TeamRef? TeamA, TeamRef? TeamB, BracketFeedRef? SourceA, BracketFeedRef? SourceB, int? BestOf, DateTime? ScheduledStartTime,
    string? SidePriorityTeam = null, int? SidePriorityGames = null);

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

    /// <summary>Template layout (matches, routes, seed placeholders, no teams) to start a hand-drawn bracket from.</summary>
    public async Task<BracketDto> TemplateAsync(Guid stageId, BracketTemplateRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        if (!Enum.IsDefined(r.Format)) throw new ValidationException(CompetitionErrors.BracketFormatInvalid);
        var stage = await access.StageAsync(stageId, ct);
        var nodes = BracketGenerator.Generate(r.Format, Enumerable.Range(0, r.TeamCount).Select(_ => Guid.NewGuid()).ToList(), stage.SeasonId, stageId);
        foreach (var n in nodes)
        {
            n.TeamAId = null;
            n.TeamBId = null;
        }
        return await ToDtoAsync(stageId, nodes, false, [], ct);
    }

    /// <summary>
    /// Saves a hand-drawn layout (ADR-058): replaces every node of the stage while no bracket match exists. Teams are
    /// entered afterwards with <see cref="SetEntriesAsync"/>, when the previous stage is over.
    /// </summary>
    public async Task<BracketDto> SaveLayoutAsync(Guid stageId, BracketLayoutRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        if (!Enum.IsDefined(r.Format)) throw new ValidationException(CompetitionErrors.BracketFormatInvalid);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var nodes = (r.Nodes ?? []).Select(x => new BracketNode
        {
            SeasonId = stage.SeasonId, StageId = stageId, Format = r.Format, Code = x.Code?.Trim() ?? "", Section = x.Section, Round = x.Round, Position = x.Position,
            Name = string.IsNullOrWhiteSpace(x.Name) ? null : x.Name.Trim(), BestOf = x.BestOf, SeedA = x.SeedA, SeedB = x.SeedB,
            WinnerToCode = Blank(x.WinnerToCode), WinnerToSlot = Blank(x.WinnerToCode) is null ? null : x.WinnerToSlot,
            LoserToCode = Blank(x.LoserToCode), LoserToSlot = Blank(x.LoserToCode) is null ? null : x.LoserToSlot,
            ScheduledStartTime = x.ScheduledStartTime, State = BracketNodeState.Pending,
            SidePriorityTeam = x.SidePriorityTeam, SidePriorityGames = x.SidePriorityTeam is null ? null : x.SidePriorityGames,
        }).ToList();
        var issues = BracketLayout.Validate(nodes);
        if (issues.Count > 0) throw new BusinessRuleException(issues[0].Code);
        if (nodes.Any(n => n.SidePriorityTeam is { } slot && (!Enum.IsDefined(slot) || n.SidePriorityGames is not (>= 1 and <= 7))))
            throw new ValidationException(MatchErrors.SidePriorityInvalid);

        var existing = await db.Set<BracketNode>().Where(n => n.StageId == stageId).ToListAsync(ct);
        if (existing.Any(n => n.MatchId is not null)) return await RelayoutStartedAsync(stageId, season, existing, nodes, r.Format, reason, ct);
        await db.InTransactionAsync(async () =>
        {
            if (existing.Count > 0)
            {
                db.Set<BracketNode>().RemoveRange(existing);
                await db.SaveChangesAsync(ct); // codes are unique per stage: free them before re-adding
            }
            db.Set<BracketNode>().AddRange(nodes);
            audit.Log(AuditActions.TournamentConfiguration, "BracketLayout", stageId, existing.Count == 0 ? null : new { Nodes = existing.Count },
                new { Format = r.Format.ToString(), Nodes = nodes.Select(n => new { n.Code, n.BestOf, n.WinnerToCode, n.WinnerToSlot, n.LoserToCode, n.LoserToSlot, n.ScheduledStartTime }) },
                reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
        }, ct);
        return await ToDtoAsync(stageId, nodes, true, [], ct);
    }

    /// <summary>
    /// New layout for a bracket that already has matches: nodes are kept by code (their match, entry teams and results stay),
    /// the routes, names, Best Of and planned times change, and the teams are placed again along the new routes. A node
    /// with a match cannot be removed; a played / running match keeps its teams (a route that would change them is
    /// refused) and a created match not started yet follows its new teams (refused when one of them would be missing).
    /// </summary>
    private async Task<BracketDto> RelayoutStartedAsync(Guid stageId, SeasonInfo season, List<BracketNode> existing, List<BracketNode> incoming,
        BracketFormat format, string? reason, CancellationToken ct)
    {
        var byCode = existing.ToDictionary(n => n.Code);
        var codes = incoming.Select(n => n.Code).ToHashSet();
        if (existing.FirstOrDefault(n => n.MatchId is not null && !codes.Contains(n.Code)) is { } removed)
            throw new BusinessRuleException(CompetitionErrors.BracketLayoutMatchRemoved, new Dictionary<string, object?> { ["code"] = removed.Code });

        var matchIds = existing.Where(n => n.MatchId is not null).Select(n => n.MatchId!.Value).ToList();
        var matches = await db.Set<Match>().Where(m => matchIds.Contains(m.Id)).ToDictionaryAsync(m => m.Id, ct);
        bool Locked(Guid id) => matches.TryGetValue(id, out var m) && m.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed);
        // Slots fed by a route, in the old or the new layout: their team came from a result and is placed again (entry teams stay).
        var fed = incoming.Concat(existing).SelectMany(n => new[] { (n.WinnerToCode, n.WinnerToSlot), (n.LoserToCode, n.LoserToSlot) })
            .Where(x => x.Item1 is not null && x.Item2 is not null).Select(x => (x.Item1!, x.Item2!.Value)).ToHashSet();
        var before = existing.Select(n => new { n.Code, n.WinnerToCode, n.WinnerToSlot, n.LoserToCode, n.LoserToSlot, n.BestOf, n.ScheduledStartTime }).ToList();
        var priorityBefore = existing.ToDictionary(n => n.Code, n => (n.SidePriorityTeam, n.SidePriorityGames));

        var nodes = new List<BracketNode>();
        var added = new List<BracketNode>();
        foreach (var x in incoming)
        {
            if (!byCode.TryGetValue(x.Code, out var n))
            {
                nodes.Add(x);
                added.Add(x);
                continue;
            }
            n.Format = format;
            n.Section = x.Section;
            n.Round = x.Round;
            n.Position = x.Position;
            n.Name = x.Name;
            n.BestOf = x.BestOf;
            n.SeedA = x.SeedA;
            n.SeedB = x.SeedB;
            n.WinnerToCode = x.WinnerToCode;
            n.WinnerToSlot = x.WinnerToSlot;
            n.LoserToCode = x.LoserToCode;
            n.LoserToSlot = x.LoserToSlot;
            n.ScheduledStartTime = x.ScheduledStartTime;
            n.SidePriorityTeam = x.SidePriorityTeam;
            n.SidePriorityGames = x.SidePriorityGames;
            // Played / running matches keep everything; the rest is placed again from the entries and the results.
            var keep = n.State == BracketNodeState.Completed || n.MatchId is { } mid && Locked(mid);
            if (!keep)
            {
                foreach (var slot in new[] { BracketSlot.A, BracketSlot.B })
                    if (fed.Contains((n.Code, slot))) n.SetTeam(slot, null);
                n.WinnerTeamId = n.LoserTeamId = null;
                n.State = BracketNodeState.Pending;
                n.Warning = null;
            }
            nodes.Add(n);
        }

        var result = BracketEngine.Propagate(nodes, Locked);
        if (result.Warnings.FirstOrDefault(w => w.Code == CompetitionWarnings.BracketResultChangedDownstreamLocked) is { } conflict)
            throw new BusinessRuleException(CompetitionErrors.BracketLayoutPlayedConflict, new Dictionary<string, object?> { ["code"] = conflict.NodeCode });

        var bestOfByRound = FormatRules.ParseBracketBestOf((await access.StageSettingsAsync(stageId, ct))?.BracketBestOfJson);
        foreach (var n in nodes.Where(n => n.MatchId is { } id && !Locked(id)))
        {
            var m = matches[n.MatchId!.Value];
            if (n.TeamAId is not { } a || n.TeamBId is not { } b || a == b)
                throw new BusinessRuleException(CompetitionErrors.BracketLayoutMatchTeamsLost, new Dictionary<string, object?> { ["code"] = n.Code });
            var bestOf = n.BestOf ?? (bestOfByRound.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : null);
            // The match may have its own side privilege (edited on the schedule): replaced only when the node's one changed.
            var priorityChanged = priorityBefore.GetValueOrDefault(n.Code) != (n.SidePriorityTeam, n.SidePriorityGames);
            if (m.TeamAId == a && m.TeamBId == b && m.BestOfOverride == bestOf && m.ScheduledStartTime == n.ScheduledStartTime && !priorityChanged) continue;
            audit.Log(AuditActions.MatchScheduling, nameof(Match), m.Id, new { m.TeamAId, m.TeamBId, m.BestOfOverride, m.ScheduledStartTime },
                new { TeamAId = a, TeamBId = b, BestOfOverride = bestOf, n.ScheduledStartTime, Source = "BracketLayout" }, reason, new AuditScope(m.TournamentId, m.Id));
            if (priorityChanged)
            {
                m.SidePriorityTeam = n.SidePriorityTeam;
                m.SidePriorityGames = n.SidePriorityGames;
            }
            m.TeamAId = a;
            m.TeamBId = b;
            m.BestOfOverride = bestOf;
            m.ScheduledStartTime = n.ScheduledStartTime;
            if (m.Status == MatchStatus.Postponed && n.ScheduledStartTime is not null) m.Status = MatchStatus.Scheduled;
            realtime.Publish(MatchEvents.Updated, new { matchId = m.Id }, RealtimeGroups.Operations);
        }

        await db.InTransactionAsync(async () =>
        {
            db.Set<BracketNode>().RemoveRange(existing.Where(n => !codes.Contains(n.Code)));
            db.Set<BracketNode>().AddRange(added);
            var settings = await access.StageSettingsAsync(stageId, ct);
            if (season.ManagementMode == ManagementMode.Automatic || settings?.AutoProgression == true) await CreateReadyMatchesAsync(season, nodes, reason, ct);
            audit.Log(AuditActions.TournamentConfiguration, "BracketLayout", stageId, new { Nodes = before },
                new { Format = format.ToString(), Started = true, Nodes = nodes.Select(n => new { n.Code, n.BestOf, n.WinnerToCode, n.WinnerToSlot, n.LoserToCode, n.LoserToSlot, n.ScheduledStartTime }) },
                reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
        }, ct);
        return await ToDtoAsync(stageId, nodes, true, result.Warnings, ct);
    }

    /// <summary>
    /// First-round pairs of a saved layout: each entry slot gets its team (an entry slot left empty is a bye), then the
    /// bracket propagates and matches are created for the ready nodes. Allowed again while no bracket match exists.
    /// </summary>
    public async Task<BracketDto> SetEntriesAsync(Guid stageId, BracketEntriesRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.CompetitionManage);
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        var stage = await access.StageAsync(stageId, ct);
        var season = await access.SeasonAsync(stage.SeasonId, ct);
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == stageId).ToListAsync(ct);
        if (nodes.Count == 0) throw new NotFoundException(CompetitionErrors.BracketNotFound);
        if (nodes.Any(n => n.MatchId is not null)) throw new ConflictException(CompetitionErrors.BracketLayoutLocked);

        var entrySlots = BracketLayout.EntrySlots(nodes).Select(e => (e.Node.Code, e.Slot)).ToHashSet();
        var entries = (r.Entries ?? []).Where(e => e.TeamId is not null).ToList();
        if (entries.Any(e => !entrySlots.Contains((e.Code, e.Slot))) || entries.GroupBy(e => (e.Code, e.Slot)).Any(g => g.Count() > 1))
            throw new BusinessRuleException(CompetitionErrors.BracketEntrySlotInvalid);
        var teamIds = entries.Select(e => e.TeamId!.Value).ToList();
        if (teamIds.Distinct().Count() != teamIds.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        if (teamIds.Count < 2) throw new BusinessRuleException(CompetitionErrors.NotEnoughTeams);
        var registered = await db.Set<SeasonTeam>().CountAsync(x => x.SeasonId == stage.SeasonId && teamIds.Contains(x.TeamId), ct);
        if (registered != teamIds.Count) throw new BusinessRuleException(TournamentErrors.TeamNotInSeason);

        foreach (var n in nodes)
        {
            n.TeamAId = n.TeamBId = n.WinnerTeamId = n.LoserTeamId = null;
            n.State = BracketNodeState.Pending;
            n.Warning = null;
        }
        var byCode = nodes.ToDictionary(n => n.Code);
        foreach (var e in entries) byCode[e.Code].SetTeam(e.Slot, e.TeamId);
        var result = BracketEngine.Propagate(nodes, _ => false);

        await db.InTransactionAsync(async () =>
        {
            if (r.CreateMatches) await CreateReadyMatchesAsync(season, nodes, reason, ct);
            audit.Log(AuditActions.TournamentConfiguration, "BracketEntries", stageId, null,
                new { Entries = entries.Select(e => new { e.Code, Slot = e.Slot.ToString(), e.TeamId }), r.CreateMatches }, reason, new AuditScope(season.TournamentId));
            realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId }, RealtimeGroups.Operations);
            await db.SaveChangesAsync(ct);
        }, ct);
        return await ToDtoAsync(stageId, nodes, true, result.Warnings, ct);
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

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
        // A layout without its first-round pairs would void every other node: pairs go through SetEntriesAsync.
        if (BracketLayout.AwaitingEntries(nodes)) throw new BusinessRuleException(CompetitionErrors.BracketAwaitingEntries);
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

    /// <summary>
    /// Plans the start of a node before its teams are known (or changes it later). The planned time goes to the match
    /// when progression creates it; a node that already has a match still waiting to start moves that match too.
    /// </summary>
    public async Task<BracketDto> SetNodeScheduleAsync(Guid nodeId, BracketNodeScheduleRequest r, CancellationToken ct)
    {
        // Only the time changes: the bracket editors and the schedulers (Schedule page) may both set it.
        if (!currentUser.HasPermission(Permissions.CompetitionManage) && !currentUser.HasPermission(Permissions.MatchesSchedule)) throw new ForbiddenException();
        var reason = Guard.Optional(r.Reason, "reason", 1000);
        var target = await db.Set<BracketNode>().FirstOrDefaultAsync(n => n.Id == nodeId, ct) ?? throw new NotFoundException(CompetitionErrors.BracketNodeNotFound);
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == target.StageId).ToListAsync(ct);
        var node = nodes.First(n => n.Id == nodeId);
        if (node.State is BracketNodeState.Completed or BracketNodeState.Bye or BracketNodeState.Void) throw new BusinessRuleException(CompetitionErrors.BracketNodeLocked);
        var season = await access.SeasonAsync(node.SeasonId, ct);

        Match? match = null;
        if (node.MatchId is { } mid)
        {
            match = await db.Set<Match>().FirstAsync(m => m.Id == mid, ct);
            if (match.Status is not (MatchStatus.Scheduled or MatchStatus.Postponed)) throw new BusinessRuleException(CompetitionErrors.BracketNodeLocked);
        }

        if (r.SidePriority is { Team: { } slot } p && (!Enum.IsDefined(slot) || p.Games is not { } games || games < 1 || games > 7))
            throw new ValidationException(MatchErrors.SidePriorityInvalid);
        var old = new { node.Code, node.ScheduledStartTime, SidePriorityTeam = node.SidePriorityTeam?.ToString(), node.SidePriorityGames };
        node.ScheduledStartTime = r.ScheduledStartTime;
        if (r.SidePriority is { } priority)
        {
            node.SidePriorityTeam = priority.Team;
            node.SidePriorityGames = priority.Team is null ? null : priority.Games;
        }
        audit.Log(AuditActions.TournamentConfiguration, nameof(BracketNode), node.Id, old,
            new { node.Code, node.ScheduledStartTime, SidePriorityTeam = node.SidePriorityTeam?.ToString(), node.SidePriorityGames }, reason, new AuditScope(season.TournamentId));
        if (match is not null)
        {
            audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, new { match.ScheduledStartTime, SidePriorityTeam = match.SidePriorityTeam?.ToString(), match.SidePriorityGames },
                new { r.ScheduledStartTime, SidePriorityTeam = node.SidePriorityTeam?.ToString(), node.SidePriorityGames, Source = "Bracket" }, reason,
                new AuditScope(match.TournamentId, match.Id));
            match.ScheduledStartTime = r.ScheduledStartTime;
            if (r.SidePriority is not null)
            {
                match.SidePriorityTeam = node.SidePriorityTeam;
                match.SidePriorityGames = node.SidePriorityGames;
            }
            if (match.Status == MatchStatus.Postponed && r.ScheduledStartTime is not null) match.Status = MatchStatus.Scheduled;
            realtime.Publish(MatchEvents.Updated, new { matchId = match.Id }, RealtimeGroups.Operations);
        }
        realtime.Publish(CompetitionEvents.BracketUpdated, new { stageId = node.StageId }, RealtimeGroups.Operations);
        await db.SaveChangesAsync(ct);
        return await ToDtoAsync(node.StageId, nodes, true, [], ct);
    }

    /// <summary>
    /// Bracket nodes still waiting for their match (teams unknown or not both known), for the upcoming match lists:
    /// "SGP vs TBD" with the planned time. Same visibility as the match list: Referees see their assigned tournaments.
    /// </summary>
    public async Task<IReadOnlyList<PendingBracketMatchDto>> PendingAsync(Guid? tournamentId, CancellationToken ct)
    {
        if (currentUser.IsInRole(Roles.Team) && !currentUser.HasPermission(Permissions.MatchesViewSchedule)) throw new ForbiddenException();
        var nodes = db.Set<BracketNode>().AsNoTracking().Where(n => n.MatchId == null
            && n.State != BracketNodeState.Completed && n.State != BracketNodeState.Bye && n.State != BracketNodeState.Void);
        var query = from n in nodes
                    join s in db.Set<Season>().AsNoTracking() on n.SeasonId equals s.Id
                    join st in db.Set<Stage>().AsNoTracking() on n.StageId equals st.Id
                    select new { Node = n, s.TournamentId, StageName = st.Name };
        if (!currentUser.IsLeadOrAdmin() && currentUser.IsInRole(Roles.Referee) && !currentUser.IsInRole(Roles.Obs))
        {
            var assigned = await access.AssignedTournamentIdsAsync(ct);
            query = query.Where(x => assigned.Contains(x.TournamentId));
        }
        if (tournamentId is { } tid) query = query.Where(x => x.TournamentId == tid);
        var pending = await query.Take(500).ToListAsync(ct);
        if (pending.Count == 0) return [];

        // Sources of the empty slots: every node of the stages involved.
        var stageIds = pending.Select(x => x.Node.StageId).Distinct().ToList();
        var all = await db.Set<BracketNode>().AsNoTracking().Where(n => stageIds.Contains(n.StageId)).ToListAsync(ct);
        var feeds = new Dictionary<(Guid, string, BracketSlot), BracketFeedRef>();
        foreach (var n in all)
        {
            if (n.WinnerToCode is { } w && n.WinnerToSlot is { } ws) feeds[(n.StageId, w, ws)] = new BracketFeedRef(n.Code, false);
            if (n.LoserToCode is { } l && n.LoserToSlot is { } ls) feeds[(n.StageId, l, ls)] = new BracketFeedRef(n.Code, true);
        }
        var teams = await access.TeamsAsync(pending.SelectMany(x => new[] { x.Node.TeamAId, x.Node.TeamBId }).Where(t => t is not null).Select(t => t!.Value), ct);
        var bestOf = new Dictionary<Guid, (IReadOnlyDictionary<string, int> Rounds, int? Stage)>();
        foreach (var g in pending.GroupBy(x => x.Node.StageId))
        {
            var settings = await access.StageSettingsAsync(g.Key, ct);
            bestOf[g.Key] = (FormatRules.ParseBracketBestOf(settings?.BracketBestOfJson),
                (await settingsResolver.ResolveAsync(g.First().Node.SeasonId, g.Key, null, ct)).BestOf);
        }

        return pending
            .OrderBy(x => x.Node.ScheduledStartTime == null).ThenBy(x => x.Node.ScheduledStartTime)
            .ThenBy(x => x.StageName).ThenBy(x => x.Node.Section).ThenBy(x => x.Node.Round).ThenBy(x => x.Node.Position)
            .Select(x =>
            {
                var n = x.Node;
                var (rounds, stageBestOf) = bestOf[n.StageId];
                return new PendingBracketMatchDto(n.Id, x.TournamentId, n.SeasonId, n.StageId, x.StageName, n.Code, n.Name,
                    TeamRef.OfNullable(n.TeamAId, teams), TeamRef.OfNullable(n.TeamBId, teams),
                    n.TeamAId is null ? feeds.GetValueOrDefault((n.StageId, n.Code, BracketSlot.A)) : null,
                    n.TeamBId is null ? feeds.GetValueOrDefault((n.StageId, n.Code, BracketSlot.B)) : null,
                    n.BestOf ?? (rounds.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : stageBestOf), n.ScheduledStartTime,
                    n.SidePriorityTeam?.ToString(), n.SidePriorityGames);
            }).ToList();
    }

    // ------------------------------------------------------------------ core
    private async Task<(List<BracketNode> Nodes, List<BracketWarning> Warnings)> SyncAsync(SeasonInfo season, Guid stageId, bool createMatches, string? reason, CancellationToken ct)
    {
        var nodes = await db.Set<BracketNode>().Where(n => n.StageId == stageId).ToListAsync(ct);
        var warnings = new List<BracketWarning>();
        // A saved layout still waiting for its pairs has nothing to progress (propagating would void it).
        if (nodes.Count == 0 || BracketLayout.AwaitingEntries(nodes)) return (nodes, warnings);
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
        // Best Of: the node's own (hand-drawn layout), else per bracket round (stage setting), e.g. UB-R1 / LB-R1 = BO5, others BO7.
        var bestOfByRound = FormatRules.ParseBracketBestOf((await access.StageSettingsAsync(ready[0].StageId, ct))?.BracketBestOfJson);
        var matches = await matchFactory.CreateAsync(season,
            ready.Select(n => new NewMatchSpec(n.TeamAId!.Value, n.TeamBId!.Value, n.StageId, null, n.Round, n.Position + 1, n.Code,
                BestOf: n.BestOf ?? (bestOfByRound.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : null),
                ScheduledStartTime: n.ScheduledStartTime, SidePriorityTeam: n.SidePriorityTeam, SidePriorityGames: n.SidePriorityGames)).ToList(), reason, ct);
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
        // Best Of shown for every node, including future ones: match override → node → bracket round setting → stage/season Best Of.
        var bestOfByRound = FormatRules.ParseBracketBestOf(settings?.BracketBestOfJson);
        var stageBestOf = nodes.Count == 0 ? (int?)null : (await settingsResolver.ResolveAsync(nodes[0].SeasonId, stageId, null, ct)).BestOf;
        var dtos = nodes.OrderBy(n => n.Section).ThenBy(n => n.Round).ThenBy(n => n.Position).Select(n =>
        {
            var m = n.MatchId is { } id && matches.TryGetValue(id, out var x) ? x : null;
            return new BracketNodeDto(persisted ? n.Id : null, n.Code, n.Section.ToString(), n.Round, n.Position, n.SeedA, n.SeedB,
                TeamRef.OfNullable(n.TeamAId, teams), TeamRef.OfNullable(n.TeamBId, teams), n.WinnerToCode, n.WinnerToSlot?.ToString(),
                n.LoserToCode, n.LoserToSlot?.ToString(), n.State.ToString(), n.MatchId, m?.Code, m?.Status.ToString(), m?.TeamAScore, m?.TeamBScore,
                TeamRef.OfNullable(n.WinnerTeamId, teams), n.Warning, m is null ? n.ScheduledStartTime : m.ScheduledStartTime,
                m?.BestOfOverride ?? n.BestOf ?? (bestOfByRound.TryGetValue(FormatRules.BracketRoundKey(n), out var bo) ? bo : stageBestOf),
                n.Name, n.BestOf, n.SidePriorityTeam?.ToString(), n.SidePriorityGames);
        }).ToList();
        return new BracketDto(stageId, nodes.FirstOrDefault()?.Format.ToString(), persisted, settings?.AutoProgression ?? false, dtos, warnings,
            persisted && BracketLayout.AwaitingEntries(nodes));
    }
}
