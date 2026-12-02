using Amos.BuildingBlocks.Errors;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Engine;
using static Amos.Modules.Competition.Tests.TestData;

namespace Amos.Modules.Competition.Tests;

public sealed class RoundRobinGeneratorTests
{
    private static List<Guid> Teams(int n) => Enumerable.Range(1, n).Select(Team).ToList();

    private static (Guid, Guid) Key(Pairing p) => p.TeamAId.CompareTo(p.TeamBId) < 0 ? (p.TeamAId, p.TeamBId) : (p.TeamBId, p.TeamAId);

    [Theory]
    [InlineData(2)]
    [InlineData(4)]
    [InlineData(6)]
    [InlineData(8)]
    public void Even_count_every_pair_meets_once_and_each_team_plays_every_round(int n)
    {
        var teams = Teams(n);
        var rounds = RoundRobinGenerator.Generate(teams, 1);

        Assert.Equal(n - 1, rounds.Count);
        var pairs = rounds.SelectMany(r => r.Pairings).Select(Key).ToList();
        Assert.Equal(n * (n - 1) / 2, pairs.Count);
        Assert.Equal(pairs.Count, pairs.Distinct().Count());
        Assert.All(rounds, r =>
        {
            Assert.Null(r.ByeTeamId);
            Assert.Equal(n, r.Pairings.SelectMany(p => new[] { p.TeamAId, p.TeamBId }).Distinct().Count());
        });
    }

    [Theory]
    [InlineData(3)]
    [InlineData(5)]
    [InlineData(7)]
    public void Odd_count_gives_each_team_exactly_one_bye(int n)
    {
        var teams = Teams(n);
        var rounds = RoundRobinGenerator.Generate(teams, 1);

        Assert.Equal(n, rounds.Count);
        Assert.Equal(teams.OrderBy(t => t), rounds.Select(r => r.ByeTeamId!.Value).OrderBy(t => t));
        var pairs = rounds.SelectMany(r => r.Pairings).Select(Key).ToList();
        Assert.Equal(n * (n - 1) / 2, pairs.Distinct().Count());
        Assert.All(rounds, r => Assert.DoesNotContain(r.ByeTeamId!.Value, r.Pairings.SelectMany(p => new[] { p.TeamAId, p.TeamBId })));
    }

    [Fact]
    public void Double_round_robin_meets_twice_with_sides_swapped()
    {
        var teams = Teams(5);
        var rounds = RoundRobinGenerator.Generate(teams, 2);

        Assert.Equal(10, rounds.Count);
        Assert.Equal(Enumerable.Range(1, 10), rounds.Select(r => r.Round));
        var all = rounds.SelectMany(r => r.Pairings).ToList();
        Assert.All(all.GroupBy(Key), g =>
        {
            Assert.Equal(2, g.Count());
            Assert.NotEqual(g.First().TeamAId, g.Last().TeamAId);
        });
    }

    [Fact]
    public void Team_a_assignments_are_balanced()
    {
        var teams = Teams(6);
        var all = RoundRobinGenerator.Generate(teams, 1).SelectMany(r => r.Pairings).ToList();
        Assert.All(teams, t =>
        {
            var asA = all.Count(p => p.TeamAId == t);
            Assert.InRange(asA, 1, 4);
        });
    }

    [Fact]
    public void Invalid_input_is_rejected()
    {
        Assert.Throws<ValidationException>(() => RoundRobinGenerator.Generate(Teams(4), 3));
        Assert.Throws<BusinessRuleException>(() => RoundRobinGenerator.Generate(Teams(1), 1));
        Assert.Throws<BusinessRuleException>(() => RoundRobinGenerator.Generate([A, A, B], 1));
    }
}

public sealed class SwissPairingTests
{
    [Fact]
    public void Pairs_teams_with_the_same_record()
    {
        SwissTeam[] teams = [new(A, 2, 3, 1, false), new(B, 2, 1, 2, false), new(C, 1, 0, 3, false), new(D, 1, -1, 4, false), new(E, 0, -2, 5, false), new(F, 0, -1, 6, false)];
        var result = SwissPairingGenerator.Suggest(teams, []);

        Assert.Equal(3, result.Pairs.Count);
        Assert.All(result.Pairs, p => Assert.False(p.IsFloat));
        Assert.Contains(result.Pairs, p => (p.TeamAId, p.TeamBId) == (A, B));
        Assert.Null(result.ByeTeamId);
    }

