using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Domain;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Competition.Application;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Discipline.Contracts;
using Amos.Modules.Heroes;
using Amos.Modules.Identity;
using Amos.Modules.Matches;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Application;
using Amos.Modules.Tournaments.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Tests;

/// <summary>
/// Service-level tests on SQLite in-memory (rowversion adapted). They exercise EF queries, persistence of the
/// standings snapshot, manual ranking protection and bracket automation end to end.
/// </summary>
public sealed class CompetitionServiceTests : IDisposable
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly FixedClock _clock = new();
    private readonly FakePenaltySource _penalties = new();
    private readonly AmosDbContext _db;
    private readonly Season _season;
    private readonly Stage _stage;
    private readonly List<Guid> _teams = [];

    public CompetitionServiceTests()
    {
        _connection.Open();
        _db = CreateDb();
        _db.Database.EnsureCreated();

        var tournament = new Tournament { Code = "T1", Name = "Tournament" };
        _season = new Season { TournamentId = tournament.Id, Code = "S1", Name = "Season", ManagementMode = ManagementMode.Manual };
        _stage = new Stage { SeasonId = _season.Id, Name = "League", Type = StageType.RoundRobin, Order = 1 };
        _db.AddRange(tournament, _season, _stage);
        for (var i = 1; i <= 4; i++)
        {
            var team = new Team { Code = $"TM{i}", FullName = $"Team {i}", ShortName = $"T{i}" };
            _db.Add(team);
            _db.Add(new SeasonTeam { SeasonId = _season.Id, TeamId = team.Id, Seed = i, AddedAt = _clock.UtcNow });
            _teams.Add(team.Id);
        }
        _db.SaveChanges();
    }

    public void Dispose()
    {
        _db.Dispose();
        _connection.Dispose();
    }

    [Fact]
    public async Task Round_robin_apply_creates_matches_without_dates_and_rejects_a_second_generation()
    {
        var engine = Engine();
        var preview = await engine.PreviewRoundRobinAsync(_stage.Id, new RoundRobinRequest(null, null, null, null), default);
        Assert.Equal(6, preview.Schedules.Single().MatchCount);
        Assert.Empty(_db.Set<Match>());

        var applied = await engine.ApplyRoundRobinAsync(_stage.Id, new RoundRobinRequest(null, null, null, "generate"), default);
        Assert.Equal(6, applied.MatchIds.Count);
        var matches = await _db.Set<Match>().OrderBy(m => m.Code).ToListAsync();
        Assert.Equal("S1-M001", matches[0].Code);
        Assert.All(matches, m => Assert.Null(m.ScheduledStartTime));
        Assert.Equal(3, matches.Select(m => m.Round).Distinct().Count());

        await Assert.ThrowsAsync<BusinessRuleException>(() => engine.ApplyRoundRobinAsync(_stage.Id, new RoundRobinRequest(null, null, null, "again"), default));
    }

    [Fact]
    public async Task Standings_use_official_results_and_exclude_voided_and_friendly_matches()
    {
        var (t1, t2, t3, t4) = (_teams[0], _teams[1], _teams[2], _teams[3]);
        AddCompleted(t1, t2, 2, 0);
        AddCompleted(t3, t4, 2, 1);
        AddCompleted(t2, t3, 0, 2, resultType: MatchResultType.Voided);
        AddCompleted(t4, t1, 2, 0, kind: MatchKind.Friendly);
        _db.SaveChanges();
        _penalties.Deductions.Add(new RankingPointDeduction(Guid.NewGuid(), t3, _season.Id, null, 1, "penalty", _clock.UtcNow));

        var table = await Standings().RecalculateAsync(new StandingsScope(_season.Id, _stage.Id, null), default);

        var row1 = table.Rows.Single(r => r.TeamId == t1);
        Assert.Equal((1, 1, 0), (row1.MatchesPlayed, row1.MatchesWon, row1.MatchesLost));
        Assert.Equal(1, table.Rows.Single(r => r.TeamId == t2).MatchesPlayed); // voided match excluded
        var row3 = table.Rows.Single(r => r.TeamId == t3);
        Assert.Equal((1m, 1m, 0m), (row3.BasePoints, row3.DeductionPoints, row3.RankingPoints));
        Assert.Equal(1, table.Rows.Single(r => r.TeamId == t4).MatchesPlayed); // friendly excluded
        Assert.Equal(1, table.Rows.Single(r => r.TeamId == t1).CalculatedRank);
        Assert.True(table.IsPersisted);
        Assert.Equal(1, table.Version);
    }

    [Fact]
    public async Task Published_manual_ranking_survives_recalculation_and_raises_a_warning()
    {
        var (t1, t2, t3, t4) = (_teams[0], _teams[1], _teams[2], _teams[3]);
        AddCompleted(t1, t2, 2, 0);
        AddCompleted(t1, t3, 2, 0);
        AddCompleted(t2, t3, 2, 0);
        AddCompleted(t4, t3, 2, 1);
        _db.SaveChanges();
        var standings = Standings();
        var scope = new StandingsScope(_season.Id, _stage.Id, null);
        var table = await standings.RecalculateAsync(scope, default);
        var tableId = table.Id!.Value;

        await Assert.ThrowsAsync<ValidationException>(() =>
            standings.SetManualRanksAsync(tableId, new ManualRankingRequest([new ManualRankItem(t4, 1)], " "), default));

        var preview = await standings.SetManualRanksAsync(tableId, new ManualRankingRequest([new ManualRankItem(t4, 1)], "regulation 7.2", Preview: true), default);
        Assert.False(preview.Applied);
        Assert.Null((await _db.Set<StandingEntry>().AsNoTracking().SingleAsync(e => e.TeamId == t4)).ManualRank);

        var applied = await standings.SetManualRanksAsync(tableId, new ManualRankingRequest([new ManualRankItem(t4, 1)], "regulation 7.2"), default);
        Assert.True(applied.Applied);
        Assert.Contains(CompetitionWarnings.CalculatedRankChanged, applied.Warnings);
        await standings.PublishAsync(tableId, new PublishStandingsRequest("official", AllowPendingTieBreak: true), default);

        // Season switches to Automatic and a new result changes the calculated order.
        var season = await _db.Set<Season>().SingleAsync();
        season.ManagementMode = ManagementMode.Automatic;
        var late = AddCompleted(t3, t1, 2, 0);
        _db.SaveChanges();
        _db.ChangeTracker.Clear();
        await Automation().ProcessMatchAsync(late.Id, default);

        var t4Row = await _db.Set<StandingEntry>().AsNoTracking().SingleAsync(e => e.TeamId == t4);
        Assert.Equal(1, t4Row.ManualRank);
        Assert.Equal(1, t4Row.OfficialRank);
        Assert.True(t4Row.OfficialRankIsManual);
        Assert.True(t4Row.RankWarning);
        var persisted = await _db.Set<StandingsTable>().AsNoTracking().SingleAsync();
        Assert.Equal(1, persisted.PublishedVersion); // no automatic publication over the manual one
        Assert.Single(_db.Set<StandingsPublication>());
        Assert.Contains(_db.Set<AuditLog>(), a => a.Action == AuditActions.ManualRanking && a.Reason == "regulation 7.2" && a.OldValue != null && a.NewValue != null);
    }

    [Fact]
    public async Task Automatic_mode_publishes_and_qualifies_when_nothing_is_manual()
    {
        var season = await _db.Set<Season>().SingleAsync();
        season.ManagementMode = ManagementMode.Automatic;
        _db.Add(new StageCompetitionSettings { StageId = _stage.Id, QualifiedCount = 2, UpdatedAt = _clock.UtcNow });
        var (t1, t2, t3, t4) = (_teams[0], _teams[1], _teams[2], _teams[3]);
        AddCompleted(t1, t2, 2, 0);
        AddCompleted(t1, t3, 2, 0);
        AddCompleted(t1, t4, 2, 0);
        AddCompleted(t2, t3, 2, 0);
        AddCompleted(t2, t4, 2, 0);
        var last = AddCompleted(t3, t4, 2, 0);
        _db.SaveChanges();
        _db.ChangeTracker.Clear();

        await Automation().ProcessMatchAsync(last.Id, default);

        var entries = await _db.Set<StandingEntry>().AsNoTracking().ToListAsync();
        Assert.Equal(4, entries.Count);
        Assert.Equal(1, entries.Single(e => e.TeamId == t1).OfficialRank);
        Assert.Equal(QualificationStatus.Qualified, entries.Single(e => e.TeamId == t2).QualificationStatus);
        Assert.Equal(QualificationStatus.Eliminated, entries.Single(e => e.TeamId == t3).QualificationStatus);
        Assert.True((await _db.Set<StandingsPublication>().SingleAsync()).IsAutomatic);
    }

    [Fact]
    public async Task Ranking_point_adjustment_is_stored_separately_and_revocable()
    {
        var (t1, t2) = (_teams[0], _teams[1]);
        AddCompleted(t1, t2, 2, 0);
        _db.SaveChanges();
        var standings = Standings();
        var scope = new StandingsScope(_season.Id, _stage.Id, null);
        await standings.RecalculateAsync(scope, default);

        var adjustments = new RankingAdjustmentService(_db, Access(), standings, Audit(), SystemUser.Instance, _clock);
        var adj = await adjustments.CreateAsync(_season.Id, new PointAdjustmentRequest(t2, null, 3, "appeal accepted"), default);
        var row = (await standings.GetAsync(scope, default)).Rows.Single(r => r.TeamId == t2);
        Assert.Equal((0m, 3m, 3m), (row.BasePoints, row.AdjustmentPoints, row.RankingPoints));
        Assert.Equal(0, row.MatchesWon);

        await adjustments.RevokeAsync(adj.Id, "error", default);
        row = (await standings.GetAsync(scope, default)).Rows.Single(r => r.TeamId == t2);
        Assert.Equal(0m, row.RankingPoints);
        Assert.Single(_db.Set<RankingPointAdjustment>());
        await Assert.ThrowsAsync<BusinessRuleException>(() => adjustments.RevokeAsync(adj.Id, "again", default));
    }

    [Fact]
    public async Task Bracket_automatic_progression_creates_the_next_match_only_in_automatic_mode()
    {
        var playoffs = new Stage { SeasonId = _season.Id, Name = "Playoffs", Type = StageType.SingleElimination, Order = 2 };
        _db.Add(playoffs);
        _db.SaveChanges();
        var brackets = Brackets();

        var preview = await brackets.PreviewAsync(playoffs.Id, new BracketRequest(BracketFormat.SingleElimination, null), default);
        Assert.Equal(3, preview.Nodes.Count);
        Assert.Empty(_db.Set<BracketNode>());

        var applied = await brackets.ApplyAsync(playoffs.Id, new BracketRequest(BracketFormat.SingleElimination, null, true, "seeded by league"), default);
        var semis = applied.Nodes.Where(n => n.Round == 1).ToList();
        Assert.All(semis, n => Assert.NotNull(n.MatchId));
        await Assert.ThrowsAsync<ConflictException>(() => brackets.ApplyAsync(playoffs.Id, new BracketRequest(BracketFormat.SingleElimination, null, true, "x"), default));

        // Manual mode: completing a semi-final does not move anything.
        var semi1 = await _db.Set<Match>().SingleAsync(m => m.Id == semis[0].MatchId);
        Complete(semi1, semi1.TeamBId);
        _db.SaveChanges();
        _db.ChangeTracker.Clear();
        await Automation().ProcessMatchAsync(semi1.Id, default);
        Assert.Null((await _db.Set<BracketNode>().AsNoTracking().SingleAsync(n => n.Code == "R2-M1")).TeamAId);

        // Automatic mode: progression fills the final and creates its match once both semis are done.
        (await _db.Set<Season>().SingleAsync()).ManagementMode = ManagementMode.Automatic;
        var semi2 = await _db.Set<Match>().SingleAsync(m => m.Id == semis[1].MatchId);
        Complete(semi2, semi2.TeamAId);
        _db.SaveChanges();
        _db.ChangeTracker.Clear();
        await Automation().ProcessMatchAsync(semi2.Id, default);

        var final = await _db.Set<BracketNode>().AsNoTracking().SingleAsync(n => n.Code == "R2-M1");
        Assert.Equal(semi1.TeamBId, final.TeamAId);
        Assert.Equal(semi2.TeamAId, final.TeamBId);
        Assert.NotNull(final.MatchId);
        var finalMatch = await _db.Set<Match>().AsNoTracking().SingleAsync(m => m.Id == final.MatchId);
        Assert.Equal("R2-M1", finalMatch.BracketPosition);
        Assert.Equal(MatchStatus.Scheduled, finalMatch.Status);
    }

    [Fact]
    public async Task Bracket_node_planned_before_its_teams_gives_its_time_to_the_match()
    {
        var playoffs = new Stage { SeasonId = _season.Id, Name = "Playoffs", Type = StageType.SingleElimination, Order = 2 };
        _db.Add(playoffs);
        _db.SaveChanges();
        var brackets = Brackets();
        var applied = await brackets.ApplyAsync(playoffs.Id, new BracketRequest(BracketFormat.SingleElimination, null, true, "seeded"), default);
        var finalNode = applied.Nodes.Single(n => n.Code == "R2-M1");
        var semis = applied.Nodes.Where(n => n.Round == 1).ToList();

        // The final has no teams yet: its time is planned on the node and shown in the bracket.
        var planned = new DateTime(2026, 12, 20, 12, 0, 0, DateTimeKind.Utc);
        var dto = await brackets.SetNodeScheduleAsync(finalNode.Id!.Value,
            new BracketNodeScheduleRequest(planned, null, new BracketSidePriority(MatchTeamSlot.TeamA, 2)), default);
        Assert.Equal(planned, dto.Nodes.Single(n => n.Code == "R2-M1").ScheduledStartTime);
        Assert.Equal(("TeamA", 2), (dto.Nodes.Single(n => n.Code == "R2-M1").SidePriorityTeam, dto.Nodes.Single(n => n.Code == "R2-M1").SidePriorityGames));
        // A time change alone keeps the side privilege; an invalid one is refused.
        await brackets.SetNodeScheduleAsync(finalNode.Id!.Value, new BracketNodeScheduleRequest(planned), default);
        await Assert.ThrowsAsync<ValidationException>(() =>
            brackets.SetNodeScheduleAsync(finalNode.Id!.Value, new BracketNodeScheduleRequest(planned, null, new BracketSidePriority(MatchTeamSlot.TeamB, null)), default));

        // Listed with the upcoming matches as "TBD vs TBD", with where each team comes from.
        var pending = Assert.Single(await brackets.PendingAsync(null, default));
        Assert.Equal(("R2-M1", planned, _season.TournamentId), (pending.Code, pending.ScheduledStartTime, pending.TournamentId));
        Assert.Null(pending.TeamA);
        Assert.Equal(new BracketFeedRef(semis[0].Code, false), pending.SourceA);
        Assert.Equal(new BracketFeedRef(semis[1].Code, false), pending.SourceB);
        Assert.Equal(("TeamA", 2), (pending.SidePriorityTeam, pending.SidePriorityGames));

        // A node that already has a match moves the match with it.
        var semiTime = new DateTime(2026, 12, 19, 9, 0, 0, DateTimeKind.Utc);
        await brackets.SetNodeScheduleAsync(semis[0].Id!.Value, new BracketNodeScheduleRequest(semiTime, "moved"), default);
        Assert.Equal(semiTime, (await _db.Set<Match>().AsNoTracking().SingleAsync(m => m.Id == semis[0].MatchId)).ScheduledStartTime);

        foreach (var semi in semis)
        {
            var m = await _db.Set<Match>().SingleAsync(x => x.Id == semi.MatchId);
            Complete(m, m.TeamAId);
        }
        _db.SaveChanges();
        _db.ChangeTracker.Clear();
        await Brackets().ProgressAsync(playoffs.Id, new OptionalReasonRequest(null), default);

        var final = await _db.Set<BracketNode>().AsNoTracking().SingleAsync(n => n.Code == "R2-M1");
        var finalMatch = await _db.Set<Match>().AsNoTracking().SingleAsync(m => m.Id == final.MatchId);
        Assert.Equal(planned, finalMatch.ScheduledStartTime);
        Assert.Equal((MatchTeamSlot.TeamA, 2), (finalMatch.SidePriorityTeam, finalMatch.SidePriorityGames));
        Assert.Equal(finalMatch.TeamAId, finalMatch.SidePriorityChooser(2));

        // Once created, the final leaves the pending list.
        Assert.Empty(await Brackets().PendingAsync(null, default));

        // Completed nodes keep their history.
        await Assert.ThrowsAsync<BusinessRuleException>(() => Brackets().SetNodeScheduleAsync(semis[0].Id!.Value, new BracketNodeScheduleRequest(null), default));
    }

    [Fact]
    public async Task Started_bracket_layout_can_be_redrawn_without_touching_played_matches()
    {
        var playoffs = new Stage { SeasonId = _season.Id, Name = "Playoffs", Type = StageType.DoubleElimination, Order = 2 };
        _db.Add(playoffs);
        _db.SaveChanges();
        var applied = await Brackets().ApplyAsync(playoffs.Id, new BracketRequest(BracketFormat.DoubleElimination, null, true, "seeded"), default);
        static BracketLayoutNodeRequest Req(BracketNodeDto n) => new(n.Code, Enum.Parse<BracketSection>(n.Section), n.Round, n.Position, n.Name, n.NodeBestOf,
            n.SeedA, n.SeedB, n.WinnerToCode, n.WinnerToSlot is null ? null : Enum.Parse<BracketSlot>(n.WinnerToSlot),
            n.LoserToCode, n.LoserToSlot is null ? null : Enum.Parse<BracketSlot>(n.LoserToSlot), n.ScheduledStartTime);
        async Task<BracketDto> Redraw(Func<BracketLayoutNodeRequest, BracketLayoutNodeRequest> change)
        {
            _db.ChangeTracker.Clear();
            var current = await Brackets().GetAsync(playoffs.Id, default);
            return await Brackets().SaveLayoutAsync(playoffs.Id, new BracketLayoutRequest(BracketFormat.DoubleElimination, current.Nodes.Select(Req).Select(change).ToList()), default);
        }
        static BracketSlot Other(BracketSlot? s) => s == BracketSlot.A ? BracketSlot.B : BracketSlot.A;

        // Upper round 1 played: its winners meet in UB-R2-M1 (match created), its losers in LB-R1-M1.
        foreach (var code in new[] { "UB-R1-M1", "UB-R1-M2" })
        {
            var matchId = applied.Nodes.Single(n => n.Code == code).MatchId;
            var m = await _db.Set<Match>().SingleAsync(x => x.Id == matchId);
            Complete(m, m.TeamAId);
        }
        _db.SaveChanges();
        _db.ChangeTracker.Clear();
        var progressed = await Brackets().ProgressAsync(playoffs.Id, new OptionalReasonRequest(null), default);
        var upperFinal = progressed.Nodes.Single(n => n.Code == "UB-R2-M1");
        var lower = progressed.Nodes.Single(n => n.Code == "LB-R1-M1");
        Assert.NotNull(upperFinal.MatchId);

        // Winners / losers swap their slots: the created matches follow, the played ones keep their teams.
        var swapped = await Redraw(n => n.Code is "UB-R1-M1" or "UB-R1-M2"
            ? n with { WinnerToSlot = Other(n.WinnerToSlot), LoserToSlot = Other(n.LoserToSlot), Name = n.Code == "UB-R1-M1" ? "Opening" : n.Name }
            : n);
        var upperFinalAfter = swapped.Nodes.Single(n => n.Code == "UB-R2-M1");
        Assert.Equal((upperFinal.TeamA!.TeamId, upperFinal.TeamB!.TeamId), (upperFinalAfter.TeamB!.TeamId, upperFinalAfter.TeamA!.TeamId));
        Assert.Equal(upperFinal.MatchId, upperFinalAfter.MatchId);
        var upperFinalMatch = await _db.Set<Match>().AsNoTracking().SingleAsync(m => m.Id == upperFinal.MatchId);
        Assert.Equal((upperFinalAfter.TeamA.TeamId, upperFinalAfter.TeamB.TeamId), (upperFinalMatch.TeamAId, upperFinalMatch.TeamBId));
        var lowerAfter = swapped.Nodes.Single(n => n.Code == "LB-R1-M1");
        Assert.Equal((lower.TeamA!.TeamId, lower.TeamB!.TeamId), (lowerAfter.TeamB!.TeamId, lowerAfter.TeamA!.TeamId));
        Assert.Equal("Opening", swapped.Nodes.Single(n => n.Code == "UB-R1-M1").Name);
        Assert.Equal("Completed", swapped.Nodes.Single(n => n.Code == "UB-R1-M1").State);

        // A match that has its bracket match cannot disappear from the layout.
        _db.ChangeTracker.Clear();
        var current = await Brackets().GetAsync(playoffs.Id, default);
        var withoutSemi = current.Nodes.Where(n => n.Code != "UB-R1-M2").Select(Req).ToList();
        var removed = await Assert.ThrowsAsync<BusinessRuleException>(() =>
            Brackets().SaveLayoutAsync(playoffs.Id, new BracketLayoutRequest(BracketFormat.DoubleElimination, withoutSemi), default));
        Assert.Equal(CompetitionErrors.BracketLayoutMatchRemoved, removed.Code);

        // Once the upper final is running, a route that would change its teams is refused.
        var running = await _db.Set<Match>().SingleAsync(m => m.Id == upperFinal.MatchId);
        running.Status = MatchStatus.InProgress;
        _db.SaveChanges();
        var conflict = await Assert.ThrowsAsync<BusinessRuleException>(() => Redraw(n => n.Code is "UB-R1-M1" or "UB-R1-M2" ? n with { WinnerToSlot = Other(n.WinnerToSlot) } : n));
        Assert.Equal(CompetitionErrors.BracketLayoutPlayedConflict, conflict.Code);
    }

    [Fact]
    public async Task Observer_only_queues_a_signal_and_the_worker_processes_it()
    {
        var match = AddCompleted(_teams[0], _teams[1], 2, 0);
        _db.SaveChanges();
        var observer = new CompetitionMatchObserver(_db, _clock);
        await observer.OnMatchCompletedAsync(match.Id, default);
        _db.SaveChanges();
        Assert.Single(_db.Set<CompetitionSignal>(), s => s.ProcessedAt == null);

        var work = new CompetitionSignalWork(_db, Automation(), _clock, Microsoft.Extensions.Logging.Abstractions.NullLogger<CompetitionSignalWork>.Instance);
        await work.ExecuteAsync(default);
        Assert.All(_db.Set<CompetitionSignal>().AsNoTracking(), s => Assert.NotNull(s.ProcessedAt));
    }

    [Fact]
    public async Task Swiss_apply_rejects_rematch_unless_allowed()
    {
        var swiss = new Stage { SeasonId = _season.Id, Name = "Swiss", Type = StageType.Swiss, Order = 3 };
        _db.Add(swiss);
        _db.SaveChanges();
        var engine = Engine();
        var (t1, t2, t3, t4) = (_teams[0], _teams[1], _teams[2], _teams[3]);
        await engine.ApplySwissAsync(swiss.Id, new SwissApplyRequest(null, 1, [new(t1, t2), new(t3, t4)], null, false, "round 1"), default);

        var preview = await engine.PreviewSwissAsync(swiss.Id, new SwissPreviewRequest(null, null), default);
        Assert.Equal(2, preview.Round);
        Assert.All(preview.Pairs, p => Assert.False(p.IsRematch));

        await Assert.ThrowsAsync<BusinessRuleException>(() =>
            engine.ApplySwissAsync(swiss.Id, new SwissApplyRequest(null, 2, [new(t1, t2)], null, false, "round 2"), default));
        var ok = await engine.ApplySwissAsync(swiss.Id, new SwissApplyRequest(null, 2, [new(t1, t2)], null, true, "round 2 by regulation"), default);
        Assert.Single(ok.MatchIds);
    }

    // ------------------------------------------------------------------ helpers
    private Match AddCompleted(Guid a, Guid b, int sa, int sb, MatchResultType resultType = MatchResultType.Normal, MatchKind kind = MatchKind.Regular)
    {
        var m = new Match
        {
            Code = $"X-{Guid.NewGuid():N}"[..20], TournamentId = _season.TournamentId, SeasonId = _season.Id, StageId = _stage.Id,
            TeamAId = a, TeamBId = b, Kind = kind, BestOfOverride = 3,
        };
        m.TeamAScore = sa;
        m.TeamBScore = sb;
        m.ActualTeamAScore = sa;
        m.ActualTeamBScore = sb;
        m.WinnerTeamId = sa > sb ? a : b;
        m.Status = MatchStatus.Completed;
        m.ResultType = resultType;
        _db.Add(m);
        return m;
    }

    private static void Complete(Match m, Guid winner)
    {
        m.Status = MatchStatus.Completed;
        m.WinnerTeamId = winner;
        m.TeamAScore = winner == m.TeamAId ? 2 : 0;
        m.TeamBScore = winner == m.TeamBId ? 2 : 0;
    }

    private AmosDbContext CreateDb()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlite(_connection).Options;
        return new SqliteAmosDbContext(options, new ModelAssemblies(
        [
            typeof(IdentityModule).Assembly, typeof(HeroesModule).Assembly, typeof(NotificationsModule).Assembly,
            typeof(TournamentsModule).Assembly, typeof(MatchesModule).Assembly, typeof(CompetitionModule).Assembly,
        ]), _clock);
    }

    private AuditLogger Audit() => new(_db, SystemUser.Instance, _clock);
    private OutboxRealtimePublisher Realtime() => new(_db, _clock);
    private TournamentDirectory Directory() => new(_db);
    private CompetitionAccess Access() => new(_db, Directory(), SystemUser.Instance);
    private StandingsDataLoader Loader() => new(_db, Directory(), new MatchSettingsResolver(_db), [_penalties]);
    private CompetitionMatchFactory Factory() => new(_db, Audit(), Realtime());

    private StandingsService Standings() => new(_db, Loader(), Access(), Factory(), Audit(), SystemUser.Instance, _clock, Realtime());
    private BracketService Brackets() => new(_db, Access(), Factory(), Audit(), SystemUser.Instance, Realtime(), new MatchSettingsResolver(_db));
    private CompetitionAutomationService Automation() => new(_db, Directory(), Standings(), Brackets());

    private CompetitionEngineService Engine() => new(_db, Access(), Loader(), Factory(),
        new StructureService(_db, Audit(), SystemUser.Instance, _clock, new MatchSettingsResolver(_db), Realtime()), Audit(), SystemUser.Instance, _clock, Realtime());

    private sealed class FixedClock : IClock
    {
        public DateTime UtcNow { get; } = new(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);
    }

    private sealed class FakePenaltySource : IRankingPenaltySource
    {
        public List<RankingPointDeduction> Deductions { get; } = [];
        public HashSet<Guid> Disqualified { get; } = [];

        public Task<IReadOnlyList<RankingPointDeduction>> GetPointDeductionsAsync(Guid seasonId, Guid? stageId, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<RankingPointDeduction>>(Deductions.Where(d => d.SeasonId == seasonId && (stageId == null || d.StageId == null || d.StageId == stageId)).ToList());

        public Task<IReadOnlySet<Guid>> GetDisqualifiedTeamsAsync(Guid seasonId, CancellationToken ct) => Task.FromResult<IReadOnlySet<Guid>>(Disqualified);
    }
}

