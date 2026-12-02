using Amos.BuildingBlocks.Errors;

namespace Amos.Modules.Competition.Domain.Engine;

/// <summary>
/// Builds Single / Double Elimination brackets from a seed list (§8 "Sinh Playoffs Bracket"). The bracket
/// size is the next power of two; missing seeds become byes for the top seeds (standard 1 vs N seeding).
/// Double elimination: Upper Bracket, Lower Bracket (losers drop in, mirrored to limit early rematches)
/// and a single Grand Final (UB winner = slot A, LB winner = slot B). A bracket reset, if the rules require
/// one, is created manually as an additional match.
/// </summary>
public static class BracketGenerator
{
    public const int MaxTeams = 256;
    public const string GrandFinalCode = "GF";

    public static List<BracketNode> Generate(BracketFormat format, IReadOnlyList<Guid> seeds, Guid seasonId, Guid stageId)
    {
        if (seeds.Distinct().Count() != seeds.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        var minimum = format == BracketFormat.DoubleElimination ? 3 : 2;
        if (seeds.Count < minimum) throw new BusinessRuleException(CompetitionErrors.NotEnoughTeams);
        if (seeds.Count > MaxTeams) throw new BusinessRuleException(CompetitionErrors.BracketTooManyTeams);

        var size = 2;
        while (size < seeds.Count) size *= 2;
        var rounds = (int)Math.Log2(size);
        var double_ = format == BracketFormat.DoubleElimination;
        var nodes = new List<BracketNode>();

        string UpperCode(int round, int position) => double_ ? $"UB-R{round}-M{position + 1}" : $"R{round}-M{position + 1}";
        string LowerCode(int round, int position) => $"LB-R{round}-M{position + 1}";

        BracketNode NewNode(string code, BracketSection section, int round, int position) => new()
        {
            SeasonId = seasonId, StageId = stageId, Format = format, Code = code, Section = section, Round = round, Position = position,
            State = BracketNodeState.Pending,
        };

        // Upper bracket (the whole bracket for single elimination).
        var order = SeedOrder(size);
        for (var r = 1; r <= rounds; r++)
        {
            var count = size >> r;
            for (var p = 0; p < count; p++)
            {
                var node = NewNode(UpperCode(r, p), BracketSection.Upper, r, p);
                if (r == 1)
                {
                    node.SeedA = order[2 * p];
                    node.SeedB = order[2 * p + 1];
                    node.TeamAId = node.SeedA <= seeds.Count ? seeds[node.SeedA.Value - 1] : null;
                    node.TeamBId = node.SeedB <= seeds.Count ? seeds[node.SeedB.Value - 1] : null;
                }
                if (r < rounds)
                {
                    node.WinnerToCode = UpperCode(r + 1, p / 2);
                    node.WinnerToSlot = p % 2 == 0 ? BracketSlot.A : BracketSlot.B;
                }
                else if (double_)
                {
                    node.WinnerToCode = GrandFinalCode;
                    node.WinnerToSlot = BracketSlot.A;
                }
                nodes.Add(node);
            }
        }

        if (!double_) return nodes;

        // Lower bracket: for j = 1..rounds-1, round 2j-1 pairs survivors (or UB round-1 losers when j = 1),
        // round 2j receives the losers of UB round j+1.
        var lowerRounds = 2 * (rounds - 1);
        for (var lr = 1; lr <= lowerRounds; lr++)
        {
            var j = (lr + 1) / 2;
            var count = size >> (j + 1);
            for (var p = 0; p < count; p++)
            {
                var node = NewNode(LowerCode(lr, p), BracketSection.Lower, lr, p);
                if (lr == lowerRounds)
                {
                    node.WinnerToCode = GrandFinalCode;
                    node.WinnerToSlot = BracketSlot.B;
                }
                else if (lr % 2 == 1)
                {
                    node.WinnerToCode = LowerCode(lr + 1, p);
                    node.WinnerToSlot = BracketSlot.A;
                }
                else
                {
                    node.WinnerToCode = LowerCode(lr + 1, p / 2);
                    node.WinnerToSlot = p % 2 == 0 ? BracketSlot.A : BracketSlot.B;
                }
                nodes.Add(node);
            }
        }

        foreach (var upper in nodes.Where(n => n.Section == BracketSection.Upper))
        {
            if (upper.Round == 1)
            {
                upper.LoserToCode = LowerCode(1, upper.Position / 2);
                upper.LoserToSlot = upper.Position % 2 == 0 ? BracketSlot.A : BracketSlot.B;
            }
            else
            {
                var count = size >> upper.Round;
                // Mirrored drop-in position to avoid immediate rematches of the same half.
                upper.LoserToCode = LowerCode(2 * (upper.Round - 1), count - 1 - upper.Position);
                upper.LoserToSlot = BracketSlot.B;
            }
        }

        nodes.Add(NewNode(GrandFinalCode, BracketSection.GrandFinal, 1, 0));
        return nodes;
    }

    /// <summary>Standard bracket seed order: 1 v N, with seeds 1 and 2 only able to meet in the final.</summary>
    public static IReadOnlyList<int> SeedOrder(int size)
    {
        var order = new List<int> { 1 };
        while (order.Count < size)
        {
            var total = order.Count * 2 + 1;
            order = order.SelectMany(s => new[] { s, total - s }).ToList();
        }
        return order;
    }
}
