using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

public sealed record CreateChangeRequest(ChangeRequestType RequestType, Guid RelatedEntityId, JsonElement ProposedData, string Reason, string? EvidencePath);
public sealed record ReviewChangeRequest(string? Notes);
public sealed record ChangeRequestDto(Guid Id, string RequestType, string RelatedEntityType, Guid RelatedEntityId, Guid? TournamentId, Guid? MatchId,
    Guid? GameId, JsonElement OriginalData, JsonElement ProposedData, string Reason, string? EvidencePath, Guid RequestedBy, DateTime RequestedAt,
    Guid? ReviewedBy, DateTime? ReviewedAt, string? ReviewNotes, string Status, string? ApplyError, JsonElement? Impact, bool IsDirectEdit);

/// <summary>
/// Approval Workflow (§28). Referees request; one Referee Lead or Admin approves; apply checks the data version.
/// Referee Lead / Admin can also edit directly with a mandatory reason (recorded as an applied direct edit).
/// </summary>
public sealed class ChangeRequestService(
    AmosDbContext db,
    IEnumerable<IChangeRequestHandler> handlers,
    MatchAccess access,
    INotificationService notifications,
    Identity.Application.IUserDirectory users,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    public async Task<ChangeRequestDto> CreateAsync(CreateChangeRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.ChangeRequestsCreate);
        var reason = Guard.Reason(r.Reason);
        var handler = Handler(r.RequestType);
        var (tournamentId, matchId, gameId) = await handler.ScopeAsync(r.RelatedEntityId, ct);
        if (matchId is { } mid) await access.EnsureCanOperateAsync(await access.GetMatchAsync(mid, ct), Permissions.ChangeRequestsCreate, ct);
        var proposed = r.ProposedData.GetRawText();
        var capture = await handler.CaptureAsync(r.RelatedEntityId, proposed, ct);
        var original = JsonSerializer.Serialize(capture.Original, MatchAccess.Json);

        var request = new ChangeRequest
        {
            RequestType = r.RequestType, RelatedEntityType = handler.EntityType, RelatedEntityId = r.RelatedEntityId,
            TournamentId = tournamentId, MatchId = matchId, GameId = gameId,
            OriginalDataJson = original, ProposedDataJson = proposed, DataVersion = Hash(original), Reason = reason,
            EvidencePath = Guard.Optional(r.EvidencePath, "evidencePath", 512), RequestedBy = currentUser.RequireUserId(), RequestedAt = clock.UtcNow,
            Status = ChangeRequestStatus.Pending,
            ImpactJson = capture.Impact is null ? null : JsonSerializer.Serialize(capture.Impact, MatchAccess.Json),
        };
        db.Set<ChangeRequest>().Add(request);
        audit.Log(AuditActions.Approval, nameof(ChangeRequest), request.Id, null, new { request.RequestType, request.RelatedEntityId, proposed }, reason,
            new AuditScope(tournamentId, matchId, gameId));

        var reviewers = (await users.UsersInRoleAsync(Roles.RefereeLead, ct)).Concat(await users.UsersInRoleAsync(Roles.Admin, ct)).Distinct().ToList();
        if (reviewers.Count > 0)
            await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.Approval, NotificationSeverity.Important,
                "notifications.approval.requested", new { requestId = request.Id, type = r.RequestType.ToString() }, reviewers, tournamentId, matchId), ct);
        await db.SaveChangesAsync(ct);
        return ToDto(request);
    }

    /// <summary>Direct edit by Referee Lead / Admin: applied immediately, reason + audit mandatory (§28).</summary>
    public async Task<ChangeRequestDto> DirectEditAsync(CreateChangeRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesDirectEdit);
        var reason = Guard.Reason(r.Reason);
        var handler = Handler(r.RequestType);
        var (tournamentId, matchId, gameId) = await handler.ScopeAsync(r.RelatedEntityId, ct);
        var proposed = r.ProposedData.GetRawText();
        var capture = await handler.CaptureAsync(r.RelatedEntityId, proposed, ct);
        var original = JsonSerializer.Serialize(capture.Original, MatchAccess.Json);
        var request = new ChangeRequest
        {
            RequestType = r.RequestType, RelatedEntityType = handler.EntityType, RelatedEntityId = r.RelatedEntityId,
            TournamentId = tournamentId, MatchId = matchId, GameId = gameId,
            OriginalDataJson = original, ProposedDataJson = proposed, DataVersion = Hash(original), Reason = reason,
            EvidencePath = Guard.Optional(r.EvidencePath, "evidencePath", 512), RequestedBy = currentUser.RequireUserId(), RequestedAt = clock.UtcNow,
            ReviewedBy = currentUser.UserId, ReviewedAt = clock.UtcNow, Status = ChangeRequestStatus.Approved, IsDirectEdit = true,
            ImpactJson = capture.Impact is null ? null : JsonSerializer.Serialize(capture.Impact, MatchAccess.Json),
        };
        db.Set<ChangeRequest>().Add(request);
        await ApplyAsync(request, handler, ct);
        return ToDto(request);
    }

    public async Task<ChangeRequestDto> ApproveAsync(Guid id, ReviewChangeRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.ChangeRequestsReview);
        var request = await FindAsync(id, ct);
        if (request.Status != ChangeRequestStatus.Pending) throw new BusinessRuleException(MatchErrors.ChangeRequestNotPending);
        request.Status = ChangeRequestStatus.Approved;
        request.ReviewedBy = currentUser.UserId;
        request.ReviewedAt = clock.UtcNow;
        request.ReviewNotes = Guard.Optional(r.Notes, "notes", 2000);
        await ApplyAsync(request, Handler(request.RequestType), ct);
        await NotifyRequesterAsync(request, ct);
        await db.SaveChangesAsync(ct);
        return ToDto(request);
    }

    public async Task<ChangeRequestDto> RejectAsync(Guid id, ReviewChangeRequest r, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.ChangeRequestsReview);
        var request = await FindAsync(id, ct);
        if (request.Status != ChangeRequestStatus.Pending) throw new BusinessRuleException(MatchErrors.ChangeRequestNotPending);
        request.Status = ChangeRequestStatus.Rejected;
        request.ReviewedBy = currentUser.UserId;
        request.ReviewedAt = clock.UtcNow;
        request.ReviewNotes = Guard.NotBlank(r.Notes, "notes", 2000);
        audit.Log(AuditActions.Approval, nameof(ChangeRequest), request.Id, new { status = "Pending" }, new { status = "Rejected" }, request.ReviewNotes,
            new AuditScope(request.TournamentId, request.MatchId, request.GameId));
        await NotifyRequesterAsync(request, ct);
        await db.SaveChangesAsync(ct);
        return ToDto(request);
    }

    public async Task<ChangeRequestDto> CancelAsync(Guid id, CancellationToken ct)
    {
        var request = await FindAsync(id, ct);
        if (request.RequestedBy != currentUser.UserId && !currentUser.HasPermission(Permissions.ChangeRequestsReview))
            throw new ForbiddenException(MatchErrors.ChangeRequestOwnOnly);
        if (request.Status != ChangeRequestStatus.Pending) throw new BusinessRuleException(MatchErrors.ChangeRequestNotPending);
        request.Status = ChangeRequestStatus.Cancelled;
        audit.Log(AuditActions.Approval, nameof(ChangeRequest), request.Id, new { status = "Pending" }, new { status = "Cancelled" }, null,
            new AuditScope(request.TournamentId, request.MatchId, request.GameId));
        await db.SaveChangesAsync(ct);
        return ToDto(request);
    }

    public async Task<PagedResult<ChangeRequestDto>> ListAsync(string? status, Guid? matchId, PageQuery page, CancellationToken ct)
    {
        var q = db.Set<ChangeRequest>().AsNoTracking();
        if (!currentUser.HasPermission(Permissions.ChangeRequestsReview))
        {
            var me = currentUser.RequireUserId();
            q = q.Where(c => c.RequestedBy == me);
        }
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<ChangeRequestStatus>(status, out var st)) q = q.Where(c => c.Status == st);
        if (matchId is { } m) q = q.Where(c => c.MatchId == m);
        var total = await q.CountAsync(ct);
        var sort = SortMap.For(q, x => x.OrderByDescending(c => c.RequestedAt), x => x.ThenBy(c => c.Id))
            .Add("requestedAt", c => c.RequestedAt).Add("type", c => c.RequestType).Add("status", c => c.Status);
        var rows = await sort.Apply(q, page, db).Skip(page.Skip).Take(page.SafePageSize).ToListAsync(ct);
        return new PagedResult<ChangeRequestDto>(rows.Select(ToDto).ToList(), page.SafePage, page.SafePageSize, total);
    }

    /// <summary>Checks the data version, applies, and records Applied / Apply Failed (§28).</summary>
    private async Task ApplyAsync(ChangeRequest request, IChangeRequestHandler handler, CancellationToken ct)
    {
        try
        {
            await db.InTransactionAsync(async () =>
            {
                var current = await handler.CaptureAsync(request.RelatedEntityId, request.ProposedDataJson, ct);
                if (Hash(JsonSerializer.Serialize(current.Original, MatchAccess.Json)) != request.DataVersion)
                    throw new ConflictException(MatchErrors.ChangeRequestDataChanged);
                await handler.ApplyAsync(request, ct);
                request.Status = ChangeRequestStatus.Applied;
                audit.Log(request.IsDirectEdit ? AuditActions.ResultModification : AuditActions.Approval, nameof(ChangeRequest), request.Id,
                    request.OriginalDataJson, request.ProposedDataJson, request.IsDirectEdit ? request.Reason : request.ReviewNotes ?? request.Reason,
                    new AuditScope(request.TournamentId, request.MatchId, request.GameId));
                await db.SaveChangesAsync(ct);
            }, ct);
        }
        catch (AppException ex) when (!request.IsDirectEdit)
        {
            db.ChangeTracker.Clear();
            var reloaded = await FindAsync(request.Id, ct);
            // Another reviewer applied it concurrently: never record a successful change as failed.
            if (reloaded.Status is not (ChangeRequestStatus.Pending or ChangeRequestStatus.Approved))
                throw new ConflictException(MatchErrors.ChangeRequestNotPending);
            reloaded.Status = ChangeRequestStatus.ApplyFailed;
            reloaded.ReviewedBy = request.ReviewedBy;
            reloaded.ReviewedAt = request.ReviewedAt;
            reloaded.ReviewNotes = request.ReviewNotes;
            reloaded.ApplyError = ex.Code;
            audit.Log(AuditActions.Approval, nameof(ChangeRequest), request.Id, null, new { status = "ApplyFailed", error = ex.Code }, request.ReviewNotes,
                new AuditScope(request.TournamentId, request.MatchId, request.GameId));
            await db.SaveChangesAsync(ct);
            request.Status = ChangeRequestStatus.ApplyFailed;
            request.ApplyError = ex.Code;
        }
    }

    private async Task NotifyRequesterAsync(ChangeRequest request, CancellationToken ct) =>
        await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.Approval, NotificationSeverity.Important,
            "notifications.approval.reviewed", new { requestId = request.Id, status = request.Status.ToString() }, [request.RequestedBy],
            request.TournamentId, request.MatchId), ct);

    private IChangeRequestHandler Handler(ChangeRequestType type) =>
        handlers.FirstOrDefault(h => h.Type == type) ?? throw new BusinessRuleException(MatchErrors.ChangeRequestTypeUnsupported);

    private async Task<ChangeRequest> FindAsync(Guid id, CancellationToken ct) =>
        await db.Set<ChangeRequest>().FirstOrDefaultAsync(c => c.Id == id, ct) ?? throw new NotFoundException(MatchErrors.ChangeRequestNotFound);

    public static string Hash(string json) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json)));

    private static ChangeRequestDto ToDto(ChangeRequest c) => new(c.Id, c.RequestType.ToString(), c.RelatedEntityType, c.RelatedEntityId,
        c.TournamentId, c.MatchId, c.GameId, JsonSerializer.Deserialize<JsonElement>(c.OriginalDataJson), JsonSerializer.Deserialize<JsonElement>(c.ProposedDataJson),
        c.Reason, c.EvidencePath, c.RequestedBy, c.RequestedAt, c.ReviewedBy, c.ReviewedAt, c.ReviewNotes, c.Status.ToString(), c.ApplyError,
        c.ImpactJson is null ? null : JsonSerializer.Deserialize<JsonElement>(c.ImpactJson), c.IsDirectEdit);
}

