using Microsoft.EntityFrameworkCore;

namespace Amos.BuildingBlocks.Persistence;

public static class UnitOfWork
{
    /// <summary>
    /// Runs <paramref name="work"/> in one database transaction (joins an existing one). Used when an operation
    /// needs several SaveChanges calls (e.g. to satisfy filtered unique indexes) but must stay atomic.
    /// </summary>
    public static async Task<T> InTransactionAsync<T>(this AmosDbContext db, Func<Task<T>> work, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is not null) return await work();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var result = await work();
        await tx.CommitAsync(ct);
        return result;
    }

    public static Task InTransactionAsync(this AmosDbContext db, Func<Task> work, CancellationToken ct) =>
        db.InTransactionAsync(async () => { await work(); return true; }, ct);
}
