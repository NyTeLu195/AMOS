using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Tests;

/// <summary>Server-side column sorting of paged lists (<see cref="SortMap{T}"/>), run on the hero sync runs table.</summary>
public sealed class SortMapTests : IDisposable
{
    private sealed class Clock : IClock
    {
        public DateTime UtcNow => DateTime.UtcNow;
    }

    private readonly SqliteConnection connection = new("Data Source=:memory:");
    private readonly AmosDbContext db;
    private readonly DateTime t0 = new(2026, 12, 1, 8, 0, 0, DateTimeKind.Utc);

    public SortMapTests()
    {
        connection.Open();
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlite(connection).Options;
        db = new SqliteAmosDbContext(options, new ModelAssemblies([typeof(HeroesModule).Assembly]), new Clock());
        db.Database.EnsureCreated();
        var source = new HeroSyncSource("S", "s", HeroSourceType.LienQuanHtml, HeroSyncSourceSeeder.DefaultLienQuanSettings().ToJson());
        db.Add(source);
        // (minutes after t0, received, failure code)
        foreach (var (minutes, received, failure) in new[] { (0, 30, (string?)"b"), (1, 10, null), (2, 20, "a"), (3, 10, null) })
            db.Add(new HeroSyncRun(source.Id, null, null, t0.AddMinutes(minutes))
            {
                Status = HeroSyncRunStatus.Succeeded,
                TotalReceived = received,
                FailureCode = failure,
            });
        db.SaveChanges();
    }

    public void Dispose()
    {
        db.Dispose();
        connection.Dispose();
    }

    private SortMap<HeroSyncRun> Map(IQueryable<HeroSyncRun> q) =>
        SortMap.For(q, x => x.OrderByDescending(r => r.StartedAt), x => x.ThenBy(r => r.StartedAt))
            .Add("received", r => r.TotalReceived).Add("failure", r => r.FailureCode).Add("started", r => r.StartedAt);

    private List<int> Order(string? sortBy, string? sortDir)
    {
        var q = db.Set<HeroSyncRun>().AsNoTracking();
        return Map(q).Apply(q, new PageQuery(1, 50, sortBy, sortDir), db).AsEnumerable()
            .Select(r => (int)(r.StartedAt - t0).TotalMinutes).ToList();
    }

    [Fact]
    public void Without_or_with_an_unknown_key_the_default_order_is_kept()
    {
        Assert.Equal([3, 2, 1, 0], Order(null, null));
        Assert.Equal([3, 2, 1, 0], Order("PasswordHash", "asc"));
    }

    [Fact]
    public void Sorts_by_the_key_in_both_directions_with_the_tie_breaker_after_it()
    {
        Assert.Equal([1, 3, 2, 0], Order("received", null));
        Assert.Equal([0, 2, 1, 3], Order("RECEIVED", "desc"));
        Assert.Equal([0, 1, 2, 3], Order("started", "asc"));
    }

    [Fact]
    public void Empty_values_sort_last_in_both_directions()
    {
        Assert.Equal([2, 0, 1, 3], Order("failure", "asc"));
        Assert.Equal([0, 2, 1, 3], Order("failure", "desc"));
    }

    [Fact]
    public void Text_keys_use_the_vietnamese_collation_on_sql_server()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlServer("Server=.;Database=unused;Trusted_Connection=True").Options;
        using var sql = new AmosDbContext(options, new ModelAssemblies([typeof(HeroesModule).Assembly]), new Clock());
        var q = sql.Set<HeroSyncRun>().AsNoTracking();

        var text = Map(q).Apply(q, new PageQuery(1, 50, "failure", "desc"), sql).ToQueryString();
        var number = Map(q).Apply(q, new PageQuery(1, 50, "received", "asc"), sql).ToQueryString();

        Assert.Contains($"[h].[FailureCode] COLLATE {SortMap<HeroSyncRun>.TextCollation} DESC", text);
        Assert.DoesNotContain("COLLATE", number);
    }
}
