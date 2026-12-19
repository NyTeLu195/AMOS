using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Tests;

public class LineupRulesTests
{
    private static readonly PlayerPosition[] Positions = Enum.GetValues<PlayerPosition>();
    private static readonly Guid[] Players = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid()).ToArray();

    private static List<LineupEntry> Lineup(params int[] playerIndexes) =>
        playerIndexes.Select((p, i) => new LineupEntry(Positions[i], Players[p])).ToList();

    private static Dictionary<Guid, bool> Roster(int count = 8, int? ineligible = null) =>
        Players.Take(count).Select((p, i) => (p, i)).ToDictionary(x => x.p, x => x.i != ineligible);

    [Fact]
    public void Valid_lineup_passes() =>
        Assert.Null(LineupRules.Validate(Lineup(0, 1, 2, 3, 4), Roster(), new HashSet<Guid>()));

    [Fact]
    public void Lineup_must_have_exactly_five_players() =>
        Assert.Equal(MatchErrors.LineupSize, LineupRules.Validate(Lineup(0, 1, 2, 3), Roster(), new HashSet<Guid>()));

    [Fact]
    public void Duplicate_player_rejected()
    {
        var lineup = Lineup(0, 1, 2, 3, 4);
        lineup[4] = lineup[4] with { PlayerId = Players[0] };
        Assert.Equal(MatchErrors.LineupDuplicatePlayer, LineupRules.Validate(lineup, Roster(), new HashSet<Guid>()));
    }

    [Fact]
    public void Duplicate_position_rejected()
    {
        var lineup = Lineup(0, 1, 2, 3, 4);
        lineup[4] = lineup[4] with { Position = lineup[0].Position };
        Assert.Equal(MatchErrors.LineupDuplicatePosition, LineupRules.Validate(lineup, Roster(), new HashSet<Guid>()));
    }

    [Fact]
    public void Player_outside_roster_rejected() =>
        Assert.Equal(MatchErrors.LineupPlayerNotInRoster, LineupRules.Validate(Lineup(0, 1, 2, 3, 7), Roster(count: 6), new HashSet<Guid>()));

    [Fact]
    public void Ineligible_player_rejected() =>
        Assert.Equal(MatchErrors.LineupPlayerIneligible, LineupRules.Validate(Lineup(0, 1, 2, 3, 4), Roster(ineligible: 2), new HashSet<Guid>()));

    [Fact]
    public void Suspended_player_rejected() =>
        Assert.Equal(MatchErrors.LineupPlayerSuspended, LineupRules.Validate(Lineup(0, 1, 2, 3, 4), Roster(), new HashSet<Guid> { Players[3] }));

    [Fact]
    public void Continuing_player_cannot_change_position()
    {
        var previous = Lineup(0, 1, 2, 3, 4);
        var next = Lineup(1, 0, 2, 3, 4); // players 0 and 1 swapped positions
        Assert.Equal(MatchErrors.LineupPositionSwap, LineupRules.ValidateNoSwap(previous, next));
    }

    [Fact]
    public void Substituted_out_player_may_return_at_another_position()
    {
        var game1 = Lineup(0, 1, 2, 3, 4);
        var game2 = Lineup(0, 1, 2, 3, 5); // player 4 out
        var game3 = Lineup(0, 1, 2, 4, 5); // player 4 back at DragonLane, player 3 out
        Assert.Null(LineupRules.ValidateNoSwap(game1, game2));
        Assert.Equal(MatchErrors.LineupPositionSwap, LineupRules.ValidateNoSwap(game2, Lineup(0, 1, 2, 5, 4))); // 5 continues but moves
        Assert.Null(LineupRules.ValidateNoSwap(game2, Lineup(0, 1, 2, 4, 5).Select((e, i) => i == 4 ? e with { PlayerId = Players[5] } : e).ToList()));
        Assert.Single(LineupRules.Substitutions(game2, game3));
    }

    [Fact]
    public void Returning_player_counts_as_a_new_substitution()
    {
        var g1 = Lineup(0, 1, 2, 3, 4);
        var g2 = Lineup(0, 1, 2, 3, 5);
        var g3 = Lineup(0, 1, 2, 3, 4);
        Assert.Single(LineupRules.Substitutions(g1, g2));
        Assert.Single(LineupRules.Substitutions(g2, g3));
    }

    [Theory]
    [InlineData(1, 0, 1, null, null)]
    [InlineData(2, 0, 1, null, MatchErrors.SubstitutionLimitGame)]
    [InlineData(1, 2, null, 3, null)]
    [InlineData(2, 2, null, 3, MatchErrors.SubstitutionLimitMatch)]
    [InlineData(5, 10, null, null, null)]
    public void Substitution_limits(int planned, int before, int? perGame, int? perMatch, string? expected) =>
        Assert.Equal(expected, LineupRules.CheckLimits(planned, before, perGame, perMatch));
}

