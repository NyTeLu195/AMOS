using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Discipline.Contracts;
using Amos.Modules.Discipline.Domain;
using Amos.Modules.Identity.Application;
using Amos.Modules.Matches.Application;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Discipline.Application;

public sealed record PenaltyRequest(Guid SeasonId, Guid? ViolationId, PenaltyType PenaltyType, PenaltyTargetType TargetType, Guid TargetId, string Scope,
    PenaltyParameters? Parameters, string Reason, DateTime? EffectiveAt, DateTime? ExpiredAt);
public sealed record PenaltyDecisionRequest(string? Notes, PenaltyParameters? Parameters);
public sealed record PenaltyEditRequest(PenaltyParameters Parameters, DateTime? ExpiredAt, string Reason);
public sealed record PenaltyDto(Guid Id, Guid TournamentId, Guid SeasonId, Guid? ViolationId, string PenaltyType, string TargetType, Guid TargetId, string Scope,
    PenaltyParameters Parameters, string Reason, DateTime EffectiveAt, DateTime? ExpiredAt, Guid RequestedBy, DateTime RequestedAt, Guid? IssuedBy, Guid? ApprovedBy,
    DateTime? DecidedAt, string? ReviewNotes, string Status, Guid? RevokedBy, DateTime? RevokedAt, string? RevokedReason, bool ResultEffectApplied, bool InForce);
public sealed record DisqualificationImpactDto(Guid TeamId, IReadOnlyList<object> Matches, string Policy);
public sealed record CatalogEntryDto(string PenaltyType, bool IsEnabled, PenaltyParameters? DefaultParameters, int? DefaultDurationDays);
public sealed record CatalogEntryRequest(PenaltyType PenaltyType, bool IsEnabled, PenaltyParameters? DefaultParameters, int? DefaultDurationDays, string Reason);

