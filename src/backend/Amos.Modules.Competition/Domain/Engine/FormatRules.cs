using System.Text.Json;

namespace Amos.Modules.Competition.Domain.Engine;

public enum SwissTeamStatus { Active, Advanced, Eliminated }

/// <summary>
/// Stage format rules that change the Best Of of generated matches: Swiss "first to N wins / N losses" with decisive
/// matches played in a longer series, and elimination brackets with a Best Of per round.
/// </summary>
public static class FormatRules
{
    public static bool IsValidBestOf(int? bestOf) => bestOf is null or 1 or 3 or 5 or 7;

    // ------------------------------------------------------------------ swiss

    public static SwissTeamStatus SwissStatus(int wins, int losses, int? winsToAdvance, int? lossesToEliminate) =>
        winsToAdvance is { } w && wins >= w ? SwissTeamStatus.Advanced
        : lossesToEliminate is { } l && losses >= l ? SwissTeamStatus.Eliminated
        : SwissTeamStatus.Active;

    /// <summary>
    /// A pairing is decisive when its result can make one of the teams advance or be eliminated (a team one win from
    /// <paramref name="winsToAdvance"/> or one loss from <paramref name="lossesToEliminate"/>). Decisive pairings use
    /// <paramref name="decisiveBestOf"/>; others return null (stage/season Best Of).
    /// </summary>
    public static int? SwissPairBestOf((int Wins, int Losses) a, (int Wins, int Losses) b, int? winsToAdvance, int? lossesToEliminate, int? decisiveBestOf)
    {
        if (decisiveBestOf is null) return null;
        var decisive = (winsToAdvance is { } w && (a.Wins == w - 1 || b.Wins == w - 1)) ||
                       (lossesToEliminate is { } l && (a.Losses == l - 1 || b.Losses == l - 1));
        return decisive ? decisiveBestOf : null;
    }

    // ------------------------------------------------------------------ brackets

    /// <summary>Round key of a bracket node: <c>UB-R1</c>/<c>LB-R2</c> (double elimination), <c>R1</c> (single), <c>GF</c>.</summary>
    public static string BracketRoundKey(BracketNode node) => node.Section switch
    {
        BracketSection.GrandFinal => "GF",
        BracketSection.Lower => $"LB-R{node.Round}",
        _ => node.Format == BracketFormat.DoubleElimination ? $"UB-R{node.Round}" : $"R{node.Round}",
    };

    public static IReadOnlyDictionary<string, int> ParseBracketBestOf(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return new Dictionary<string, int>();
        return JsonSerializer.Deserialize<Dictionary<string, int>>(json) ?? new Dictionary<string, int>();
    }

    /// <summary>Valid keys: GF, R{n}, UB-R{n}, LB-R{n}; values 1/3/5/7.</summary>
    public static bool IsValidBracketBestOf(IReadOnlyDictionary<string, int>? map) =>
        map is null || map.All(kv => IsValidBestOf(kv.Value) &&
            System.Text.RegularExpressions.Regex.IsMatch(kv.Key, "^(GF|R[1-9][0-9]?|UB-R[1-9][0-9]?|LB-R[1-9][0-9]?)$"));
}
