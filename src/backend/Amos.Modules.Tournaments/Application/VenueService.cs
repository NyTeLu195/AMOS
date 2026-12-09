using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Tournaments.Application;

/// <param name="NameEn">English name for international teams; null = same as <paramref name="Name"/>.</param>
public sealed record VenueAreaRequest(string Name, string? Note, int? Order, bool IsActive = true, string? NameEn = null);
/// <param name="NameEn">English name for international teams; null = same as <paramref name="Name"/>.</param>
public sealed record VenueRequest(string Code, string Name, string? Address, string? Note, bool IsActive = true,
    IReadOnlyList<VenueAreaRequest>? Areas = null, string? NameEn = null);
public sealed record VenueAreaDto(Guid Id, Guid VenueId, string Name, string? NameEn, string? Note, int Order, bool IsActive);
public sealed record VenueDto(Guid Id, string Code, string Name, string? NameEn, string? Address, string? Note, bool IsActive, IReadOnlyList<VenueAreaDto> Areas);
public sealed record AreaOrderRequest(IReadOnlyList<Guid> AreaIds);

public sealed record RoundVenueDto(int Round, Guid VenueId);
public sealed record StageVenuesDto(Guid StageId, string StageName, Guid? VenueId, IReadOnlyList<RoundVenueDto> Rounds);
/// <summary>Venue assignment of a season: its default and per stage / round overrides (ADR-055).</summary>
public sealed record SeasonVenuesDto(Guid SeasonId, Guid? VenueId, IReadOnlyList<StageVenuesDto> Stages);
public sealed record StageVenuesRequest(Guid StageId, Guid? VenueId, IReadOnlyList<RoundVenueDto>? Rounds);
public sealed record SeasonVenuesRequest(Guid? VenueId, IReadOnlyList<StageVenuesRequest> Stages);

/// <summary>Venues (khu thi đấu), their areas (khu vực) and where each season / stage / round is played (ADR-055).</summary>
public sealed class VenueService(AmosDbContext db, IAuditLogger audit, ICurrentUser currentUser) : IVenueDirectory
{
    // ------------------------------------------------------------------ catalog

    public async Task<IReadOnlyList<VenueDto>> ListAsync(bool includeInactive, CancellationToken ct)
    {
        EnsureCanView();
        var venues = await db.Set<Venue>().AsNoTracking().Where(v => includeInactive || v.IsActive).OrderBy(v => v.Name).ToListAsync(ct);
        var ids = venues.Select(v => v.Id).ToList();
        var areas = await db.Set<VenueArea>().AsNoTracking().Where(a => ids.Contains(a.VenueId)).ToListAsync(ct);
        return venues.Select(v => ToDto(v, areas)).ToList();
    }

    public async Task<VenueDto> CreateAsync(VenueRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (await db.Set<Venue>().AnyAsync(v => v.Code == code, ct)) throw new ConflictException(TournamentErrors.VenueCodeTaken);
        var venue = new Venue
        {
            Code = code, Name = Guard.NotBlank(r.Name, "name", 200), NameEn = Guard.Optional(r.NameEn, "nameEn", 200), Address = Guard.Optional(r.Address, "address", 300),
            Note = Guard.Optional(r.Note, "note", 1000), IsActive = r.IsActive,
        };
        db.Set<Venue>().Add(venue);
        var areas = new List<VenueArea>();
        var order = 0;
        foreach (var a in r.Areas ?? [])
        {
            var area = NewArea(venue.Id, a, ++order);
            if (areas.Any(x => SameName(x.Name, area.Name))) throw new ConflictException(TournamentErrors.VenueAreaNameTaken);
            areas.Add(area);
        }
        db.Set<VenueArea>().AddRange(areas);
        var dto = ToDto(venue, areas);
        audit.Log(AuditActions.VenueConfiguration, nameof(Venue), venue.Id, newValue: dto);
        await db.SaveChangesAsync(ct);
        return dto;
    }

