using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments;

namespace Amos.Modules.Matches.Application;

/// <summary>A strategy-room machine on the referee desk: which team of this match it signs in as (ADR-047).</summary>
/// <remarks><c>Online</c>: a team session on the machine is connected. <c>AppOpen</c>: the app is running (polled recently),
/// also while no team is assigned. <c>WindowState</c>: what the open app reports (locked, reminding, shown, minimized,
/// hidden).</remarks>
public sealed record StrategyRoomDto(Guid DeviceId, string Code, string Name, string? Room, bool Online, bool AppOpen, DateTime? LastConnectedAt,
    Guid? TeamId, bool AssignedElsewhere, string? AssignedTo, DateTime? AssignedAt, string? WindowState);

public sealed record AssignStrategyRoomRequest(Guid? TeamId);

/// <summary><c>release</c> (unlock) or <c>hide</c> (unlock and hide the window).</summary>
public sealed record StrategyRoomCommandRequest(string Action);

/// <summary>
/// Referee desk: assigns the strategy-room machines (AMOS Team Desktop) to the teams of a match. The machine then signs
/// in as the team account without a password; reassigning ends its session; completion/reset clears it (ADR-047).
/// </summary>
public sealed class StrategyRoomService(
    AmosDbContext db,
    MatchAccess access,
    IStrategyRoomDevices devices,
    IUserDirectory users,
    ITournamentDirectory tournaments)
{
    public async Task<IReadOnlyList<StrategyRoomDto>> ListAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var teamByAccount = teams.Values.Where(t => t.AccountUserId is not null).ToDictionary(t => t.AccountUserId!.Value, t => t.Id);
        var list = await devices.ListAsync(ct);
        var others = list.Where(d => d.AssignedUserId is { } u && !teamByAccount.ContainsKey(u)).Select(d => d.AssignedUserId!.Value).Distinct().ToList();
        var names = others.Count == 0 ? [] : (await users.FindManyAsync(others, ct)).ToDictionary(u => u.Id, u => u.DisplayName);
        return list.Select(d =>
        {
            Guid? teamId = d.AssignedUserId is { } u && teamByAccount.TryGetValue(u, out var t) ? t : null;
            var elsewhere = d.AssignedUserId is not null && teamId is null;
            return new StrategyRoomDto(d.Id, d.Code, d.Name, d.Room, d.Online, d.AppOpen || d.Online, d.LastConnectedAt, teamId, elsewhere,
                elsewhere ? names.GetValueOrDefault(d.AssignedUserId!.Value) : null, d.AssignedAt, d.WindowState);
        }).ToList();
    }

    public async Task AssignAsync(Guid matchId, Guid deviceId, AssignStrategyRoomRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (r.TeamId is null)
        {
            await devices.AssignAsync(deviceId, null, null, ct);
        }
        else
        {
            if (r.TeamId != match.TeamAId && r.TeamId != match.TeamBId) throw new ValidationException(MatchErrors.TeamNotInMatch);
            if (match.Status is MatchStatus.Completed or MatchStatus.Cancelled) throw new BusinessRuleException(MatchErrors.InvalidState);
            var team = await tournaments.GetTeamAsync(r.TeamId.Value, ct);
            if (team?.AccountUserId is not { } account) throw new BusinessRuleException(MatchErrors.TeamAccountMissing);
            await devices.AssignAsync(deviceId, account, match.Id, ct);
        }
        await db.SaveChangesAsync(ct);
    }

    public async Task SendCommandAsync(Guid matchId, Guid deviceId, StrategyRoomCommandRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        await devices.SendCommandAsync(deviceId, r.Action ?? string.Empty, ct);
        await db.SaveChangesAsync(ct);
    }

    public async Task<DesktopPolicyDto> GetPolicyAsync(Guid matchId, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        return await devices.GetPolicyAsync(ct);
    }

    public async Task<DesktopPolicyDto> SetPolicyAsync(Guid matchId, SetDesktopPolicyRequest r, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(matchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        return await devices.SetPolicyAsync(r, ct);
    }
}