// ====================================================================== handlers

internal static class ChangePayload
{
    public static T Parse<T>(string json)
    {
        try
        {
            return JsonSerializer.Deserialize<T>(json, SettingsJson.Options) ?? throw new ValidationException(MatchErrors.ChangeRequestPayloadInvalid);
        }
        catch (JsonException)
        {
            throw new ValidationException(MatchErrors.ChangeRequestPayloadInvalid);
        }
    }

    /// <summary>Impact summary: whether score/standings/bracket may change and whether the match is already completed (§28).</summary>
    public static object Impact(Match match, bool affectsScore) => new
    {
        affectsScore,
        affectsStandings = affectsScore && match.Status == MatchStatus.Completed,
        affectsBracket = affectsScore && match.Status == MatchStatus.Completed && match.BracketPosition is not null,
        matchStatus = match.Status.ToString(),
        warning = affectsScore && match.Status == MatchStatus.Completed ? "changeRequest.impact.completedMatch" : null,
    };
}

public sealed record DraftEditSlot(int ActionOrder, Guid? HeroId, Guid? PlayerId);
public sealed record DraftEditPayload(IReadOnlyList<DraftEditSlot> Slots);

internal sealed class DraftEditHandler(AmosDbContext db, MatchAccess access, Heroes.Contracts.IHeroCatalog heroes) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.DraftEdit;
    public string EntityType => nameof(GameAttempt);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(entityId, ct);
        var payload = ChangePayload.Parse<DraftEditPayload>(proposedJson);
        var slots = await db.Set<DraftSlot>().AsNoTracking().Where(s => s.AttemptId == entityId).OrderBy(s => s.ActionOrder).ToListAsync(ct);
        if (payload.Slots.Any(p => slots.All(s => s.ActionOrder != p.ActionOrder))) throw new ValidationException(MatchErrors.DraftSlotNotFound);
        var known = await heroes.GetManyAsync(payload.Slots.Where(s => s.HeroId is not null).Select(s => s.HeroId!.Value).ToList(), ct);
        if (payload.Slots.Any(s => s.HeroId is { } h && !known.ContainsKey(h))) throw new ValidationException(MatchErrors.DraftHeroNotFound);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        return new ChangeCapture(new { attempt.DraftStatus, slots = slots.Select(s => new { s.ActionOrder, s.HeroId, s.PlayerId, s.Status }) },
            ChangePayload.Impact(match, affectsScore: false));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(request.RelatedEntityId, ct);
        var payload = ChangePayload.Parse<DraftEditPayload>(request.ProposedDataJson);
        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attempt.Id).ToListAsync(ct);
        foreach (var p in payload.Slots)
        {
            var slot = slots.First(s => s.ActionOrder == p.ActionOrder);
            slot.HeroId = p.HeroId;
            slot.PlayerId = p.HeroId is null ? null : p.PlayerId;
            slot.Status = p.HeroId is null ? DraftSlotStatus.Empty : DraftSlotStatus.Entered;
        }
        attempt.DraftVersion++;
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        var payloadOut = new { matchId = match.Id, attemptId = attempt.Id, saved = attempt.DraftStatus == DraftStatus.Saved, draft = DraftService.PublicSlots(slots) };
        if (attempt.IsDraftVisibleToPublic) access.PublishAll(match, MatchEvents.DraftSaved, payloadOut);
        else access.PublishReferees(match, MatchEvents.DraftSaved, payloadOut);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var a = await access.GetAttemptAsync(entityId, ct);
        var m = await access.GetMatchAsync(a.MatchId, ct);
        return (m.TournamentId, m.Id, a.GameId);
    }
}