    [Fact]
    public void Avoids_rematches_when_possible()
    {
        SwissTeam[] teams = [new(A, 1, 2, 1, false), new(B, 1, 1, 2, false), new(C, 0, -1, 3, false), new(D, 0, -2, 4, false)];
        var result = SwissPairingGenerator.Suggest(teams, [(A, B), (C, D)]);

        Assert.All(result.Pairs, p => Assert.False(p.IsRematch));
        Assert.DoesNotContain(result.Pairs, p => SwissPairingGenerator.Normalize(p.TeamAId, p.TeamBId) == SwissPairingGenerator.Normalize(A, B));
        Assert.Contains(CompetitionWarnings.SwissFloat, result.Warnings);
        Assert.DoesNotContain(CompetitionWarnings.SwissRematchUnavoidable, result.Warnings);
    }

    [Fact]
    public void Backtracks_to_find_a_rematch_free_pairing()
    {
        // Greedy A-C would force B-D (played). Backtracking must pick A-D and B-C.
        SwissTeam[] teams = [new(A, 2, 0, 1, false), new(B, 2, 0, 2, false), new(C, 1, 0, 3, false), new(D, 1, 0, 4, false)];
        var result = SwissPairingGenerator.Suggest(teams, [(A, B), (B, D)]);
        Assert.All(result.Pairs, p => Assert.False(p.IsRematch));
        Assert.Equal(2, result.Pairs.Count);
    }

    [Fact]
    public void Reports_unavoidable_rematch()
    {
        SwissTeam[] teams = [new(A, 1, 0, 1, false), new(B, 0, 0, 2, false)];
        var result = SwissPairingGenerator.Suggest(teams, [(A, B)]);
        Assert.True(result.Pairs.Single().IsRematch);
        Assert.Contains(CompetitionWarnings.SwissRematchUnavoidable, result.Warnings);
    }

    [Fact]
    public void Odd_count_gives_bye_to_lowest_ranked_team_without_previous_bye()
    {
        SwissTeam[] teams = [new(A, 2, 0, 1, false), new(B, 1, 0, 2, false), new(C, 0, 0, 3, true)];
        var result = SwissPairingGenerator.Suggest(teams, []);
        Assert.Equal(B, result.ByeTeamId);
        Assert.Equal(SwissPairingGenerator.Normalize(A, C), SwissPairingGenerator.Normalize(result.Pairs.Single().TeamAId, result.Pairs.Single().TeamBId));
    }
}

public sealed class GroupDrawTests
{
    private static List<Guid> Teams(int n) => Enumerable.Range(1, n).Select(Team).ToList();

    [Fact]
    public void Snake_draw_spreads_seeds()
    {
        var t = Teams(8);
        var groups = GroupDrawGenerator.Draw(t, 2, GroupDrawMethod.SeededSnake, new Random(1));
        Assert.Equal([t[0], t[3], t[4], t[7]], groups[0]);
        Assert.Equal([t[1], t[2], t[5], t[6]], groups[1]);
    }

    [Theory]
    [InlineData(GroupDrawMethod.Random)]
    [InlineData(GroupDrawMethod.SeededPots)]
    public void Draw_assigns_every_team_once_with_balanced_sizes(GroupDrawMethod method)
    {
        var t = Teams(10);
        var groups = GroupDrawGenerator.Draw(t, 3, method, new Random(42));
        Assert.Equal(t.OrderBy(x => x), groups.SelectMany(g => g).OrderBy(x => x));
        Assert.True(groups.Max(g => g.Count) - groups.Min(g => g.Count) <= 1);
    }

    [Fact]
    public void Seeded_pots_put_top_seeds_in_different_groups()
    {
        var t = Teams(8);
        var groups = GroupDrawGenerator.Draw(t, 4, GroupDrawMethod.SeededPots, new Random(7));
        Assert.All(groups, g => Assert.Single(g, x => t.IndexOf(x) < 4));
    }

    [Fact]
    public void Same_random_seed_gives_same_draw()
    {
        var t = Teams(9);
        var first = GroupDrawGenerator.Draw(t, 3, GroupDrawMethod.Random, new Random(123));
        var second = GroupDrawGenerator.Draw(t, 3, GroupDrawMethod.Random, new Random(123));
        Assert.Equal(first.Select(g => g.ToList()), second.Select(g => g.ToList()));
    }
}