    public async Task<VenueDto> UpdateAsync(Guid id, VenueRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        var venue = await FindAsync(id, ct);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (code != venue.Code && await db.Set<Venue>().AnyAsync(v => v.Code == code, ct)) throw new ConflictException(TournamentErrors.VenueCodeTaken);
        var areas = await db.Set<VenueArea>().AsNoTracking().Where(a => a.VenueId == id).ToListAsync(ct);
        var old = ToDto(venue, areas);
        venue.Code = code;
        venue.Name = Guard.NotBlank(r.Name, "name", 200);
        venue.NameEn = Guard.Optional(r.NameEn, "nameEn", 200);
        venue.Address = Guard.Optional(r.Address, "address", 300);
        venue.Note = Guard.Optional(r.Note, "note", 1000);
        venue.IsActive = r.IsActive;
        var dto = ToDto(venue, areas);
        audit.Log(AuditActions.VenueConfiguration, nameof(Venue), venue.Id, old, dto);
        await db.SaveChangesAsync(ct);
        return dto;
    }

    public async Task<VenueAreaDto> CreateAreaAsync(Guid venueId, VenueAreaRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        await FindAsync(venueId, ct);
        var existing = await db.Set<VenueArea>().Where(a => a.VenueId == venueId).ToListAsync(ct);
        var area = NewArea(venueId, r, r.Order ?? (existing.Count == 0 ? 1 : existing.Max(a => a.Order) + 1));
        if (existing.Any(x => SameName(x.Name, area.Name))) throw new ConflictException(TournamentErrors.VenueAreaNameTaken);
        db.Set<VenueArea>().Add(area);
        var dto = ToDto(area);
        audit.Log(AuditActions.VenueConfiguration, nameof(VenueArea), area.Id, newValue: dto);
        await db.SaveChangesAsync(ct);
        return dto;
    }

    public async Task<VenueAreaDto> UpdateAreaAsync(Guid areaId, VenueAreaRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        var area = await db.Set<VenueArea>().FirstOrDefaultAsync(a => a.Id == areaId, ct) ?? throw new NotFoundException(TournamentErrors.VenueAreaNotFound);
        var name = Guard.NotBlank(r.Name, "name", 100);
        if (await db.Set<VenueArea>().AnyAsync(a => a.VenueId == area.VenueId && a.Id != areaId && a.Name == name, ct))
            throw new ConflictException(TournamentErrors.VenueAreaNameTaken);
        var old = ToDto(area);
        area.Name = name;
        area.NameEn = Guard.Optional(r.NameEn, "nameEn", 100);
        area.Note = Guard.Optional(r.Note, "note", 500);
        if (r.Order is { } o) area.Order = o;
        area.IsActive = r.IsActive;
        var dto = ToDto(area);
        audit.Log(AuditActions.VenueConfiguration, nameof(VenueArea), area.Id, old, dto);
        await db.SaveChangesAsync(ct);
        return dto;
    }

