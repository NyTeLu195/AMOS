using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Domain;
using Amos.Modules.Heroes.Infrastructure.Source;
using Amos.Modules.Heroes.Infrastructure.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>Mutable counters of a run (persisted as progress after each hero and at completion).</summary>
public sealed class HeroSyncStats
{
    public int TotalReceived;
    public int Created;
    public int Updated;
    public int Unchanged;
    public int Failed;
    public int Warnings;
    public int MissingFromSource;
    public int AssetsDownloaded;
    public int AssetsFailed;
}

/// <summary>
/// Executes one hero synchronization run (hero-synchronization.md §6.3, §9). Runs in a background
/// <see cref="SystemUser"/> scope. Each hero is applied in its own transaction; a source-level failure
/// marks the run Failed without changing hero data.
/// </summary>
public sealed class HeroSyncProcessor(
    AmosDbContext db,
    IEnumerable<IHeroSourceAdapter> adapters,
    IHeroAssetStorage storage,
    IAuditLogger audit,
    IRealtimePublisher realtime,
    IClock clock,
    ILogger<HeroSyncProcessor> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task RunAsync(Guid runId, CancellationToken ct)
    {
        var run = await db.Set<HeroSyncRun>().AsNoTracking().FirstOrDefaultAsync(r => r.Id == runId, ct);
        if (run is null || run.Status != HeroSyncRunStatus.Running)
        {
            logger.LogWarning("Hero sync run {RunId} is not pending; skipped", runId);
            return;
        }
        var source = await db.Set<HeroSyncSource>().AsNoTracking().FirstAsync(s => s.Id == run.SourceId, ct);

        var stats = new HeroSyncStats();
        string? failureCode = null;
        string? failureMessage = null;
        using (logger.BeginScope(new Dictionary<string, object?> { ["HeroSyncRunId"] = runId, ["CorrelationId"] = run.CorrelationId }))
        {
            try
            {
                await ExecuteAsync(run, source, stats, ct);
            }
            catch (HeroSourceException ex)
            {
                failureCode = ex.Code;
                failureMessage = Truncate(ex.Detail);
                logger.LogWarning("Hero sync run {RunId} failed: {Code} {Detail}", runId, ex.Code, ex.Detail);
            }
            catch (AppException ex)
            {
                failureCode = ex.Code;
                logger.LogWarning("Hero sync run {RunId} failed: {Code}", runId, ex.Code);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                // Host shutdown: the run stays Running and is marked HERO_SYNC_INTERRUPTED on next start (§6.3).
                throw;
            }
            catch (Exception ex)
            {
                failureCode = HeroErrors.SyncUnexpectedError;
                failureMessage = ex.GetType().Name;
                logger.LogError(ex, "Hero sync run {RunId} failed unexpectedly", runId);
            }

            await CompleteAsync(runId, source, stats, failureCode, failureMessage);
        }
    }

    private async Task ExecuteAsync(HeroSyncRun run, HeroSyncSource source, HeroSyncStats stats, CancellationToken ct)
    {
        if (!source.IsEnabled) throw new HeroSourceException(HeroErrors.SyncSourceDisabled);
        var settings = HeroSyncSourceSettings.Parse(source.Settings);
        var adapter = adapters.FirstOrDefault(a => a.SourceType == source.SourceType)
                      ?? throw new HeroSourceException(HeroErrors.SyncSourceSettingsInvalid, $"no adapter for {source.SourceType}");
        var session = adapter.OpenSession(settings);

        var listing = await session.FetchListingAsync(ct);
        stats.TotalReceived = listing.Items.Count;

        var references = await db.Set<HeroSourceReference>().AsNoTracking()
            .Where(r => r.SourceId == source.Id)
            .ToDictionaryAsync(r => r.ExternalId, StringComparer.Ordinal, ct);

        // BR-HERO-014: nothing is written when the payload is empty or shrank below the configured ratio.
        var guard = PayloadGuard.Evaluate(listing, references.Count, settings.MinHeroRatio);
        if (guard is not null)
            throw new HeroSourceException(guard, $"items={listing.Items.Count}, valid={listing.Items.Count(i => i.IsValid)}, linked={references.Count}");
        await UpdateProgressAsync(run.Id, stats, ct);

        var classes = await SyncClassesAsync(run.Id, source, session, listing.Classes, stats, ct);

        var unlinked = await db.Set<Hero>().AsNoTracking()
            .Where(h => !db.Set<HeroSourceReference>().Any(r => r.SourceId == source.Id && r.HeroId == h.Id))
            .Select(h => new UnlinkedHero(h.Id, h.DefaultName))
            .ToListAsync(ct);
        var plan = HeroMatchPlanner.Plan(listing.Items,
            references.Values.Select(r => new ExistingReference(r.ExternalId, r.HeroId, r.LastSourceName)).ToList(), unlinked);
        var existingCodes = (await db.Set<Hero>().AsNoTracking().Select(h => h.Code).ToListAsync(ct)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        var context = new RunContext(run.Id, source, session, classes, references, existingCodes, stats);
        foreach (var decision in plan.Decisions)
        {
            ct.ThrowIfCancellationRequested();
            if (decision.Kind == HeroMatchKind.Failed)
            {
                await RecordFailedDecisionAsync(context, decision, ct);
            }
            else
            {
                try
                {
                    await ProcessHeroAsync(context, decision, ct);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    // One hero failing never rolls back or stops the others (§6.3).
                    logger.LogWarning(ex, "Hero sync item {ExternalId} failed", decision.Item.ExternalId);
                    db.ChangeTracker.Clear();
                    stats.Failed++;
                    db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(run.Id, decision.Item.ExternalId, decision.HeroId,
                        HeroSyncItemResult.Failed, null, HeroErrors.SyncItemFailed, Truncate(ex is AppException app ? app.Code : ex.GetType().Name), clock.UtcNow));
                    await db.SaveChangesAsync(ct);
                }
            }
            await UpdateProgressAsync(run.Id, stats, ct);
        }

        // BR-HERO-007: heroes no longer on the source are only reported, never deleted or deactivated.
        db.ChangeTracker.Clear();
        foreach (var missing in plan.Missing)
        {
            stats.MissingFromSource++;
            db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(run.Id, missing.ExternalId, missing.HeroId,
                HeroSyncItemResult.MissingFromSource, null, null, null, clock.UtcNow));
        }
        await db.SaveChangesAsync(ct);

        var presentIds = listing.Items.Where(i => i.ExternalId is not null).Select(i => i.ExternalId!).Distinct().ToList();
        var now = clock.UtcNow;
        // Tracked update (captured for Cloud synchronization).
        foreach (var reference in await db.Set<HeroSourceReference>()
                     .Where(r => r.SourceId == source.Id && presentIds.Contains(r.ExternalId)).ToListAsync(ct))
        {
            reference.LastSeenAt = now;
            reference.LastSeenRunId = run.Id;
        }
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ classes

    private async Task<IReadOnlyDictionary<string, Guid>> SyncClassesAsync(Guid runId, HeroSyncSource source, IHeroSourceSession session,
        IReadOnlyList<SourceHeroClass> sourceClasses, HeroSyncStats stats, CancellationToken ct)
    {
        var existing = await db.Set<HeroClass>().AsNoTracking().Where(c => c.SourceId == source.Id).ToListAsync(ct);
        var classIds = existing.Select(c => c.Id).ToList();
        var currentIcons = await db.Set<HeroAsset>().AsNoTracking()
            .Where(a => a.HeroClassId != null && classIds.Contains(a.HeroClassId.Value) && a.IsCurrent)
            .ToListAsync(ct);

        foreach (var sourceClass in sourceClasses)
        {
            ct.ThrowIfCancellationRequested();
            var current = existing.FirstOrDefault(c => c.SourceTypeId == sourceClass.SourceTypeId);
            var code = current?.Code ?? $"{source.Code}-{sourceClass.SourceTypeId}";
            var warnings = new List<(string Code, string? Detail)>();
            var currentIcon = current is null ? null : currentIcons.FirstOrDefault(a => a.HeroClassId == current.Id);
            var icon = await PrepareAssetAsync(session, LocalHeroAssetStorage.ClassOwnerPrefix + code, HeroAssetType.ClassIcon,
                sourceClass.IconUrl, currentIcon, stats, warnings, ct);

            var changes = new List<FieldChange>();
            if (current is null) changes.Add(new FieldChange("name", null, sourceClass.Name));
            else if (!string.Equals(current.Name, sourceClass.Name, StringComparison.Ordinal)) changes.Add(new FieldChange("name", current.Name, sourceClass.Name));
            if (icon is { SameAsCurrent: false }) changes.Add(new FieldChange("icon", currentIcon?.ContentHash, icon.Stored.ContentHash));
            if (changes.Count == 0 && warnings.Count == 0 && icon is null) continue;

            var externalId = $"class:{sourceClass.SourceTypeId}";
            await db.InTransactionAsync(async token =>
            {
                var entity = current is null
                    ? db.Set<HeroClass>().Add(new HeroClass(source.Id, sourceClass.SourceTypeId, code, sourceClass.Name)).Entity
                    : await db.Set<HeroClass>().FirstAsync(c => c.Id == current.Id, token);
                entity.Name = sourceClass.Name;
                if (icon is not null)
                    await ApplyAssetAsync(null, entity.Id, icon, currentIcon, token);
                if (changes.Count > 0)
                    db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(runId, externalId, null,
                        current is null ? HeroSyncItemResult.Created : HeroSyncItemResult.Updated, Serialize(changes), null, null, clock.UtcNow));
                AddWarnings(runId, externalId, null, warnings);
                await db.SaveChangesAsync(token);
            }, ct);
            stats.Warnings += warnings.Count;
        }

        return (await db.Set<HeroClass>().AsNoTracking().Where(c => c.SourceId == source.Id).ToListAsync(ct))
            .ToDictionary(c => c.SourceTypeId, c => c.Id, StringComparer.Ordinal);
    }

    // ------------------------------------------------------------------ heroes

    private async Task ProcessHeroAsync(RunContext context, HeroMatchDecision decision, CancellationToken ct)
    {
        var item = decision.Item;
        var warnings = new List<(string Code, string? Detail)>();
        var retryNextRun = false;

        // BR-HERO-017: a failed detail page keeps the current Splash Art; list data is still applied.
        string? splashArtUrl = null;
        try
        {
            splashArtUrl = await context.Session.FetchSplashArtUrlAsync(item, ct);
        }
        catch (HeroSourceException ex)
        {
            warnings.Add((HeroErrors.SourceDetailFailed, ex.Detail ?? ex.Code));
            retryNextRun = true;
        }

        var record = new SourceHeroRecord(item.ExternalId!, item.ExternalSlug, item.Name!, item.ClassTypeIds, item.AvatarUrl, splashArtUrl);
        var payloadHash = HeroPayloadHasher.Compute(record);
        context.References.TryGetValue(item.ExternalId!, out var reference);

        // BR-HERO-011: unchanged payload → counted only, nothing written.
        if (decision.Kind == HeroMatchKind.Existing && !retryNextRun && reference?.LastPayloadHash == payloadHash)
        {
            context.Stats.Unchanged++;
            return;
        }

        var unknownClasses = item.ClassTypeIds.Where(id => !context.Classes.ContainsKey(id)).ToList();
        if (unknownClasses.Count > 0) warnings.Add((HeroErrors.SyncUnknownClass, string.Join(",", unknownClasses)));

        Hero? hero = null;
        if (decision.HeroId is { } heroId)
            hero = await db.Set<Hero>().AsNoTracking().Include(h => h.Classes).FirstAsync(h => h.Id == heroId, ct);
        var classTypeById = context.Classes.ToDictionary(kv => kv.Value, kv => kv.Key);
        var currentTypeIds = hero?.Classes.Where(c => classTypeById.ContainsKey(c.HeroClassId)).Select(c => classTypeById[c.HeroClassId]).ToList() ?? [];
        var previousReference = decision.Kind == HeroMatchKind.Relink && decision.OldExternalId is not null
            ? context.References.GetValueOrDefault(decision.OldExternalId)
            : reference;
        var snapshot = new HeroSyncSnapshot(hero?.DefaultName ?? string.Empty, hero?.DefaultNameSource ?? ValueSource.Synced,
            currentTypeIds, previousReference?.ExternalSlug);
        var changes = HeroChangeDetector.Compare(snapshot, record, context.Classes.Keys.ToHashSet(StringComparer.Ordinal)).ToList();
        if (decision.Kind == HeroMatchKind.Relink)
        {
            changes.Add(new FieldChange("externalId", decision.OldExternalId, item.ExternalId));
            warnings.Add((HeroErrors.SyncExternalIdChanged, $"{decision.OldExternalId} -> {item.ExternalId}"));
        }
        if (decision.Kind == HeroMatchKind.FirstLink) changes.Add(new FieldChange("sourceLink", null, item.ExternalId));

        var heroCode = hero?.Code ?? HeroCodeGenerator.Generate(record.Name, context.ExistingCodes);
        var currentAssets = hero is null
            ? []
            : await db.Set<HeroAsset>().AsNoTracking().Where(a => a.HeroId == hero.Id && a.IsCurrent).ToListAsync(ct);
        var assets = new List<(PreparedAsset Prepared, HeroAsset? Current)>();
        foreach (var (type, url) in new[] { (HeroAssetType.Avatar, record.AvatarUrl), (HeroAssetType.SplashArt, record.SplashArtUrl) })
        {
            var current = currentAssets.FirstOrDefault(a => a.AssetType == type);
            var warningCount = warnings.Count;
            var prepared = await PrepareAssetAsync(context.Session, heroCode, type, url, current, context.Stats, warnings, ct);
            if (warnings.Count > warningCount) retryNextRun = true;
            if (prepared is null) continue;
            assets.Add((prepared, current));
            if (!prepared.SameAsCurrent) changes.Add(new FieldChange(JsonNamingPolicy.CamelCase.ConvertName(type.ToString()), current?.ContentHash, prepared.Stored.ContentHash));
        }

        var isNew = decision.Kind == HeroMatchKind.Create;
        var result = isNew ? HeroSyncItemResult.Created : changes.Count > 0 ? HeroSyncItemResult.Updated : HeroSyncItemResult.Unchanged;
        var now = clock.UtcNow;

        await db.InTransactionAsync(async token =>
        {
            Hero entity;
            if (isNew)
            {
                entity = new Hero(heroCode, record.Name);
                db.Set<Hero>().Add(entity);
            }
            else
            {
                entity = await db.Set<Hero>().Include(h => h.Classes).FirstAsync(h => h.Id == hero!.Id, token);
                if (result == HeroSyncItemResult.Updated) db.Touch(entity);
            }

            if (changes.Any(c => c.Field == "defaultName")) entity.DefaultName = record.Name;
            if (isNew || changes.Any(c => c.Field == "classes"))
                ApplyClasses(entity, record.ClassTypeIds, context.Classes);

            if (decision.Kind == HeroMatchKind.Relink &&
                await db.Set<HeroSourceReference>().FirstOrDefaultAsync(r => r.SourceId == context.Source.Id && r.ExternalId == decision.OldExternalId, token) is { } oldLink)
            {
                db.Remove(oldLink);
                await db.SaveChangesAsync(token);
            }
            var link = decision.Kind == HeroMatchKind.Existing
                ? await db.Set<HeroSourceReference>().FirstAsync(r => r.SourceId == context.Source.Id && r.ExternalId == record.ExternalId, token)
                : db.Set<HeroSourceReference>().Add(new HeroSourceReference
                {
                    SourceId = context.Source.Id,
                    ExternalId = record.ExternalId,
                    HeroId = entity.Id,
                    CreatedAt = now,
                }).Entity;
            if (!string.IsNullOrWhiteSpace(record.ExternalSlug)) link.ExternalSlug = record.ExternalSlug;
            else if (decision.Kind == HeroMatchKind.Relink) link.ExternalSlug = previousReference?.ExternalSlug;
            link.LastSourceName = record.Name;
            link.LastPayloadHash = retryNextRun ? null : payloadHash;
            link.LastSeenAt = now;
            link.LastSeenRunId = context.RunId;

            foreach (var (prepared, current) in assets)
                await ApplyAssetAsync(entity.Id, null, prepared, current, token);

            if (result != HeroSyncItemResult.Unchanged)
                db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(context.RunId, record.ExternalId, entity.Id, result,
                    Serialize(changes), null, null, now));
            AddWarnings(context.RunId, record.ExternalId, entity.Id, warnings);
            await db.SaveChangesAsync(token);
        }, ct);

        db.ChangeTracker.Clear();
        switch (result)
        {
            case HeroSyncItemResult.Created: context.Stats.Created++; break;
            case HeroSyncItemResult.Updated: context.Stats.Updated++; break;
            default: context.Stats.Unchanged++; break;
        }
        context.Stats.Warnings += warnings.Count;
    }

    private static void ApplyClasses(Hero hero, IReadOnlyList<string> classTypeIds, IReadOnlyDictionary<string, Guid> sourceClasses)
    {
        var target = classTypeIds.Where(sourceClasses.ContainsKey).Select(id => sourceClasses[id]).ToHashSet();
        if (target.Count == 0) return; // BR-HERO-006: no class information keeps the current classes
        var sourceClassIds = sourceClasses.Values.ToHashSet();
        // Only assignments to classes of this source are replaced.
        hero.Classes.RemoveAll(c => sourceClassIds.Contains(c.HeroClassId) && !target.Contains(c.HeroClassId));
        foreach (var classId in target.Where(id => hero.Classes.All(c => c.HeroClassId != id)))
            hero.Classes.Add(new HeroClassAssignment { HeroId = hero.Id, HeroClassId = classId });
    }

    private async Task RecordFailedDecisionAsync(RunContext context, HeroMatchDecision decision, CancellationToken ct)
    {
        var item = decision.Item;
        var detail = decision.ErrorCode == HeroErrors.SyncItemInvalid
            ? $"index {item.Index}: missing {string.Join(",", item.MissingFields())}"
            : $"index {item.Index}: {item.Name}";
        context.Stats.Failed++;
        db.ChangeTracker.Clear();
        db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(context.RunId, item.ExternalId, decision.HeroId, HeroSyncItemResult.Failed,
            null, decision.ErrorCode, Truncate(detail), clock.UtcNow));
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ assets

    private sealed record PreparedAsset(HeroAssetType Type, StoredImage Stored, string OriginalUrl, bool SameAsCurrent);

    /// <summary>
    /// Downloads, validates and stores one image (§6.5). Returns null when nothing must change
    /// (no URL, manual asset, same source URL) or when the download failed (Warning added, current asset kept).
    /// </summary>
    private async Task<PreparedAsset?> PrepareAssetAsync(IHeroSourceSession session, string ownerCode, HeroAssetType type, string? url,
        HeroAsset? current, HeroSyncStats stats, List<(string Code, string? Detail)> warnings, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(url)) return null;                     // BR-HERO-006
        if (current?.ValueSource == ValueSource.Manual) return null;           // BR-HERO-005
        if (current is not null && string.Equals(current.OriginalUrl, url, StringComparison.Ordinal)) return null;

        try
        {
            var image = await session.DownloadImageAsync(url, ct);
            var stored = await storage.SaveAsync(ownerCode, type, image.Content, ct);
            stats.AssetsDownloaded++;
            return new PreparedAsset(type, stored, url, current is not null && current.ContentHash == stored.ContentHash);
        }
        catch (HeroSourceException ex)
        {
            stats.AssetsFailed++;
            var code = ex.Code is HeroErrors.AssetHostNotAllowed or HeroErrors.AssetTooLarge ? ex.Code : HeroErrors.AssetDownloadFailed;
            warnings.Add((code, $"{type}: {ex.Detail ?? ex.Code}"));
            return null;
        }
        catch (HeroAssetRejectedException ex)
        {
            stats.AssetsFailed++;
            warnings.Add((ex.Code, type.ToString()));
            return null;
        }
    }

    private async Task ApplyAssetAsync(Guid? heroId, Guid? heroClassId, PreparedAsset prepared, HeroAsset? current, CancellationToken ct)
    {
        if (prepared.SameAsCurrent && current is not null)
        {
            // Same bytes under a new URL: only the traceability URL changes.
            var tracked = await db.Set<HeroAsset>().FirstAsync(a => a.Id == current.Id, ct);
            tracked.OriginalUrl = prepared.OriginalUrl;
            return;
        }
        await HeroAssetWriter.MakeCurrentAsync(db, heroId, heroClassId, prepared.Type, prepared.Stored, prepared.OriginalUrl,
            ValueSource.Synced, clock.UtcNow, ct);
    }

    // ------------------------------------------------------------------ run bookkeeping

    private void AddWarnings(Guid runId, string externalId, Guid? heroId, IEnumerable<(string Code, string? Detail)> warnings)
    {
        foreach (var (code, detail) in warnings)
            db.Set<HeroSyncRunItem>().Add(new HeroSyncRunItem(runId, externalId, heroId, HeroSyncItemResult.Warning, null, code, Truncate(detail), clock.UtcNow));
    }

    private Task UpdateProgressAsync(Guid runId, HeroSyncStats s, CancellationToken ct) =>
        db.Set<HeroSyncRun>().Where(r => r.Id == runId && r.Status == HeroSyncRunStatus.Running).ExecuteUpdateAsync(u => u
            .SetProperty(r => r.TotalReceived, s.TotalReceived)
            .SetProperty(r => r.Created, s.Created)
            .SetProperty(r => r.Updated, s.Updated)
            .SetProperty(r => r.Unchanged, s.Unchanged)
            .SetProperty(r => r.Failed, s.Failed)
            .SetProperty(r => r.Warnings, s.Warnings)
            .SetProperty(r => r.MissingFromSource, s.MissingFromSource)
            .SetProperty(r => r.AssetsDownloaded, s.AssetsDownloaded)
            .SetProperty(r => r.AssetsFailed, s.AssetsFailed), ct);

    private async Task CompleteAsync(Guid runId, HeroSyncSource source, HeroSyncStats stats, string? failureCode, string? failureMessage)
    {
        db.ChangeTracker.Clear();
        var run = await db.Set<HeroSyncRun>().FirstAsync(r => r.Id == runId);
        run.Status = failureCode is not null ? HeroSyncRunStatus.Failed
            : stats.Failed > 0 ? HeroSyncRunStatus.PartiallySucceeded
            : HeroSyncRunStatus.Succeeded;
        run.FinishedAt = clock.UtcNow;
        run.TotalReceived = stats.TotalReceived;
        run.Created = stats.Created;
        run.Updated = stats.Updated;
        run.Unchanged = stats.Unchanged;
        run.Failed = stats.Failed;
        run.Warnings = stats.Warnings;
        run.MissingFromSource = stats.MissingFromSource;
        run.AssetsDownloaded = stats.AssetsDownloaded;
        run.AssetsFailed = stats.AssetsFailed;
        run.FailureCode = failureCode;
        run.FailureMessage = failureMessage;

        audit.Log(AuditActions.DataSynchronization, nameof(HeroSyncRun), run.Id, newValue: new
        {
            Event = run.Status == HeroSyncRunStatus.Failed ? "Failed" : "Completed",
            SourceCode = source.Code,
            run.Status,
            run.TotalReceived,
            run.Created,
            run.Updated,
            run.Unchanged,
            run.Failed,
            run.Warnings,
            run.MissingFromSource,
            run.AssetsDownloaded,
            run.AssetsFailed,
            run.FailureCode,
        });
        realtime.Publish(HeroRealtimeEvents.SyncCompleted, new { runId = run.Id, status = run.Status.ToString() }, RealtimeGroups.Role(Roles.Admin));
        await db.SaveChangesAsync(CancellationToken.None);
        logger.LogInformation("Hero sync run {RunId} finished with {Status} (created {Created}, updated {Updated}, unchanged {Unchanged}, failed {Failed}, missing {Missing})",
            run.Id, run.Status, run.Created, run.Updated, run.Unchanged, run.Failed, run.MissingFromSource);
    }

    private static string? Serialize(IReadOnlyList<FieldChange> changes) =>
        changes.Count == 0 ? null : JsonSerializer.Serialize(changes.ToDictionary(c => c.Field, c => new { old = c.Old, @new = c.New }), JsonOptions);

    private static string? Truncate(string? value) => value is null ? null : value.Length <= 1000 ? value : value[..1000];

    private sealed record RunContext(
        Guid RunId,
        HeroSyncSource Source,
        IHeroSourceSession Session,
        IReadOnlyDictionary<string, Guid> Classes,
        Dictionary<string, HeroSourceReference> References,
        HashSet<string> ExistingCodes,
        HeroSyncStats Stats);
}
