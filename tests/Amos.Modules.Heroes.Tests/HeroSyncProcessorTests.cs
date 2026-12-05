using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Domain;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Source;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Heroes.Tests;

/// <summary>
/// End-to-end processor tests on an in-memory SQLite database (TC-HERO-SYNC-01..13). SQL Server specifics
/// (rowversion) are adapted by <see cref="SqliteAmosDbContext"/>; the source is a fake session.
/// </summary>
public sealed class HeroSyncProcessorTests : IDisposable
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly string _storageRoot = Path.Combine(Path.GetTempPath(), "amos-hero-sync-tests", Guid.NewGuid().ToString("N"));
    private readonly FakeSource _source = new();
    private readonly FixedClock _clock = new();
    private Guid _sourceId;

    public HeroSyncProcessorTests()
    {
        _connection.Open();
        using var db = CreateDb();
        db.Database.EnsureCreated();
        var source = new HeroSyncSource(HeroSyncService.DefaultSourceCode, "test", HeroSourceType.LienQuanHtml,
            HeroSyncSourceSeeder.DefaultLienQuanSettings().ToJson());
        db.Set<HeroSyncSource>().Add(source);
        db.SaveChanges();
        _sourceId = source.Id;
        _source.Classes = [new SourceHeroClass("28", "Đấu sĩ", "https://h/c28.png"), new SourceHeroClass("29", "Pháp sư", "https://h/c29.png"),
            new SourceHeroClass("30", "Trợ thủ", "https://h/c30.png"), new SourceHeroClass("33", "Xạ thủ", "https://h/c33.png")];
    }

    public void Dispose()
    {
        _connection.Dispose();
        if (Directory.Exists(_storageRoot)) Directory.Delete(_storageRoot, recursive: true);
    }

    // ------------------------------------------------------------------ scenarios

    [Fact]
    public async Task First_sync_creates_heroes_classes_references_and_assets()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33"), Hero(1, "flowborn", "Flowborn", "33"), Hero(2, "flowborn-2", "Flowborn", "29"), Hero(3, "grakk", "Grakk", "30", "28")];

        var run = await SyncAsync();

        Assert.Equal(HeroSyncRunStatus.Succeeded, run.Status);
        Assert.Equal((4, 4, 0, 0, 0), (run.TotalReceived, run.Created, run.Updated, run.Unchanged, run.Failed));
        await using var db = CreateDb();
        var heroes = await db.Set<Hero>().Include(h => h.Classes).OrderBy(h => h.Code).ToListAsync();
        Assert.Equal(["FLOWBORN", "FLOWBORN-2", "GRAKK", "VALHEIN"], heroes.Select(h => h.Code));
        Assert.Equal(2, heroes.Single(h => h.Code == "GRAKK").Classes.Count);
        Assert.Equal(4, await db.Set<HeroSourceReference>().CountAsync(r => r.LastPayloadHash != null));
        Assert.Equal(8, await db.Set<HeroAsset>().CountAsync(a => a.HeroId != null && a.IsCurrent));
        Assert.Equal(4, await db.Set<HeroClass>().CountAsync());
        Assert.Equal(4, await db.Set<HeroAsset>().CountAsync(a => a.HeroClassId != null && a.IsCurrent));
        var avatar = await db.Set<HeroAsset>().FirstAsync(a => a.AssetType == HeroAssetType.Avatar && a.HeroId == heroes[3].Id);
        Assert.StartsWith("hero-assets/VALHEIN/Avatar/", avatar.StoragePath);
        Assert.True(File.Exists(Path.Combine(_storageRoot, avatar.StoragePath)));
        Assert.Equal(4, await db.Set<HeroSyncRunItem>().CountAsync(i => i.Result == HeroSyncItemResult.Created && i.HeroId != null));
        Assert.Equal(1, await db.Set<OutboxMessage>().CountAsync(m => m.EventName == HeroRealtimeEvents.SyncCompleted && m.Targets == "role:Admin"));
        Assert.Contains(await db.Set<AuditLog>().Select(a => a.NewValue).ToListAsync(), v => v!.Contains("\"event\":\"Completed\""));
    }

    [Fact]
    public async Task Second_sync_with_same_data_is_unchanged_and_downloads_nothing()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33"), Hero(1, "lindis", "Lindis", "33")];
        await SyncAsync();
        var downloads = _source.Downloads.Count;

        var run = await SyncAsync();

        Assert.Equal((0, 0, 2), (run.Created, run.Updated, run.Unchanged));
        Assert.Equal(downloads, _source.Downloads.Count);
        await using var db = CreateDb();
        Assert.Equal(0, await db.Set<HeroSyncRunItem>().CountAsync(i => i.RunId == run.Id));
        Assert.Equal(2, await db.Set<HeroSourceReference>().CountAsync(r => r.LastSeenRunId == run.Id));
    }

    [Fact]
    public async Task Rename_keeps_hero_id_and_records_changed_fields()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33")];
        await SyncAsync();
        var id = await HeroIdAsync("valhein");

        _source.Items = [Hero(0, "valhein", "Valhein Mới", "33")];
        var run = await SyncAsync();

        Assert.Equal(1, run.Updated);
        await using var db = CreateDb();
        var hero = await db.Set<Hero>().SingleAsync();
        Assert.Equal(id, hero.Id);
        Assert.Equal("VALHEIN", hero.Code);
        Assert.Equal("Valhein Mới", hero.DefaultName);
        var item = await db.Set<HeroSyncRunItem>().SingleAsync(i => i.RunId == run.Id);
        Assert.Contains("defaultName", item.ChangedFields);
    }

    [Fact]
    public async Task New_image_becomes_current_and_old_asset_is_kept()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33")];
        await SyncAsync();
        _source.Items = [Hero(0, "valhein", "Valhein", "33", avatarVersion: 2)];

        var run = await SyncAsync();

        Assert.Equal(1, run.Updated);
        await using var db = CreateDb();
        var avatars = await db.Set<HeroAsset>().Where(a => a.AssetType == HeroAssetType.Avatar).ToListAsync();
        Assert.Equal(2, avatars.Count);
        Assert.Single(avatars, a => a.IsCurrent);
        Assert.All(avatars, a => Assert.True(File.Exists(Path.Combine(_storageRoot, a.StoragePath))));
    }

    [Fact]
    public async Task Hero_removed_from_source_is_reported_missing_and_kept_active()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33"), Hero(1, "lindis", "Lindis", "33"), Hero(2, "yorn", "Yorn", "33"),
            Hero(3, "violet", "Violet", "33"), Hero(4, "slimz", "Slimz", "33")];
        await SyncAsync();
        _source.Items = _source.Items.Take(4).ToList();

        var run = await SyncAsync();

        Assert.Equal(HeroSyncRunStatus.Succeeded, run.Status);
        Assert.Equal(1, run.MissingFromSource);
        await using var db = CreateDb();
        Assert.Equal(5, await db.Set<Hero>().CountAsync(h => h.Status == HeroStatus.Active));
        var missing = await db.Set<HeroSyncRunItem>().SingleAsync(i => i.RunId == run.Id);
        Assert.Equal(("slimz", HeroSyncItemResult.MissingFromSource), (missing.ExternalId, missing.Result));
    }

    [Fact]
    public async Task Empty_or_shrunk_payload_fails_without_writing()
    {
        _source.Items = Enumerable.Range(0, 10).Select(i => Hero(i, $"h{i}", $"Hero {i}", "28")).ToList();
        await SyncAsync();

        _source.Items = [];
        var empty = await SyncAsync();
        _source.Items = Enumerable.Range(0, 7).Select(i => Hero(i, $"h{i}", $"Renamed {i}", "28")).ToList();
        var shrunk = await SyncAsync();

        Assert.Equal((HeroSyncRunStatus.Failed, HeroErrors.SourceEmpty), (empty.Status, empty.FailureCode));
        Assert.Equal((HeroSyncRunStatus.Failed, HeroErrors.SourceStructureChanged), (shrunk.Status, shrunk.FailureCode));
        await using var db = CreateDb();
        Assert.Equal(10, await db.Set<Hero>().CountAsync(h => h.DefaultName.StartsWith("Hero ")));
        Assert.Equal(0, await db.Set<HeroSyncRunItem>().CountAsync(i => i.RunId == empty.Id || i.RunId == shrunk.Id));
    }

    [Fact]
    public async Task Unreachable_source_fails_the_run()
    {
        _source.ListingFailure = new HeroSourceException(HeroErrors.SourceUnreachable, "timeout");
        var run = await SyncAsync();
        Assert.Equal((HeroSyncRunStatus.Failed, HeroErrors.SourceUnreachable), (run.Status, run.FailureCode));
    }

    [Fact]
    public async Task Invalid_item_fails_alone_and_run_is_partially_succeeded()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33"), new SourceHeroItem(1, null, "x", "No Id", ["28"], "https://h/x.jpg", null)];
        var run = await SyncAsync();
        Assert.Equal(HeroSyncRunStatus.PartiallySucceeded, run.Status);
        Assert.Equal((1, 1), (run.Created, run.Failed));
        await using var db = CreateDb();
        Assert.Equal(HeroErrors.SyncItemInvalid, (await db.Set<HeroSyncRunItem>().SingleAsync(i => i.Result == HeroSyncItemResult.Failed)).ErrorCode);
    }

    [Fact]
    public async Task Failed_image_download_keeps_current_asset_and_retries_next_run()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33")];
        await SyncAsync();
        _source.Items = [Hero(0, "valhein", "Valhein", "33", avatarVersion: 3)];
        _source.FailingImages.Add("https://h/valhein-avatar-3.jpg");

        var run = await SyncAsync();

        Assert.Equal((HeroSyncRunStatus.Succeeded, 1, 1), (run.Status, run.Warnings, run.AssetsFailed));
        await using (var db = CreateDb())
        {
            Assert.EndsWith("valhein-avatar-1.jpg", (await db.Set<HeroAsset>().SingleAsync(a => a.AssetType == HeroAssetType.Avatar && a.IsCurrent)).OriginalUrl);
            Assert.Null((await db.Set<HeroSourceReference>().SingleAsync()).LastPayloadHash);
            Assert.Equal(HeroErrors.AssetDownloadFailed, (await db.Set<HeroSyncRunItem>().SingleAsync(i => i.RunId == run.Id)).ErrorCode);
        }

        _source.FailingImages.Clear();
        var retry = await SyncAsync();
        Assert.Equal(1, retry.Updated);
    }

    [Fact]
    public async Task Detail_page_failure_keeps_splash_art_and_records_warning()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33")];
        await SyncAsync();
        _source.FailingDetails.Add("valhein");
        _source.Items = [Hero(0, "valhein", "Valhein 2", "33")];

        var run = await SyncAsync();

        Assert.Equal(1, run.Updated);
        await using var db = CreateDb();
        Assert.Equal("Valhein 2", (await db.Set<Hero>().SingleAsync()).DefaultName);
        Assert.Single(await db.Set<HeroAsset>().Where(a => a.AssetType == HeroAssetType.SplashArt && a.IsCurrent).ToListAsync());
        Assert.Contains(await db.Set<HeroSyncRunItem>().Where(i => i.RunId == run.Id).Select(i => i.ErrorCode).ToListAsync(), c => c == HeroErrors.SourceDetailFailed);
    }

    [Fact]
    public async Task Manual_values_are_not_overwritten_by_sync()
    {
        _source.Items = [Hero(0, "flowborn-2", "Flowborn", "29")];
        await SyncAsync();
        var id = await HeroIdAsync("flowborn-2");
        await using (var db = CreateDb())
        {
            var service = new HeroService(db, new HeroReadModel(db), new LocalHeroAssetStorage(_storageRoot), Audit(db), _clock, Options.Create(new HeroesOptions()));
            await service.SetDefaultNameAsync(id, new SetHeroDefaultNameRequest("Flowborn (Pháp sư)", "two heroes"), CancellationToken.None);
            await service.SetLocalizedNamesAsync(id, new SetHeroNamesRequest(new Dictionary<string, string?> { ["en"] = "Flowborn Mage" }, null), CancellationToken.None);
            await using var upload = new MemoryStream(TestImages.Png(99));
            await service.UploadAssetAsync(id, "Avatar", upload, upload.Length, "custom", CancellationToken.None);
        }

        _source.Items = [Hero(0, "flowborn-2", "Flowborn X", "29", avatarVersion: 5)];
        var run = await SyncAsync();

        await using var check = CreateDb();
        var hero = await check.Set<Hero>().Include(h => h.LocalizedNames).SingleAsync();
        Assert.Equal("Flowborn (Pháp sư)", hero.DefaultName);
        Assert.Equal("Flowborn Mage", hero.LocalizedNames.Single(n => n.LanguageCode == "en").Name);
        var avatar = await check.Set<HeroAsset>().SingleAsync(a => a.AssetType == HeroAssetType.Avatar && a.IsCurrent);
        Assert.Equal(ValueSource.Manual, avatar.ValueSource);
        Assert.DoesNotContain("https://h/flowborn-2-avatar-5.jpg", _source.Downloads);
        Assert.Equal(1, run.Unchanged);
    }

    [Fact]
    public async Task External_id_change_relinks_existing_hero()
    {
        _source.Items = [Hero(0, "elandorr", "Eland'orr", "33")];
        await SyncAsync();
        var id = await HeroIdAsync("elandorr");
        _source.Items = [Hero(0, "11600", "Eland’orr", "33")];

        var run = await SyncAsync();

        Assert.Equal((0, 1, 0), (run.Created, run.Updated, run.MissingFromSource));
        Assert.Equal(id, await HeroIdAsync("11600"));
        await using var db = CreateDb();
        Assert.Equal(1, await db.Set<HeroSourceReference>().CountAsync());
        Assert.Contains(await db.Set<HeroSyncRunItem>().Where(i => i.RunId == run.Id).Select(i => i.ErrorCode).ToListAsync(), c => c == HeroErrors.SyncExternalIdChanged);
    }

    [Fact]
    public async Task Class_change_replaces_assignments()
    {
        _source.Items = [Hero(0, "grakk", "Grakk", "30", "28")];
        await SyncAsync();
        _source.Items = [Hero(0, "grakk", "Grakk", "30")];
        var run = await SyncAsync();
        Assert.Equal(1, run.Updated);
        await using var db = CreateDb();
        Assert.Single(await db.Set<HeroClassAssignment>().ToListAsync());
    }

    [Fact]
    public async Task Completed_run_is_not_processed_again()
    {
        _source.Items = [Hero(0, "valhein", "Valhein", "33")];
        var run = await SyncAsync();
        await using var db = CreateDb();
        await CreateProcessor(db).RunAsync(run.Id, CancellationToken.None);
        Assert.Equal(1, await db.Set<Hero>().CountAsync());
    }

    // ------------------------------------------------------------------ helpers

    private async Task<HeroSyncRun> SyncAsync()
    {
        _clock.Advance();
        Guid runId;
        await using (var db = CreateDb())
        {
            var run = new HeroSyncRun(_sourceId, null, null, _clock.UtcNow);
            db.Set<HeroSyncRun>().Add(run);
            await db.SaveChangesAsync();
            runId = run.Id;
        }
        await using (var db = CreateDb())
            await CreateProcessor(db).RunAsync(runId, CancellationToken.None);
        await using (var db = CreateDb())
            return await db.Set<HeroSyncRun>().AsNoTracking().SingleAsync(r => r.Id == runId);
    }

    [Fact]
    public async Task Game_hero_ids_are_set_swapped_and_moved()
    {
        _source.Items = [Hero(0, "toro", "Toro", "29"), Hero(1, "krixi", "Krixi", "29"), Hero(2, "zephys", "Zephys", "29")];
        await SyncAsync();
        var (toro, krixi, zephys) = (await HeroIdAsync("toro"), await HeroIdAsync("krixi"), await HeroIdAsync("zephys"));
        HeroService Service(AmosDbContext db) =>
            new(db, new HeroReadModel(db), new LocalHeroAssetStorage(_storageRoot), Audit(db), _clock, Options.Create(new HeroesOptions()));
        async Task<Dictionary<Guid, int?>> IdsAsync()
        {
            await using var db = CreateDb();
            return await db.Set<Hero>().ToDictionaryAsync(h => h.Id, h => h.GameHeroId);
        }

        await using (var db = CreateDb())
        {
            var r = await Service(db).SetGameIdsAsync(new([new(toro, 105), new(krixi, 106)], "hero list"), CancellationToken.None);
            Assert.Equal((2, 0), (r.Changed, r.Moved));
        }
        Assert.Equal(105, (await IdsAsync())[toro]);

        // Swap: both ids change hands in one request without hitting the unique index.
        await using (var db = CreateDb())
            await Service(db).SetGameIdsAsync(new([new(toro, 106), new(krixi, 105)], null), CancellationToken.None);
        var ids = await IdsAsync();
        Assert.Equal((106, 105), (ids[toro], ids[krixi]));

        // Move: an id held by a hero outside the request goes to the hero named here.
        await using (var db = CreateDb())
        {
            var r = await Service(db).SetGameIdsAsync(new([new(zephys, 105)], null), CancellationToken.None);
            Assert.Equal((1, 1), (r.Changed, r.Moved));
        }
        ids = await IdsAsync();
        Assert.Equal((null, 105), (ids[krixi], ids[zephys]));

        await using (var db = CreateDb())
        {
            await Assert.ThrowsAsync<Amos.BuildingBlocks.Errors.ValidationException>(() => Service(db).SetGameIdsAsync(new([new(toro, 107), new(krixi, 107)], null), CancellationToken.None));
            await Assert.ThrowsAsync<Amos.BuildingBlocks.Errors.ValidationException>(() => Service(db).SetGameIdsAsync(new([new(toro, 0)], null), CancellationToken.None));
        }
    }

    private async Task<Guid> HeroIdAsync(string externalId)
    {
        await using var db = CreateDb();
        return (await db.Set<HeroSourceReference>().SingleAsync(r => r.ExternalId == externalId)).HeroId;
    }

    private HeroSyncProcessor CreateProcessor(AmosDbContext db) =>
        new(db, [new FakeAdapter(_source)], new LocalHeroAssetStorage(_storageRoot), Audit(db), new OutboxRealtimePublisher(db, _clock), _clock,
            NullLogger<HeroSyncProcessor>.Instance);

    private AuditLogger Audit(AmosDbContext db) => new(db, SystemUser.Instance, _clock);

    private AmosDbContext CreateDb()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlite(_connection).Options;
        return new SqliteAmosDbContext(options, new ModelAssemblies([typeof(HeroesModule).Assembly]), _clock);
    }

    private static SourceHeroItem Hero(int index, string id, string name, string classId, string? secondClass = null, int avatarVersion = 1) =>
        new(index, id, id, name, secondClass is null ? [classId] : [classId, secondClass],
            $"https://h/{id}-avatar-{avatarVersion}.jpg", $"https://h/d/{id}/");

    private sealed class FixedClock : IClock
    {
        public DateTime UtcNow { get; private set; } = new(2026, 12, 2, 8, 0, 0, DateTimeKind.Utc);
        public void Advance() => UtcNow = UtcNow.AddMinutes(1);
    }

    private sealed class FakeAdapter(FakeSource source) : IHeroSourceAdapter
    {
        public HeroSourceType SourceType => HeroSourceType.LienQuanHtml;
        public IHeroSourceSession OpenSession(HeroSyncSourceSettings settings) => source;
    }

    /// <summary>Source whose images are deterministic per URL (same URL → same bytes).</summary>
    private sealed class FakeSource : IHeroSourceSession
    {
        public IReadOnlyList<SourceHeroClass> Classes { get; set; } = [];
        public IReadOnlyList<SourceHeroItem> Items { get; set; } = [];
        public HeroSourceException? ListingFailure { get; set; }
        public HashSet<string> FailingImages { get; } = [];
        public HashSet<string> FailingDetails { get; } = [];
        public List<string> Downloads { get; } = [];

        public Task<SourceListing> FetchListingAsync(CancellationToken ct) =>
            ListingFailure is not null ? Task.FromException<SourceListing>(ListingFailure) : Task.FromResult(new SourceListing(true, Classes, Items));

        public Task<string?> FetchSplashArtUrlAsync(SourceHeroItem item, CancellationToken ct) =>
            FailingDetails.Contains(item.ExternalId!)
                ? Task.FromException<string?>(new HeroSourceException(HeroErrors.SourceUnreachable, "detail"))
                : Task.FromResult<string?>($"https://h/{item.ExternalId}-splash.jpg");

        public Task<DownloadedImage> DownloadImageAsync(string url, CancellationToken ct)
        {
            if (FailingImages.Contains(url)) return Task.FromException<DownloadedImage>(new HeroSourceException(HeroErrors.SourceUnreachable, "HTTP 503"));
            Downloads.Add(url);
            var bytes = System.Text.Encoding.UTF8.GetBytes(url);
            return Task.FromResult(new DownloadedImage([0xFF, 0xD8, 0xFF, 0xE0, .. bytes], url));
        }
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
