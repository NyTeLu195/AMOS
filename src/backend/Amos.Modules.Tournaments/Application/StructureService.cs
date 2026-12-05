using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Tournaments.Application;

public sealed record TournamentRequest(string Code, string Name, string? ShortName, string? Description, TournamentStatus Status);
public sealed record TournamentDto(Guid Id, string Code, string Name, string? ShortName, string? LogoPath, string? Description, string Status, DateTime CreatedAt,
    string? ReportLogoPath, string? ReportTitle, string? ReplacementNote);
/// <summary>Texts of the printed match reports (ADR-048); blank = default.</summary>
public sealed record ReportSettingsRequest(string? ReportTitle, string? ReplacementNote);

public sealed record SeasonRequest(string Code, string Name, DateOnly? StartDate, DateOnly? EndDate, SeasonStatus Status, ManagementMode ManagementMode);
public sealed record SeasonDto(Guid Id, Guid TournamentId, string Code, string Name, DateOnly? StartDate, DateOnly? EndDate,
    string Status, string ManagementMode, SettingsOverride? Settings);
public sealed record SeasonTeamDto(Guid TeamId, string Code, string FullName, string ShortName, string? LogoPath, int? Seed);

public sealed record StageRequest(string Name, StageType Type, int Order);
public sealed record StageDto(Guid Id, Guid SeasonId, string Name, string Type, int Order, bool IsDefault, SettingsOverride? Settings);
public sealed record GroupRequest(string Name, int Order);
public sealed record GroupDto(Guid Id, Guid StageId, string Name, int Order, IReadOnlyList<Guid> TeamIds);

public sealed record SettingsUpdateRequest(SettingsOverride? Settings, string Reason);
public sealed record RefereeDto(Guid UserId, string UserName, string DisplayName, DateTime AssignedAt);

