using Amos.BuildingBlocks.Errors;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using static Amos.Modules.Competition.Tests.TestData;

namespace Amos.Modules.Competition.Tests;

public sealed class BracketGeneratorTests
{
    private static List<Guid> Seeds(int n) => Enumerable.Range(1, n).Select(Team).ToList();
    private static BracketNode Node(List<BracketNode> nodes, string code) => nodes.Single(n => n.Code == code);

    [Fact]
    public void Seed_order_keeps_top_seeds_apart()
    {
        Assert.Equal([1, 8, 4, 5, 2, 7, 3, 6], BracketGenerator.SeedOrder(8));
        Assert.Equal([1, 4, 2, 3], BracketGenerator.SeedOrder(4));
    }

    [Fact]
    public void Single_elimination_of_eight_teams()
    {
        var seeds = Seeds(8);
        var nodes = BracketGenerator.Generate(BracketFormat.SingleElimination, seeds, Guid.NewGuid(), Guid.NewGuid());

        Assert.Equal(7, nodes.Count);
        var first = Node(nodes, "R1-M1");
        Assert.Equal((seeds[0], seeds[7]), (first.TeamAId!.Value, first.TeamBId!.Value));
        Assert.Equal(("R2-M1", BracketSlot.A), (first.WinnerToCode, first.WinnerToSlot!.Value));
        Assert.Equal(("R2-M1", BracketSlot.B), (Node(nodes, "R1-M2").WinnerToCode, Node(nodes, "R1-M2").WinnerToSlot!.Value));
        Assert.Null(Node(nodes, "R3-M1").WinnerToCode);
        Assert.All(nodes, n => Assert.Null(n.LoserToCode));

        var result = BracketEngine.Propagate(nodes, _ => false);
        Assert.Equal(4, result.BecameReady.Count);
    }

    [Fact]
    public void Missing_seeds_become_byes_for_the_top_seeds()
    {
        var seeds = Seeds(5);
        var nodes = BracketGenerator.Generate(BracketFormat.SingleElimination, seeds, Guid.NewGuid(), Guid.NewGuid());
        BracketEngine.Propagate(nodes, _ => false);

        // Seeds 1, 2, 3 have byes; only 4 v 5 is played in round 1.
        Assert.Equal(3, nodes.Count(n => n.Round == 1 && n.State == BracketNodeState.Bye));
        var played = nodes.Single(n => n.Round == 1 && n.State == BracketNodeState.Ready);
        Assert.Equal(new[] { seeds[3], seeds[4] }.OrderBy(x => x), new[] { played.TeamAId!.Value, played.TeamBId!.Value }.OrderBy(x => x));
        Assert.Equal(seeds[0], Node(nodes, "R2-M1").TeamAId);
        var r2m2 = Node(nodes, "R2-M2");
        Assert.Equal(BracketNodeState.Ready, r2m2.State); // seeds 2 and 3 meet in round 2
    }

