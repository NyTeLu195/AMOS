using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Application;

/// <summary>Statistics entered for one completed attempt: at End Game, or supplemented / corrected afterwards.</summary>
public sealed record GameStatisticsData(int? DurationSeconds, IReadOnlyList<TeamStatisticsInput>? Teams,
    IReadOnlyList<PlayerStatisticsInput>? Players, Guid? MvpPlayerId, IReadOnlyList<string>? ScreenshotPaths, string? RefereeNotes,
    string? ImportedBattleId = null, string? ImportedSummaryJson = null);

/// <summary>Limits of the game summary export kept with the statistics.</summary>
public static class GameImport
{
    public const int BattleIdMaxLength = 64;
    /// <summary>One export row is ~15 KB; the limit leaves room without letting a client store anything.</summary>
    public const int SummaryMaxLength = 200_000;

    /// <summary>null (keep) / "" (remove) / a JSON object within the size limit.</summary>
    public static bool IsValid(string? summaryJson, string? battleId)
    {
        if ((battleId?.Trim().Length ?? 0) > BattleIdMaxLength) return false;
        if (summaryJson is null || summaryJson.Trim().Length == 0) return true;
        if (summaryJson.Length > SummaryMaxLength) return false;
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(summaryJson);
            return doc.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object;
        }
        catch (System.Text.Json.JsonException)
        {
            return false;
        }
    }
}

/// <summary>A rule violation: error code and, for Required / Disabled fields, the statistic field concerned.</summary>
public sealed record GameStatisticsProblem(string Code, string? Field = null);

/// <summary>
/// Validation of game statistics against <c>settings.GameStatistics</c> (§23.1): Required fields must be entered,
/// Disabled fields must not be, values are non-negative, teams are the two match teams and players / MVP belong to
/// the attempt lineup. Not entered stays null (never 0).
/// </summary>
public static class GameStatisticsRules
{
    public static GameStatisticsProblem? Validate(IReadOnlyDictionary<string, StatisticRequirement> requirements, Guid teamAId, Guid teamBId,
        IReadOnlyCollection<Guid> lineupPlayerIds, GameStatisticsData r)
    {
        StatisticRequirement Req(string field) => requirements.GetValueOrDefault(field, StatisticRequirement.Optional);
        static bool NonNegative(params int?[] values) => values.All(v => v is null or >= 0);

        var teams = r.Teams ?? [];
        var players = r.Players ?? [];
        if (teams.Any(t => t.TeamId != teamAId && t.TeamId != teamBId) || teams.Select(t => t.TeamId).Distinct().Count() != teams.Count)
            return new(MatchErrors.StatisticInvalid);
        if (players.Select(p => p.PlayerId).Distinct().Count() != players.Count)
            return new(MatchErrors.StatisticInvalid);
        if (!ResultScreenshots.IsValid(r.ScreenshotPaths))
            return new(MatchErrors.StatisticInvalid);
        if (!NonNegative(r.DurationSeconds) || teams.Any(t => !NonNegative(t.TowersDestroyed, t.Kills, t.Gold, t.Objectives)) ||
            players.Any(p => !NonNegative(p.Kills, p.Deaths, p.Assists)))
            return new(MatchErrors.StatisticInvalid);
        // Detail of the game summary export: informational, never required, only non-negative.
        if (teams.Any(t => !NonNegative(t.Deaths, t.Assists, t.DamageDealt, t.DamageTaken, t.Dragons, t.DarkSlayers, t.AncientDragons, t.FirstTowerSeconds)) ||
            players.Any(p => !NonNegative(p.Gold, p.DamageDealt, p.DamageTaken, p.Healing, p.LastHits, p.JungleKills, p.Level, p.KillParticipation, p.KdaScore, p.GameHeroId)) ||
            !GameImport.IsValid(r.ImportedSummaryJson, r.ImportedBattleId))
            return new(MatchErrors.StatisticInvalid);

        bool AllTeams(Func<TeamStatisticsInput, int?> f) => teams.Count == 2 && teams.All(t => f(t) is not null);
        bool AnyTeam(Func<TeamStatisticsInput, int?> f) => teams.Any(t => f(t) is not null);
        bool TeamField(string field, Func<TeamStatisticsInput, int?> f) => Req(field) == StatisticRequirement.Required ? AllTeams(f) : AnyTeam(f);

        var checks = new (string Field, bool Provided)[]
        {
            (StatisticFields.Duration, r.DurationSeconds is not null),
            (StatisticFields.TowersDestroyed, TeamField(StatisticFields.TowersDestroyed, t => t.TowersDestroyed)),
            (StatisticFields.Kills, TeamField(StatisticFields.Kills, t => t.Kills)),
            (StatisticFields.Gold, TeamField(StatisticFields.Gold, t => t.Gold)),
            (StatisticFields.Objectives, TeamField(StatisticFields.Objectives, t => t.Objectives)),
            (StatisticFields.Mvp, r.MvpPlayerId is not null),
            (StatisticFields.ResultScreenshot, ResultScreenshots.Normalize(r.ScreenshotPaths).Count > 0),
            (StatisticFields.RefereeNotes, !string.IsNullOrWhiteSpace(r.RefereeNotes)),
            (StatisticFields.PlayerKda, Req(StatisticFields.PlayerKda) == StatisticRequirement.Required
                ? lineupPlayerIds.All(id => players.Any(p => p.PlayerId == id && p.Kills is not null && p.Deaths is not null && p.Assists is not null))
                : players.Any(p => p.Kills is not null || p.Deaths is not null || p.Assists is not null)),
        };
        foreach (var (field, provided) in checks)
        {
            var rq = Req(field);
            if (rq == StatisticRequirement.Required && !provided) return new(MatchErrors.StatisticRequired, field);
            if (rq == StatisticRequirement.Disabled && provided) return new(MatchErrors.StatisticDisabled, field);
        }

        if (players.Any(p => !lineupPlayerIds.Contains(p.PlayerId)) || (r.MvpPlayerId is { } mvp && !lineupPlayerIds.Contains(mvp)))
            return new(MatchErrors.StatisticInvalid);
        return null;
    }
}
