using Amos.Modules.Competition.Domain;
using Amos.Modules.Competition.Domain.Standings;
using static Amos.Modules.Competition.Tests.TestData;

namespace Amos.Modules.Competition.Tests;

public sealed class ManualRankingTests
{
    private static readonly Guid TableId = Guid.NewGuid();

    private static List<StandingEntry> Initial(StandingsResult result)
    {
        var entries = new List<StandingEntry>();
        StandingsRanking.ApplyCalculation(TableId, entries, result);
        return entries;
    }

    [Fact]
    public void Recalculation_never_overwrites_published_manual_official_rank()
    {
        // Initially A 1st, B 2nd, C 3rd. Referee Lead ranks C first manually and publishes.
        var entries = Initial(Calculate([A, B, C], [Match(A, B, 2, 0), Match(A, C, 2, 0), Match(B, C, 2, 0)]));
        var c = entries.Single(e => e.TeamId == C);
        c.ManualRank = 1;
        StandingsRanking.Publish(entries);
        Assert.Equal(1, c.OfficialRank);
        Assert.True(c.OfficialRankIsManual);

        // New results change the calculated order: B now first.
        var outcome = StandingsRanking.ApplyCalculation(TableId, entries,
            Calculate([A, B, C], [Match(A, B, 0, 2), Match(C, A, 2, 0), Match(B, C, 2, 0), Match(B, A, 2, 0)]));

        Assert.Equal(1, c.ManualRank);
        Assert.Equal(1, c.OfficialRank);
        Assert.True(c.OfficialRankIsManual);
        Assert.Equal(1, entries.Single(e => e.TeamId == B).CalculatedRank);
        Assert.Equal(3, entries.Single(e => e.TeamId == B).OfficialRank); // published value kept until the next explicit publish
        Assert.NotEmpty(outcome.CalculatedRankChanged);
        Assert.True(entries.Single(e => e.TeamId == B).RankWarning);
        Assert.False(StandingsRanking.CanAutoPublish(entries));
    }

    [Fact]
    public void Automatic_publication_is_allowed_only_without_manual_decisions_or_pending_ties()
    {
        var entries = Initial(Calculate([A, B], [Match(A, B, 2, 0)]));
        Assert.True(StandingsRanking.CanAutoPublish(entries));

        entries[0].ManualRank = 2;
        Assert.False(StandingsRanking.CanAutoPublish(entries));

        var tied = Initial(Calculate([A, B, C], [Match(A, B, 2, 1), Match(B, C, 2, 1), Match(C, A, 2, 1)]));
        Assert.False(StandingsRanking.CanAutoPublish(tied));
    }

    [Fact]
    public void Effective_rank_places_manual_teams_and_fills_the_rest_in_calculated_order()
    {
        var entries = Initial(Calculate([A, B, C, D], [Match(A, B, 2, 0), Match(A, C, 2, 0), Match(A, D, 2, 0), Match(B, C, 2, 0), Match(B, D, 2, 0), Match(C, D, 2, 0)]));
        entries.Single(e => e.TeamId == D).ManualRank = 2;

        var ranks = StandingsRanking.EffectiveRanks(entries);
        Assert.Equal(1, ranks[A]);
        Assert.Equal(2, ranks[D]);
        Assert.Equal(3, ranks[B]);
        Assert.Equal(4, ranks[C]);
    }

    [Fact]
    public void Manual_rank_resolves_a_pending_tie_and_others_keep_shared_rank_until_decided()
    {
        var entries = Initial(Calculate([A, B, C, D], [Match(A, B, 2, 1), Match(B, C, 2, 1), Match(C, A, 2, 1), Match(A, D, 2, 0), Match(B, D, 2, 0), Match(C, D, 2, 0)]));
        Assert.All(entries.Where(e => e.TeamId != D), e => Assert.True(e.IsPendingTieBreak));

        entries.Single(e => e.TeamId == C).ManualRank = 1;
        var ranks = StandingsRanking.EffectiveRanks(entries);
        Assert.Equal(1, ranks[C]);
        Assert.Equal(2, ranks[A]);
        Assert.Equal(2, ranks[B]); // still tied with each other, sharing the first free position
        Assert.Equal(4, ranks[D]);
    }