public class SeriesRulesTests
{
    [Theory]
    [InlineData(3, 2)]
    [InlineData(5, 3)]
    [InlineData(7, 4)]
    [InlineData(1, 1)]
    public void Wins_required(int bestOf, int wins) => Assert.Equal(wins, SeriesRules.WinsRequired(bestOf));

    [Theory]
    [InlineData(1, 1, 3, true)]
    [InlineData(2, 2, 5, true)]
    [InlineData(3, 3, 7, true)]
    [InlineData(1, 1, 5, false)]
    [InlineData(2, 1, 5, false)]
    [InlineData(0, 0, 1, false)]
    public void Deciding_game(int a, int b, int bestOf, bool expected) => Assert.Equal(expected, SeriesRules.IsDecidingGame(a, b, bestOf));

    [Theory]
    [InlineData(3, 2, 0)]
    [InlineData(5, 3, 0)]
    [InlineData(7, 4, 0)]
    public void Match_loss_score(int bestOf, int winner, int loser) => Assert.Equal((winner, loser), SeriesRules.MatchLossScore(bestOf));

    [Fact]
    public void Series_finishes_at_required_wins()
    {
        Assert.False(SeriesRules.IsFinished(2, 1, 5));
        Assert.True(SeriesRules.IsFinished(3, 1, 5));
    }
}

public class DraftRulesTests
{
    private static readonly Guid TeamA = Guid.NewGuid();
    private static readonly Guid TeamB = Guid.NewGuid();
    private static readonly Guid[] Heroes = Enumerable.Range(0, 10).Select(_ => Guid.NewGuid()).ToArray();

    private static DraftSlot Slot(Guid team, DraftActionType action, Guid? hero = null) => new()
    {
        TeamId = team, ActionType = action, HeroId = hero, Status = hero is null ? DraftSlotStatus.Empty : DraftSlotStatus.Entered,
    };

    private static DraftValidationContext Ctx(IReadOnlyList<DraftSlot> others, ISet<Guid>? used = null, bool global = false, bool mirror = false,
        ISet<Guid>? disabled = null, ISet<Guid>? available = null, ISet<Guid>? inactive = null) =>
        new(Heroes.Where(h => inactive?.Contains(h) != true).ToHashSet(), Heroes.ToHashSet(), available?.ToHashSet(), (disabled ?? new HashSet<Guid>()).ToHashSet(),
            others, (used ?? new HashSet<Guid>()).ToHashSet(), global, mirror);

