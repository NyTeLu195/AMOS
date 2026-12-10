using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Heroes.Application.IconMatching;

/// <summary>
/// A learned in-game icon. <c>ConflictHeroId</c>: an in-game icon of another hero is (nearly) the same image — one of
/// the two was confirmed with the wrong hero. <c>ClosestHeroId</c>: the hero this icon looks most like, ignoring itself
/// (information only: website avatars often differ from in-game art).
/// </summary>
public sealed record HeroIconSampleDto(
    Guid Id, Guid HeroId, DateTime CreatedAt, string? CreatedByName,
    Guid? ConflictHeroId, double? ConflictDistance, Guid? ClosestHeroId, double? ClosestDistance);

public sealed record HeroIconSampleQuery(Guid? HeroId, bool ConflictsOnly = false, int Page = 1, int PageSize = 48);

public sealed record RelabelHeroIconSampleRequest(Guid HeroId);

/// <summary>Review / correct the in-game icons learned by the ban screen check (ADR-057).</summary>
public sealed class HeroIconSampleService(AmosDbContext db, HeroIconIndex index, IFileStore files, IAuditLogger audit)
{
    public async Task<PagedResult<HeroIconSampleDto>> ListAsync(HeroIconSampleQuery q, CancellationToken ct)
    {
        var pageSize = Math.Clamp(q.PageSize, 1, 200);
        var page = Math.Max(1, q.Page);
        var samples = await db.Set<HeroIconSample>().AsNoTracking()
            .Where(s => q.HeroId == null || s.HeroId == q.HeroId)
            .OrderByDescending(s => s.CreatedAt)
            .ToListAsync(ct);

        var references = await index.GetAsync(ct);
        var bySource = references.Where(r => r.FromSample).GroupBy(r => r.Source).ToDictionary(g => g.Key, g => g.First());
        var sampleRefs = references.Where(r => r.FromSample).ToList();

        HeroIconSampleDto Describe(HeroIconSample s)
        {
            if (!bySource.TryGetValue("s:" + s.Id, out var own))
                return new HeroIconSampleDto(s.Id, s.HeroId, s.CreatedAt, s.CreatedByName, null, null, null, null);
            var source = own.Source;
            // Same picture labelled with another hero: as close as a "Certain" match.
            var conflict = sampleRefs.Where(r => r.HeroId != s.HeroId && r.Source != source)
                .Select(r => (r.HeroId, Distance: own.Features.DistanceTo(r.Features)))
                .Where(x => x.Distance <= BanScreenThresholds.SampleCertain)
                .OrderBy(x => x.Distance).FirstOrDefault();
            var closest = HeroIconRecognizer.Rank(own.Features, references.Where(r => r.Source != source).ToList()).FirstOrDefault();
            return new HeroIconSampleDto(s.Id, s.HeroId, s.CreatedAt, s.CreatedByName,
                conflict.HeroId == Guid.Empty ? null : conflict.HeroId, conflict.HeroId == Guid.Empty ? null : Math.Round(conflict.Distance, 3),
                closest?.HeroId, closest is null ? null : Math.Round(closest.Distance, 3));
        }

        if (q.ConflictsOnly)
        {
            var flagged = samples.Select(Describe).Where(d => d.ConflictHeroId is not null).ToList();
            return new PagedResult<HeroIconSampleDto>(flagged.Skip((page - 1) * pageSize).Take(pageSize).ToList(), page, pageSize, flagged.Count);
        }
        var items = samples.Skip((page - 1) * pageSize).Take(pageSize).Select(Describe).ToList();
        return new PagedResult<HeroIconSampleDto>(items, page, pageSize, samples.Count);
    }

    public async Task<(Stream Stream, string ContentType)> OpenImageAsync(Guid id, CancellationToken ct)
    {
        var sample = await db.Set<HeroIconSample>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct)
            ?? throw new NotFoundException(HeroErrors.IconSampleNotFound);
        return files.Open(sample.StoragePath) ?? throw new NotFoundException(HeroErrors.IconSampleNotFound);
    }

    public async Task RelabelAsync(Guid id, RelabelHeroIconSampleRequest r, CancellationToken ct)
    {
        var sample = await db.Set<HeroIconSample>().FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new NotFoundException(HeroErrors.IconSampleNotFound);
        if (sample.HeroId == r.HeroId) return;
        if (!await db.Set<Hero>().AnyAsync(h => h.Id == r.HeroId, ct)) throw new NotFoundException(HeroErrors.HeroNotFound);
        var old = sample.HeroId;
        // The target hero already has this exact picture: keep that one.
        if (await db.Set<HeroIconSample>().AnyAsync(s => s.HeroId == r.HeroId && s.ContentHash == sample.ContentHash, ct))
            db.Set<HeroIconSample>().Remove(sample);
        else
            sample.Relabel(r.HeroId);
        audit.Log(AuditActions.HeroIconSample, nameof(HeroIconSample), id, new { heroId = old }, new { heroId = r.HeroId });
        await db.SaveChangesAsync(ct);
        index.Invalidate();
    }

    /// <summary>Deletes the sample (the content-addressed file may be shared, so it stays in the store).</summary>
    public async Task DeleteAsync(Guid id, CancellationToken ct)
    {
        var sample = await db.Set<HeroIconSample>().FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new NotFoundException(HeroErrors.IconSampleNotFound);
        db.Set<HeroIconSample>().Remove(sample);
        audit.Log(AuditActions.HeroIconSample, nameof(HeroIconSample), id, new { sample.HeroId, sample.CreatedAt }, null);
        await db.SaveChangesAsync(ct);
        index.Invalidate();
    }
}