public sealed record SideEditPayload(Guid BlueTeamId, Guid RedTeamId);

internal sealed class SideEditHandler(AmosDbContext db, MatchAccess access) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.SideEdit;
    public string EntityType => nameof(GameAttempt);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(entityId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        var p = ChangePayload.Parse<SideEditPayload>(proposedJson);
        if (p.BlueTeamId == p.RedTeamId || new[] { p.BlueTeamId, p.RedTeamId }.Any(t => t != match.TeamAId && t != match.TeamBId))
            throw new ValidationException(MatchErrors.SidesInvalid);
        return new ChangeCapture(new { attempt.BlueTeamId, attempt.RedTeamId }, ChangePayload.Impact(match, false));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(request.RelatedEntityId, ct);
        var p = ChangePayload.Parse<SideEditPayload>(request.ProposedDataJson);
        attempt.BlueTeamId = p.BlueTeamId;
        attempt.RedTeamId = p.RedTeamId;
        var slots = await db.Set<DraftSlot>().Where(s => s.AttemptId == attempt.Id).ToListAsync(ct);
        foreach (var s in slots) s.TeamId = s.Side == DraftSide.Blue ? p.BlueTeamId : p.RedTeamId;
        var game = await access.GetGameAsync(attempt.GameId, ct);
        if (game.OfficialAttemptId == attempt.Id || attempt.Status == AttemptStatus.InProgress)
        {
            game.BlueTeamId = p.BlueTeamId;
            game.RedTeamId = p.RedTeamId;
        }
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "sideEdit" });
        await access.NotifyAsync(match, NotificationCategory.ResultModification, NotificationSeverity.Important, "notifications.approval.sideEdited",
            new { gameNumber = game.GameNumber }, obsAcknowledgement: true, includeTeams: false, ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var a = await access.GetAttemptAsync(entityId, ct);
        var m = await access.GetMatchAsync(a.MatchId, ct);
        return (m.TournamentId, m.Id, a.GameId);
    }
}

