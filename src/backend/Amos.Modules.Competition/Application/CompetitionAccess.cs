using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Competition.Domain;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Competition.Application;

/// <summary>Shared lookups and visibility rules of the Competition module.</summary>
public sealed class CompetitionAccess(AmosDbContext db, ITournamentDirectory directory, ICurrentUser currentUser)
{
    /// <summary>Referees only see tournaments they are assigned to; Referee Lead, Admin and OBS are not limited (§39).</summary>
    public async Task EnsureCanViewAsync(Guid tournamentId, CancellationToken ct)
    {
        if (currentUser is SystemUser || currentUser.IsLeadOrAdmin() || currentUser.IsInRole(Roles.Obs)) return;
        if (currentUser.IsInRole(Roles.Referee) && await directory.IsRefereeAssignedAsync(currentUser.RequireUserId(), tournamentId, ct)) return;
        throw new ForbiddenException();
    }

    public async Task<IReadOnlyList<Guid>> AssignedTournamentIdsAsync(CancellationToken ct) =>
        await directory.GetAssignedTournamentIdsAsync(currentUser.RequireUserId(), ct);

    public async Task<SeasonInfo> SeasonAsync(Guid seasonId, CancellationToken ct) =>
        await directory.GetSeasonAsync(seasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);

    public async Task<Stage> StageAsync(Guid stageId, CancellationToken ct) =>
        await db.Set<Stage>().AsNoTracking().FirstOrDefaultAsync(s => s.Id == stageId, ct)
        ?? throw new NotFoundException(CompetitionErrors.StageNotFound);

    public async Task<Group> GroupInStageAsync(Guid stageId, Guid groupId, CancellationToken ct) =>
        await db.Set<Group>().AsNoTracking().FirstOrDefaultAsync(g => g.Id == groupId && g.StageId == stageId, ct)
        ?? throw new BusinessRuleException(CompetitionErrors.GroupNotInStage);

    public async Task<StageCompetitionSettings?> StageSettingsAsync(Guid? stageId, CancellationToken ct) =>
        stageId is { } id ? await db.Set<StageCompetitionSettings>().AsNoTracking().FirstOrDefaultAsync(s => s.StageId == id, ct) : null;

    /// <summary>Season teams in seed order (seeded first, then by code) – the default order for draws and brackets (§8 Seeding: manual).</summary>
    public async Task<IReadOnlyList<Guid>> SeasonTeamsInSeedOrderAsync(Guid seasonId, CancellationToken ct) =>
        await (from s in db.Set<SeasonTeam>().AsNoTracking()
               join t in db.Set<Team>().AsNoTracking() on s.TeamId equals t.Id
               where s.SeasonId == seasonId
               orderby s.Seed == null, s.Seed, t.Code
               select s.TeamId).ToListAsync(ct);

    public async Task<IReadOnlyList<Guid>> GroupTeamsInSeedOrderAsync(Guid groupId, CancellationToken ct) =>
        await db.Set<GroupTeam>().AsNoTracking().Where(g => g.GroupId == groupId)
            .OrderBy(g => g.Seed == null).ThenBy(g => g.Seed).Select(g => g.TeamId).ToListAsync(ct);

    public async Task<IReadOnlyDictionary<Guid, TeamInfo>> TeamsAsync(IEnumerable<Guid> teamIds, CancellationToken ct) =>
        await directory.GetTeamsAsync(teamIds.Distinct().ToList(), ct);
}

public sealed record TeamRef(Guid TeamId, string? Code, string? ShortName, string? LogoPath)
{
    public static TeamRef Of(Guid teamId, IReadOnlyDictionary<Guid, TeamInfo> teams) =>
        teams.TryGetValue(teamId, out var t) ? new TeamRef(teamId, t.Code, t.ShortName, t.LogoPath) : new TeamRef(teamId, null, null, null);

    public static TeamRef? OfNullable(Guid? teamId, IReadOnlyDictionary<Guid, TeamInfo> teams) => teamId is { } id ? Of(id, teams) : null;
}
