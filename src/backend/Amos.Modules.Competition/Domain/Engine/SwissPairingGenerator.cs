namespace Amos.Modules.Competition.Domain.Engine;

/// <summary>A team entering a Swiss round with its current record.</summary>
public sealed record SwissTeam(Guid TeamId, int MatchWins, int GameDifference, int Seed, bool HadBye);

public sealed record SwissPair(Guid TeamAId, Guid TeamBId, bool IsRematch, bool IsFloat);

public sealed record SwissPairingResult(IReadOnlyList<SwissPair> Pairs, Guid? ByeTeamId, IReadOnlyList<string> Warnings);

/// <summary>
/// Automatic Swiss pairing suggestion (§8: manual pairing is preferred; this is only a preview the Referee
/// Lead may accept or edit). Teams are ordered by record; each team is paired with the closest team in the
/// order it has not played yet (same record first), with backtracking to avoid rematches. Rematches are only
/// proposed – with a warning – when no rematch-free pairing exists.
/// </summary>
public static class SwissPairingGenerator
{
    private const int MaxSearchSteps = 200_000;

    public static SwissPairingResult Suggest(IReadOnlyList<SwissTeam> teams, IReadOnlyCollection<(Guid, Guid)> previousPairings)
    {
        var played = new HashSet<(Guid, Guid)>(previousPairings.Select(p => Normalize(p.Item1, p.Item2)));
        var ordered = teams.OrderByDescending(t => t.MatchWins).ThenByDescending(t => t.GameDifference)
            .ThenBy(t => t.Seed).ThenBy(t => t.TeamId).ToList();
        var warnings = new List<string>();

        Guid? bye = null;
        if (ordered.Count % 2 == 1)
        {
            // Lowest-ranked team that has not had a bye yet (or the lowest-ranked team if everyone had one).
            var candidate = ordered.LastOrDefault(t => !t.HadBye) ?? ordered[^1];
            bye = candidate.TeamId;
            ordered.Remove(candidate);
        }

        var steps = 0;
        var pairs = new List<(SwissTeam A, SwissTeam B)>();
        var found = Search(ordered, pairs, played, allowRematch: false, ref steps);
        if (!found)
        {
            warnings.Add(CompetitionWarnings.SwissRematchUnavoidable);
            pairs.Clear();
            steps = 0;
            Search(ordered, pairs, played, allowRematch: true, ref steps);
        }

        var result = pairs.Select(p => new SwissPair(p.A.TeamId, p.B.TeamId,
            played.Contains(Normalize(p.A.TeamId, p.B.TeamId)), p.A.MatchWins != p.B.MatchWins)).ToList();
        if (result.Any(p => p.IsFloat)) warnings.Add(CompetitionWarnings.SwissFloat);
        return new SwissPairingResult(result, bye, warnings);
    }

    public static (Guid, Guid) Normalize(Guid a, Guid b) => a.CompareTo(b) <= 0 ? (a, b) : (b, a);

    private static bool Search(List<SwissTeam> remaining, List<(SwissTeam, SwissTeam)> pairs, HashSet<(Guid, Guid)> played,
        bool allowRematch, ref int steps)
    {
        if (remaining.Count == 0) return true;
        if (++steps > MaxSearchSteps) return false;
        var first = remaining[0];
        for (var j = 1; j < remaining.Count; j++)
        {
            var candidate = remaining[j];
            if (!allowRematch && played.Contains(Normalize(first.TeamId, candidate.TeamId))) continue;
            var rest = remaining.Where((_, idx) => idx != 0 && idx != j).ToList();
            pairs.Add((first, candidate));
            if (Search(rest, pairs, played, allowRematch, ref steps)) return true;
            pairs.RemoveAt(pairs.Count - 1);
        }
        return false;
    }
}