    [Fact]
    public void Single_elimination_progression_fills_next_round()
    {
        var seeds = Seeds(4);
        var nodes = BracketGenerator.Generate(BracketFormat.SingleElimination, seeds, Guid.NewGuid(), Guid.NewGuid());
        BracketEngine.Propagate(nodes, _ => false);

        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), seeds[3], _ => false); // upset: 4 beats 1
        Assert.Equal(seeds[3], Node(nodes, "R2-M1").TeamAId);
        Assert.Equal(BracketNodeState.Pending, Node(nodes, "R2-M1").State);

        var r = BracketEngine.RecordResult(nodes, Node(nodes, "R1-M2"), seeds[1], _ => false);
        Assert.Equal(BracketNodeState.Ready, Node(nodes, "R2-M1").State);
        Assert.Contains(r.BecameReady, n => n.Code == "R2-M1");
    }

    [Fact]
    public void Double_elimination_of_four_teams_routes_losers_and_reaches_grand_final()
    {
        var s = Seeds(4);
        var nodes = BracketGenerator.Generate(BracketFormat.DoubleElimination, s, Guid.NewGuid(), Guid.NewGuid());
        Assert.Equal(["GF", "LB-R1-M1", "LB-R2-M1", "UB-R1-M1", "UB-R1-M2", "UB-R2-M1"], nodes.Select(n => n.Code).OrderBy(c => c, StringComparer.Ordinal));
        BracketEngine.Propagate(nodes, _ => false);

        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R1-M1"), s[0], _ => false); // 1 beats 4
        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R1-M2"), s[1], _ => false); // 2 beats 3
        var lb1 = Node(nodes, "LB-R1-M1");
        Assert.Equal((s[3], s[2]), (lb1.TeamAId!.Value, lb1.TeamBId!.Value));
        Assert.Equal(BracketNodeState.Ready, lb1.State);

        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R2-M1"), s[1], _ => false); // 2 wins upper final
        BracketEngine.RecordResult(nodes, lb1, s[2], _ => false);                      // 3 survives
        var lb2 = Node(nodes, "LB-R2-M1");
        Assert.Equal((s[2], s[0]), (lb2.TeamAId!.Value, lb2.TeamBId!.Value));          // 3 v upper-final loser 1

        BracketEngine.RecordResult(nodes, lb2, s[0], _ => false);
        var gf = Node(nodes, "GF");
        Assert.Equal((s[1], s[0]), (gf.TeamAId!.Value, gf.TeamBId!.Value));
        Assert.Equal(BracketNodeState.Ready, gf.State);
    }

    [Theory]
    [InlineData(3)]
    [InlineData(5)]
    [InlineData(6)]
    [InlineData(8)]
    [InlineData(11)]
    public void Double_elimination_with_byes_can_always_be_played_to_the_end(int teamCount)
    {
        var seeds = Seeds(teamCount);
        var nodes = BracketGenerator.Generate(BracketFormat.DoubleElimination, seeds, Guid.NewGuid(), Guid.NewGuid());
        BracketEngine.Propagate(nodes, _ => false);

        var matchesPlayed = 0;
        for (var guard = 0; guard < 1000; guard++)
        {
            var ready = nodes.FirstOrDefault(n => n.State == BracketNodeState.Ready);
            if (ready is null) break;
            // Higher seed (lower index) always wins.
            var winner = seeds.IndexOf(ready.TeamAId!.Value) < seeds.IndexOf(ready.TeamBId!.Value) ? ready.TeamAId!.Value : ready.TeamBId!.Value;
            BracketEngine.RecordResult(nodes, ready, winner, _ => false);
            matchesPlayed++;
        }

        var gf = Node(nodes, "GF");
        Assert.Equal(BracketNodeState.Completed, gf.State);
        Assert.Equal(seeds[0], gf.WinnerTeamId);
        Assert.Equal(seeds[1], gf.LoserTeamId);
        Assert.Equal(2 * teamCount - 2, matchesPlayed); // every team except the champion is eliminated after exactly two losses
        Assert.DoesNotContain(nodes, n => n.State is BracketNodeState.Pending or BracketNodeState.Ready);
    }

    [Fact]
    public void Result_change_does_not_touch_a_downstream_match_that_already_started()
    {
        var s = Seeds(4);
        var nodes = BracketGenerator.Generate(BracketFormat.SingleElimination, s, Guid.NewGuid(), Guid.NewGuid());
        BracketEngine.Propagate(nodes, _ => false);
        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), s[0], _ => false);
        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M2"), s[1], _ => false);
        var final = Node(nodes, "R2-M1");
        final.MatchId = Guid.NewGuid();
        final.State = BracketNodeState.Scheduled;

        // Official result of semi-final 1 changes (e.g. penalty) while the final is already in progress.
        var result = BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), s[3], id => id == final.MatchId);

        Assert.Equal(s[0], final.TeamAId);
        Assert.Contains(result.Warnings, w => w.NodeCode == "R2-M1" && w.Code == CompetitionWarnings.BracketResultChangedDownstreamLocked);
        Assert.Equal(CompetitionWarnings.BracketResultChangedDownstreamLocked, final.Warning);
    }

    [Fact]
    public void Result_change_updates_a_downstream_match_not_yet_started()
    {
        var s = Seeds(4);
        var nodes = BracketGenerator.Generate(BracketFormat.SingleElimination, s, Guid.NewGuid(), Guid.NewGuid());
        BracketEngine.Propagate(nodes, _ => false);
        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), s[0], _ => false);
        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M2"), s[1], _ => false);
        var final = Node(nodes, "R2-M1");
        final.MatchId = Guid.NewGuid();
        final.State = BracketNodeState.Scheduled;

        var result = BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), s[3], _ => false);

        Assert.Equal(s[3], final.TeamAId);
        Assert.Contains(final, result.TeamsChangedWithMatch);
        Assert.Empty(result.Warnings);
    }

    [Fact]
    public void Invalid_bracket_input_is_rejected()
    {
        Assert.Throws<BusinessRuleException>(() => BracketGenerator.Generate(BracketFormat.SingleElimination, Seeds(1), Guid.NewGuid(), Guid.NewGuid()));
        Assert.Throws<BusinessRuleException>(() => BracketGenerator.Generate(BracketFormat.DoubleElimination, Seeds(2), Guid.NewGuid(), Guid.NewGuid()));
        Assert.Throws<BusinessRuleException>(() => BracketGenerator.Generate(BracketFormat.SingleElimination, [A, A, B], Guid.NewGuid(), Guid.NewGuid()));
    }
}
