using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Tournaments.Application;

public sealed record TeamRequest(string Code, string FullName, string ShortName, string? CountryRegion, string? Description, TeamStatus Status, Guid? AccountUserId);
public sealed record TeamDto(Guid Id, string Code, string FullName, string ShortName, string? LogoPath, string? CountryRegion,
    string? Description, string Status, Guid? AccountUserId, string? AccountUserName);
public sealed record TeamHistoryDto(Guid SeasonId, string SeasonName, Guid TournamentId, string TournamentName);

public sealed record PlayerRequest(string FullName, string InGameName, DateOnly? DateOfBirth, string? Nationality,
    PlayerPosition? PrimaryPosition, PlayerPosition? SecondaryPosition, PlayerStatus Status);
public sealed record PlayerDto(Guid Id, string FullName, string InGameName, string? AvatarPath, DateOnly? DateOfBirth, string? Nationality,
    string? PrimaryPosition, string? SecondaryPosition, Guid? CurrentTeamId, string? CurrentTeamName, string Status);

public sealed record RosterAddRequest(Guid TeamId, Guid PlayerId, RosterMemberType? MemberType);
public sealed record RosterUpdateRequest(RosterMemberType? MemberType, bool IsEligible, string? EligibilityNote, string Reason);
public sealed record RosterEntryDto(Guid Id, Guid SeasonId, Guid TeamId, Guid PlayerId, string InGameName, string FullName,
    string? MemberType, bool IsEligible, string? EligibilityNote, string? PrimaryPosition, DateTime AddedAt, DateTime? RemovedAt, string? RemovedReason, bool IsSuspended);

public sealed record TransferRequest(Guid PlayerId, Guid? NewTeamId, TransferType TransferType, DateOnly? JoinedDate, DateOnly? LeftDate,
    DateOnly? ContractStartDate, DateOnly? ContractEndDate, DateOnly? LoanStartDate, DateOnly? LoanEndDate, string? Notes);
public sealed record TransferDto(Guid Id, Guid PlayerId, string PlayerName, Guid? PreviousTeamId, string? PreviousTeamName, Guid? NewTeamId, string? NewTeamName,
    string TransferType, DateOnly? JoinedDate, DateOnly? LeftDate, DateOnly? ContractStartDate, DateOnly? ContractEndDate,
    DateOnly? LoanStartDate, DateOnly? LoanEndDate, string? Notes, Guid? CreatedBy, DateTime CreatedAt);