public sealed record LineupEditPayload(Guid TeamId, IReadOnlyList<LineupEntry> Lineup);

internal sealed class LineupEditHandler(AmosDbContext db, MatchAccess access, Tournaments.IParticipantSuspensionChecker suspensions, IClock clock) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.LineupEdit;
    public string EntityType => nameof(GameAttempt);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(entityId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        var p = ChangePayload.Parse<LineupEditPayload>(proposedJson);
        if (p.TeamId != match.TeamAId && p.TeamId != match.TeamBId) throw new ValidationException(MatchErrors.NotParticipant);
        var current = await access.AttemptLineupAsync(attempt.Id, p.TeamId, ct);
        return new ChangeCapture(new { p.TeamId, lineup = current }, ChangePayload.Impact(match, false));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var attempt = await access.GetAttemptAsync(request.RelatedEntityId, ct);
        var match = await access.GetMatchAsync(attempt.MatchId, ct);
        var p = ChangePayload.Parse<LineupEditPayload>(request.ProposedDataJson);
        var names = await access.ValidateLineupAsync(match, p.TeamId, p.Lineup, suspensions, attempt.StartedAt, ct);
        var rows = await db.Set<AttemptLineup>().Where(l => l.AttemptId == attempt.Id && l.TeamId == p.TeamId).ToListAsync(ct);
        db.Set<AttemptLineup>().RemoveRange(rows);
        await db.SaveChangesAsync(ct);
        foreach (var e in p.Lineup)
            db.Set<AttemptLineup>().Add(new AttemptLineup { AttemptId = attempt.Id, TeamId = p.TeamId, Position = e.Position, PlayerId = e.PlayerId, PlayerName = names.GetValueOrDefault(e.PlayerId, "?") });

        // Recount official substitutions of this game for the corrected lineup.
        var game = await access.GetGameAsync(attempt.GameId, ct);
        var previous = await access.PreviousPlayedGameAsync(match.Id, game.GameNumber, ct);
        var records = await db.Set<SubstitutionRecord>().Where(s => s.GameId == game.Id && s.TeamId == p.TeamId).ToListAsync(ct);
        db.Set<SubstitutionRecord>().RemoveRange(records);
        if (previous is { } prev)
        {
            var before = await access.AttemptLineupAsync(prev.AttemptId, p.TeamId, ct);
            foreach (var (pos, o, i) in LineupRules.Substitutions(before, p.Lineup))
                db.Set<SubstitutionRecord>().Add(new SubstitutionRecord { MatchId = match.Id, GameId = game.Id, AttemptId = attempt.Id, TeamId = p.TeamId, Position = pos, OutPlayerId = o, InPlayerId = i, CountedAt = clock.UtcNow });
        }
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "lineupEdit" });
        await access.NotifyAsync(match, NotificationCategory.ResultModification, NotificationSeverity.Important, "notifications.approval.lineupEdited",
            new { gameNumber = game.GameNumber, teamId = p.TeamId }, obsAcknowledgement: true, includeTeams: false, ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var a = await access.GetAttemptAsync(entityId, ct);
        var m = await access.GetMatchAsync(a.MatchId, ct);
        return (m.TournamentId, m.Id, a.GameId);
    }
}