    [Fact]
    public void Restoring_automatic_rank_removes_the_warning()
    {
        var entries = Initial(Calculate([A, B], [Match(A, B, 2, 0)]));
        var b = entries.Single(e => e.TeamId == B);
        b.ManualRank = 1;
        StandingsRanking.RefreshWarnings(entries);
        Assert.True(b.RankWarning);

        b.ManualRank = null;
        StandingsRanking.RefreshWarnings(entries);
        Assert.False(b.RankWarning);
    }

    [Fact]
    public void Rows_with_manual_decisions_are_kept_when_a_team_leaves_the_scope()
    {
        var entries = Initial(Calculate([A, B, C], []));
        entries.Single(e => e.TeamId == C).QualificationSource = DecisionSource.Manual;
        var outcome = StandingsRanking.ApplyCalculation(TableId, entries, Calculate([A], []));
        Assert.Contains(outcome.Removed, e => e.TeamId == B);
        Assert.Contains(entries, e => e.TeamId == C);
    }

    [Fact]
    public void New_pending_tie_groups_are_reported_once()
    {
        var entries = new List<StandingEntry>();
        var cycle = Calculate([A, B, C], [Match(A, B, 2, 1), Match(B, C, 2, 1), Match(C, A, 2, 1)]);
        var first = StandingsRanking.ApplyCalculation(TableId, entries, cycle);
        var second = StandingsRanking.ApplyCalculation(TableId, entries, cycle);
        Assert.Single(first.NewPendingTieGroups);
        Assert.Empty(second.NewPendingTieGroups);
    }
}

public sealed class QualificationTests
{
    private static List<StandingEntry> Table(StandingsResult r)
    {
        var entries = new List<StandingEntry>();
        StandingsRanking.ApplyCalculation(Guid.NewGuid(), entries, r);
        return entries;
    }

    private static StandingsResult FourTeams() =>
        Calculate([A, B, C, D], [Match(A, B, 2, 0), Match(A, C, 2, 0), Match(A, D, 2, 0), Match(B, C, 2, 0), Match(B, D, 2, 0), Match(C, D, 2, 0)]);

    [Fact]
    public void Top_n_qualify_only_when_the_scope_is_completed()
    {
        var entries = Table(FourTeams());
        StandingsRanking.ApplyAutomaticQualification(entries, 2, scopeCompleted: false);
        Assert.All(entries, e => Assert.Equal(QualificationStatus.Pending, e.QualificationStatus));

        StandingsRanking.ApplyAutomaticQualification(entries, 2, scopeCompleted: true);
        Assert.Equal(QualificationStatus.Qualified, entries.Single(e => e.TeamId == A).QualificationStatus);
        Assert.Equal(QualificationStatus.Qualified, entries.Single(e => e.TeamId == B).QualificationStatus);
        Assert.Equal(QualificationStatus.Eliminated, entries.Single(e => e.TeamId == C).QualificationStatus);
    }

    [Fact]
    public void Manual_qualification_is_never_overwritten()
    {
        var entries = Table(FourTeams());
        var d = entries.Single(e => e.TeamId == D);
        d.QualificationSource = DecisionSource.Manual;
        d.QualificationStatus = QualificationStatus.Qualified;
        StandingsRanking.ApplyAutomaticQualification(entries, 2, scopeCompleted: true);
        Assert.Equal(QualificationStatus.Qualified, d.QualificationStatus);
    }

    [Fact]
    public void Tie_across_the_qualification_line_stays_pending()
    {
        // A, B, C tied in a cycle (shared rank 1), D last; 2 places → cannot be decided automatically.
        var entries = Table(Calculate([A, B, C, D], [Match(A, B, 2, 1), Match(B, C, 2, 1), Match(C, A, 2, 1), Match(A, D, 2, 0), Match(B, D, 2, 0), Match(C, D, 2, 0)]));
        StandingsRanking.ApplyAutomaticQualification(entries, 2, scopeCompleted: true);
        Assert.Equal(QualificationStatus.Pending, entries.Single(e => e.TeamId == A).QualificationStatus);
        Assert.Equal(QualificationStatus.Eliminated, entries.Single(e => e.TeamId == D).QualificationStatus);
    }

    [Fact]
    public void Disqualified_team_is_eliminated()
    {
        var entries = Table(Calculate([A, B], [Match(A, B, 2, 0)], disqualified: [A]));
        StandingsRanking.ApplyAutomaticQualification(entries, null, scopeCompleted: false);
        Assert.Equal(QualificationStatus.Eliminated, entries.Single(e => e.TeamId == A).QualificationStatus);
    }
}
