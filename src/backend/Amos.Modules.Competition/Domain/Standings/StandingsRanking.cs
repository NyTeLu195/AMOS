using System.Text.Json;

namespace Amos.Modules.Competition.Domain.Standings;

/// <summary>
/// Pure rules for persisted standings (§34): applying a recalculation without touching manual / official
/// decisions, computing the effective rank (ManualRank over CalculatedRank), rank-change warnings and
/// automatic qualification.
/// </summary>
public static class StandingsRanking
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public sealed record MergeOutcome(
        IReadOnlyList<StandingEntry> Added,
        IReadOnlyList<StandingEntry> Removed,
        IReadOnlyList<Guid> CalculatedRankChanged,
        IReadOnlyList<int> NewPendingTieGroups);

    /// <summary>
    /// Copies calculated values into the persisted rows. ManualRank, OfficialRank and manual qualification
    /// are never modified here (automatic ranking never overwrites manual / published decisions, §34, §46).
    /// Rows of teams no longer in scope are removed only if they carry no manual or official decision.
    /// </summary>
    public static MergeOutcome ApplyCalculation(Guid tableId, List<StandingEntry> entries, StandingsResult result)
    {
        var byTeam = entries.ToDictionary(e => e.TeamId);
        var added = new List<StandingEntry>();
        var changed = new List<Guid>();
        var previouslyPending = entries.Where(e => e.IsPendingTieBreak).Select(e => e.TeamId).ToHashSet();
        var newPendingGroups = new HashSet<int>();

        foreach (var s in result.Standings)
        {
            if (!byTeam.TryGetValue(s.TeamId, out var e))
            {
                e = new StandingEntry { TableId = tableId, TeamId = s.TeamId };
                entries.Add(e);
                byTeam[s.TeamId] = e;
                added.Add(e);
            }
            else if (e.CalculatedRank != s.CalculatedRank)
            {
                changed.Add(s.TeamId);
            }

            e.MatchesPlayed = s.MatchesPlayed;
            e.MatchesWon = s.MatchesWon;
            e.MatchesLost = s.MatchesLost;
            e.GamesWon = s.GamesWon;
            e.GamesLost = s.GamesLost;
            e.GameDifference = s.GameDifference;
            e.BasePoints = s.BasePoints;
            e.DeductionPoints = s.DeductionPoints;
            e.AdjustmentPoints = s.AdjustmentPoints;
            e.RankingPoints = s.RankingPoints;
            e.TowersDestroyed = s.TowersDestroyed;
            e.TowersLost = s.TowersLost;
            e.TowerDifference = s.TowerDifference;
            e.TowerDataComplete = s.TowerDataComplete;
            e.IsDisqualified = s.IsDisqualified;
            e.CalculatedRank = s.CalculatedRank;
            e.IsPendingTieBreak = s.IsPendingTieBreak;
            e.TieGroup = s.TieGroup;
            e.ExplanationJson = JsonSerializer.Serialize(s.Explanation, JsonOptions);
            if (s.IsPendingTieBreak && !previouslyPending.Contains(s.TeamId) && s.TieGroup is { } g) newPendingGroups.Add(g);
        }

        var inResult = result.Standings.Select(s => s.TeamId).ToHashSet();
        var removed = entries.Where(e => !inResult.Contains(e.TeamId) && e.ManualRank is null && e.OfficialRank is null
                                         && e.QualificationSource == DecisionSource.Automatic).ToList();
        foreach (var r in removed) entries.Remove(r);

        RefreshWarnings(entries);
        return new MergeOutcome(added, removed, changed, newPendingGroups.ToList());
    }

    /// <summary>
    /// Effective rank = ManualRank when set; the other teams fill the remaining positions in calculated order.
    /// Teams still in an unresolved tie share the first position of their block.
    /// </summary>
    public static IReadOnlyDictionary<Guid, int> EffectiveRanks(IReadOnlyCollection<StandingEntry> entries)
    {
        var result = new Dictionary<Guid, int>();
        var taken = new HashSet<int>();
        foreach (var e in entries.Where(e => e.ManualRank is not null))
        {
            result[e.TeamId] = e.ManualRank!.Value;
            taken.Add(e.ManualRank.Value);
        }

        var next = 1;
        int NextFree()
        {
            while (taken.Contains(next)) next++;
            taken.Add(next);
            return next;
        }

        var automatic = entries.Where(e => e.ManualRank is null)
            .OrderBy(e => e.CalculatedRank).ThenBy(e => e.TeamId)
            .GroupBy(e => (e.CalculatedRank, Pending: e.IsPendingTieBreak ? e.TieGroup : null));
        foreach (var block in automatic)
        {
            var members = block.ToList();
            if (members.Count > 1 && members[0].IsPendingTieBreak)
            {
                var first = NextFree();
                for (var i = 1; i < members.Count; i++) NextFree();
                foreach (var m in members) result[m.TeamId] = first;
            }
            else
            {
                foreach (var m in members) result[m.TeamId] = NextFree();
            }
        }
        return result;
    }

    /// <summary>§34: warn when the calculated rank differs from a manual or published rank.</summary>
    public static void RefreshWarnings(IEnumerable<StandingEntry> entries)
    {
        foreach (var e in entries)
            e.RankWarning = (e.ManualRank is { } manual && manual != e.CalculatedRank)
                            || (e.OfficialRank is { } official && official != e.CalculatedRank);
    }

    /// <summary>
    /// Automatic qualification for rows whose decision source is Automatic: when the scope is completed,
    /// ranks 1..N qualify and the rest are eliminated; disqualified teams are eliminated. Teams whose
    /// qualification depends on an unresolved tie stay Pending. Returns the teams whose status changed.
    /// </summary>
    public static IReadOnlyList<Guid> ApplyAutomaticQualification(IReadOnlyCollection<StandingEntry> entries, int? qualifiedCount, bool scopeCompleted)
    {
        var changed = new List<Guid>();
        var ranks = RanksForQualification(entries);
        foreach (var e in entries.Where(e => e.QualificationSource == DecisionSource.Automatic))
        {
            var status = QualificationStatus.Pending;
            if (e.IsDisqualified) status = QualificationStatus.Eliminated;
            else if (qualifiedCount is { } n && scopeCompleted)
            {
                var rank = ranks[e.TeamId];
                var blockSize = e.ManualRank is null && e.IsPendingTieBreak
                    ? entries.Count(x => x.ManualRank is null && x.IsPendingTieBreak && x.TieGroup == e.TieGroup)
                    : 1;
                // A tie that straddles the qualification line cannot be decided automatically.
                if (rank + blockSize - 1 <= n) status = QualificationStatus.Qualified;
                else if (rank > n) status = QualificationStatus.Eliminated;
            }

            if (e.QualificationStatus != status)
            {
                e.QualificationStatus = status;
                changed.Add(e.TeamId);
            }
        }
        return changed;
    }

    /// <summary>Published official ranks when the table is published, otherwise the effective ranks.</summary>
    private static IReadOnlyDictionary<Guid, int> RanksForQualification(IReadOnlyCollection<StandingEntry> entries)
    {
        var effective = EffectiveRanks(entries);
        return entries.ToDictionary(e => e.TeamId, e => e.OfficialRank ?? effective[e.TeamId]);
    }

    /// <summary>
    /// True when automatic publication is allowed: nothing manual in the table and no pending tie.
    /// A manually published OfficialRank is therefore never replaced by an automatic one.
    /// </summary>
    public static bool CanAutoPublish(IReadOnlyCollection<StandingEntry> entries) =>
        entries.Count > 0
        && entries.All(e => e.ManualRank is null && !e.OfficialRankIsManual && !e.IsPendingTieBreak);

    /// <summary>Copies effective ranks into OfficialRank (explicit publish or allowed automatic publish).</summary>
    public static void Publish(IReadOnlyCollection<StandingEntry> entries)
    {
        var effective = EffectiveRanks(entries);
        foreach (var e in entries)
        {
            e.OfficialRank = effective[e.TeamId];
            e.OfficialRankIsManual = e.ManualRank is not null;
        }
        RefreshWarnings(entries);
    }
}