public sealed record GameResultEditPayload(Guid WinnerTeamId);

/// <summary>Corrects a played game's result (actual + official, data-entry error).</summary>
internal sealed class GameResultEditHandler(AmosDbContext db, MatchAccess access, MatchOperationsService operations, IEnumerable<IMatchResultObserver> observers, IClock clock) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.GameResultEdit;
    public string EntityType => nameof(Game);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var game = await access.GetGameAsync(entityId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        var p = ChangePayload.Parse<GameResultEditPayload>(proposedJson);
        if (p.WinnerTeamId != match.TeamAId && p.WinnerTeamId != match.TeamBId) throw new ValidationException(MatchErrors.WinnerInvalid);
        if (game.Status != GameStatus.Completed || game.OfficialResultSource != GameResultSource.Played) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        return new ChangeCapture(new { game.OfficialWinnerTeamId, game.OfficialAttemptId }, ChangePayload.Impact(match, true));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var game = await access.GetGameAsync(request.RelatedEntityId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        var p = ChangePayload.Parse<GameResultEditPayload>(request.ProposedDataJson);
        var attempt = await access.GetAttemptAsync(game.OfficialAttemptId!.Value, ct);
        attempt.ActualWinnerTeamId = p.WinnerTeamId;
        game.OfficialWinnerTeamId = p.WinnerTeamId;
        game.OfficialLoserTeamId = MatchAccess.Opponent(match, p.WinnerTeamId);
        await db.SaveChangesAsync(ct);
        await access.RecomputeScoresAsync(match, ct);
        await MatchResultFlow.ReconcileSeriesStateAsync(db, access, operations, observers, match, clock, ct);
        access.PublishAll(match, MatchEvents.ResultChanged, new { matchId = match.Id, gameId = game.Id, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore });
        await access.NotifyAsync(match, NotificationCategory.ResultModification, NotificationSeverity.Critical, "notifications.approval.resultEdited",
            new { gameNumber = game.GameNumber }, obsAcknowledgement: true, includeTeams: false, ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var g = await access.GetGameAsync(entityId, ct);
        var m = await access.GetMatchAsync(g.MatchId, ct);
        return (m.TournamentId, m.Id, g.Id);
    }
}

public sealed record MatchResultEditPayload(int TeamAScore, int TeamBScore);

/// <summary>Sets the official match score directly (ResultType Adjusted). Actual scores stay as played.</summary>
internal sealed class MatchResultEditHandler(MatchAccess access, IEnumerable<IMatchResultObserver> observers) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.MatchResultEdit;
    public string EntityType => nameof(Match);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(entityId, ct);
        var p = ChangePayload.Parse<MatchResultEditPayload>(proposedJson);
        var wins = SeriesRules.WinsRequired(await access.BestOfAsync(match, ct));
        if (p.TeamAScore < 0 || p.TeamBScore < 0 || p.TeamAScore == p.TeamBScore || Math.Max(p.TeamAScore, p.TeamBScore) != wins)
            throw new ValidationException(MatchErrors.ChangeRequestPayloadInvalid);
        if (match.Status != MatchStatus.Completed) throw new BusinessRuleException(MatchErrors.InvalidState);
        return new ChangeCapture(new { match.TeamAScore, match.TeamBScore, match.ResultType, match.WinnerTeamId }, ChangePayload.Impact(match, true));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var match = await access.GetMatchAsync(request.RelatedEntityId, ct);
        var p = ChangePayload.Parse<MatchResultEditPayload>(request.ProposedDataJson);
        match.TeamAScore = p.TeamAScore;
        match.TeamBScore = p.TeamBScore;
        match.WinnerTeamId = p.TeamAScore > p.TeamBScore ? match.TeamAId : match.TeamBId;
        match.ResultType = MatchResultType.Adjusted;
        foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
        access.PublishAll(match, MatchEvents.ResultChanged, new { matchId = match.Id, teamAScore = match.TeamAScore, teamBScore = match.TeamBScore });
        await access.NotifyAsync(match, NotificationCategory.ResultModification, NotificationSeverity.Critical, "notifications.approval.matchResultEdited",
            new { matchCode = match.Code }, obsAcknowledgement: true, includeTeams: false, ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var m = await access.GetMatchAsync(entityId, ct);
        return (m.TournamentId, m.Id, null);
    }
}

