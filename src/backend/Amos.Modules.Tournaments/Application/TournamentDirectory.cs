using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Tournaments.Application;

public sealed class TournamentDirectory(AmosDbContext db) : ITournamentDirectory
{
    public async Task<SeasonInfo?> GetSeasonAsync(Guid seasonId, CancellationToken ct) =>
        await (from s in db.Set<Season>().AsNoTracking()
               join t in db.Set<Tournament>().AsNoTracking() on s.TournamentId equals t.Id
               where s.Id == seasonId
               select new SeasonInfo(s.Id, t.Id, t.Name, s.Code, s.Name, s.ManagementMode, s.Status)).FirstOrDefaultAsync(ct);

    public async Task<TeamInfo?> GetTeamAsync(Guid teamId, CancellationToken ct) =>
        await db.Set<Team>().AsNoTracking().Where(t => t.Id == teamId).Select(t => ToInfo(t)).FirstOrDefaultAsync(ct);

    public async Task<IReadOnlyDictionary<Guid, TeamInfo>> GetTeamsAsync(IReadOnlyCollection<Guid> teamIds, CancellationToken ct) =>
        await db.Set<Team>().AsNoTracking().Where(t => teamIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => ToInfo(t), ct);

    public async Task<TeamInfo?> GetTeamByAccountAsync(Guid userId, CancellationToken ct) =>
        await db.Set<Team>().AsNoTracking().Where(t => t.AccountUserId == userId).Select(t => ToInfo(t)).FirstOrDefaultAsync(ct);

    public Task<bool> IsTeamInSeasonAsync(Guid seasonId, Guid teamId, CancellationToken ct) =>
        db.Set<SeasonTeam>().AnyAsync(x => x.SeasonId == seasonId && x.TeamId == teamId, ct);

    public async Task<IReadOnlyList<RosterPlayerInfo>> GetActiveRosterAsync(Guid seasonId, Guid teamId, CancellationToken ct) =>
        await (from r in db.Set<RosterEntry>().AsNoTracking()
               join p in db.Set<Player>().AsNoTracking() on r.PlayerId equals p.Id
               where r.SeasonId == seasonId && r.TeamId == teamId && r.RemovedAt == null
               orderby p.InGameName
               select new RosterPlayerInfo(p.Id, r.TeamId, p.InGameName, p.FullName,
                   // Staff members are part of the roster but never of a Starting Lineup (§12.1).
                   r.IsEligible && p.Status == PlayerStatus.Active && r.MemberType != RosterMemberType.Coach &&
                   r.MemberType != RosterMemberType.AssistantCoach && r.MemberType != RosterMemberType.TeamManager,
                   r.MemberType, p.PrimaryPosition)).ToListAsync(ct);

    public Task<bool> IsRefereeAssignedAsync(Guid userId, Guid tournamentId, CancellationToken ct) =>
        db.Set<RefereeAssignment>().AnyAsync(a => a.UserId == userId && a.TournamentId == tournamentId, ct);

    public async Task<IReadOnlyList<Guid>> GetAssignedTournamentIdsAsync(Guid userId, CancellationToken ct) =>
        await db.Set<RefereeAssignment>().AsNoTracking().Where(a => a.UserId == userId).Select(a => a.TournamentId).ToListAsync(ct);

    public async Task ValidateStructureAsync(Guid seasonId, Guid? stageId, Guid? groupId, CancellationToken ct)
    {
        if (stageId is { } sid && !await db.Set<Stage>().AnyAsync(s => s.Id == sid && s.SeasonId == seasonId, ct))
            throw new BusinessRuleException(TournamentErrors.StageNotInSeason);
        if (groupId is { } gid)
        {
            if (stageId is null) throw new BusinessRuleException(TournamentErrors.GroupNotInStage);
            if (!await db.Set<Group>().AnyAsync(g => g.Id == gid && g.StageId == stageId, ct))
                throw new BusinessRuleException(TournamentErrors.GroupNotInStage);
        }
    }

    private static TeamInfo ToInfo(Team t) => new(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath, t.AccountUserId, t.Status);
}

public sealed record TournamentHeroDto(Guid HeroId, string Code, string DefaultName, bool IsActive, bool IsEnabled, string? DisabledReason, DateTime? DisabledAt);
public sealed record HeroAvailabilityRequest(IReadOnlyList<Guid> HeroIds, bool Enabled, string Reason);

/// <summary>Per-tournament hero enable/disable (§14). Does not affect other tournaments.</summary>
public sealed class HeroAvailabilityService(AmosDbContext db, IHeroCatalog heroes, IAuditLogger audit, ICurrentUser currentUser, IClock clock)
{
    public async Task<IReadOnlyList<TournamentHeroDto>> ListAsync(Guid tournamentId, CancellationToken ct)
    {
        var all = await heroes.GetAllAsync(ct);
        var disabled = await db.Set<TournamentDisabledHero>().AsNoTracking().Where(x => x.TournamentId == tournamentId).ToDictionaryAsync(x => x.HeroId, ct);
        return all.Select(h =>
        {
            disabled.TryGetValue(h.Id, out var d);
            return new TournamentHeroDto(h.Id, h.Code, h.DefaultName, h.IsActive, d is null, d?.Reason, d?.DisabledAt);
        }).ToList();
    }

    public async Task SetAsync(Guid tournamentId, HeroAvailabilityRequest r, CancellationToken ct)
    {
        var reason = Guard.Reason(r.Reason);
        if (!await db.Set<Tournament>().AnyAsync(t => t.Id == tournamentId, ct)) throw new NotFoundException(TournamentErrors.TournamentNotFound);
        var known = await heroes.GetManyAsync(r.HeroIds, ct);
        if (known.Count != r.HeroIds.Distinct().Count()) throw new NotFoundException(TournamentErrors.HeroNotFound);
        var rows = await db.Set<TournamentDisabledHero>().Where(x => x.TournamentId == tournamentId && r.HeroIds.Contains(x.HeroId)).ToListAsync(ct);
        if (r.Enabled)
        {
            db.Set<TournamentDisabledHero>().RemoveRange(rows);
        }
        else
        {
            foreach (var heroId in r.HeroIds.Distinct().Where(h => rows.All(x => x.HeroId != h)))
                db.Set<TournamentDisabledHero>().Add(new TournamentDisabledHero
                {
                    TournamentId = tournamentId, HeroId = heroId, Reason = reason, DisabledAt = clock.UtcNow, DisabledBy = currentUser.UserId,
                });
        }
        audit.Log(AuditActions.HeroAvailability, "TournamentHero", tournamentId, null, new { r.HeroIds, r.Enabled }, reason, new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
    }
}

/// <summary>Seeds the System Default configuration with the Technical Proposal values (only if missing).</summary>
public sealed class TournamentSeeder(AmosDbContext db, IClock clock, ILogger<TournamentSeeder> logger) : IDataSeeder
{
    public int Order => 10;

    public async Task SeedAsync(CancellationToken ct)
    {
        if (await db.Set<SystemDefaultSettings>().AnyAsync(ct)) return;
        db.Set<SystemDefaultSettings>().Add(new SystemDefaultSettings
        {
            SettingsJson = SettingsJson.Serialize(MatchSettings.TechnicalDefault),
            UpdatedAt = clock.UtcNow,
        });
        await db.SaveChangesAsync(ct);
        logger.LogInformation("System Default match settings seeded with Technical Proposal values");
    }
}