/// <summary>Tournament → Season → Stage → Group structure and configuration (§6, §7, §10).</summary>
public sealed class StructureService(
    AmosDbContext db,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    MatchSettingsResolver settingsResolver,
    Amos.BuildingBlocks.Realtime.IRealtimePublisher realtime)
{
    // ------------------------------------------------------------------ Tournaments
    public async Task<IReadOnlyList<TournamentDto>> ListTournamentsAsync(CancellationToken ct)
    {
        var query = db.Set<Tournament>().AsNoTracking();
        if (!currentUser.IsLeadOrAdmin() && currentUser.IsInRole(Roles.Referee))
        {
            var userId = currentUser.RequireUserId();
            var assigned = db.Set<RefereeAssignment>().Where(a => a.UserId == userId).Select(a => a.TournamentId);
            query = query.Where(t => assigned.Contains(t.Id));
        }
        var list = await query.OrderByDescending(t => t.CreatedAt).ToListAsync(ct);
        return list.Select(ToDto).ToList();
    }

    public async Task<TournamentDto> GetTournamentAsync(Guid id, CancellationToken ct) => ToDto(await FindTournamentAsync(id, ct));

    public async Task<TournamentDto> CreateTournamentAsync(TournamentRequest r, CancellationToken ct)
    {
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (await db.Set<Tournament>().AnyAsync(t => t.Code == code, ct)) throw new ConflictException(TournamentErrors.TournamentCodeTaken);
        var t = new Tournament
        {
            Code = code,
            Name = Guard.NotBlank(r.Name, "name", 200),
            ShortName = Guard.Optional(r.ShortName, "shortName", 64),
            Description = Guard.Optional(r.Description, "description", 4000),
            Status = r.Status,
        };
        db.Set<Tournament>().Add(t);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Tournament), t.Id, newValue: ToDto(t), scope: new AuditScope(t.Id));
        await db.SaveChangesAsync(ct);
        return ToDto(t);
    }

    public async Task<TournamentDto> UpdateTournamentAsync(Guid id, TournamentRequest r, CancellationToken ct)
    {
        var t = await FindTournamentAsync(id, ct);
        var old = ToDto(t);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (code != t.Code && await db.Set<Tournament>().AnyAsync(x => x.Code == code, ct)) throw new ConflictException(TournamentErrors.TournamentCodeTaken);
        t.Code = code;
        t.Name = Guard.NotBlank(r.Name, "name", 200);
        t.ShortName = Guard.Optional(r.ShortName, "shortName", 64);
        t.Description = Guard.Optional(r.Description, "description", 4000);
        t.Status = r.Status;
        audit.Log(AuditActions.TournamentConfiguration, nameof(Tournament), t.Id, old, ToDto(t), scope: new AuditScope(t.Id));
        await db.SaveChangesAsync(ct);
        return ToDto(t);
    }

    public async Task SetTournamentLogoAsync(Guid id, string? logoPath, CancellationToken ct)
    {
        var t = await FindTournamentAsync(id, ct);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Tournament), t.Id, new { t.LogoPath }, new { LogoPath = logoPath }, scope: new AuditScope(t.Id));
        t.LogoPath = logoPath;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Header image of the match reports (ADR-048); null = back to the tournament logo.</summary>
    public async Task SetReportLogoAsync(Guid id, string? path, CancellationToken ct)
    {
        var t = await FindTournamentAsync(id, ct);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Tournament), t.Id, new { t.ReportLogoPath }, new { ReportLogoPath = path }, scope: new AuditScope(t.Id));
        t.ReportLogoPath = path;
        await db.SaveChangesAsync(ct);
    }

    public async Task<TournamentDto> SetReportSettingsAsync(Guid id, ReportSettingsRequest r, CancellationToken ct)
    {
        var t = await FindTournamentAsync(id, ct);
        var old = new { t.ReportTitle, t.ReplacementNote };
        t.ReportTitle = Guard.Optional(r.ReportTitle, "reportTitle", 200);
        t.ReplacementNote = Guard.Optional(r.ReplacementNote, "replacementNote", 1000);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Tournament), t.Id, old, new { t.ReportTitle, t.ReplacementNote }, scope: new AuditScope(t.Id));
        await db.SaveChangesAsync(ct);
        return ToDto(t);
    }

    // ------------------------------------------------------------------ Seasons
    public async Task<IReadOnlyList<SeasonDto>> ListSeasonsAsync(Guid tournamentId, CancellationToken ct)
    {
        await EnsureCanViewTournamentAsync(tournamentId, ct);
        var seasons = await db.Set<Season>().AsNoTracking().Where(s => s.TournamentId == tournamentId)
            .OrderByDescending(s => s.StartDate).ThenBy(s => s.Name).ToListAsync(ct);
        return seasons.Select(ToDto).ToList();
    }

    public async Task<SeasonDto> GetSeasonAsync(Guid seasonId, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        await EnsureCanViewTournamentAsync(s.TournamentId, ct);
        return ToDto(s);
    }

    public async Task<SeasonDto> CreateSeasonAsync(Guid tournamentId, SeasonRequest r, CancellationToken ct)
    {
        await FindTournamentAsync(tournamentId, ct);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        ValidateDates(r.StartDate, r.EndDate);
        if (await db.Set<Season>().AnyAsync(s => s.TournamentId == tournamentId && s.Code == code, ct)) throw new ConflictException(TournamentErrors.SeasonCodeTaken);
        var s = new Season
        {
            TournamentId = tournamentId,
            Code = code,
            Name = Guard.NotBlank(r.Name, "name", 200),
            StartDate = r.StartDate,
            EndDate = r.EndDate,
            Status = r.Status,
            ManagementMode = r.ManagementMode,
        };
        db.Set<Season>().Add(s);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Season), s.Id, newValue: ToDto(s), scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(s);
    }

    public async Task<SeasonDto> UpdateSeasonAsync(Guid seasonId, SeasonRequest r, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        var old = ToDto(s);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        ValidateDates(r.StartDate, r.EndDate);
        if (code != s.Code && await db.Set<Season>().AnyAsync(x => x.TournamentId == s.TournamentId && x.Code == code, ct))
            throw new ConflictException(TournamentErrors.SeasonCodeTaken);
        s.Code = code;
        s.Name = Guard.NotBlank(r.Name, "name", 200);
        s.StartDate = r.StartDate;
        s.EndDate = r.EndDate;
        s.Status = r.Status;
        // Switching mode never deletes history (§7.4).
        s.ManagementMode = r.ManagementMode;
        audit.Log(AuditActions.TournamentConfiguration, nameof(Season), s.Id, old, ToDto(s), scope: new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(s);
    }

    public async Task<SeasonDto> UpdateSeasonSettingsAsync(Guid seasonId, SettingsUpdateRequest r, CancellationToken ct)
    {
        var reason = Guard.Reason(r.Reason);
        var s = await FindSeasonAsync(seasonId, ct);
        await ValidateOverrideAsync(seasonId, null, r.Settings, ct);
        var old = s.SettingsJson;
        s.SettingsJson = r.Settings is null ? null : SettingsJson.Serialize(r.Settings);
        audit.Log(AuditActions.TournamentConfiguration, "SeasonSettings", s.Id, old, s.SettingsJson, reason, new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(s);
    }

    public async Task<IReadOnlyList<SeasonTeamDto>> ListSeasonTeamsAsync(Guid seasonId, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        await EnsureCanViewTournamentAsync(s.TournamentId, ct);
        return await (from st in db.Set<SeasonTeam>().AsNoTracking()
                      join t in db.Set<Team>().AsNoTracking() on st.TeamId equals t.Id
                      where st.SeasonId == seasonId
                      orderby st.Seed, t.ShortName
                      select new SeasonTeamDto(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath, st.Seed)).ToListAsync(ct);
    }

    public async Task AddSeasonTeamAsync(Guid seasonId, Guid teamId, int? seed, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        if (!await db.Set<Team>().AnyAsync(t => t.Id == teamId, ct)) throw new NotFoundException(TournamentErrors.TeamNotFound);
        if (await db.Set<SeasonTeam>().AnyAsync(x => x.SeasonId == seasonId && x.TeamId == teamId, ct)) throw new ConflictException(TournamentErrors.TeamAlreadyInSeason);
        db.Set<SeasonTeam>().Add(new SeasonTeam { SeasonId = seasonId, TeamId = teamId, Seed = seed, AddedAt = clock.UtcNow });
        audit.Log(AuditActions.TournamentConfiguration, nameof(SeasonTeam), $"{seasonId}:{teamId}", newValue: new { seasonId, teamId, seed }, scope: new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
    }

    public async Task UpdateSeasonTeamSeedAsync(Guid seasonId, Guid teamId, int? seed, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        var st = await db.Set<SeasonTeam>().FirstOrDefaultAsync(x => x.SeasonId == seasonId && x.TeamId == teamId, ct)
                 ?? throw new NotFoundException(TournamentErrors.TeamNotInSeason);
        audit.Log(AuditActions.TournamentConfiguration, nameof(SeasonTeam), $"{seasonId}:{teamId}", new { st.Seed }, new { Seed = seed }, scope: new AuditScope(s.TournamentId));
        st.Seed = seed;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>A team can only leave a season while it has no roster history in it.</summary>
    public async Task RemoveSeasonTeamAsync(Guid seasonId, Guid teamId, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        var s = await FindSeasonAsync(seasonId, ct);
        var st = await db.Set<SeasonTeam>().FirstOrDefaultAsync(x => x.SeasonId == seasonId && x.TeamId == teamId, ct)
                 ?? throw new NotFoundException(TournamentErrors.TeamNotInSeason);
        if (await db.Set<RosterEntry>().AnyAsync(r => r.SeasonId == seasonId && r.TeamId == teamId, ct))
            throw new BusinessRuleException(TournamentErrors.TeamHasSeasonHistory);
        db.Set<SeasonTeam>().Remove(st);
        audit.Log(AuditActions.TournamentConfiguration, nameof(SeasonTeam), $"{seasonId}:{teamId}", new { seasonId, teamId }, null, reason, new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Stages & groups
    public async Task<IReadOnlyList<StageDto>> ListStagesAsync(Guid seasonId, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        await EnsureCanViewTournamentAsync(s.TournamentId, ct);
        var stages = await db.Set<Stage>().AsNoTracking().Where(x => x.SeasonId == seasonId).OrderBy(x => x.Order).ToListAsync(ct);
        return stages.Select(ToDto).ToList();
    }

    public async Task<StageDto> CreateStageAsync(Guid seasonId, StageRequest r, CancellationToken ct)
    {
        var s = await FindSeasonAsync(seasonId, ct);
        var stage = new Stage { SeasonId = seasonId, Name = Guard.NotBlank(r.Name, "name", 200), Type = r.Type, Order = r.Order };
        db.Set<Stage>().Add(stage);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Stage), stage.Id, newValue: ToDto(stage), scope: new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(stage);
    }

    public async Task<StageDto> UpdateStageAsync(Guid stageId, StageRequest r, CancellationToken ct)
    {
        var stage = await db.Set<Stage>().FirstOrDefaultAsync(x => x.Id == stageId, ct) ?? throw new NotFoundException(TournamentErrors.StageNotFound);
        var s = await FindSeasonAsync(stage.SeasonId, ct);
        var old = ToDto(stage);
        stage.Name = Guard.NotBlank(r.Name, "name", 200);
        stage.Type = r.Type;
        stage.Order = r.Order;
        audit.Log(AuditActions.TournamentConfiguration, nameof(Stage), stage.Id, old, ToDto(stage), scope: new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(stage);
    }

    public async Task<StageDto> UpdateStageSettingsAsync(Guid stageId, SettingsUpdateRequest r, CancellationToken ct)
    {
        var reason = Guard.Reason(r.Reason);
        var stage = await db.Set<Stage>().FirstOrDefaultAsync(x => x.Id == stageId, ct) ?? throw new NotFoundException(TournamentErrors.StageNotFound);
        var s = await FindSeasonAsync(stage.SeasonId, ct);
        await ValidateOverrideAsync(stage.SeasonId, stageId, r.Settings, ct);
        var old = stage.SettingsJson;
        stage.SettingsJson = r.Settings is null ? null : SettingsJson.Serialize(r.Settings);
        audit.Log(AuditActions.TournamentConfiguration, "StageSettings", stage.Id, old, stage.SettingsJson, reason, new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return ToDto(stage);
    }

    public async Task<IReadOnlyList<GroupDto>> ListGroupsAsync(Guid stageId, CancellationToken ct)
    {
        var groups = await db.Set<Group>().AsNoTracking().Where(g => g.StageId == stageId).OrderBy(g => g.Order).ToListAsync(ct);
        var ids = groups.Select(g => g.Id).ToList();
        var members = await db.Set<GroupTeam>().AsNoTracking().Where(m => ids.Contains(m.GroupId)).ToListAsync(ct);
        return groups.Select(g => new GroupDto(g.Id, g.StageId, g.Name, g.Order,
            members.Where(m => m.GroupId == g.Id).OrderBy(m => m.Seed).Select(m => m.TeamId).ToList())).ToList();
    }

    public async Task<GroupDto> CreateGroupAsync(Guid stageId, GroupRequest r, CancellationToken ct)
    {
        var stage = await db.Set<Stage>().FirstOrDefaultAsync(x => x.Id == stageId, ct) ?? throw new NotFoundException(TournamentErrors.StageNotFound);
        var s = await FindSeasonAsync(stage.SeasonId, ct);
        var g = new Group { StageId = stageId, Name = Guard.NotBlank(r.Name, "name", 100), Order = r.Order };
        db.Set<Group>().Add(g);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Group), g.Id, newValue: new { g.Name, g.Order, stageId }, scope: new AuditScope(s.TournamentId));
        await db.SaveChangesAsync(ct);
        return new GroupDto(g.Id, stageId, g.Name, g.Order, []);
    }

    /// <summary>Manual group assignment (§8 "Chia bảng thủ công").</summary>
    public async Task SetGroupTeamsAsync(Guid groupId, IReadOnlyList<Guid> teamIds, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        var group = await db.Set<Group>().FirstOrDefaultAsync(x => x.Id == groupId, ct) ?? throw new NotFoundException(TournamentErrors.GroupNotFound);
        var stage = await db.Set<Stage>().FirstAsync(x => x.Id == group.StageId, ct);
        var season = await FindSeasonAsync(stage.SeasonId, ct);
        var seasonTeams = await db.Set<SeasonTeam>().Where(x => x.SeasonId == season.Id).Select(x => x.TeamId).ToListAsync(ct);
        if (teamIds.Any(t => !seasonTeams.Contains(t))) throw new BusinessRuleException(TournamentErrors.TeamNotInSeason);
        var existing = await db.Set<GroupTeam>().Where(x => x.GroupId == groupId).ToListAsync(ct);
        var old = existing.Select(x => x.TeamId).ToList();
        db.Set<GroupTeam>().RemoveRange(existing);
        var seed = 1;
        foreach (var teamId in teamIds.Distinct()) db.Set<GroupTeam>().Add(new GroupTeam { GroupId = groupId, TeamId = teamId, Seed = seed++ });
        audit.Log(AuditActions.TournamentConfiguration, "GroupTeams", groupId, old, teamIds, reason, new AuditScope(season.TournamentId));
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Referee assignment
    public async Task<IReadOnlyList<RefereeDto>> ListRefereesAsync(Guid tournamentId, CancellationToken ct) =>
        await (from a in db.Set<RefereeAssignment>().AsNoTracking()
               join u in db.Set<User>().AsNoTracking() on a.UserId equals u.Id
               where a.TournamentId == tournamentId
               orderby u.DisplayName
               select new RefereeDto(u.Id, u.UserName, u.DisplayName, a.AssignedAt)).ToListAsync(ct);

    public async Task AssignRefereeAsync(Guid tournamentId, Guid userId, CancellationToken ct)
    {
        await FindTournamentAsync(tournamentId, ct);
        var user = await db.Set<User>().FirstOrDefaultAsync(u => u.Id == userId, ct);
        if (user is null || user.Roles.All(r => r.Role != Roles.Referee)) throw new BusinessRuleException(TournamentErrors.UserNotReferee);
        if (await db.Set<RefereeAssignment>().AnyAsync(a => a.TournamentId == tournamentId && a.UserId == userId, ct)) return;
        db.Set<RefereeAssignment>().Add(new RefereeAssignment { TournamentId = tournamentId, UserId = userId, AssignedAt = clock.UtcNow, AssignedBy = currentUser.UserId });
        audit.Log(AuditActions.TournamentConfiguration, nameof(RefereeAssignment), $"{tournamentId}:{userId}", newValue: new { tournamentId, userId }, scope: new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
    }

    public async Task UnassignRefereeAsync(Guid tournamentId, Guid userId, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        var a = await db.Set<RefereeAssignment>().FirstOrDefaultAsync(x => x.TournamentId == tournamentId && x.UserId == userId, ct);
        if (a is null) return;
        db.Set<RefereeAssignment>().Remove(a);
        realtime.Publish(Amos.BuildingBlocks.Realtime.RealtimeSystemEvents.MatchAccessRevoked, new { userId }, Amos.BuildingBlocks.Realtime.RealtimeGroups.User(userId));
        audit.Log(AuditActions.TournamentConfiguration, nameof(RefereeAssignment), $"{tournamentId}:{userId}", new { tournamentId, userId }, null, reason, new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ System default settings
    public Task<MatchSettings> GetSystemDefaultAsync(CancellationToken ct) => settingsResolver.GetSystemDefaultAsync(ct);

    public async Task<MatchSettings> UpdateSystemDefaultAsync(MatchSettings settings, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        settings.Validate();
        var row = await db.Set<SystemDefaultSettings>().OrderBy(s => s.Id).FirstOrDefaultAsync(ct);
        var old = row?.SettingsJson;
        if (row is null) db.Set<SystemDefaultSettings>().Add(row = new SystemDefaultSettings());
        row.SettingsJson = SettingsJson.Serialize(settings);
        row.UpdatedAt = clock.UtcNow;
        row.UpdatedBy = currentUser.UserId;
        audit.Log(AuditActions.ConfigurationChanged, nameof(SystemDefaultSettings), 1, old, row.SettingsJson, reason);
        await db.SaveChangesAsync(ct);
        return settings;
    }

    public Task<MatchSettings> PreviewEffectiveSettingsAsync(Guid seasonId, Guid? stageId, CancellationToken ct) =>
        settingsResolver.ResolveAsync(seasonId, stageId, null, ct);

    // ------------------------------------------------------------------ helpers
    public async Task EnsureCanViewTournamentAsync(Guid tournamentId, CancellationToken ct)
    {
        if (currentUser.IsLeadOrAdmin() || !currentUser.IsInRole(Roles.Referee)) return;
        var userId = currentUser.RequireUserId();
        if (!await db.Set<RefereeAssignment>().AnyAsync(a => a.TournamentId == tournamentId && a.UserId == userId, ct))
            throw new ForbiddenException(TournamentErrors.RefereeNotAssigned);
    }

    private async Task ValidateOverrideAsync(Guid seasonId, Guid? stageId, SettingsOverride? o, CancellationToken ct)
    {
        if (o is null) return;
        var merged = await settingsResolver.ResolveAsync(seasonId, stageId, o, ct, skipLevel: stageId is null ? "season" : "stage");
        merged.Validate();
    }

    private static void ValidateDates(DateOnly? start, DateOnly? end)
    {
        if (start is { } s && end is { } e && s > e) throw new ValidationException(TournamentErrors.SeasonDatesInvalid);
    }

    private async Task<Tournament> FindTournamentAsync(Guid id, CancellationToken ct) =>
        await db.Set<Tournament>().FirstOrDefaultAsync(t => t.Id == id, ct) ?? throw new NotFoundException(TournamentErrors.TournamentNotFound);

    private async Task<Season> FindSeasonAsync(Guid id, CancellationToken ct) =>
        await db.Set<Season>().FirstOrDefaultAsync(s => s.Id == id, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);

    private static TournamentDto ToDto(Tournament t) => new(t.Id, t.Code, t.Name, t.ShortName, t.LogoPath, t.Description, t.Status.ToString(), t.CreatedAt,
        t.ReportLogoPath, t.ReportTitle, t.ReplacementNote);
    private static SeasonDto ToDto(Season s) => new(s.Id, s.TournamentId, s.Code, s.Name, s.StartDate, s.EndDate, s.Status.ToString(),
        s.ManagementMode.ToString(), SettingsJson.Deserialize<SettingsOverride>(s.SettingsJson));
    private static StageDto ToDto(Stage s) => new(s.Id, s.SeasonId, s.Name, s.Type.ToString(), s.Order, s.IsDefault, SettingsJson.Deserialize<SettingsOverride>(s.SettingsJson));
}