    [Fact]
    public void Unknown_hero_is_an_integrity_error()
    {
        var errors = DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Guid.NewGuid(), Ctx([]));
        Assert.Equal([MatchErrors.DraftHeroNotFound], errors);
        Assert.Contains(errors[0], DraftRules.IntegrityCodes);
    }

    [Fact]
    public void Banned_hero_cannot_be_picked_or_banned_again()
    {
        var others = new List<DraftSlot> { Slot(TeamB, DraftActionType.Ban, Heroes[0]) };
        Assert.Contains(MatchErrors.DraftHeroAlreadyBanned, DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[0], Ctx(others)));
        Assert.Contains(MatchErrors.DraftHeroAlreadyBanned, DraftRules.Validate(Slot(TeamA, DraftActionType.Ban), Heroes[0], Ctx(others)));
    }

    [Fact]
    public void Picked_hero_cannot_be_banned()
    {
        var others = new List<DraftSlot> { Slot(TeamB, DraftActionType.Pick, Heroes[1]) };
        Assert.Contains(MatchErrors.DraftHeroAlreadyPicked, DraftRules.Validate(Slot(TeamA, DraftActionType.Ban), Heroes[1], Ctx(others)));
    }

    [Fact]
    public void Mirror_pick_only_when_allowed()
    {
        var others = new List<DraftSlot> { Slot(TeamB, DraftActionType.Pick, Heroes[2]) };
        Assert.Contains(MatchErrors.DraftHeroPickedByOpponent, DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[2], Ctx(others)));
        Assert.Empty(DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[2], Ctx(others, mirror: true)));
    }

    [Fact]
    public void Same_team_cannot_pick_twice_even_with_mirror()
    {
        var others = new List<DraftSlot> { Slot(TeamA, DraftActionType.Pick, Heroes[2]) };
        Assert.Contains(MatchErrors.DraftHeroAlreadyPicked, DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[2], Ctx(others, mirror: true)));
    }

    [Fact]
    public void Global_ban_pick_blocks_only_own_previous_picks()
    {
        var usedByA = new HashSet<Guid> { Heroes[3] };
        Assert.Contains(MatchErrors.DraftHeroGlobalUsed, DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[3], Ctx([], usedByA, global: true)));
        // Banning a previously used hero is allowed; the rule is about picks (§21).
        Assert.Empty(DraftRules.Validate(Slot(TeamA, DraftActionType.Ban), Heroes[3], Ctx([], usedByA, global: true)));
        // Ignored (e.g. deciding game) when the rule does not apply.
        Assert.Empty(DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[3], Ctx([], usedByA, global: false)));
    }

    [Fact]
    public void Disabled_inactive_and_unavailable_heroes_flagged()
    {
        var errors = DraftRules.Validate(Slot(TeamA, DraftActionType.Pick), Heroes[4],
            Ctx([], disabled: new HashSet<Guid> { Heroes[4] }, available: new HashSet<Guid> { Heroes[5] }, inactive: new HashSet<Guid> { Heroes[4] }));
        Assert.Contains(MatchErrors.DraftHeroDisabled, errors);
        Assert.Contains(MatchErrors.DraftHeroNotAvailable, errors);
        Assert.Contains(MatchErrors.DraftHeroInactive, errors);
    }

    [Fact]
    public void Slots_follow_the_configured_sequence_and_sides()
    {
        var slots = DraftRules.BuildSlots(Guid.NewGuid(), MatchSettings.StandardSequence, TeamA, TeamB);
        Assert.Equal(18, slots.Count);
        Assert.Equal(Enumerable.Range(1, 18), slots.Select(s => s.ActionOrder));
        Assert.All(slots, s => Assert.Equal(s.Side == DraftSide.Blue ? TeamA : TeamB, s.TeamId));
        Assert.Equal(5, slots.Count(s => s.TeamId == TeamA && s.ActionType == DraftActionType.Pick));
    }

    [Fact]
    public void Ban_slot_deduction_forfeits_the_last_bans_of_the_team()
    {
        var slots = DraftRules.BuildSlots(Guid.NewGuid(), MatchSettings.StandardSequence, TeamA, TeamB);
        DraftRules.ApplyBanDeduction(slots, TeamA, 2);
        var forfeited = slots.Where(s => s.Status == DraftSlotStatus.Forfeited).ToList();
        Assert.Equal(2, forfeited.Count);
        Assert.All(forfeited, s => Assert.True(s.TeamId == TeamA && s.ActionType == DraftActionType.Ban));
        Assert.Equal(slots.Where(s => s.TeamId == TeamA && s.ActionType == DraftActionType.Ban).OrderByDescending(s => s.ActionOrder).Take(2).Select(s => s.ActionOrder),
            forfeited.OrderByDescending(s => s.ActionOrder).Select(s => s.ActionOrder));
    }
}

