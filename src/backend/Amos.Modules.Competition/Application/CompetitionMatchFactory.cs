using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

public sealed record NewMatchSpec(
    Guid TeamAId,
    Guid TeamBId,
    Guid? StageId,
    Guid? GroupId,
    int? Round,
    int? MatchOrder,
    string? BracketPosition,
    MatchKind Kind = MatchKind.Regular,
    int? BestOf = null,
    DateTime? ScheduledStartTime = null,
    MatchTeamSlot? SidePriorityTeam = null,
    int? SidePriorityGames = null);

/// <summary>
/// Creates matches for generated pairings / brackets with the same rules as manual scheduling (§9):
/// code <c>{SeasonCode}-M###</c>, both teams registered in the season, distinct teams, no date unless
/// the bracket node planned one (order of play stays manual, §8). Added to the current unit of work; the caller saves.
/// </summary>
public sealed class CompetitionMatchFactory(AmosDbContext db, IAuditLogger audit, IRealtimePublisher realtime)
{
    public async Task<IReadOnlyList<Match>> CreateAsync(SeasonInfo season, IReadOnlyList<NewMatchSpec> specs, string? reason, CancellationToken ct)
    {
        if (specs.Count == 0) return [];
        foreach (var s in specs)
        {
            if (s.TeamAId == s.TeamBId) throw new BusinessRuleException(MatchErrors.TeamsMustDiffer);
            if (s.BestOf is { } bo && bo is not (1 or 3 or 5 or 7)) throw new ValidationException(MatchErrors.BestOfInvalid);
        }

        var teamIds = specs.SelectMany(s => new[] { s.TeamAId, s.TeamBId }).Distinct().ToList();
        var registered = await db.Set<SeasonTeam>().Where(x => x.SeasonId == season.Id && teamIds.Contains(x.TeamId)).Select(x => x.TeamId).ToListAsync(ct);
        if (registered.Count != teamIds.Count) throw new BusinessRuleException(MatchErrors.TeamNotInSeason);

        var prefix = $"{season.Code}-M";
        var taken = (await db.Set<Match>().Where(m => m.Code.StartsWith(prefix)).Select(m => m.Code).ToListAsync(ct)).ToHashSet();
        taken.UnionWith(db.Set<Match>().Local.Select(m => m.Code));
        var next = await db.Set<Match>().CountAsync(m => m.SeasonId == season.Id, ct) + 1;

        var created = new List<Match>();
        foreach (var s in specs)
        {
            string code;
            while (taken.Contains(code = $"{prefix}{next:000}")) next++;
            taken.Add(code);
            var match = new Match
            {
                Code = code,
                TournamentId = season.TournamentId,
                SeasonId = season.Id,
                StageId = s.StageId,
                GroupId = s.GroupId,
                Round = s.Round,
                MatchOrder = s.MatchOrder,
                BracketPosition = s.BracketPosition,
                Kind = s.Kind,
                TeamAId = s.TeamAId,
                TeamBId = s.TeamBId,
                BestOfOverride = s.BestOf,
                ScheduledStartTime = s.ScheduledStartTime,
                SidePriorityTeam = s.SidePriorityTeam,
                SidePriorityGames = s.SidePriorityTeam is null ? null : s.SidePriorityGames,
            };
            db.Set<Match>().Add(match);
            created.Add(match);
            audit.Log(AuditActions.MatchScheduling, nameof(Match), match.Id, newValue: new
            {
                match.Code, s.TeamAId, s.TeamBId, s.StageId, s.GroupId, s.Round, s.MatchOrder, s.BracketPosition, Kind = s.Kind.ToString(), s.BestOf, s.ScheduledStartTime,
                SidePriorityTeam = s.SidePriorityTeam?.ToString(), s.SidePriorityGames, Source = "CompetitionEngine",
            }, reason: reason, scope: new AuditScope(season.TournamentId, match.Id));
            realtime.Publish(MatchEvents.Scheduled, new { matchId = match.Id }, RealtimeGroups.Operations);
        }
        return created;
    }
}