/// <summary>Teams, players, season rosters and transfers (§11–§13).</summary>
public sealed class ParticipantService(
    AmosDbContext db,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock,
    IParticipantSuspensionChecker suspensions,
    Amos.BuildingBlocks.Realtime.IRealtimePublisher realtime)
{
    // ------------------------------------------------------------------ Teams
    public async Task<PagedResult<TeamDto>> ListTeamsAsync(string? search, PageQuery page, CancellationToken ct)
    {
        var q = from t in db.Set<Team>().AsNoTracking()
                join u in db.Set<User>().AsNoTracking() on t.AccountUserId equals u.Id into us
                from u in us.DefaultIfEmpty()
                select new { t, AccountUserName = u != null ? u.UserName : null };
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            q = q.Where(x => x.t.Code.Contains(s) || x.t.FullName.Contains(s) || x.t.ShortName.Contains(s));
        }
        var total = await q.CountAsync(ct);
        var sort = SortMap.For(q, x => x.OrderBy(r => r.t.ShortName), x => x.ThenBy(r => r.t.Id))
            .Add("team", r => r.t.ShortName).Add("code", r => r.t.Code).Add("country", r => r.t.CountryRegion)
            .Add("account", r => r.AccountUserName).Add("status", r => r.t.Status);
        var rows = await sort.Apply(q, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<TeamDto>(rows.Select(x => ToDto(x.t, x.AccountUserName)).ToList(), page.SafePage, page.SafePageSize, total);
    }

    public async Task<TeamDto> GetTeamAsync(Guid id, CancellationToken ct)
    {
        var t = await FindTeamAsync(id, ct);
        return ToDto(t, await AccountNameAsync(t.AccountUserId, ct));
    }

    public async Task<IReadOnlyList<TeamHistoryDto>> GetTeamHistoryAsync(Guid id, CancellationToken ct) =>
        await (from st in db.Set<SeasonTeam>().AsNoTracking()
               join s in db.Set<Season>().AsNoTracking() on st.SeasonId equals s.Id
               join t in db.Set<Tournament>().AsNoTracking() on s.TournamentId equals t.Id
               where st.TeamId == id
               orderby s.StartDate descending
               select new TeamHistoryDto(s.Id, s.Name, t.Id, t.Name)).ToListAsync(ct);

    public async Task<TeamDto> CreateTeamAsync(TeamRequest r, CancellationToken ct)
    {
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (await db.Set<Team>().AnyAsync(t => t.Code == code, ct)) throw new ConflictException(TournamentErrors.TeamCodeTaken);
        var team = new Team { Code = code };
        await ApplyTeamAsync(team, r, ct);
        db.Set<Team>().Add(team);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Team), team.Id, newValue: ToDto(team, null));
        await db.SaveChangesAsync(ct);
        return ToDto(team, await AccountNameAsync(team.AccountUserId, ct));
    }

    /// <summary>
    /// Name/logo changes never rewrite history: matches keep a team snapshot taken at Prepare Match (§11).
    /// </summary>
    public async Task<TeamDto> UpdateTeamAsync(Guid id, TeamRequest r, CancellationToken ct)
    {
        var team = await FindTeamAsync(id, ct);
        var old = ToDto(team, null);
        var code = Guard.NotBlank(r.Code, "code", 32).ToUpperInvariant();
        if (code != team.Code && await db.Set<Team>().AnyAsync(t => t.Code == code, ct)) throw new ConflictException(TournamentErrors.TeamCodeTaken);
        team.Code = code;
        await ApplyTeamAsync(team, r, ct);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Team), team.Id, old, ToDto(team, null));
        await db.SaveChangesAsync(ct);
        return ToDto(team, await AccountNameAsync(team.AccountUserId, ct));
    }

    public async Task SetTeamLogoAsync(Guid id, string? path, CancellationToken ct)
    {
        var team = await FindTeamAsync(id, ct);
        audit.Log(AuditActions.TournamentConfiguration, nameof(Team), team.Id, new { team.LogoPath }, new { LogoPath = path });
        team.LogoPath = path;
        await db.SaveChangesAsync(ct);
    }

    private async Task ApplyTeamAsync(Team team, TeamRequest r, CancellationToken ct)
    {
        team.FullName = Guard.NotBlank(r.FullName, "fullName", 200);
        team.ShortName = Guard.NotBlank(r.ShortName, "shortName", 32);
        team.CountryRegion = Guard.Optional(r.CountryRegion, "countryRegion", 64);
        team.Description = Guard.Optional(r.Description, "description", 4000);
        team.Status = r.Status;
        if (r.AccountUserId != team.AccountUserId)
        {
            if (r.AccountUserId is { } uid)
            {
                var user = await db.Set<User>().FirstOrDefaultAsync(u => u.Id == uid, ct);
                if (user is null || user.Roles.All(x => x.Role != Roles.Team)) throw new BusinessRuleException(TournamentErrors.TeamAccountInvalid);
                if (await db.Set<Team>().AnyAsync(t => t.AccountUserId == uid && t.Id != team.Id, ct)) throw new ConflictException(TournamentErrors.TeamAccountInUse);
            }
            if (team.AccountUserId is { } previousAccount)
                realtime.Publish(Amos.BuildingBlocks.Realtime.RealtimeSystemEvents.MatchAccessRevoked, new { userId = previousAccount },
                    Amos.BuildingBlocks.Realtime.RealtimeGroups.User(previousAccount));
            team.AccountUserId = r.AccountUserId;
        }
    }

    // ------------------------------------------------------------------ Players
    public async Task<PagedResult<PlayerDto>> ListPlayersAsync(string? search, Guid? teamId, PageQuery page, CancellationToken ct)
    {
        var q = from p in db.Set<Player>().AsNoTracking()
                join t in db.Set<Team>().AsNoTracking() on p.CurrentTeamId equals t.Id into ts
                from t in ts.DefaultIfEmpty()
                select new { p, TeamName = t != null ? t.ShortName : null };
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim();
            q = q.Where(x => x.p.InGameName.Contains(s) || x.p.FullName.Contains(s));
        }
        if (teamId is { } tid) q = q.Where(x => x.p.CurrentTeamId == tid);
        var total = await q.CountAsync(ct);
        var sort = SortMap.For(q, x => x.OrderBy(r => r.p.InGameName), x => x.ThenBy(r => r.p.Id))
            .Add("player", r => r.p.InGameName).Add("positions", r => r.p.PrimaryPosition).Add("team", r => r.TeamName)
            .Add("nationality", r => r.p.Nationality).Add("status", r => r.p.Status);
        var rows = await sort.Apply(q, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<PlayerDto>(rows.Select(x => ToDto(x.p, x.TeamName)).ToList(), page.SafePage, page.SafePageSize, total);
    }

    public async Task<PlayerDto> GetPlayerAsync(Guid id, CancellationToken ct)
    {
        var p = await FindPlayerAsync(id, ct);
        return ToDto(p, await TeamNameAsync(p.CurrentTeamId, ct));
    }

    public async Task<PlayerDto> CreatePlayerAsync(PlayerRequest r, CancellationToken ct)
    {
        var p = new Player();
        ApplyPlayer(p, r);
        db.Set<Player>().Add(p);
        audit.Log(AuditActions.RosterModification, nameof(Player), p.Id, newValue: ToDto(p, null));
        await db.SaveChangesAsync(ct);
        return ToDto(p, null);
    }

    public async Task<PlayerDto> UpdatePlayerAsync(Guid id, PlayerRequest r, CancellationToken ct)
    {
        var p = await FindPlayerAsync(id, ct);
        var old = ToDto(p, null);
        ApplyPlayer(p, r);
        audit.Log(AuditActions.RosterModification, nameof(Player), p.Id, old, ToDto(p, null));
        await db.SaveChangesAsync(ct);
        return ToDto(p, await TeamNameAsync(p.CurrentTeamId, ct));
    }

    public async Task SetPlayerAvatarAsync(Guid id, string? path, CancellationToken ct)
    {
        var p = await FindPlayerAsync(id, ct);
        audit.Log(AuditActions.RosterModification, nameof(Player), p.Id, new { p.AvatarPath }, new { AvatarPath = path });
        p.AvatarPath = path;
        await db.SaveChangesAsync(ct);
    }

    private static void ApplyPlayer(Player p, PlayerRequest r)
    {
        p.FullName = Guard.NotBlank(r.FullName, "fullName", 200);
        p.InGameName = Guard.NotBlank(r.InGameName, "inGameName", 64);
        p.DateOfBirth = r.DateOfBirth;
        p.Nationality = Guard.Optional(r.Nationality, "nationality", 64);
        p.PrimaryPosition = r.PrimaryPosition;
        p.SecondaryPosition = r.SecondaryPosition;
        p.Status = r.Status;
    }

    // ------------------------------------------------------------------ Rosters
    public async Task<IReadOnlyList<RosterEntryDto>> ListRosterAsync(Guid seasonId, Guid? teamId, bool includeRemoved, CancellationToken ct)
    {
        var q = from r in db.Set<RosterEntry>().AsNoTracking()
                join p in db.Set<Player>().AsNoTracking() on r.PlayerId equals p.Id
                where r.SeasonId == seasonId
                select new { r, p };
        if (teamId is { } tid) q = q.Where(x => x.r.TeamId == tid);
        if (!includeRemoved) q = q.Where(x => x.r.RemovedAt == null);
        var rows = await q.OrderBy(x => x.r.TeamId).ThenBy(x => x.p.InGameName).ToListAsync(ct);
        var suspended = await suspensions.GetSuspendedPlayerIdsAsync(seasonId, rows.Select(x => x.p.Id).ToList(), clock.UtcNow, ct);
        return rows.Select(x => new RosterEntryDto(x.r.Id, x.r.SeasonId, x.r.TeamId, x.p.Id, x.p.InGameName, x.p.FullName,
            x.r.MemberType?.ToString(), x.r.IsEligible, x.r.EligibilityNote, x.p.PrimaryPosition?.ToString(), x.r.AddedAt, x.r.RemovedAt,
            x.r.RemovedReason, suspended.Contains(x.p.Id))).ToList();
    }

    /// <summary>No member limit and no automatic lock when the season starts (§12.1).</summary>
    public async Task<RosterEntryDto> AddRosterEntryAsync(Guid seasonId, RosterAddRequest r, CancellationToken ct)
    {
        var season = await db.Set<Season>().FirstOrDefaultAsync(s => s.Id == seasonId, ct) ?? throw new NotFoundException(TournamentErrors.SeasonNotFound);
        if (!await db.Set<SeasonTeam>().AnyAsync(x => x.SeasonId == seasonId && x.TeamId == r.TeamId, ct)) throw new BusinessRuleException(TournamentErrors.TeamNotInSeason);
        var player = await FindPlayerAsync(r.PlayerId, ct);
        if (await db.Set<RosterEntry>().AnyAsync(x => x.SeasonId == seasonId && x.PlayerId == r.PlayerId && x.RemovedAt == null, ct))
            throw new ConflictException(TournamentErrors.PlayerAlreadyInSeasonRoster);
        var entry = new RosterEntry
        {
            SeasonId = seasonId,
            TeamId = r.TeamId,
            PlayerId = r.PlayerId,
            MemberType = r.MemberType,
            AddedAt = clock.UtcNow,
            AddedBy = currentUser.UserId,
        };
        db.Set<RosterEntry>().Add(entry);
        audit.Log(AuditActions.RosterModification, nameof(RosterEntry), entry.Id, newValue: new { seasonId, r.TeamId, r.PlayerId, r.MemberType }, scope: new AuditScope(season.TournamentId));
        if (player.CurrentTeamId is null)
        {
            // A free player registered for a team joins that team (Current Team, §12) – recorded as a Join transfer (§13).
            // A player who already belongs to another team keeps it: changing teams stays an explicit transfer.
            var join = new PlayerTransfer
            {
                PlayerId = player.Id,
                PreviousTeamId = null,
                NewTeamId = r.TeamId,
                TransferType = TransferType.Join,
                JoinedDate = DateOnly.FromDateTime(clock.UtcNow),
                Notes = $"Registered in the {season.Code} roster",
                CreatedBy = currentUser.UserId,
            };
            player.CurrentTeamId = r.TeamId;
            db.Set<PlayerTransfer>().Add(join);
            audit.Log(AuditActions.PlayerTransfer, nameof(PlayerTransfer), join.Id, new { teamId = (Guid?)null }, new { teamId = r.TeamId, TransferType = TransferType.Join },
                scope: new AuditScope(season.TournamentId));
        }
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.IsUniqueViolation())
        {
            throw new ConflictException(TournamentErrors.PlayerAlreadyInSeasonRoster);
        }
        return new RosterEntryDto(entry.Id, seasonId, r.TeamId, player.Id, player.InGameName, player.FullName, r.MemberType?.ToString(),
            true, null, player.PrimaryPosition?.ToString(), entry.AddedAt, null, null, false);
    }

    public async Task UpdateRosterEntryAsync(Guid entryId, RosterUpdateRequest r, CancellationToken ct)
    {
        var reason = Guard.Reason(r.Reason);
        var entry = await db.Set<RosterEntry>().FirstOrDefaultAsync(x => x.Id == entryId, ct) ?? throw new NotFoundException(TournamentErrors.RosterEntryNotFound);
        var season = await db.Set<Season>().FirstAsync(s => s.Id == entry.SeasonId, ct);
        var old = new { entry.MemberType, entry.IsEligible, entry.EligibilityNote };
        entry.MemberType = r.MemberType;
        entry.IsEligible = r.IsEligible;
        entry.EligibilityNote = Guard.Optional(r.EligibilityNote, "eligibilityNote", 1000);
        audit.Log(AuditActions.RosterModification, nameof(RosterEntry), entry.Id, old, new { entry.MemberType, entry.IsEligible, entry.EligibilityNote }, reason, new AuditScope(season.TournamentId));
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Removal keeps the row (history); lineups already played are untouched (§12, §46).</summary>
    public async Task RemoveRosterEntryAsync(Guid entryId, string reason, CancellationToken ct)
    {
        reason = Guard.Reason(reason);
        var entry = await db.Set<RosterEntry>().FirstOrDefaultAsync(x => x.Id == entryId, ct) ?? throw new NotFoundException(TournamentErrors.RosterEntryNotFound);
        if (entry.RemovedAt is not null) return;
        var season = await db.Set<Season>().FirstAsync(s => s.Id == entry.SeasonId, ct);
        entry.RemovedAt = clock.UtcNow;
        entry.RemovedBy = currentUser.UserId;
        entry.RemovedReason = reason;
        audit.Log(AuditActions.RosterModification, nameof(RosterEntry), entry.Id, new { removed = false }, new { removed = true }, reason, new AuditScope(season.TournamentId));
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ Transfers
    public async Task<IReadOnlyList<TransferDto>> ListTransfersAsync(Guid? playerId, Guid? teamId, CancellationToken ct)
    {
        var q = db.Set<PlayerTransfer>().AsNoTracking();
        if (playerId is { } pid) q = q.Where(t => t.PlayerId == pid);
        if (teamId is { } tid) q = q.Where(t => t.PreviousTeamId == tid || t.NewTeamId == tid);
        var transfers = await q.OrderByDescending(t => t.CreatedAt).Take(500).ToListAsync(ct);
        var playerIds = transfers.Select(t => t.PlayerId).Distinct().ToList();
        var teamIds = transfers.SelectMany(t => new[] { t.PreviousTeamId, t.NewTeamId }).Where(x => x.HasValue).Select(x => x!.Value).Distinct().ToList();
        var players = await db.Set<Player>().AsNoTracking().Where(p => playerIds.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => p.InGameName, ct);
        var teams = await db.Set<Team>().AsNoTracking().Where(t => teamIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => t.ShortName, ct);
        return transfers.Select(t => new TransferDto(t.Id, t.PlayerId, players.GetValueOrDefault(t.PlayerId, "?"),
            t.PreviousTeamId, t.PreviousTeamId is { } p ? teams.GetValueOrDefault(p) : null,
            t.NewTeamId, t.NewTeamId is { } n ? teams.GetValueOrDefault(n) : null, t.TransferType.ToString(),
            t.JoinedDate, t.LeftDate, t.ContractStartDate, t.ContractEndDate, t.LoanStartDate, t.LoanEndDate, t.Notes, t.CreatedBy, t.CreatedAt)).ToList();
    }

    /// <summary>
    /// Records a transfer and updates the player's current team. Never edits rosters or historical
    /// lineups (§13): roster changes are a separate, explicit action.
    /// </summary>
    public async Task<TransferDto> RecordTransferAsync(TransferRequest r, CancellationToken ct)
    {
        var player = await FindPlayerAsync(r.PlayerId, ct);
        var needsNewTeam = r.TransferType is TransferType.Join or TransferType.Transfer or TransferType.Loan;
        var clearsTeam = r.TransferType is TransferType.Leave or TransferType.FreeAgent;
        if (needsNewTeam && r.NewTeamId is null) throw new BusinessRuleException(TournamentErrors.TransferInvalid);
        if (clearsTeam && r.NewTeamId is not null) throw new BusinessRuleException(TournamentErrors.TransferInvalid);
        if (r.NewTeamId is { } nt && !await db.Set<Team>().AnyAsync(t => t.Id == nt, ct)) throw new NotFoundException(TournamentErrors.TeamNotFound);
        if (r.NewTeamId is not null && r.NewTeamId == player.CurrentTeamId && r.TransferType != TransferType.LoanEnd) throw new BusinessRuleException(TournamentErrors.TransferInvalid);
        if ((r.ContractStartDate, r.ContractEndDate) is ({ } cs, { } ce) && cs > ce) throw new ValidationException(TournamentErrors.TransferInvalid);
        if ((r.LoanStartDate, r.LoanEndDate) is ({ } ls, { } le) && ls > le) throw new ValidationException(TournamentErrors.TransferInvalid);

        var transfer = new PlayerTransfer
        {
            PlayerId = player.Id,
            PreviousTeamId = player.CurrentTeamId,
            NewTeamId = r.NewTeamId,
            TransferType = r.TransferType,
            JoinedDate = r.JoinedDate,
            LeftDate = r.LeftDate,
            ContractStartDate = r.ContractStartDate,
            ContractEndDate = r.ContractEndDate,
            LoanStartDate = r.LoanStartDate,
            LoanEndDate = r.LoanEndDate,
            Notes = Guard.Optional(r.Notes, "notes", 2000),
            CreatedBy = currentUser.UserId,
        };
        player.CurrentTeamId = r.NewTeamId;
        db.Set<PlayerTransfer>().Add(transfer);
        audit.Log(AuditActions.PlayerTransfer, nameof(PlayerTransfer), transfer.Id, new { teamId = transfer.PreviousTeamId }, new { teamId = transfer.NewTeamId, r.TransferType });
        await db.SaveChangesAsync(ct);
        return (await ListTransfersAsync(player.Id, null, ct)).First(t => t.Id == transfer.Id);
    }

    // ------------------------------------------------------------------ helpers
    private async Task<Team> FindTeamAsync(Guid id, CancellationToken ct) =>
        await db.Set<Team>().FirstOrDefaultAsync(t => t.Id == id, ct) ?? throw new NotFoundException(TournamentErrors.TeamNotFound);

    private async Task<Player> FindPlayerAsync(Guid id, CancellationToken ct) =>
        await db.Set<Player>().FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw new NotFoundException(TournamentErrors.PlayerNotFound);

    private async Task<string?> AccountNameAsync(Guid? userId, CancellationToken ct) =>
        userId is { } id ? await db.Set<User>().Where(u => u.Id == id).Select(u => u.UserName).FirstOrDefaultAsync(ct) : null;

    private async Task<string?> TeamNameAsync(Guid? teamId, CancellationToken ct) =>
        teamId is { } id ? await db.Set<Team>().Where(t => t.Id == id).Select(t => t.ShortName).FirstOrDefaultAsync(ct) : null;

    private static TeamDto ToDto(Team t, string? accountName) => new(t.Id, t.Code, t.FullName, t.ShortName, t.LogoPath, t.CountryRegion,
        t.Description, t.Status.ToString(), t.AccountUserId, accountName);

    private static PlayerDto ToDto(Player p, string? teamName) => new(p.Id, p.FullName, p.InGameName, p.AvatarPath, p.DateOfBirth, p.Nationality,
        p.PrimaryPosition?.ToString(), p.SecondaryPosition?.ToString(), p.CurrentTeamId, teamName, p.Status.ToString());
}
