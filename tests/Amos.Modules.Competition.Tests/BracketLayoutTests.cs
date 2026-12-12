using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using static Amos.Modules.Competition.Tests.TestData;

namespace Amos.Modules.Competition.Tests;

/// <summary>Hand-drawn bracket layouts (ADR-058): validation, entry slots and progression after the pairs are entered.</summary>
public sealed class BracketLayoutTests
{
    private static BracketNode N(string code, BracketSection section, int round, int position, (string, BracketSlot)? win = null, (string, BracketSlot)? lose = null, int? bestOf = null) => new()
    {
        Code = code, Section = section, Round = round, Position = position, Format = BracketFormat.DoubleElimination, BestOf = bestOf,
        WinnerToCode = win?.Item1, WinnerToSlot = win?.Item2, LoserToCode = lose?.Item1, LoserToSlot = lose?.Item2, State = BracketNodeState.Pending,
    };

    /// <summary>The 4-team double elimination of the mockup: UB semis, UB final, LB round 1, LB final, grand final.</summary>
    private static List<BracketNode> FourTeamLayout() =>
    [
        N("UB-R1-M1", BracketSection.Upper, 1, 0, ("UB-R2-M1", BracketSlot.A), ("LB-R1-M1", BracketSlot.A), 3),
        N("UB-R1-M2", BracketSection.Upper, 1, 1, ("UB-R2-M1", BracketSlot.B), ("LB-R1-M1", BracketSlot.B), 3),
        N("UB-R2-M1", BracketSection.Upper, 2, 0, ("GF", BracketSlot.A), ("LB-R2-M1", BracketSlot.B), 5),
        N("LB-R1-M1", BracketSection.Lower, 1, 0, ("LB-R2-M1", BracketSlot.A), bestOf: 3),
        N("LB-R2-M1", BracketSection.Lower, 2, 0, ("GF", BracketSlot.B), bestOf: 5),
        N("GF", BracketSection.GrandFinal, 1, 0, bestOf: 7),
    ];

    private static BracketNode Node(List<BracketNode> nodes, string code) => nodes.Single(n => n.Code == code);

    [Fact]
    public void Valid_layout_has_no_issues_and_its_entry_slots_are_the_first_round()
    {
        var nodes = FourTeamLayout();
        Assert.Empty(BracketLayout.Validate(nodes));
        Assert.Equal(["UB-R1-M1 A", "UB-R1-M1 B", "UB-R1-M2 A", "UB-R1-M2 B"], BracketLayout.EntrySlots(nodes).Select(e => $"{e.Node.Code} {e.Slot}"));
        Assert.True(BracketLayout.AwaitingEntries(nodes));
    }

    [Fact]
    public void Generated_template_without_teams_is_a_valid_layout()
    {
        var nodes = BracketGenerator.Generate(BracketFormat.DoubleElimination, Enumerable.Range(1, 8).Select(Team).ToList(), Guid.NewGuid(), Guid.NewGuid());
        foreach (var n in nodes) n.TeamAId = n.TeamBId = null;
        Assert.Empty(BracketLayout.Validate(nodes));
        Assert.Equal(8, BracketLayout.EntrySlots(nodes).Count);
    }

    [Fact]
    public void Entered_pairs_progress_winners_and_losers_along_the_drawn_routes()
    {
        var nodes = FourTeamLayout();
        Node(nodes, "UB-R1-M1").TeamAId = A;
        Node(nodes, "UB-R1-M1").TeamBId = D;
        Node(nodes, "UB-R1-M2").TeamAId = B;
        Node(nodes, "UB-R1-M2").TeamBId = C;
        var first = BracketEngine.Propagate(nodes, _ => false);
        Assert.False(BracketLayout.AwaitingEntries(nodes));
        Assert.Equal(["UB-R1-M1", "UB-R1-M2"], first.BecameReady.Select(n => n.Code).Order());
        Assert.All(nodes.Where(n => n.Round > 1 || n.Section != BracketSection.Upper), n => Assert.Equal(BracketNodeState.Pending, n.State));

        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R1-M1"), A, _ => false);
        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R1-M2"), C, _ => false);
        Assert.Equal((A, C), (Node(nodes, "UB-R2-M1").TeamAId!.Value, Node(nodes, "UB-R2-M1").TeamBId!.Value));
        Assert.Equal((D, B), (Node(nodes, "LB-R1-M1").TeamAId!.Value, Node(nodes, "LB-R1-M1").TeamBId!.Value));

        BracketEngine.RecordResult(nodes, Node(nodes, "UB-R2-M1"), C, _ => false); // A drops to the LB final, slot B
        BracketEngine.RecordResult(nodes, Node(nodes, "LB-R1-M1"), B, _ => false);
        Assert.Equal((B, A), (Node(nodes, "LB-R2-M1").TeamAId!.Value, Node(nodes, "LB-R2-M1").TeamBId!.Value));
        Assert.Equal(C, Node(nodes, "GF").TeamAId);
        Assert.Equal(7, Node(nodes, "GF").BestOf);
    }

