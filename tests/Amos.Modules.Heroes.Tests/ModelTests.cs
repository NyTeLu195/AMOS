using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Tests;

public sealed class ModelTests
{
    private sealed class Clock : IClock
    {
        public DateTime UtcNow => DateTime.UtcNow;
    }

    [Fact]
    public void Sql_server_model_is_valid_and_enforces_rules_in_the_database()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlServer("Server=.;Database=unused;Trusted_Connection=True").Options;
        using var db = new AmosDbContext(options, new ModelAssemblies([typeof(HeroesModule).Assembly]), new Clock());

        var script = db.Database.GenerateCreateScript();

        Assert.Contains("CREATE TABLE [hero].[Heroes]", script);
        Assert.Contains("[RowVersion] rowversion NOT NULL", script);
        Assert.Contains("CREATE UNIQUE INDEX [UX_HeroSyncRuns_Source_Running] ON [hero].[HeroSyncRuns] ([SourceId]) WHERE [Status] = 'Running'", script);
        Assert.Contains("CREATE UNIQUE INDEX [UX_HeroAssets_Hero_Type_Current] ON [hero].[HeroAssets] ([HeroId], [AssetType]) WHERE [IsCurrent] = 1 AND [HeroId] IS NOT NULL", script);
        Assert.Contains("CREATE UNIQUE INDEX [UX_HeroSourceReferences_Source_Hero]", script);
        Assert.Contains("CONSTRAINT [PK_HeroSourceReferences] PRIMARY KEY ([SourceId], [ExternalId])", script);
        Assert.Contains("CONSTRAINT [CK_HeroLocalizedNames_LanguageCode] CHECK ([LanguageCode] IN ('vi','en','th','id','zh-Hant','zh-Hans'))", script);
        Assert.Contains("CONSTRAINT [CK_HeroPositions_Position] CHECK ([Position] IN ('DarkSlayerLane','Jungle','MidLane','DragonLane','Support'))", script);
        Assert.DoesNotContain("ON DELETE CASCADE", Section(script, "CREATE TABLE [hero].[HeroAssets]"));
    }

    [Fact]
    public void Second_running_run_for_the_same_source_is_rejected_by_the_database()
    {
        using var connection = new SqliteConnection("Data Source=:memory:");
        connection.Open();
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlite(connection).Options;
        using var db = new SqliteAmosDbContext(options, new ModelAssemblies([typeof(HeroesModule).Assembly]), new Clock());
        db.Database.EnsureCreated();
        var source = new HeroSyncSource("S", "s", HeroSourceType.LienQuanHtml, HeroSyncSourceSeeder.DefaultLienQuanSettings().ToJson());
        db.Add(source);
        db.Add(new HeroSyncRun(source.Id, null, null, DateTime.UtcNow));
        db.SaveChanges();

        db.Add(new HeroSyncRun(source.Id, null, null, DateTime.UtcNow));
        Assert.Throws<DbUpdateException>(() => db.SaveChanges());

        db.ChangeTracker.Clear();
        var finished = db.Set<HeroSyncRun>().Single();
        finished.Status = HeroSyncRunStatus.Succeeded;
        db.SaveChanges();
        db.Add(new HeroSyncRun(source.Id, null, null, DateTime.UtcNow));
        db.SaveChanges();
        Assert.Equal(2, db.Set<HeroSyncRun>().Count());
    }

    private static string Section(string script, string start)
    {
        var from = script.IndexOf(start, StringComparison.Ordinal);
        var to = script.IndexOf("GO", from, StringComparison.Ordinal);
        return script[from..to];
    }
}
