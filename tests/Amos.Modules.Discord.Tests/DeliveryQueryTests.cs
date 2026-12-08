using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Discord.Tests;

/// <summary>The delivery query runs only with a live bot: check here that SQL Server can translate it.</summary>
public class DeliveryQueryTests
{
    [Fact]
    public void New_deliveries_query_translates_to_sql()
    {
        var options = new DbContextOptionsBuilder<AmosDbContext>().UseSqlServer("Server=unused;Database=unused;Trusted_Connection=True").Options;
        var assemblies = new ModelAssemblies([
            typeof(Identity.IdentityModule).Assembly, typeof(Heroes.HeroesModule).Assembly, typeof(Notifications.NotificationsModule).Assembly,
            typeof(Tournaments.TournamentsModule).Assembly, typeof(DiscordModule).Assembly,
        ]);
        using var db = new AmosDbContext(options, assemblies, new SystemClock());
        var sql = DiscordBotService.NewDeliveries(db, DateTime.UtcNow.AddDays(-2)).Take(200).ToQueryString();
        Assert.Contains("[discord].[Links]", sql);
        Assert.Contains("NOT EXISTS", sql);
    }
}