/// <summary>
/// Penalties (§31). Referee: Warning directly, others as Penalty Request. Referee Lead / Admin: issue directly,
/// approve/reject requests, edit, revoke (with reason). Result effects go through Matches (official result only).
/// </summary>
public sealed class PenaltyService(
    AmosDbContext db,
    DisciplineScope scope,
    IMatchResultService matchResults,
    ITournamentDirectory tournaments,
    INotificationService notifications,
    IUserDirectory users,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    private static readonly PenaltyType[] ResultAffecting =
        [PenaltyType.GameLoss, PenaltyType.MatchLoss, PenaltyType.Forfeit, PenaltyType.Walkover, PenaltyType.Disqualification];

    public async Task<IReadOnlyList<PenaltyDto>> ListAsync(Guid? seasonId, Guid? matchId, string? status, CancellationToken ct)
    {
        if (!currentUser.HasPermission(Permissions.PenaltiesRequest) && !currentUser.HasPermission(Permissions.PenaltiesManage)) throw new ForbiddenException();
        var q = db.Set<Penalty>().AsNoTracking();
        if (seasonId is { } s) q = q.Where(p => p.SeasonId == s);
        if (matchId is { } m) q = q.Where(p => p.MatchId == m);
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<PenaltyStatus>(status, out var st)) q = q.Where(p => p.Status == st);
        var list = await q.OrderByDescending(p => p.RequestedAt).Take(500).ToListAsync(ct);
        var visible = new List<Penalty>();
        foreach (var p in list) if (await scope.CanAccessTournamentAsync(p.TournamentId, ct)) visible.Add(p);
        return visible.Select(ToDto).ToList();
    }

    /// <summary>Issue (Lead/Admin or Referee Warning) or request (Referee, other types).</summary>
    public async Task<PenaltyDto> CreateAsync(PenaltyRequest r, CancellationToken ct)
    {
        var canManage = currentUser.HasPermission(Permissions.PenaltiesManage);
        var directWarning = r.PenaltyType == PenaltyType.Warning && currentUser.HasPermission(Permissions.PenaltiesWarn);
        if (!canManage && !directWarning) currentUser.RequirePermission(Permissions.PenaltiesRequest);

        var parameters = r.Parameters ?? new PenaltyParameters();
        var tournamentId = await scope.ValidateAsync(r.SeasonId, parameters.MatchId, parameters.GameId, ct);
        await ValidateCatalogAsync(tournamentId, r.PenaltyType, ct);
        await ValidateAsync(r.SeasonId, r.PenaltyType, r.TargetType, r.TargetId, parameters, ct);
        var reason = Guard.Reason(r.Reason);
        var now = clock.UtcNow;
        if (r.ExpiredAt is { } exp && exp <= (r.EffectiveAt ?? now)) throw new ValidationException(DisciplineErrors.PenaltyParametersInvalid);

        var penalty = new Penalty
        {
            TournamentId = tournamentId, SeasonId = r.SeasonId, ViolationId = r.ViolationId, PenaltyType = r.PenaltyType, TargetType = r.TargetType,
            TargetId = r.TargetId, Scope = Guard.NotBlank(r.Scope, "scope", 32), ParametersJson = JsonSerializer.Serialize(parameters, Json.Options), Reason = reason,
            EffectiveAt = r.EffectiveAt ?? now, ExpiredAt = r.ExpiredAt, RequestedBy = currentUser.RequireUserId(), RequestedAt = now,
            MatchId = parameters.MatchId, GameId = parameters.GameId,
            Status = canManage || directWarning ? PenaltyStatus.Active : PenaltyStatus.Requested,
        };
        if (penalty.Status == PenaltyStatus.Active)
        {
            penalty.IssuedBy = currentUser.UserId;
            penalty.DecidedAt = now;
        }
        db.Set<Penalty>().Add(penalty);
        if (r.ViolationId is { } vid)
        {
            var violation = await db.Set<Violation>().FirstOrDefaultAsync(v => v.Id == vid, ct) ?? throw new NotFoundException(DisciplineErrors.ViolationNotFound);
            if (violation.SeasonId != r.SeasonId || violation.TournamentId != tournamentId) throw new BusinessRuleException(DisciplineErrors.ScopeInvalid);
            if (penalty.Status == PenaltyStatus.Active) violation.Status = ViolationStatus.PenaltyIssued;
            else if (violation.Status == ViolationStatus.Open) violation.Status = ViolationStatus.UnderReview;
        }
        audit.Log(AuditActions.Penalty, nameof(Penalty), penalty.Id, null, ToDto(penalty), reason, new AuditScope(tournamentId, penalty.MatchId, penalty.GameId));

        if (penalty.Status == PenaltyStatus.Requested)
        {
            var reviewers = (await users.UsersInRoleAsync(Roles.RefereeLead, ct)).Concat(await users.UsersInRoleAsync(Roles.Admin, ct)).Distinct().ToList();
            if (reviewers.Count > 0)
                await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.Penalty, NotificationSeverity.Important, "notifications.penalty.requested",
                    new { penaltyId = penalty.Id, type = r.PenaltyType.ToString() }, reviewers, tournamentId, penalty.MatchId), ct);
            await db.SaveChangesAsync(ct);
        }
        else
        {
            await db.InTransactionAsync(async () =>
            {
                await db.SaveChangesAsync(ct);
                await ApplyEffectsAsync(penalty, ct);
                await db.SaveChangesAsync(ct);
            }, ct);
        }
        return ToDto(penalty);
    }

    public async Task<PenaltyDto> ApproveAsync(Guid id, PenaltyDecisionRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var penalty = await GetAsync(id, ct);
        if (penalty.Status != PenaltyStatus.Requested) throw new BusinessRuleException(DisciplineErrors.PenaltyNotRequested);
        if (r.Parameters is not null)
        {
            await ValidateAsync(penalty.SeasonId, penalty.PenaltyType, penalty.TargetType, penalty.TargetId, r.Parameters, ct);
            penalty.ParametersJson = JsonSerializer.Serialize(r.Parameters, Json.Options);
        }
        penalty.Status = PenaltyStatus.Active;
        penalty.ApprovedBy = currentUser.UserId;
        penalty.IssuedBy ??= currentUser.UserId;
        penalty.DecidedAt = clock.UtcNow;
        penalty.ReviewNotes = Guard.Optional(r.Notes, "notes", 2000);
        if (penalty.ViolationId is { } vid)
        {
            var violation = await db.Set<Violation>().FirstAsync(v => v.Id == vid, ct);
            violation.Status = ViolationStatus.PenaltyIssued;
        }
        audit.Log(AuditActions.Approval, nameof(Penalty), penalty.Id, new { status = "Requested" }, new { status = "Active" }, penalty.ReviewNotes,
            new AuditScope(penalty.TournamentId, penalty.MatchId, penalty.GameId));
        await db.InTransactionAsync(async () =>
        {
            await db.SaveChangesAsync(ct);
            await ApplyEffectsAsync(penalty, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
        return ToDto(penalty);
    }

    public async Task<PenaltyDto> RejectAsync(Guid id, PenaltyDecisionRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var penalty = await GetAsync(id, ct);
        if (penalty.Status != PenaltyStatus.Requested) throw new BusinessRuleException(DisciplineErrors.PenaltyNotRequested);
        penalty.Status = PenaltyStatus.Rejected;
        penalty.DecidedAt = clock.UtcNow;
        penalty.ApprovedBy = currentUser.UserId;
        penalty.ReviewNotes = Guard.NotBlank(r.Notes, "notes", 2000);
        audit.Log(AuditActions.Approval, nameof(Penalty), penalty.Id, new { status = "Requested" }, new { status = "Rejected" }, penalty.ReviewNotes,
            new AuditScope(penalty.TournamentId, penalty.MatchId, penalty.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(penalty);
    }

    /// <summary>
    /// Edit an active decision. Parameters of result-affecting penalties cannot be edited in place
    /// (revoke and issue a new one keeps a clean, auditable history).
    /// </summary>
    public async Task<PenaltyDto> EditAsync(Guid id, PenaltyEditRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var penalty = await GetAsync(id, ct);
        await EditCoreAsync(penalty, r, ct);
        await db.SaveChangesAsync(ct);
        return ToDto(penalty);
    }

    internal async Task EditCoreAsync(Penalty penalty, PenaltyEditRequest r, CancellationToken ct)
    {
        var reason = Guard.Reason(r.Reason);
        if (penalty.Status != PenaltyStatus.Active) throw new BusinessRuleException(DisciplineErrors.PenaltyNotActive);
        if (ResultAffecting.Contains(penalty.PenaltyType)) throw new BusinessRuleException(DisciplineErrors.PenaltyEditNotAllowed);
        await ValidateAsync(penalty.SeasonId, penalty.PenaltyType, penalty.TargetType, penalty.TargetId, r.Parameters, ct);
        var old = ToDto(penalty);
        penalty.ParametersJson = JsonSerializer.Serialize(r.Parameters, Json.Options);
        penalty.ExpiredAt = r.ExpiredAt;
        audit.Log(AuditActions.Penalty, nameof(Penalty), penalty.Id, old, ToDto(penalty), reason, new AuditScope(penalty.TournamentId, penalty.MatchId, penalty.GameId));
        await scope.NotifyMatchAsync(penalty.MatchId, NotificationCategory.Penalty, "notifications.penalty.updated", new { type = penalty.PenaltyType.ToString() }, true, ct);
    }

    /// <summary>Revocation with mandatory reason; official results return to the actual results (§31.4, §52).</summary>
    public async Task<PenaltyDto> RevokeAsync(Guid id, string reason, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        reason = Guard.Reason(reason);
        var penalty = await GetAsync(id, ct);
        if (penalty.Status != PenaltyStatus.Active) throw new BusinessRuleException(DisciplineErrors.PenaltyNotActive);
        await db.InTransactionAsync(async () =>
        {
            penalty.Status = PenaltyStatus.Revoked;
            penalty.RevokedAt = clock.UtcNow;
            penalty.RevokedBy = currentUser.UserId;
            penalty.RevokedReason = reason;
            audit.Log(AuditActions.PenaltyRevocation, nameof(Penalty), penalty.Id, new { status = "Active" }, new { status = "Revoked" }, reason,
                new AuditScope(penalty.TournamentId, penalty.MatchId, penalty.GameId));
            await db.SaveChangesAsync(ct);
            if (penalty.ResultEffectApplied) await matchResults.RevertPenaltyAsync(penalty.Id, reason, ct);
            else await scope.NotifyMatchAsync(penalty.MatchId, NotificationCategory.Penalty, "notifications.penalty.revoked", new { type = penalty.PenaltyType.ToString() }, true, ct);
            await db.SaveChangesAsync(ct);
        }, ct);
        return ToDto(penalty);
    }

    /// <summary>Shows what a disqualification policy would change before applying it (§31.7).</summary>
    public async Task<DisqualificationImpactDto> PreviewDisqualificationAsync(Guid seasonId, Guid teamId, DisqualificationPolicy policy, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var matches = await matchResults.TeamMatchesAsync(seasonId, teamId, ct);
        return new DisqualificationImpactDto(teamId, matches.Select(m => (object)new
        {
            m.MatchId, m.Status, m.StageId,
            effect = PlanFor(policy, m.Status),
        }).ToList(), policy.ToString());
    }

    private static string PlanFor(DisqualificationPolicy policy, string status) => (policy, status) switch
    {
        (DisqualificationPolicy.DecideIndividually, _) => "None",
        (_, nameof(MatchStatus.Cancelled)) => "None",
        (DisqualificationPolicy.KeepPlayedForfeitRemaining, nameof(MatchStatus.Completed)) => "Keep",
        (DisqualificationPolicy.KeepPlayedForfeitRemaining, _) => "Forfeit",
        (DisqualificationPolicy.VoidPlayedCancelRemaining, nameof(MatchStatus.Completed)) => "Void",
        (DisqualificationPolicy.VoidPlayedCancelRemaining, nameof(MatchStatus.Scheduled) or nameof(MatchStatus.Postponed)) => "Cancel",
        (DisqualificationPolicy.VoidPlayedCancelRemaining, _) => "Forfeit",
        (DisqualificationPolicy.ForfeitAll, _) => "Forfeit",
        _ => "None",
    };

    // ------------------------------------------------------------------ effects (§31.8)

    private async Task ApplyEffectsAsync(Penalty penalty, CancellationToken ct)
    {
        var p = Json.Params(penalty.ParametersJson);
        switch (penalty.PenaltyType)
        {
            case PenaltyType.GameLoss:
                await matchResults.ApplyGameLossAsync(p.GameId!.Value, penalty.TargetId, penalty.Id, p.CountGlobalBanPick ?? false, p.CountStatistics ?? false, penalty.Reason, ct);
                penalty.ResultEffectApplied = true;
                break;
            case PenaltyType.MatchLoss or PenaltyType.Forfeit or PenaltyType.Walkover:
                var type = penalty.PenaltyType switch { PenaltyType.MatchLoss => MatchResultType.MatchLoss, PenaltyType.Forfeit => MatchResultType.Forfeit, _ => MatchResultType.Walkover };
                await matchResults.ApplyMatchLossAsync(p.MatchId!.Value, penalty.TargetId, type, penalty.Id, penalty.Reason, ct);
                penalty.ResultEffectApplied = true;
                break;
            case PenaltyType.Disqualification:
                await ApplyDisqualificationAsync(penalty, p.DisqualificationPolicy ?? DisqualificationPolicy.DecideIndividually, ct);
                break;
            case PenaltyType.BanSlotDeduction or PenaltyType.SideSelectionLoss or PenaltyType.SubstitutionRestriction:
                // Read live by IMatchPenaltyEffects; notify OBS because it affects the match (§37.1).
                await scope.NotifyMatchAsync(penalty.MatchId, NotificationCategory.Penalty, "notifications.penalty.matchEffect", new { type = penalty.PenaltyType.ToString() }, true, ct);
                break;
            default:
                // Administrative only (Warning, Formal Warning, Fine, Prize Deduction) or read dynamically (suspensions, point deduction).
                await scope.NotifyMatchAsync(penalty.MatchId, NotificationCategory.Penalty, "notifications.penalty.issued", new { type = penalty.PenaltyType.ToString() }, false, ct);
                break;
        }
    }

    private async Task ApplyDisqualificationAsync(Penalty penalty, DisqualificationPolicy policy, CancellationToken ct)
    {
        var matches = await matchResults.TeamMatchesAsync(penalty.SeasonId, penalty.TargetId, ct);
        foreach (var m in matches)
        {
            switch (PlanFor(policy, m.Status))
            {
                case "Forfeit":
                    await matchResults.ApplyMatchLossAsync(m.MatchId, penalty.TargetId, MatchResultType.Disqualification, penalty.Id, penalty.Reason, ct);
                    penalty.ResultEffectApplied = true;
                    break;
                case "Void":
                    await matchResults.VoidMatchResultAsync(m.MatchId, penalty.Id, penalty.Reason, ct);
                    penalty.ResultEffectApplied = true;
                    break;
                case "Cancel":
                    await matchResults.CancelUnplayedMatchAsync(m.MatchId, penalty.Id, penalty.Reason, ct);
                    break;
            }
        }
    }

    // ------------------------------------------------------------------ validation

    private async Task ValidateAsync(Guid seasonId, PenaltyType type, PenaltyTargetType targetType, Guid targetId, PenaltyParameters p, CancellationToken ct)
    {
        static void Fail(string field) => throw new ValidationException(DisciplineErrors.PenaltyParametersInvalid, new Dictionary<string, object?> { ["field"] = field });
        var teamTarget = type is PenaltyType.BanSlotDeduction or PenaltyType.SideSelectionLoss or PenaltyType.SubstitutionRestriction or PenaltyType.GameLoss
            or PenaltyType.MatchLoss or PenaltyType.Forfeit or PenaltyType.Walkover or PenaltyType.TeamSuspension or PenaltyType.RankingPointDeduction or PenaltyType.Disqualification;
        if (teamTarget && targetType != PenaltyTargetType.Team) throw new BusinessRuleException(DisciplineErrors.PenaltyTargetInvalid);
        if (type == PenaltyType.PlayerSuspension && targetType != PenaltyTargetType.Player) throw new BusinessRuleException(DisciplineErrors.PenaltyTargetInvalid);
        if (targetType == PenaltyTargetType.Team && !await tournaments.IsTeamInSeasonAsync(seasonId, targetId, ct)) throw new BusinessRuleException(DisciplineErrors.PenaltyTargetInvalid);

        if (type is PenaltyType.GameLoss && (p.GameId is null || p.MatchId is null)) Fail("gameId");
        if (type is PenaltyType.MatchLoss or PenaltyType.Forfeit or PenaltyType.Walkover or PenaltyType.BanSlotDeduction or PenaltyType.SideSelectionLoss && p.MatchId is null) Fail("matchId");
        if (type == PenaltyType.BanSlotDeduction && p.BanSlots is not (>= 1 and <= 10)) Fail("banSlots");
        if (type == PenaltyType.SubstitutionRestriction && p.MaxSubstitutions is not (>= 0 and <= 50)) Fail("maxSubstitutions");
        if (type == PenaltyType.RankingPointDeduction && p.Points is not > 0) Fail("points");
        if (type is PenaltyType.Fine or PenaltyType.PrizeDeduction && p.Amount is not > 0) Fail("amount");
        if (type == PenaltyType.Disqualification && p.DisqualificationPolicy is null) Fail("disqualificationPolicy");
        if (p.MatchId is { } mid && teamTarget)
        {
            var m = await matchResults.GetScopeAsync(mid, ct) ?? throw new NotFoundException(MatchErrors.MatchNotFound);
            if (targetId != m.TeamAId && targetId != m.TeamBId) throw new BusinessRuleException(DisciplineErrors.PenaltyTargetInvalid);
        }
    }

    private async Task ValidateCatalogAsync(Guid tournamentId, PenaltyType type, CancellationToken ct)
    {
        var entry = await db.Set<TournamentPenaltyCatalog>().AsNoTracking().FirstOrDefaultAsync(c => c.TournamentId == tournamentId && c.PenaltyType == type, ct);
        if (entry is { IsEnabled: false }) throw new BusinessRuleException(DisciplineErrors.PenaltyTypeDisabled);
    }

    // ------------------------------------------------------------------ catalog
    public async Task<IReadOnlyList<CatalogEntryDto>> CatalogAsync(Guid tournamentId, CancellationToken ct)
    {
        var rows = await db.Set<TournamentPenaltyCatalog>().AsNoTracking().Where(c => c.TournamentId == tournamentId).ToListAsync(ct);
        return Enum.GetValues<PenaltyType>().Select(t =>
        {
            var row = rows.FirstOrDefault(r => r.PenaltyType == t);
            return new CatalogEntryDto(t.ToString(), row?.IsEnabled ?? true,
                row?.DefaultParametersJson is null ? null : Json.Params(row.DefaultParametersJson), row?.DefaultDurationDays);
        }).ToList();
    }

    public async Task SetCatalogAsync(Guid tournamentId, CatalogEntryRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.PenaltiesManage);
        var reason = Guard.Reason(r.Reason);
        var row = await db.Set<TournamentPenaltyCatalog>().FirstOrDefaultAsync(c => c.TournamentId == tournamentId && c.PenaltyType == r.PenaltyType, ct);
        var old = row is null ? null : new { row.IsEnabled, row.DefaultParametersJson, row.DefaultDurationDays };
        if (row is null) db.Set<TournamentPenaltyCatalog>().Add(row = new TournamentPenaltyCatalog { TournamentId = tournamentId, PenaltyType = r.PenaltyType });
        row.IsEnabled = r.IsEnabled;
        row.DefaultParametersJson = r.DefaultParameters is null ? null : JsonSerializer.Serialize(r.DefaultParameters, Json.Options);
        row.DefaultDurationDays = r.DefaultDurationDays;
        audit.Log(AuditActions.ConfigurationChanged, nameof(TournamentPenaltyCatalog), $"{tournamentId}:{r.PenaltyType}", old,
            new { row.IsEnabled, row.DefaultParametersJson, row.DefaultDurationDays }, reason, new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
    }

    private async Task<Penalty> GetAsync(Guid id, CancellationToken ct)
    {
        var penalty = await db.Set<Penalty>().FirstOrDefaultAsync(p => p.Id == id, ct) ?? throw new NotFoundException(DisciplineErrors.PenaltyNotFound);
        if (!await scope.CanAccessTournamentAsync(penalty.TournamentId, ct)) throw new ForbiddenException();
        return penalty;
    }

    public PenaltyDto ToDto(Penalty p) => new(p.Id, p.TournamentId, p.SeasonId, p.ViolationId, p.PenaltyType.ToString(), p.TargetType.ToString(), p.TargetId, p.Scope,
        Json.Params(p.ParametersJson), p.Reason, p.EffectiveAt, p.ExpiredAt, p.RequestedBy, p.RequestedAt, p.IssuedBy, p.ApprovedBy, p.DecidedAt, p.ReviewNotes,
        p.Status.ToString(), p.RevokedBy, p.RevokedAt, p.RevokedReason, p.ResultEffectApplied, p.IsInForce(clock.UtcNow));
}

/// <summary>Live penalty effects consumed by Matches, Tournaments and Competition.</summary>
public sealed class PenaltyEffects(AmosDbContext db, IClock clock) : IMatchPenaltyEffects, IParticipantSuspensionChecker, IRankingPenaltySource
{
    private IQueryable<Penalty> InForce(DateTime at) =>
        db.Set<Penalty>().AsNoTracking().Where(p => p.Status == PenaltyStatus.Active && p.EffectiveAt <= at && (p.ExpiredAt == null || p.ExpiredAt > at));

    public async Task<int> BanSlotDeductionAsync(Guid matchId, int gameNumber, Guid teamId, CancellationToken ct)
    {
        var rows = await InForce(clock.UtcNow).Where(p => p.PenaltyType == PenaltyType.BanSlotDeduction && p.TargetId == teamId && p.MatchId == matchId).ToListAsync(ct);
        return rows.Select(p => Json.Params(p.ParametersJson)).Where(x => x.GameNumber is null || x.GameNumber == gameNumber).Sum(x => x.BanSlots ?? 0);
    }

    public async Task<bool> HasSideSelectionLossAsync(Guid matchId, int gameNumber, Guid teamId, CancellationToken ct)
    {
        var rows = await InForce(clock.UtcNow).Where(p => p.PenaltyType == PenaltyType.SideSelectionLoss && p.TargetId == teamId && p.MatchId == matchId).ToListAsync(ct);
        return rows.Select(p => Json.Params(p.ParametersJson)).Any(x => x.GameNumber is null || x.GameNumber == gameNumber);
    }

    public async Task<int?> SubstitutionRestrictionAsync(Guid matchId, Guid teamId, CancellationToken ct)
    {
        var rows = await InForce(clock.UtcNow).Where(p => p.PenaltyType == PenaltyType.SubstitutionRestriction && p.TargetId == teamId && (p.MatchId == null || p.MatchId == matchId)).ToListAsync(ct);
        var limits = rows.Select(p => Json.Params(p.ParametersJson).MaxSubstitutions).Where(x => x is not null).Select(x => x!.Value).ToList();
        return limits.Count == 0 ? null : limits.Min();
    }

    public async Task<IReadOnlySet<Guid>> GetSuspendedPlayerIdsAsync(Guid seasonId, IReadOnlyCollection<Guid> playerIds, DateTime at, CancellationToken ct) =>
        (await InForce(at).Where(p => p.PenaltyType == PenaltyType.PlayerSuspension && playerIds.Contains(p.TargetId)).Select(p => p.TargetId).ToListAsync(ct)).ToHashSet();

    public Task<bool> IsTeamSuspendedAsync(Guid seasonId, Guid teamId, DateTime at, CancellationToken ct) =>
        InForce(at).AnyAsync(p => p.TargetId == teamId && p.SeasonId == seasonId && (p.PenaltyType == PenaltyType.TeamSuspension || p.PenaltyType == PenaltyType.Disqualification), ct);

    public async Task<IReadOnlyList<RankingPointDeduction>> GetPointDeductionsAsync(Guid seasonId, Guid? stageId, CancellationToken ct)
    {
        var rows = await InForce(clock.UtcNow).Where(p => p.SeasonId == seasonId && p.PenaltyType == PenaltyType.RankingPointDeduction).ToListAsync(ct);
        return rows.Select(p => (p, x: Json.Params(p.ParametersJson)))
            .Where(t => t.x.StageId is null || stageId is null || t.x.StageId == stageId)
            .Select(t => new RankingPointDeduction(t.p.Id, t.p.TargetId, t.p.SeasonId, t.x.StageId, t.x.Points ?? 0, t.p.Reason, t.p.EffectiveAt)).ToList();
    }

    public async Task<IReadOnlySet<Guid>> GetDisqualifiedTeamsAsync(Guid seasonId, CancellationToken ct) =>
        (await InForce(clock.UtcNow).Where(p => p.SeasonId == seasonId && p.PenaltyType == PenaltyType.Disqualification).Select(p => p.TargetId).ToListAsync(ct)).ToHashSet();
}

/// <summary>Referee "edit a penalty decision" via the Approval Workflow (§28: Chỉnh sửa quyết định xử phạt).</summary>
internal sealed class PenaltyEditChangeHandler(AmosDbContext db, PenaltyService penalties) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.PenaltyEdit;
    public string EntityType => nameof(Penalty);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var penalty = await db.Set<Penalty>().AsNoTracking().FirstOrDefaultAsync(p => p.Id == entityId, ct) ?? throw new NotFoundException(DisciplineErrors.PenaltyNotFound);
        _ = JsonSerializer.Deserialize<PenaltyEditRequest>(proposedJson, Json.Options) ?? throw new ValidationException(DisciplineErrors.PenaltyParametersInvalid);
        return new ChangeCapture(new { penalty.ParametersJson, penalty.ExpiredAt, penalty.Status }, null);
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var penalty = await db.Set<Penalty>().FirstAsync(p => p.Id == request.RelatedEntityId, ct);
        var edit = JsonSerializer.Deserialize<PenaltyEditRequest>(request.ProposedDataJson, Json.Options)!;
        await penalties.EditCoreAsync(penalty, edit with { Reason = request.Reason }, ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var p = await db.Set<Penalty>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == entityId, ct) ?? throw new NotFoundException(DisciplineErrors.PenaltyNotFound);
        return (p.TournamentId, p.MatchId, p.GameId);
    }
}

/// <summary>Marks penalties past their expiry as Expired (display state; effects already stop at ExpiredAt).</summary>
public sealed class PenaltyExpiryWork(AmosDbContext db, IClock clock) : IPeriodicWork
{
    public TimeSpan Interval => TimeSpan.FromMinutes(1);

    public async Task ExecuteAsync(CancellationToken ct)
    {
        var now = clock.UtcNow;
        await db.Set<Penalty>().Where(p => p.Status == PenaltyStatus.Active && p.ExpiredAt != null && p.ExpiredAt <= now)
            .ExecuteUpdateAsync(u => u.SetProperty(p => p.Status, PenaltyStatus.Expired), ct);
    }
}

/// <summary>Match reset (test support) is refused while discipline records reference the match: they are never removed implicitly.</summary>
public sealed class DisciplineMatchResetGuard(AmosDbContext db) : Amos.Modules.Matches.Application.IMatchResetGuard
{
    public async Task<IReadOnlyList<Amos.Modules.Matches.Application.MatchResetIssue>> CheckAsync(Match match, CancellationToken ct)
    {
        var incidents = await db.Set<Incident>().CountAsync(x => x.MatchId == match.Id, ct);
        var violations = await db.Set<Violation>().CountAsync(x => x.MatchId == match.Id, ct);
        var penalties = await db.Set<Penalty>().CountAsync(x => x.MatchId == match.Id, ct);
        if (incidents + violations + penalties == 0) return [];
        return [new Amos.Modules.Matches.Application.MatchResetIssue(MatchErrors.ResetHasDiscipline, true,
            new Dictionary<string, object?> { ["incidents"] = incidents, ["violations"] = violations, ["penalties"] = penalties })];
    }
}
