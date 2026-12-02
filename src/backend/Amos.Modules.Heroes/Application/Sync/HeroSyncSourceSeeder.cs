using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.Modules.Heroes.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>
/// Seeds the hero source chosen by the project owner (OQ-HERO-01, §9). Idempotent: an existing source row
/// (possibly edited by an Admin) is never overwritten.
/// </summary>
public sealed class HeroSyncSourceSeeder(AmosDbContext db, ILogger<HeroSyncSourceSeeder> logger) : IDataSeeder
{
    public int Order => 20;

    public static HeroSyncSourceSettings DefaultLienQuanSettings() => new()
    {
        ListUrl = "https://lienquan.garena.vn/hoc-vien/tuong-skin/",
        AllowedHosts = ["lienquan.garena.vn"],
        RequestDelayMs = 500,
        RequestTimeoutSeconds = 30,
        MinHeroRatio = 0.8,
    };

    public async Task SeedAsync(CancellationToken cancellationToken)
    {
        if (await db.Set<HeroSyncSource>().AnyAsync(s => s.Code == HeroSyncService.DefaultSourceCode, cancellationToken)) return;
        db.Set<HeroSyncSource>().Add(new HeroSyncSource(HeroSyncService.DefaultSourceCode, "Liên Quân Mobile – Học viện / Tướng & Skin",
            HeroSourceType.LienQuanHtml, DefaultLienQuanSettings().ToJson()));
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Hero sync source {Code} seeded", HeroSyncService.DefaultSourceCode);
    }
}
