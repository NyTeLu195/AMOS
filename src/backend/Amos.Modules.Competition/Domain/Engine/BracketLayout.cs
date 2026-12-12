namespace Amos.Modules.Competition.Domain.Engine;

/// <summary>A layout problem: error code and the node (or slot) it concerns.</summary>
public sealed record BracketLayoutIssue(string Code, string? NodeCode, string? Slot = null);

/// <summary>
/// Hand-drawn bracket layouts (ADR-058): the matches, where each winner / loser goes and the Best Of, set up before
/// the teams are known. A slot nobody is routed to is an <i>entry slot</i>: it receives a team when the first-round
/// pairs are entered (an entry slot left empty is a bye).
/// </summary>
public static class BracketLayout
{
    public const int MaxNodes = 512;
    public const int MaxCodeLength = 32;
    public const int MaxNameLength = 64;

    /// <summary>Slots that no winner / loser route leads to, in display order (section, round, position, A before B).</summary>
    public static IReadOnlyList<(BracketNode Node, BracketSlot Slot)> EntrySlots(IReadOnlyList<BracketNode> nodes)
    {
        var fed = new HashSet<(string, BracketSlot)>();
        foreach (var n in nodes)
        {
            if (n.WinnerToCode is { } wc && n.WinnerToSlot is { } ws) fed.Add((wc, ws));
            if (n.LoserToCode is { } lc && n.LoserToSlot is { } ls) fed.Add((lc, ls));
        }
        return nodes.OrderBy(n => n.Section).ThenBy(n => n.Round).ThenBy(n => n.Position)
            .SelectMany(n => new[] { BracketSlot.A, BracketSlot.B }.Where(s => !fed.Contains((n.Code, s))).Select(s => (n, s)))
            .ToList();
    }

    /// <summary>True while a saved layout waits for its first-round pairs: no team, no match, nothing played.</summary>
    public static bool AwaitingEntries(IReadOnlyList<BracketNode> nodes) =>
        nodes.Count > 0 && nodes.All(n => n.TeamAId is null && n.TeamBId is null && n.MatchId is null && n.State == BracketNodeState.Pending);

    /// <summary>Every problem of a layout (empty list = valid).</summary>
    public static IReadOnlyList<BracketLayoutIssue> Validate(IReadOnlyList<BracketNode> nodes)
    {
        var issues = new List<BracketLayoutIssue>();
        if (nodes.Count < 1) return [new BracketLayoutIssue(CompetitionErrors.BracketLayoutEmpty, null)];
        if (nodes.Count > MaxNodes) return [new BracketLayoutIssue(CompetitionErrors.BracketTooManyTeams, null)];

        var codes = new HashSet<string>(StringComparer.Ordinal);
        foreach (var n in nodes)
        {
            if (string.IsNullOrWhiteSpace(n.Code) || n.Code.Length > MaxCodeLength || n.Code.Trim() != n.Code)
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutCodeInvalid, n.Code));
            else if (!codes.Add(n.Code))
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutCodeDuplicate, n.Code));
            if (n.Name is { Length: > MaxNameLength })
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutCodeInvalid, n.Code));
            if (!FormatRules.IsValidBestOf(n.BestOf))
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketBestOfInvalid, n.Code));
            if (n.Round < 1 || n.Round > 64 || n.Position < 0 || n.Position > MaxNodes || !Enum.IsDefined(n.Section))
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutPositionInvalid, n.Code));
        }
        foreach (var dup in nodes.GroupBy(n => (n.Section, n.Round, n.Position)).Where(g => g.Count() > 1))
            issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutPositionInvalid, dup.Skip(1).First().Code));

        var feeders = new Dictionary<(string, BracketSlot), List<string>>();
        void Route(BracketNode from, string? to, BracketSlot? slot)
        {
            if (to is null && slot is null) return;
            if (to is null || slot is null || !Enum.IsDefined(slot.Value) || to == from.Code || !codes.Contains(to))
            {
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutTargetInvalid, from.Code));
                return;
            }
            if (!feeders.TryGetValue((to, slot.Value), out var list)) feeders[(to, slot.Value)] = list = [];
            list.Add(from.Code);
        }
        foreach (var n in nodes)
        {
            Route(n, n.WinnerToCode, n.WinnerToSlot);
            Route(n, n.LoserToCode, n.LoserToSlot);
            if (n.WinnerToCode is not null && n.WinnerToCode == n.LoserToCode && n.WinnerToSlot == n.LoserToSlot)
                issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutSlotTaken, n.WinnerToCode, n.WinnerToSlot?.ToString()));
        }
        foreach (var ((code, slot), from) in feeders.Where(f => f.Value.Count > 1))
            issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutSlotTaken, code, slot.ToString()));

        if (HasCycle(nodes, codes)) issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutCycle, null));
        var finals = nodes.Count(n => n.WinnerToCode is null);
        if (finals != 1) issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutFinalCount, null));
        if (EntrySlots(nodes).Count < 2) issues.Add(new BracketLayoutIssue(CompetitionErrors.BracketLayoutEntriesMissing, null));
        return issues.Distinct().ToList();
    }

    private static bool HasCycle(IReadOnlyList<BracketNode> nodes, HashSet<string> codes)
    {
        var next = nodes.GroupBy(n => n.Code).ToDictionary(g => g.Key,
            g => g.SelectMany(n => new[] { n.WinnerToCode, n.LoserToCode }).Where(c => c is not null && codes.Contains(c)).Select(c => c!).ToList());
        var state = new Dictionary<string, int>(); // 1 = on the stack, 2 = done
        bool Visit(string code)
        {
            if (state.TryGetValue(code, out var s)) return s == 1;
            state[code] = 1;
            foreach (var to in next.GetValueOrDefault(code) ?? []) if (Visit(to)) return true;
            state[code] = 2;
            return false;
        }
        return next.Keys.Any(Visit);
    }
}
