using System.Security.Cryptography;
using System.Text;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Host.Infrastructure;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Sync.Application;
using Amos.Modules.Sync.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace Amos.Modules.Sync.Tests;

public sealed class SyncModelTests
{
    private sealed class FixedClock : IClock
    {
        public DateTime UtcNow => new(2026, 12, 2, 8, 0, 0, DateTimeKind.Utc);
    }

    private static AmosDbContext NewContext()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlServer("Server=.;Database=unused;Trusted_Connection=True").Options;
        return new AmosDbContext(options, new ModelAssemblies(HostModules.All.Select(m => m.Assembly)), new FixedClock());
    }

    private static readonly Lazy<SyncModel> Model = new(() =>
    {
        using var db = NewContext();
        return new SyncModel(db.Model);
    });

    private static SyncTypeInfo Info(string clrName) => Model.Value.FindByClrName(clrName) ?? throw new InvalidOperationException(clrName);

    [Theory]
    [InlineData("Session")]
    [InlineData("OutboxMessage")]
    [InlineData("MatchRoomPresence")]
    [InlineData("HeroSyncRun")]
    [InlineData("HeroSyncRunItem")]
    [InlineData("CompetitionSignal")]
    [InlineData("SyncOutboxItem")]
    [InlineData("SyncEntityVersion")]
    [InlineData("SyncLease")]
    [InlineData("SyncConflict")]
    public void Per_server_operational_tables_are_never_replicated(string clrName) =>
        Assert.Null(Model.Value.FindByClrName(clrName));

    [Theory]
    [InlineData("Tournament")]
    [InlineData("Match")]
    [InlineData("DraftSlot")]
    [InlineData("User")]
    [InlineData("Hero")]
    [InlineData("HeroAsset")]
    [InlineData("Penalty")]
    [InlineData("StandingEntry")]
    [InlineData("NotificationRecipient")]
    [InlineData("SessionRevocationNotice")]
    public void Business_tables_are_replicated(string clrName) => Assert.NotNull(Model.Value.FindByClrName(clrName));

    [Theory]
    [InlineData("AuditLog")]
    [InlineData("DraftViolation")]
    [InlineData("SubstitutionRecord")]
    public void Identity_keyed_tables_replicate_by_sync_id(string clrName)
    {
        var info = Info(clrName);
        Assert.True(info.UsesSyncId);
        Assert.Equal([AmosDbContext.SyncIdProperty], info.KeyProperties.Select(p => p.Name));
        Assert.DoesNotContain(info.ValueProperties, p => p.Name == "Id");
    }

    [Fact]
    public void Parents_are_ordered_before_children()
    {
        Assert.True(Info("Tournament").Rank < Info("Season").Rank);
        Assert.True(Info("Season").Rank < Info("Match").Rank);
        Assert.True(Info("Match").Rank < Info("Game").Rank);
        Assert.True(Info("Game").Rank < Info("GameAttempt").Rank);
        Assert.True(Info("GameAttempt").Rank < Info("DraftSlot").Rank);
        Assert.True(Info("User").Rank < Info("Team").Rank);
        Assert.True(Info("Notification").Rank < Info("NotificationRecipient").Rank);
        var order = Model.Value.Types.ToList();
        Assert.True(order.IndexOf(Info("Hero")) < order.IndexOf(Info("HeroAsset")));
    }

    [Fact]
    public void Lease_and_merge_policies()
    {
        Assert.True(Info("AuditLog").LeaseExempt);
        Assert.True(Info("AuditLog").PushOnly);
        Assert.True(Info("NotificationRecipient").LeaseExempt);
        Assert.Equal(MergePolicy.FillNulls, Info("NotificationRecipient").Merge);
        Assert.True(Info("SessionRevocationNotice").LeaseExempt);
        Assert.False(Info("Match").LeaseExempt);
        Assert.Equal(MergePolicy.None, Info("Match").Merge);
    }

    [Fact]
    public void Rowversion_is_not_part_of_the_payload()
    {
        Assert.DoesNotContain(Info("Match").ValueProperties, p => p.Name == "RowVersion");
        Assert.Contains(Info("Match").ValueProperties, p => p.Name == "UpdatedAt");
    }

    [Fact]
    public void Payload_round_trips_scalars_and_owned_timer()
    {
        using var db = NewContext();
        var window = new ConfirmationWindow
        {
            MatchId = Guid.NewGuid(), GameId = Guid.NewGuid(), Status = ConfirmationWindowStatus.Open,
            Timer = new TimerState { StartedAt = new DateTime(2026, 12, 2, 8, 0, 0), DurationSeconds = 120, Status = TimerStatus.Paused, PausedAt = new DateTime(2026, 12, 2, 8, 1, 0), PausedSeconds = 1.5 },
            CreatedAt = new DateTime(2026, 12, 1), UpdatedAt = new DateTime(2026, 12, 2),
        };
        db.Attach(window);
        var info = Info(nameof(ConfirmationWindow));
        var key = Model.Value.KeyOf(info, db.Entry(window));
        var payload = Model.Value.PayloadOf(info, db.Entry(window));
        Assert.Contains("\"Timer\":{", payload);
        Assert.Contains("\"Status\":\"Open\"", payload);

        using var target = NewContext();
        var keyValues = Model.Value.ParseKey(info, key);
        Assert.Equal(window.Id, keyValues[0]);
        var copy = (ConfirmationWindow)Model.Value.CreateEntity(info, keyValues);
        var entry = target.Entry(copy);
        entry.State = EntityState.Added;
        Model.Value.ApplyPayload(info, entry, payload);

        Assert.Equal(window.Id, copy.Id);
        Assert.Equal(window.MatchId, copy.MatchId);
        Assert.Equal(window.CreatedAt, copy.CreatedAt);
        Assert.Equal(TimerStatus.Paused, copy.Timer.Status);
        Assert.Equal(120, copy.Timer.DurationSeconds);
        Assert.Equal(1.5, copy.Timer.PausedSeconds);
        Assert.Equal(window.Timer.PausedAt, copy.Timer.PausedAt);
        Assert.True(SyncModel.SameContent(payload, Model.Value.PayloadOf(info, entry)));
    }

    [Fact]
    public void Composite_string_keys_round_trip()
    {
        using var db = NewContext();
        var assignment = new RefereeAssignment { TournamentId = Guid.NewGuid(), UserId = Guid.NewGuid() };
        db.Attach(assignment);
        var info = Info(nameof(RefereeAssignment));
        var key = Model.Value.KeyOf(info, db.Entry(assignment));
        var values = Model.Value.ParseKey(info, key);
        Assert.Equal(2, values.Length);
        Assert.Contains(assignment.TournamentId, values.Cast<Guid>());
        Assert.Contains(assignment.UserId, values.Cast<Guid>());
    }

    [Fact]
    public void Same_content_ignores_timestamps_and_storage_precision()
    {
        Assert.True(SyncModel.SameContent(
            """{"Name":"A","UpdatedAt":"2026-12-02T08:00:00","CreatedAt":"2026-01-01T00:00:00","At":"2026-12-02T08:00:00.1234567","Score":1.00001}""",
            """{"Name":"A","UpdatedAt":"2026-12-03T09:00:00","CreatedAt":"2026-01-02T00:00:00","At":"2026-12-02T08:00:00.123","Score":1}"""));
        Assert.False(SyncModel.SameContent("""{"Name":"A"}""", """{"Name":"B"}"""));
        Assert.False(SyncModel.SameContent("""{"At":"2026-12-02T08:00:00.000"}""", """{"At":"2026-12-02T08:00:00.500"}"""));
        Assert.False(SyncModel.SameContent("""{"Timer":{"Status":"Running"}}""", """{"Timer":{"Status":"Paused"}}"""));
        Assert.False(SyncModel.SameContent("""{"Name":"A"}""", """{"Name":"A","Extra":1}"""));
    }

    [Fact]
    public void Fill_nulls_merge_keeps_every_acknowledgement()
    {
        var local = """{"NotificationId":"n","DeliveredAt":"2026-12-02T08:00:00","ReadAt":null,"AcknowledgedAt":null}""";
        var cloud = """{"NotificationId":"n","DeliveredAt":"2026-12-02T08:00:05","ReadAt":"2026-12-02T08:01:00","AcknowledgedAt":"2026-12-02T08:01:00"}""";
        var merged = SyncModel.MergeFillNulls(local, cloud);
        Assert.Contains("\"DeliveredAt\":\"2026-12-02T08:00:00\"", merged); // current value kept
        Assert.Contains("\"AcknowledgedAt\":\"2026-12-02T08:01:00\"", merged); // filled from the other side
        Assert.True(SyncModel.SameContent(merged, SyncModel.MergeFillNulls(merged, local)));
    }

    [Fact]
    public void Activity_timestamps_merge_latest_wins_without_conflict()
    {
        Assert.Contains("LastLoginAt", Info("User").LatestWins);
        var fields = Info("User").LatestWins;
        var local = """{"DisplayName":"Ref","LastLoginAt":"2026-12-02T08:00:00","PasswordHash":"h1"}""";
        var cloud = """{"DisplayName":"Ref","LastLoginAt":"2026-12-02T09:00:00","PasswordHash":"h1"}""";
        Assert.False(SyncModel.SameContent(local, cloud));
        Assert.True(SyncModel.SameContent(local, cloud, fields));
        Assert.Contains("\"LastLoginAt\":\"2026-12-02T09:00:00\"", SyncModel.MergeLatest(local, cloud, fields));
        Assert.Contains("\"LastLoginAt\":\"2026-12-02T09:00:00\"", SyncModel.MergeLatest(cloud, local, fields));
        // A real concurrent change (password) is still a conflict.
        Assert.False(SyncModel.SameContent(local, cloud.Replace("h1", "h2"), fields));
    }

    [Fact]
    public void Conflict_payloads_never_expose_credential_hashes()
    {
        var a = SyncAdminService.Redact("""{"UserName":"ref","PasswordHash":"AQAAAAIAAYagAAAAEsecret","Status":"Active"}""")!;
        var b = SyncAdminService.Redact("""{"UserName":"ref","PasswordHash":"AQAAAAIAAYagAAAAEother","Status":"Active"}""")!;
        Assert.DoesNotContain("AQAAAAIAAYagAAAAE", a);
        Assert.Contains("\"PasswordHash\":\"[redacted:", a);
        Assert.NotEqual(a, b); // differing hashes stay distinguishable without being revealed
        Assert.Contains("\"UserName\":\"ref\"", a);
        Assert.Equal("""{"Name":"x"}""", SyncAdminService.Redact("""{"Name":"x"}"""));
        Assert.Null(SyncAdminService.Redact(null));
    }

    [Fact]
    public void Referenced_files_are_detected_in_payloads()
    {
        var hash = new string('a', 64);
        var payload = $$"""{"LogoPath":"logos/aa/{{hash}}.png","EvidenceJson":"[\"evidence/0f/{{hash}}.pdf\"]","StoragePath":"hero-assets/LQ-12/Avatar/{{hash}}.webp","Other":"x/{{hash}}.png"}""";
        var paths = SyncModel.FilePaths(payload).ToList();
        Assert.Contains($"logos/aa/{hash}.png", paths);
        Assert.Contains($"evidence/0f/{hash}.pdf", paths);
        Assert.Contains($"hero-assets/LQ-12/Avatar/{hash}.webp", paths);
        Assert.Equal(3, paths.Count);
        Assert.Empty(SyncModel.FilePaths(null));
    }

    [Fact]
    public void Node_keys_are_random_and_only_the_hash_is_compared()
    {
        var a = NodeKeys.NewKey();
        var b = NodeKeys.NewKey();
        Assert.NotEqual(a, b);
        Assert.True(a.Length >= 43);
        var hash = NodeKeys.Hash(a);
        Assert.True(NodeKeys.Matches(a, hash));
        Assert.False(NodeKeys.Matches(b, hash));
        Assert.DoesNotContain(a, hash);
    }

    [Fact]
    public void Version_equality_drives_duplicate_detection()
    {
        var node = Guid.NewGuid();
        Assert.Equal(new SyncVersion(node, 5), new SyncVersion(node, 5));
        Assert.NotEqual(new SyncVersion(node, 5), new SyncVersion(node, 6));
        SyncVersion? none = null;
        Assert.True(none == (SyncVersion?)null);
    }

    private sealed class TestEnv(string root) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Test";
        public string ApplicationName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = root;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    [Fact]
    public async Task File_transfer_accepts_only_content_matching_its_path()
    {
        var root = Path.Combine(Path.GetTempPath(), "amos-sync-tests-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new SyncFileStore(new ConfigurationBuilder().Build(), new TestEnv(root));
            var bytes = Encoding.UTF8.GetBytes("evidence content");
            var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
            var path = $"evidence/{hash[..2]}/{hash}.pdf";

            Assert.False(await store.SaveAsync($"evidence/{hash[..2]}/{new string('0', 64)}.pdf", new MemoryStream(bytes), default));
            Assert.False(await store.SaveAsync($"../evidence/{hash[..2]}/{hash}.pdf", new MemoryStream(bytes), default));
            Assert.False(SyncFileStore.IsValidPath($"evidence\\{hash[..2]}\\{hash}.pdf"));
            Assert.False(SyncFileStore.IsValidPath("evidence/../../secret.pdf"));
            Assert.True(await store.SaveAsync(path, new MemoryStream(bytes), default));
            Assert.True(store.Exists(path));
            await using var read = store.OpenRead(path)!;
            using var copy = new MemoryStream();
            await read.CopyToAsync(copy);
            Assert.Equal(bytes, copy.ToArray());
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }
}
