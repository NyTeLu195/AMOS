using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Tournaments.Application;

/// <summary>
/// Resolves configuration with priority Match &gt; Stage &gt; Season &gt; System Default (§10).
/// Tournament-level disabled heroes (§14) are merged into DisabledHeroIds.
/// </summary>
public sealed class MatchSettingsResolver(AmosDbContext db) : IMatchSettingsResolver
{
    public Task<MatchSettings> ResolveAsync(Guid seasonId, Guid? stageId, SettingsOverride? matchOverride, CancellationToken ct) =>
        ResolveAsync(seasonId, stageId, matchOverride, ct, skipLevel: null);

    /// <param name="skipLevel">
    /// "season" or "stage": treat <paramref name="levelOverride"/> as the (unsaved) override of that level —
    /// used to validate a configuration change before saving it.
    /// </param>
    public async Task<MatchSettings> ResolveAsync(Guid seasonId, Guid? stageId, SettingsOverride? levelOverride, CancellationToken ct, string? skipLevel)
    {
        var season = await db.Set<Season>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == seasonId, ct)
                     ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        var settings = await GetSystemDefaultAsync(ct);

        var seasonOverride = skipLevel == "season" ? levelOverride : SettingsJson.Deserialize<SettingsOverride>(season.SettingsJson);
        if (seasonOverride is not null) settings = seasonOverride.ApplyTo(settings);

        if (stageId is { } sid)
        {
            var stage = await db.Set<Stage>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == sid, ct)
                        ?? throw new NotFoundException(TournamentErrors.StageNotFound);
            if (stage.SeasonId != seasonId) throw new BusinessRuleException(TournamentErrors.StageNotInSeason);
            var stageOverride = skipLevel == "stage" ? levelOverride : SettingsJson.Deserialize<SettingsOverride>(stage.SettingsJson);
            if (stageOverride is not null) settings = stageOverride.ApplyTo(settings);
        }

        if (skipLevel is null && levelOverride is not null) settings = levelOverride.ApplyTo(settings);

        var tournamentDisabled = await db.Set<TournamentDisabledHero>().AsNoTracking()
            .Where(h => h.TournamentId == season.TournamentId).Select(h => h.HeroId).ToListAsync(ct);
        if (tournamentDisabled.Count > 0)
            settings = settings with { DisabledHeroIds = settings.DisabledHeroIds.Union(tournamentDisabled).ToList() };
        return settings;
    }

    public async Task<MatchSettings> GetSystemDefaultAsync(CancellationToken ct)
    {
        var row = await db.Set<SystemDefaultSettings>().AsNoTracking().OrderBy(s => s.Id).FirstOrDefaultAsync(ct);
        return SettingsJson.Deserialize<MatchSettings>(row?.SettingsJson) ?? MatchSettings.TechnicalDefault;
    }
}