public sealed record ResultCancellationPayload(string Scope);

/// <summary>Cancels an official result: a game's (becomes Not Played) or a whole match's (Voided).</summary>
internal sealed class ResultCancellationHandler(AmosDbContext db, MatchAccess access, MatchOperationsService operations, IEnumerable<IMatchResultObserver> observers, IClock clock) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.ResultCancellation;
    public string EntityType => "MatchOrGame";

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var p = ChangePayload.Parse<ResultCancellationPayload>(proposedJson);
        if (p.Scope == "Match")
        {
            var match = await access.GetMatchAsync(entityId, ct);
            if (match.Status != MatchStatus.Completed) throw new BusinessRuleException(MatchErrors.InvalidState);
            return new ChangeCapture(new { match.TeamAScore, match.TeamBScore, match.ResultType }, ChangePayload.Impact(match, true));
        }
        if (p.Scope != "Game") throw new ValidationException(MatchErrors.ChangeRequestPayloadInvalid);
        var game = await access.GetGameAsync(entityId, ct);
        var m = await access.GetMatchAsync(game.MatchId, ct);
        if (game.Status != GameStatus.Completed) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        return new ChangeCapture(new { game.OfficialWinnerTeamId, game.OfficialResultSource, game.Status }, ChangePayload.Impact(m, true));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var p = ChangePayload.Parse<ResultCancellationPayload>(request.ProposedDataJson);
        if (p.Scope == "Match")
        {
            var match = await access.GetMatchAsync(request.RelatedEntityId, ct);
            match.ResultType = MatchResultType.Voided;
            match.TeamAScore = 0;
            match.TeamBScore = 0;
            match.WinnerTeamId = null;
            foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
            access.PublishAll(match, MatchEvents.ResultChanged, new { matchId = match.Id, voided = true });
            return;
        }
        var game = await access.GetGameAsync(request.RelatedEntityId, ct);
        var m = await access.GetMatchAsync(game.MatchId, ct);
        game.Status = GameStatus.NotPlayed;
        game.OfficialWinnerTeamId = null;
        game.OfficialLoserTeamId = null;
        game.OfficialResultSource = null;
        game.CountsForGlobalBanPick = false;
        game.CountsForStatistics = false;
        await db.SaveChangesAsync(ct);
        await access.RecomputeScoresAsync(m, ct);
        await MatchResultFlow.ReconcileSeriesStateAsync(db, access, operations, observers, m, clock, ct);
        access.PublishAll(m, MatchEvents.ResultChanged, new { matchId = m.Id, gameId = game.Id, teamAScore = m.TeamAScore, teamBScore = m.TeamBScore });
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var match = await db.Set<Match>().AsNoTracking().FirstOrDefaultAsync(x => x.Id == entityId, ct);
        if (match is not null) return (match.TournamentId, match.Id, null);
        var g = await access.GetGameAsync(entityId, ct);
        var m = await access.GetMatchAsync(g.MatchId, ct);
        return (m.TournamentId, m.Id, g.Id);
    }
}