/// <summary>SQLite has no rowversion: keep the column as a plain value so the shared model can be created.</summary>
internal sealed class SqliteAmosDbContext(DbContextOptions<AmosDbContext> options, ModelAssemblies assemblies, IClock clock)
    : AmosDbContext(options, assemblies, clock)
{
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        foreach (var entityType in modelBuilder.Model.GetEntityTypes().Where(t => typeof(IVersioned).IsAssignableFrom(t.ClrType)))
            modelBuilder.Entity(entityType.ClrType).Property(nameof(IVersioned.RowVersion)).ValueGeneratedNever().IsConcurrencyToken(false);
    }
}

public sealed class CompetitionModelTests
{
    private sealed class Clock : IClock
    {
        public DateTime UtcNow => DateTime.UtcNow;
    }

    [Fact]
    public void Sql_server_model_creates_the_comp_schema_with_constraints()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlServer("Server=.;Database=unused;Trusted_Connection=True").Options;
        using var db = new AmosDbContext(options, new ModelAssemblies(
        [
            typeof(IdentityModule).Assembly, typeof(HeroesModule).Assembly, typeof(NotificationsModule).Assembly,
            typeof(TournamentsModule).Assembly, typeof(MatchesModule).Assembly, typeof(CompetitionModule).Assembly,
        ]), new Clock());

        var script = db.Database.GenerateCreateScript();

        foreach (var table in new[] { "StandingsTables", "StandingEntries", "StandingsPublications", "RankingPointAdjustments", "StageSettings", "SwissByes", "BracketNodes", "Signals" })
            Assert.Contains($"CREATE TABLE [comp].[{table}]", script);
        Assert.Contains("CREATE UNIQUE INDEX [UX_StandingsTables_Scope] ON [comp].[StandingsTables] ([SeasonId], [StageId], [GroupId]);", script);
        Assert.Contains("CONSTRAINT [CK_RankingPointAdjustments_NonZero] CHECK ([Points] <> 0)", script);
        Assert.Contains("CREATE UNIQUE INDEX [IX_BracketNodes_MatchId] ON [comp].[BracketNodes] ([MatchId]) WHERE [MatchId] IS NOT NULL", script);
    }
}