    [Fact]
    public void A_team_can_enter_a_later_round_directly()
    {
        // 3 teams: the top seed waits in the final, slot B is an entry slot.
        List<BracketNode> nodes =
        [
            N("R1-M1", BracketSection.Upper, 1, 0, ("F", BracketSlot.A)),
            N("F", BracketSection.Upper, 2, 0),
        ];
        Assert.Empty(BracketLayout.Validate(nodes));
        Assert.Equal(["R1-M1 A", "R1-M1 B", "F B"], BracketLayout.EntrySlots(nodes).Select(e => $"{e.Node.Code} {e.Slot}"));

        Node(nodes, "R1-M1").TeamAId = B;
        Node(nodes, "R1-M1").TeamBId = C;
        Node(nodes, "F").TeamBId = A;
        BracketEngine.Propagate(nodes, _ => false);
        Assert.Equal(BracketNodeState.Pending, Node(nodes, "F").State);
        BracketEngine.RecordResult(nodes, Node(nodes, "R1-M1"), C, _ => false);
        Assert.Equal(BracketNodeState.Ready, Node(nodes, "F").State);
        Assert.Equal((C, A), (Node(nodes, "F").TeamAId!.Value, Node(nodes, "F").TeamBId!.Value));
    }

    [Fact]
    public void Empty_entry_slot_becomes_a_bye()
    {
        var nodes = FourTeamLayout();
        Node(nodes, "UB-R1-M1").TeamAId = A;
        Node(nodes, "UB-R1-M2").TeamAId = B;
        Node(nodes, "UB-R1-M2").TeamBId = C;
        BracketEngine.Propagate(nodes, _ => false);
        Assert.Equal(BracketNodeState.Bye, Node(nodes, "UB-R1-M1").State);
        Assert.Equal(A, Node(nodes, "UB-R2-M1").TeamAId);
    }

    [Fact]
    public void Two_routes_into_one_slot_are_rejected()
    {
        var nodes = FourTeamLayout();
        Node(nodes, "UB-R1-M2").WinnerToSlot = BracketSlot.A;
        Assert.Contains(BracketLayout.Validate(nodes), i => i.Code == CompetitionErrors.BracketLayoutSlotTaken && i.NodeCode == "UB-R2-M1" && i.Slot == "A");
    }

    [Fact]
    public void Loops_missing_targets_finals_and_best_of_are_checked()
    {
        var loop = FourTeamLayout();
        Node(loop, "LB-R2-M1").LoserToCode = "UB-R1-M1";
        Node(loop, "LB-R2-M1").LoserToSlot = BracketSlot.A;
        Assert.Contains(BracketLayout.Validate(loop), i => i.Code == CompetitionErrors.BracketLayoutCycle);

        var missing = FourTeamLayout();
        Node(missing, "LB-R1-M1").WinnerToCode = "NOPE";
        Assert.Contains(BracketLayout.Validate(missing), i => i.Code == CompetitionErrors.BracketLayoutTargetInvalid && i.NodeCode == "LB-R1-M1");

        var twoFinals = FourTeamLayout();
        Node(twoFinals, "LB-R2-M1").WinnerToCode = null;
        Node(twoFinals, "LB-R2-M1").WinnerToSlot = null;
        Assert.Contains(BracketLayout.Validate(twoFinals), i => i.Code == CompetitionErrors.BracketLayoutFinalCount);

        var bo = FourTeamLayout();
        Node(bo, "GF").BestOf = 4;
        Assert.Contains(BracketLayout.Validate(bo), i => i.Code == CompetitionErrors.BracketBestOfInvalid && i.NodeCode == "GF");

        var dupCode = FourTeamLayout();
        dupCode.Add(N("GF", BracketSection.GrandFinal, 2, 0));
        Assert.Contains(BracketLayout.Validate(dupCode), i => i.Code == CompetitionErrors.BracketLayoutCodeDuplicate);
    }
}
