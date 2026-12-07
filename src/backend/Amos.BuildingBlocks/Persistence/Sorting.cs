using System.Linq.Expressions;
using Amos.BuildingBlocks.Modules;
using Microsoft.EntityFrameworkCore;

namespace Amos.BuildingBlocks.Persistence;

public static class SortMap
{
    /// <summary>Starts the sort keys of <paramref name="query"/> (infers the row type, anonymous ones included).</summary>
    public static SortMap<T> For<T>(IQueryable<T> query, Func<IQueryable<T>, IOrderedQueryable<T>> defaultOrder,
        Func<IOrderedQueryable<T>, IOrderedQueryable<T>> tieBreaker) => new(defaultOrder, tieBreaker);
}

/// <summary>
/// The server-side sort keys a paged list accepts (<see cref="PageQuery.SortBy"/>): a whitelist, so a
/// client can only order by the columns the list declares. Empty values (null) sort last in both
/// directions; text sorts with the Vietnamese collation on SQL Server. After the requested key the
/// list's tie-breaker keeps pages stable; without a (known) key the list keeps its default order.
/// </summary>
public sealed class SortMap<T>(Func<IQueryable<T>, IOrderedQueryable<T>> defaultOrder, Func<IOrderedQueryable<T>, IOrderedQueryable<T>> tieBreaker)
{
    /// <summary>Collation used for text keys on SQL Server (accent-sensitive, case-insensitive).</summary>
    public const string TextCollation = "Vietnamese_100_CI_AS";

    private readonly Dictionary<string, Func<IQueryable<T>, bool, string?, IOrderedQueryable<T>>> keys = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyCollection<string> Keys => keys.Keys;

    public SortMap<T> Add<TKey>(string name, Expression<Func<T, TKey>> key)
    {
        keys[name] = (q, desc, collation) => Order(q, key, desc, collation);
        return this;
    }

    /// <summary>Orders <paramref name="query"/> as <paramref name="page"/> asks (see the class remarks).</summary>
    public IOrderedQueryable<T> Apply(IQueryable<T> query, PageQuery page, DbContext db)
    {
        if (string.IsNullOrWhiteSpace(page.SortBy) || !keys.TryGetValue(page.SortBy.Trim(), out var order)) return defaultOrder(query);
        var collation = db.Database.IsSqlServer() ? TextCollation : null;
        return tieBreaker(order(query, page.SortDescending, collation));
    }

    private static readonly System.Reflection.MethodInfo Collate = typeof(RelationalDbFunctionsExtensions)
        .GetMethod(nameof(RelationalDbFunctionsExtensions.Collate))!.MakeGenericMethod(typeof(string));

    private static IOrderedQueryable<T> Order<TKey>(IQueryable<T> query, Expression<Func<T, TKey>> key, bool desc, string? collation)
    {
        IOrderedQueryable<T>? ordered = null;
        if (!typeof(TKey).IsValueType || Nullable.GetUnderlyingType(typeof(TKey)) is not null)
        {
            // false (has a value) before true (empty): empty values last whichever the direction.
            var isNull = Expression.Lambda<Func<T, bool>>(Expression.Equal(key.Body, Expression.Constant(null, typeof(TKey))), key.Parameters);
            ordered = query.OrderBy(isNull);
        }
        var sortKey = key;
        if (typeof(TKey) == typeof(string) && collation is not null)
        {
            var functions = Expression.Property(null, typeof(EF), nameof(EF.Functions));
            var body = Expression.Call(Collate, functions, key.Body, Expression.Constant(collation));
            sortKey = Expression.Lambda<Func<T, TKey>>(body, key.Parameters);
        }
        if (ordered is null) return desc ? query.OrderByDescending(sortKey) : query.OrderBy(sortKey);
        return desc ? ordered.ThenByDescending(sortKey) : ordered.ThenBy(sortKey);
    }
}
