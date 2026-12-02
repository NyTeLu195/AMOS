namespace Amos.BuildingBlocks.Errors;

/// <summary>Shared error codes. Module-specific codes live in each module.</summary>
public static class ErrorCodes
{
    public const string Unauthorized = "AUTH_UNAUTHORIZED";
    public const string Forbidden = "AUTH_FORBIDDEN";
    public const string ValidationFailed = "VALIDATION_FAILED";
    public const string FieldRequired = "VALIDATION_FIELD_REQUIRED";
    public const string FieldTooLong = "VALIDATION_FIELD_TOO_LONG";
    public const string FieldInvalid = "VALIDATION_FIELD_INVALID";
    public const string ConcurrencyConflict = "CONCURRENCY_CONFLICT";
    public const string DuplicateRequest = "DUPLICATE_REQUEST";
    public const string NotFound = "NOT_FOUND";
    public const string Internal = "INTERNAL_ERROR";
    public const string RateLimited = "RATE_LIMITED";

    /// <summary>Cloud: the tournament is checked out to a Local Server; its data is read-only here (§41.2).</summary>
    public const string SyncTournamentReadOnly = "SYNC_TOURNAMENT_READ_ONLY";
    /// <summary>Local Server: the tournament is not checked out to this server; check it out from Cloud first.</summary>
    public const string SyncLeaseRequired = "SYNC_LEASE_REQUIRED";
}
