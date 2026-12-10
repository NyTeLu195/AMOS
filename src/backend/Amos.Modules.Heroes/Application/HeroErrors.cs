namespace Amos.Modules.Heroes.Application;

/// <summary>Message keys of the Heroes module (hero-synchronization.md §6.7). Clients translate them.</summary>
public static class HeroErrors
{
    // Run-level source errors
    public const string IconImageInvalid = "HERO_ICON_IMAGE_INVALID";
    public const string IconSampleNotFound = "HERO_ICON_SAMPLE_NOT_FOUND";
    public const string SourceUnreachable = "HERO_SOURCE_UNREACHABLE";
    public const string SourceRejected = "HERO_SOURCE_REJECTED";
    public const string SourceInvalidPayload = "HERO_SOURCE_INVALID_PAYLOAD";
    public const string SourceEmpty = "HERO_SOURCE_EMPTY";
    public const string SourceStructureChanged = "HERO_SOURCE_STRUCTURE_CHANGED";
    public const string SourceDetailFailed = "HERO_SOURCE_DETAIL_FAILED";

    // Run / item errors
    public const string SyncItemInvalid = "HERO_SYNC_ITEM_INVALID";
    public const string SyncItemFailed = "HERO_SYNC_ITEM_FAILED";
    public const string SyncAmbiguousMatch = "HERO_SYNC_AMBIGUOUS_MATCH";
    public const string SyncDuplicateExternalId = "HERO_SYNC_DUPLICATE_EXTERNAL_ID";
    public const string SyncExternalIdChanged = "HERO_SYNC_EXTERNAL_ID_CHANGED";
    public const string SyncUnknownClass = "HERO_SYNC_UNKNOWN_CLASS";
    public const string SyncAlreadyRunning = "HERO_SYNC_ALREADY_RUNNING";
    public const string SyncInterrupted = "HERO_SYNC_INTERRUPTED";
    public const string SyncUnexpectedError = "HERO_SYNC_UNEXPECTED_ERROR";
    public const string SyncSourceNotFound = "HERO_SYNC_SOURCE_NOT_FOUND";
    public const string SyncSourceDisabled = "HERO_SYNC_SOURCE_DISABLED";
    public const string SyncSourceSettingsInvalid = "HERO_SYNC_SOURCE_SETTINGS_INVALID";
    public const string SyncRunNotFound = "HERO_SYNC_RUN_NOT_FOUND";

    // Assets
    public const string AssetDownloadFailed = "HERO_ASSET_DOWNLOAD_FAILED";
    public const string AssetInvalid = "HERO_ASSET_INVALID";
    public const string AssetTooLarge = "HERO_ASSET_TOO_LARGE";
    public const string AssetHostNotAllowed = "HERO_ASSET_HOST_NOT_ALLOWED";
    public const string AssetNotFound = "HERO_ASSET_NOT_FOUND";
    public const string AssetTypeInvalid = "HERO_ASSET_TYPE_INVALID";
    public const string AssetFileRequired = "HERO_ASSET_FILE_REQUIRED";

    // Manual hero management
    public const string HeroNotFound = "HERO_NOT_FOUND";
    public const string LanguageInvalid = "HERO_LANGUAGE_INVALID";
    public const string PositionInvalid = "HERO_POSITION_INVALID";
    public const string PositionDuplicate = "HERO_POSITION_DUPLICATE";
    public const string PrimaryPositionMultiple = "HERO_PRIMARY_POSITION_MULTIPLE";
    public const string GameIdInvalid = "HERO_GAME_ID_INVALID";
    public const string GameIdDuplicate = "HERO_GAME_ID_DUPLICATE";
    public const string StatusInvalid = "HERO_STATUS_INVALID";
}

/// <summary>Realtime event names of the Heroes module.</summary>
public static class HeroRealtimeEvents
{
    public const string SyncCompleted = "heroSync.completed";
}
