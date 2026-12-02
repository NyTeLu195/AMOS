namespace Amos.BuildingBlocks.Persistence;

/// <summary>
/// Marks an entity whose rows are operational state of one server only (sessions, presence, work queues,
/// realtime outbox...). Such rows are never replicated between Local Server and Cloud (§41.2).
/// </summary>
[AttributeUsage(AttributeTargets.Class, Inherited = false)]
public sealed class NotSynchronizedAttribute : Attribute;

/// <summary>Freshness of replicated data shown to viewers (Remote OBS, §41.3).</summary>
/// <param name="Source">"Cloud" when the data is a replica of a Local Server.</param>
/// <param name="LastSyncedAt">Last time the owning Local Server pushed (or confirmed) its changes.</param>
/// <param name="Stale">True when no confirmation arrived within <paramref name="StaleAfterSeconds"/>.</param>
public sealed record DataFreshness(string Source, string? NodeName, DateTime? LastSyncedAt, bool Stale, int StaleAfterSeconds);

/// <summary>Tells whether data of a tournament is a replica operated by another server.</summary>
public interface IDataFreshnessProvider
{
    /// <summary>Null when this server is the operator of the tournament (no staleness possible).</summary>
    Task<DataFreshness?> ForTournamentAsync(Guid tournamentId, CancellationToken ct);
}

/// <summary>
/// Records "all sessions of these users were revoked" so the other server (Local ↔ Cloud) revokes its own
/// sessions of the same users when the change is synchronized (§41.3 Session Revocation).
/// </summary>
public interface ISessionRevocationPropagation
{
    void Record(IReadOnlyCollection<Guid> userIds, string reasonKey, DateTime revokedAt);
}

/// <summary>Applies a session revocation received from the other server (implemented by Identity).</summary>
public interface IRemoteSessionRevocationHandler
{
    /// <summary>Revokes this server's active sessions of the user that started before <paramref name="revokedBefore"/>. Does not propagate again.</summary>
    Task<int> RevokeAsync(Guid userId, DateTime revokedBefore, string reasonKey, CancellationToken ct);
}

/// <summary>
/// Notified after replicated changes from the other server were committed, so in-memory caches of the receiving
/// server (e.g. role permissions) are refreshed. Entity types are CLR type names.
/// </summary>
public interface IReplicatedChangeObserver
{
    void OnReplicatedChanges(IReadOnlySet<string> entityTypes);
}