public class TimerTests
{
    private static readonly DateTime T0 = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void Remaining_time_uses_server_timestamps()
    {
        var t = TimerState.Start(T0, 120);
        Assert.Equal(120, t.RemainingSeconds(T0));
        Assert.Equal(90, t.RemainingSeconds(T0.AddSeconds(30)));
        Assert.Equal(T0.AddSeconds(120), t.ExpiresAt);
    }

    [Fact]
    public void Pause_freezes_and_resume_shifts_expiry()
    {
        var t = TimerState.Start(T0, 120);
        TimerOperations.Apply(t, TimerAction.Pause, null, T0.AddSeconds(30));
        Assert.Equal(90, t.RemainingSeconds(T0.AddSeconds(100)));
        TimerOperations.Apply(t, TimerAction.Resume, null, T0.AddSeconds(100));
        Assert.Equal(90, t.RemainingSeconds(T0.AddSeconds(100)));
        Assert.Equal(T0.AddSeconds(190), t.ExpiresAt);
    }

    [Fact]
    public void Extend_and_reset()
    {
        var t = TimerState.Start(T0, 60);
        TimerOperations.Apply(t, TimerAction.Extend, 30, T0.AddSeconds(10));
        Assert.Equal(80, t.RemainingSeconds(T0.AddSeconds(10)));
        TimerOperations.Apply(t, TimerAction.Reset, null, T0.AddSeconds(50));
        Assert.Equal(90, t.RemainingSeconds(T0.AddSeconds(50)));
    }

    [Fact]
    public void Expiry_detected_once_and_end_early()
    {
        var t = TimerState.Start(T0, 10);
        Assert.False(t.CheckExpiry(T0.AddSeconds(9)));
        Assert.True(t.CheckExpiry(T0.AddSeconds(10)));
        Assert.False(t.CheckExpiry(T0.AddSeconds(11)));
        Assert.True(t.IsFinished);

        var t2 = TimerState.Start(T0, 10);
        TimerOperations.Apply(t2, TimerAction.EndEarly, null, T0.AddSeconds(1));
        Assert.Equal(TimerStatus.Ended, t2.Status);
        Assert.Equal(0, t2.RemainingSeconds(T0.AddSeconds(2)));
    }

    [Fact]
    public void Invalid_transition_rejected()
    {
        var t = TimerState.Start(T0, 10);
        Assert.Throws<Amos.BuildingBlocks.Errors.BusinessRuleException>(() => TimerOperations.Apply(t, TimerAction.Resume, null, T0));
    }
}

public class SidePriorityTests
{
    [Fact]
    public void Privileged_team_chooses_the_side_of_its_games_only()
    {
        var match = new Match { TeamAId = Guid.NewGuid(), TeamBId = Guid.NewGuid(), SidePriorityTeam = MatchTeamSlot.TeamB, SidePriorityGames = 2 };
        Assert.Equal(match.TeamBId, match.SidePriorityChooser(1));
        Assert.Equal(match.TeamBId, match.SidePriorityChooser(2));
        Assert.Null(match.SidePriorityChooser(3));
    }

    [Fact]
    public void Without_privilege_the_normal_rules_apply()
    {
        var match = new Match { TeamAId = Guid.NewGuid(), TeamBId = Guid.NewGuid() };
        Assert.Null(match.SidePriorityChooser(1));
        Assert.Null(match.SidePriorityChooser(2));
    }
}