    public async Task ReorderAreasAsync(Guid venueId, AreaOrderRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        var areas = await db.Set<VenueArea>().Where(a => a.VenueId == venueId).ToListAsync(ct);
        if (r.AreaIds.Count != areas.Count || r.AreaIds.Distinct().Count() != areas.Count || r.AreaIds.Any(id => areas.All(a => a.Id != id)))
            throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = "areaIds" });
        for (var i = 0; i < r.AreaIds.Count; i++) areas.First(a => a.Id == r.AreaIds[i]).Order = i + 1;
        audit.Log(AuditActions.VenueConfiguration, nameof(VenueArea), venueId, newValue: new { order = r.AreaIds });
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ assignment

    public async Task<SeasonVenuesDto> GetSeasonVenuesAsync(Guid seasonId, CancellationToken ct)
    {
        EnsureCanView();
        var season = await db.Set<Season>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == seasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        var stages = await db.Set<Stage>().AsNoTracking().Where(s => s.SeasonId == seasonId).OrderBy(s => s.Order).ToListAsync(ct);
        var stageIds = stages.Select(s => s.Id).ToList();
        var rounds = await db.Set<StageRoundVenue>().AsNoTracking().Where(r => stageIds.Contains(r.StageId)).ToListAsync(ct);
        return new SeasonVenuesDto(season.Id, season.VenueId, stages.Select(s => new StageVenuesDto(s.Id, s.Name, s.VenueId,
            rounds.Where(r => r.StageId == s.Id).OrderBy(r => r.Round).Select(r => new RoundVenueDto(r.Round, r.VenueId)).ToList())).ToList());
    }

    public async Task<SeasonVenuesDto> SetSeasonVenuesAsync(Guid seasonId, SeasonVenuesRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.TournamentsManage);
        var season = await db.Set<Season>().FirstOrDefaultAsync(s => s.Id == seasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        var old = await GetSeasonVenuesAsync(seasonId, ct);
        var used = new[] { r.VenueId }.Concat(r.Stages.Select(s => s.VenueId)).Concat(r.Stages.SelectMany(s => s.Rounds ?? []).Select(x => (Guid?)x.VenueId))
            .Where(v => v is not null).Select(v => v!.Value).Distinct().ToList();
        var known = await db.Set<Venue>().Where(v => used.Contains(v.Id)).Select(v => v.Id).ToListAsync(ct);
        if (known.Count != used.Count) throw new NotFoundException(TournamentErrors.VenueNotFound);

        var stages = await db.Set<Stage>().Where(s => s.SeasonId == seasonId).ToListAsync(ct);
        if (r.Stages.Any(x => stages.All(s => s.Id != x.StageId))) throw new BusinessRuleException(TournamentErrors.StageNotInSeason);
        season.VenueId = r.VenueId;
        var stageIds = stages.Select(s => s.Id).ToList();
        var existingRounds = await db.Set<StageRoundVenue>().Where(x => stageIds.Contains(x.StageId)).ToListAsync(ct);
        foreach (var req in r.Stages)
        {
            var stage = stages.First(s => s.Id == req.StageId);
            stage.VenueId = req.VenueId;
            var rounds = req.Rounds ?? [];
            if (rounds.Any(x => x.Round < 1) || rounds.Select(x => x.Round).Distinct().Count() != rounds.Count)
                throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = "round" });
            db.Set<StageRoundVenue>().RemoveRange(existingRounds.Where(x => x.StageId == stage.Id));
            db.Set<StageRoundVenue>().AddRange(rounds.Select(x => new StageRoundVenue { StageId = stage.Id, Round = x.Round, VenueId = x.VenueId }));
        }
        var dto = new SeasonVenuesDto(seasonId, r.VenueId, stages.OrderBy(s => s.Order).Select(s =>
        {
            var req = r.Stages.FirstOrDefault(x => x.StageId == s.Id);
            var rounds = req is null ? old.Stages.First(x => x.StageId == s.Id).Rounds : (req.Rounds ?? []).OrderBy(x => x.Round).ToList();
            return new StageVenuesDto(s.Id, s.Name, s.VenueId, rounds);
        }).ToList());
        audit.Log(AuditActions.VenueConfiguration, "SeasonVenues", seasonId, old, dto, scope: new AuditScope(season.TournamentId));
        await db.SaveChangesAsync(ct);
        return dto;
    }

    // ------------------------------------------------------------------ IVenueDirectory

    public async Task<IReadOnlyDictionary<(Guid SeasonId, Guid? StageId, int? Round), Guid?>> ResolveVenueIdsAsync(
        IReadOnlyCollection<(Guid SeasonId, Guid? StageId, int? Round)> scopes, CancellationToken ct)
    {
        var result = new Dictionary<(Guid, Guid?, int?), Guid?>();
        if (scopes.Count == 0) return result;
        var seasonIds = scopes.Select(s => s.SeasonId).Distinct().ToList();
        var stageIds = scopes.Where(s => s.StageId is not null).Select(s => s.StageId!.Value).Distinct().ToList();
        var seasons = await db.Set<Season>().AsNoTracking().Where(s => seasonIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.VenueId, ct);
        var stages = await db.Set<Stage>().AsNoTracking().Where(s => stageIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.VenueId, ct);
        var rounds = await db.Set<StageRoundVenue>().AsNoTracking().Where(r => stageIds.Contains(r.StageId)).ToListAsync(ct);
        foreach (var scope in scopes.Distinct())
        {
            Guid? venue = null;
            if (scope.StageId is { } sid)
            {
                if (scope.Round is { } round) venue = rounds.FirstOrDefault(r => r.StageId == sid && r.Round == round)?.VenueId;
                venue ??= stages.GetValueOrDefault(sid);
            }
            venue ??= seasons.GetValueOrDefault(scope.SeasonId);
            result[scope] = venue;
        }
        return result;
    }

    public async Task<IReadOnlyDictionary<Guid, VenueInfo>> GetVenuesAsync(IReadOnlyCollection<Guid> venueIds, CancellationToken ct)
    {
        if (venueIds.Count == 0) return new Dictionary<Guid, VenueInfo>();
        var ids = venueIds.Distinct().ToList();
        var venues = await db.Set<Venue>().AsNoTracking().Where(v => ids.Contains(v.Id)).ToListAsync(ct);
        var areas = await db.Set<VenueArea>().AsNoTracking().Where(a => ids.Contains(a.VenueId)).OrderBy(a => a.Order).ToListAsync(ct);
        return venues.ToDictionary(v => v.Id, v => new VenueInfo(v.Id, v.Code, v.Name, v.NameEn, v.Address, v.Note, v.IsActive,
            areas.Where(a => a.VenueId == v.Id).Select(Info).ToList()));
    }

    public async Task<IReadOnlyDictionary<Guid, VenueAreaInfo>> GetAreasAsync(IReadOnlyCollection<Guid> areaIds, CancellationToken ct)
    {
        if (areaIds.Count == 0) return new Dictionary<Guid, VenueAreaInfo>();
        var ids = areaIds.Distinct().ToList();
        return await db.Set<VenueArea>().AsNoTracking().Where(a => ids.Contains(a.Id))
            .ToDictionaryAsync(a => a.Id, Info, ct);
    }

    // ------------------------------------------------------------------ helpers

    private void EnsureCanView()
    {
        if (!currentUser.HasPermission(Permissions.TournamentsView) && !currentUser.HasPermission(Permissions.TournamentsManage)
            && !currentUser.HasPermission(Permissions.MatchesViewSchedule) && !currentUser.HasPermission(Permissions.VenuesView)
            && !currentUser.HasPermission(Permissions.VenuesManage))
            throw new ForbiddenException();
    }

    private async Task<Venue> FindAsync(Guid id, CancellationToken ct) =>
        await db.Set<Venue>().FirstOrDefaultAsync(v => v.Id == id, ct) ?? throw new NotFoundException(TournamentErrors.VenueNotFound);

    private static VenueArea NewArea(Guid venueId, VenueAreaRequest r, int order) => new()
    {
        VenueId = venueId, Name = Guard.NotBlank(r.Name, "name", 100), NameEn = Guard.Optional(r.NameEn, "nameEn", 100), Note = Guard.Optional(r.Note, "note", 500), Order = order, IsActive = r.IsActive,
    };

    private static bool SameName(string a, string b) => string.Equals(a.Trim(), b.Trim(), StringComparison.OrdinalIgnoreCase);

    public static VenueAreaInfo Info(VenueArea a) => new(a.Id, a.VenueId, a.Name, a.NameEn, a.Note, a.Order, a.IsActive);

    private static VenueAreaDto ToDto(VenueArea a) => new(a.Id, a.VenueId, a.Name, a.NameEn, a.Note, a.Order, a.IsActive);

    private static VenueDto ToDto(Venue v, IEnumerable<VenueArea> areas) => new(v.Id, v.Code, v.Name, v.NameEn, v.Address, v.Note, v.IsActive,
        areas.Where(a => a.VenueId == v.Id).OrderBy(a => a.Order).ThenBy(a => a.Name).Select(ToDto).ToList());
}
