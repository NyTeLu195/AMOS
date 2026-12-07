using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;

namespace Amos.Modules.Matches.Application;

/// <summary>Venue of matches: the match's own choice, else Stage round &gt; Stage &gt; Season (ADR-055).</summary>
public sealed class MatchVenueResolver(IVenueDirectory venues)
{
    public async Task<IReadOnlyDictionary<Guid, VenueInfo?>> ResolveAsync(IReadOnlyCollection<Match> matches, CancellationToken ct)
    {
        var scopes = matches.Where(m => m.VenueId is null).Select(m => (m.SeasonId, m.StageId, m.Round)).Distinct().ToList();
        var configured = await venues.ResolveVenueIdsAsync(scopes, ct);
        Guid? VenueIdOf(Match m) => m.VenueId ?? configured.GetValueOrDefault((m.SeasonId, m.StageId, m.Round));
        var ids = matches.Select(VenueIdOf).Where(v => v is not null).Select(v => v!.Value).Distinct().ToList();
        var infos = await venues.GetVenuesAsync(ids, ct);
        return matches.ToDictionary(m => m.Id, m => VenueIdOf(m) is { } id ? infos.GetValueOrDefault(id) : null);
    }

    public async Task<VenueInfo?> ResolveAsync(Match match, CancellationToken ct) => (await ResolveAsync([match], ct))[match.Id];
}
