using System.Reflection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Amos.BuildingBlocks.Modules;

/// <summary>
/// A domain module of the modular monolith. The host discovers modules, registers their services,
/// entity configurations and controllers.
/// </summary>
public interface IModule
{
    string Name { get; }
    Assembly Assembly => GetType().Assembly;
    void Register(IServiceCollection services, IConfiguration configuration);
}

/// <summary>Seeds reference data at startup (idempotent).</summary>
public interface IDataSeeder
{
    int Order { get; }
    Task SeedAsync(CancellationToken cancellationToken);
}

public sealed record PagedResult<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);

/// <param name="SortBy">Optional sort key of the list (each list whitelists its keys; unknown keys keep the default order).</param>
/// <param name="SortDir"><c>asc</c> (default) or <c>desc</c>.</param>
public sealed record PageQuery(int Page = 1, int PageSize = 50, string? SortBy = null, string? SortDir = null)
{
    public int SafePage => Page < 1 ? 1 : Page;
    public int SafePageSize => PageSize is < 1 or > 500 ? 50 : PageSize;
    public int Skip => (SafePage - 1) * SafePageSize;
    public bool SortDescending => string.Equals(SortDir, "desc", StringComparison.OrdinalIgnoreCase);
}

public static class Languages
{
    public const string Vietnamese = "vi";
    public const string English = "en";
    public const string Thai = "th";
    public const string Indonesian = "id";
    public const string TraditionalChinese = "zh-Hant";
    public const string SimplifiedChinese = "zh-Hans";
    public static readonly IReadOnlyList<string> All = [Vietnamese, English, Thai, Indonesian, TraditionalChinese, SimplifiedChinese];
    public static bool IsSupported(string? code) => code is not null && All.Contains(code);
}

/// <summary>
/// Work executed periodically by the host scheduler (timer expiry, hidden draft reveal...).
/// Each run gets its own DI scope and runs as <see cref="Security.SystemUser"/>.
/// </summary>
public interface IPeriodicWork
{
    TimeSpan Interval { get; }
    Task ExecuteAsync(CancellationToken ct);
}
