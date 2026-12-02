using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Standings;
using Amos.Modules.Discipline.Contracts;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

/// <summary>Standings scope: whole season (StageId null), one stage (GroupId null) or one group.</summary>
public sealed record StandingsScope(Guid SeasonId, Guid? StageId, Guid? GroupId);

public sealed record LoadedStandingsData(
    SeasonInfo Season,
    RankingSettings Ranking,
    StandingsInput Input,
    bool ScopeCompleted,
    IReadOnlyList<StandingsWarning> Warnings);

/// <summary>
/// Reads official results for a scope and turns them into <see cref="StandingsInput"/> (§32): only Completed
/// matches, Voided and Friendly excluded, TieBreak matches flagged; tower statistics of counted games only
/// (games that never took place / do not count for statistics are ignored, missing values stay null).
/// </summary>
public sealed class StandingsDataLoader(
    AmosDbContext db,
    ITournamentDirectory directory,
    IMatchSettingsResolver settingsResolver,
    IEnumerable<IRankingPenaltySource> penaltySources)
{
    public async Task<LoadedStandingsData> LoadAsync(StandingsScope scope, CancellationToken ct)
    {
        var season = await directory.GetSeasonAsync(scope.SeasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        if (scope.GroupId is not null && scope.StageId is null) throw new BusinessRuleException(CompetitionErrors.GroupNotInStage);
        await directory.ValidateStructureAsync(scope.SeasonId, scope.StageId, scope.GroupId, ct);
        var warnings = new List<StandingsWarning>();
        var ranking = (await settingsResolver.ResolveAsync(scope.SeasonId, scope.StageId, null, ct)).Ranking;

        var scopeMatches = ScopeMatches(db, scope);
        var counted = await scopeMatches.AsNoTracking()
            .Where(m => m.Status == MatchStatus.Completed && m.ResultType != MatchResultType.Voided && m.Kind != MatchKind.Friendly)
            .ToListAsync(ct);
        var open = await scopeMatches.AnyAsync(m => m.Kind != MatchKind.Friendly && m.Kind != MatchKind.TieBreak
                                                     && m.Status != MatchStatus.Cancelled && m.Status != MatchStatus.Completed, ct);
        var anyRegular = await scopeMatches.AnyAsync(m => m.Kind != MatchKind.Friendly && m.Kind != MatchKind.TieBreak && m.Status != MatchStatus.Cancelled, ct);

        var matchIds = counted.Select(m => m.Id).ToList();
        var games = await db.Set<Game>().AsNoTracking()
            .Where(g => matchIds.Contains(g.MatchId) && g.Status == GameStatus.Completed && g.CountsForStatistics && g.OfficialAttemptId != null)
            .Select(g => new { g.MatchId, AttemptId = g.OfficialAttemptId!.Value })
            .ToListAsync(ct);
        var attemptIds = games.Select(g => g.AttemptId).ToList();
        var stats = await db.Set<TeamGameStatistics>().AsNoTracking()
            .Where(s => attemptIds.Contains(s.AttemptId))
            .Select(s => new { s.AttemptId, s.TeamId, s.TowersDestroyed })
            .ToListAsync(ct);

        var bestOfByStage = new Dictionary<Guid, int>();
        var records = new List<MatchRecord>();
        foreach (var m in counted)
        {
            var towers = games.Where(g => g.MatchId == m.Id).Select(g => new GameTowers(
                stats.FirstOrDefault(s => s.AttemptId == g.AttemptId && s.TeamId == m.TeamAId)?.TowersDestroyed,
                stats.FirstOrDefault(s => s.AttemptId == g.AttemptId && s.TeamId == m.TeamBId)?.TowersDestroyed)).ToList();
            records.Add(new MatchRecord(m.Id, m.TeamAId, m.TeamBId, m.TeamAScore, m.TeamBScore, m.WinnerTeamId,
                await BestOfAsync(m, bestOfByStage, ct), m.Kind == MatchKind.TieBreak, towers));
        }

        var teams = await ScopeTeamsAsync(scope, ct);

        var deductions = new Dictionary<Guid, decimal>();
        var disqualified = new HashSet<Guid>();
        var sources = penaltySources.ToList();
        if (sources.Count == 0) warnings.Add(new StandingsWarning(CompetitionWarnings.PenaltySourceUnavailable));
        foreach (var source in sources)
        {
            foreach (var d in await source.GetPointDeductionsAsync(scope.SeasonId, scope.StageId, ct))
                deductions[d.TeamId] = deductions.GetValueOrDefault(d.TeamId) + Math.Abs(d.Points);
            disqualified.UnionWith(await source.GetDisqualifiedTeamsAsync(scope.SeasonId, ct));
        }

        var adjustments = (await db.Set<RankingPointAdjustment>().AsNoTracking()
                .Where(a => a.SeasonId == scope.SeasonId && a.RevokedAt == null && (scope.StageId == null || a.StageId == null || a.StageId == scope.StageId))
                .Select(a => new { a.TeamId, a.Points })
                .ToListAsync(ct))
            .GroupBy(a => a.TeamId)
            .ToDictionary(g => g.Key, g => g.Sum(a => a.Points));

        var input = new StandingsInput(teams, records, ranking, deductions, adjustments, disqualified);
        return new LoadedStandingsData(season, ranking, input, anyRegular && !open, warnings);
    }

    public static IQueryable<Match> ScopeMatches(AmosDbContext db, StandingsScope scope)
    {
        var q = db.Set<Match>().Where(m => m.SeasonId == scope.SeasonId);
        if (scope.StageId is { } stageId) q = q.Where(m => m.StageId == stageId);
        if (scope.GroupId is { } groupId) q = q.Where(m => m.GroupId == groupId);
        return q;
    }

    /// <summary>
    /// Group: its members. Stage: members of its groups, teams of its matches and bracket; season teams when
    /// the stage has none yet. Season: all season teams. Teams of counted matches are always added.
    /// </summary>
    public async Task<IReadOnlyList<Guid>> ScopeTeamsAsync(StandingsScope scope, CancellationToken ct)
    {
        if (scope.GroupId is { } groupId)
            return await db.Set<GroupTeam>().AsNoTracking().Where(g => g.GroupId == groupId)
                .OrderBy(g => g.Seed).Select(g => g.TeamId).ToListAsync(ct);

        var seasonTeams = db.Set<SeasonTeam>().AsNoTracking().Where(s => s.SeasonId == scope.SeasonId);
        if (scope.StageId is not { } stageId)
            return await seasonTeams.OrderBy(s => s.Seed == null).ThenBy(s => s.Seed).Select(s => s.TeamId).ToListAsync(ct);

        var groupIds = db.Set<Group>().Where(g => g.StageId == stageId).Select(g => g.Id);
        var teams = await db.Set<GroupTeam>().AsNoTracking().Where(g => groupIds.Contains(g.GroupId)).Select(g => g.TeamId).ToListAsync(ct);
        var matchTeams = await db.Set<Match>().AsNoTracking()
            .Where(m => m.SeasonId == scope.SeasonId && m.StageId == stageId && m.Status != MatchStatus.Cancelled && m.Kind != MatchKind.Friendly)
            .Select(m => new { m.TeamAId, m.TeamBId }).ToListAsync(ct);
        teams.AddRange(matchTeams.SelectMany(m => new[] { m.TeamAId, m.TeamBId }));
        var bracketTeams = await db.Set<BracketNode>().AsNoTracking().Where(n => n.StageId == stageId)
            .Select(n => new { n.TeamAId, n.TeamBId }).ToListAsync(ct);
        teams.AddRange(bracketTeams.SelectMany(n => new[] { n.TeamAId, n.TeamBId }).Where(t => t is not null).Select(t => t!.Value));
        if (teams.Count == 0)
            return await seasonTeams.OrderBy(s => s.Seed == null).ThenBy(s => s.Seed).Select(s => s.TeamId).ToListAsync(ct);
        return teams.Distinct().ToList();
    }

    /// <summary>Best Of of a match: prepared snapshot, then scheduling override, then the configuration of its stage.</summary>
    private async Task<int> BestOfAsync(Match m, Dictionary<Guid, int> cache, CancellationToken ct)
    {
        if (SettingsJson.Deserialize<MatchSettings>(m.SettingsSnapshotJson) is { } snapshot) return snapshot.BestOf;
        if (m.BestOfOverride is { } bo) return bo;
        var key = m.StageId ?? Guid.Empty;
        if (!cache.TryGetValue(key, out var resolved))
        {
            resolved = (await settingsResolver.ResolveAsync(m.SeasonId, m.StageId, SettingsJson.Deserialize<SettingsOverride>(m.SettingsOverrideJson), ct)).BestOf;
            if (m.SettingsOverrideJson is null) cache[key] = resolved;
        }
        return resolved;
    }
}