public sealed record RemakeCompletedPayload(RemakeType Type, DraftSide? TeamASide, IReadOnlyList<LineupEntry>? TeamALineup, IReadOnlyList<LineupEntry>? TeamBLineup);

/// <summary>Remake of a finished game after approval (§29.4). Only while the match is still being operated.</summary>
internal sealed class RemakeCompletedGameHandler(AmosDbContext db, MatchAccess access, MatchOperationsService operations) : IChangeRequestHandler
{
    public ChangeRequestType Type => ChangeRequestType.RemakeCompletedGame;
    public string EntityType => nameof(Game);

    public async Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct)
    {
        var game = await access.GetGameAsync(entityId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        ChangePayload.Parse<RemakeCompletedPayload>(proposedJson);
        if (game.Status != GameStatus.Completed || match.Status is not (MatchStatus.InProgress or MatchStatus.PendingFinalization))
            throw new BusinessRuleException(MatchErrors.GameInvalidState);
        var later = await db.Set<Game>().Where(g => g.MatchId == match.Id && g.GameNumber > game.GameNumber).Select(g => g.Id).ToListAsync(ct);
        if (await db.Set<GameAttempt>().AnyAsync(a => later.Contains(a.GameId), ct)) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        return new ChangeCapture(new { game.Status, game.OfficialAttemptId, game.OfficialWinnerTeamId }, ChangePayload.Impact(match, true));
    }

    public async Task ApplyAsync(ChangeRequest request, CancellationToken ct)
    {
        var game = await access.GetGameAsync(request.RelatedEntityId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        var p = ChangePayload.Parse<RemakeCompletedPayload>(request.ProposedDataJson);
        // Later placeholder games (not started) become Not Played and their confirmation windows close.
        var later = await db.Set<Game>().Where(g => g.MatchId == match.Id && g.GameNumber > game.GameNumber).ToListAsync(ct);
        foreach (var g in later)
        {
            g.Status = GameStatus.NotPlayed;
            var w = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(x => x.GameId == g.Id && x.Status == ConfirmationWindowStatus.Open, ct);
            if (w is not null)
            {
                w.Status = ConfirmationWindowStatus.Closed;
                w.Timer.Status = TimerStatus.Ended;
                w.ClosedAt = DateTime.UtcNow;
            }
        }
        match.Status = MatchStatus.InProgress;
        match.WinnerTeamId = null;
        game.Status = GameStatus.InProgress;
        await operations.RemakeInternalAsync(match, game, new RemakeRequest(p.Type, request.Reason, p.TeamASide, p.TeamALineup, p.TeamBLineup), ct);
    }

    public async Task<(Guid?, Guid?, Guid?)> ScopeAsync(Guid entityId, CancellationToken ct)
    {
        var g = await access.GetGameAsync(entityId, ct);
        var m = await access.GetMatchAsync(g.MatchId, ct);
        return (m.TournamentId, m.Id, g.Id);
    }
}

internal static class MatchResultFlow
{
    /// <summary>
    /// After a result correction on a live match: move between InProgress and PendingFinalization so the series state
    /// matches the official score. Completed matches only notify observers (§28: no automatic rewrite of other matches).
    /// </summary>
    public static async Task ReconcileSeriesStateAsync(AmosDbContext db, MatchAccess access, MatchOperationsService operations,
        IEnumerable<IMatchResultObserver> observers, Match match, IClock clock, CancellationToken ct)
    {
        if (match.Status == MatchStatus.Completed)
        {
            foreach (var o in observers) await o.OnOfficialResultChangedAsync(match.Id, ct);
            return;
        }
        var finished = SeriesRules.IsFinished(match.TeamAScore, match.TeamBScore, await access.BestOfAsync(match, ct));
        var latest = await db.Set<Game>().Where(g => g.MatchId == match.Id).OrderByDescending(g => g.GameNumber).FirstOrDefaultAsync(ct);
        if (latest is null) return;
        if (finished && match.Status == MatchStatus.InProgress && latest.Status is GameStatus.AwaitingConfirmation or GameStatus.Ready or GameStatus.InProgress)
        {
            // The series is decided: the pending/running game will not be played (its attempt is kept, cancelled).
            var running = await db.Set<GameAttempt>().Where(a => a.GameId == latest.Id && a.Status == AttemptStatus.InProgress).ToListAsync(ct);
            foreach (var a in running)
            {
                a.Status = AttemptStatus.Cancelled;
                a.CancelReason = "Series decided by an official result change";
                a.CancelledAt = clock.UtcNow;
            }
            latest.Status = GameStatus.NotPlayed;
            var w = await db.Set<ConfirmationWindow>().FirstOrDefaultAsync(x => x.GameId == latest.Id && x.Status == ConfirmationWindowStatus.Open, ct);
            if (w is not null)
            {
                w.Status = ConfirmationWindowStatus.Closed;
                w.Timer.Status = TimerStatus.Ended;
                w.ClosedAt = clock.UtcNow;
            }
            match.Status = MatchStatus.PendingFinalization;
        }
        else if (!finished && match.Status == MatchStatus.PendingFinalization)
        {
            match.Status = MatchStatus.InProgress;
            match.WinnerTeamId = null;
            if (latest.Status == GameStatus.NotPlayed && await db.Set<GameAttempt>().AnyAsync(a => a.GameId == latest.Id, ct))
            {
                // A game interrupted by a match-level penalty: it is replayed from its planned lineups (Start Next Game).
                latest.Status = GameStatus.Ready;
                return;
            }
            var lastCompleted = await db.Set<Game>().Where(g => g.MatchId == match.Id && g.Status == GameStatus.Completed).OrderByDescending(g => g.GameNumber).FirstOrDefaultAsync(ct);
            if (lastCompleted is null)
            {
                latest.Status = GameStatus.Ready;
                return;
            }
            await operations.AdvanceAfterGameAsync(match, lastCompleted, null, ct);
        }
    }
}
