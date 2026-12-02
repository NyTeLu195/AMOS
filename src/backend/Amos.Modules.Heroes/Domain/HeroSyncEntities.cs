using Amos.BuildingBlocks.Domain;

namespace Amos.Modules.Heroes.Domain;

/// <summary>Adapter used to read a source (§6.2). Only sources confirmed by the project owner get an adapter.</summary>
public enum HeroSourceType { LienQuanHtml }

/// <summary>A configured hero data source (§5.5). URLs live in <see cref="Settings"/>, never in code paths.</summary>
public sealed class HeroSyncSource : AggregateRoot
{
    private HeroSyncSource() { }

    public HeroSyncSource(string code, string name, HeroSourceType sourceType, string settings)
    {
        Code = code;
        Name = name;
        SourceType = sourceType;
        Settings = settings;
        IsEnabled = true;
    }

    public string Code { get; private set; } = null!;
    public string Name { get; set; } = null!;
    public HeroSourceType SourceType { get; private set; }
    /// <summary>JSON <see cref="Application.Sync.HeroSyncSourceSettings"/>. Contains no secret.</summary>
    public string Settings { get; set; } = null!;
    public bool IsEnabled { get; set; }
}

/// <summary>
/// Link between a hero and its identifier on a source (§5.6). (SourceId, ExternalId) is the primary key and
/// (SourceId, HeroId) is unique, so duplicates are prevented by the database (BR-HERO-004).
/// </summary>
public sealed class HeroSourceReference
{
    public Guid SourceId { get; set; }
    public string ExternalId { get; set; } = null!;
    public Guid HeroId { get; set; }
    public string? ExternalSlug { get; set; }
    /// <summary>Name last read from the source; used by external-id re-link (BR-HERO-016).</summary>
    public string? LastSourceName { get; set; }
    /// <summary>Null forces full processing on the next run (e.g. after an asset or detail-page warning).</summary>
    public string? LastPayloadHash { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public Guid? LastSeenRunId { get; set; }
    public DateTime CreatedAt { get; set; }
}

public enum HeroSyncRunStatus { Running, Succeeded, PartiallySucceeded, Failed }

/// <summary>One synchronization execution (§5.7). Only one Running run per source (filtered unique index).</summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class HeroSyncRun : Entity
{
    private HeroSyncRun() { }

    public HeroSyncRun(Guid sourceId, Guid? triggeredByUserId, string? correlationId, DateTime startedAt)
    {
        SourceId = sourceId;
        TriggeredByUserId = triggeredByUserId;
        CorrelationId = correlationId;
        StartedAt = startedAt;
        Status = HeroSyncRunStatus.Running;
    }

    public Guid SourceId { get; private set; }
    public HeroSyncRunStatus Status { get; set; }
    public Guid? TriggeredByUserId { get; private set; }
    public string? CorrelationId { get; private set; }
    public DateTime StartedAt { get; private set; }
    public DateTime? FinishedAt { get; set; }
    public int TotalReceived { get; set; }
    public int Created { get; set; }
    public int Updated { get; set; }
    public int Unchanged { get; set; }
    public int Failed { get; set; }
    public int Warnings { get; set; }
    public int MissingFromSource { get; set; }
    public int AssetsDownloaded { get; set; }
    public int AssetsFailed { get; set; }
    /// <summary>Run-level failure (message key). No stack trace, no secret.</summary>
    public string? FailureCode { get; set; }
    public string? FailureMessage { get; set; }
}

public enum HeroSyncItemResult { Created, Updated, Unchanged, Failed, Warning, MissingFromSource }

/// <summary>
/// A change, error or warning recorded by a run (§5.8). Unchanged heroes are only counted, not stored.
/// Class-level rows use ExternalId "class:{sourceTypeId}".
/// </summary>
[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class HeroSyncRunItem : Entity
{
    private HeroSyncRunItem() { }

    public HeroSyncRunItem(Guid runId, string? externalId, Guid? heroId, HeroSyncItemResult result, string? changedFields,
        string? errorCode, string? errorMessage, DateTime createdAt)
    {
        RunId = runId;
        ExternalId = externalId;
        HeroId = heroId;
        Result = result;
        ChangedFields = changedFields;
        ErrorCode = errorCode;
        ErrorMessage = errorMessage;
        CreatedAt = createdAt;
    }

    public Guid RunId { get; private set; }
    public string? ExternalId { get; private set; }
    public Guid? HeroId { get; private set; }
    public HeroSyncItemResult Result { get; private set; }
    /// <summary>JSON { field: { old, new } }.</summary>
    public string? ChangedFields { get; private set; }
    public string? ErrorCode { get; private set; }
    public string? ErrorMessage { get; private set; }
    public DateTime CreatedAt { get; private set; }
}
