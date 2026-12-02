using Amos.Modules.Matches.Domain;

namespace Amos.Modules.Matches.Application;

/// <summary>Realtime event names published by the Matches module.</summary>
public static class MatchEvents
{
    public const string Scheduled = "match.scheduled";
    public const string Updated = "match.updated";
    public const string Prepared = "match.prepared";
    public const string Started = "match.started";
    public const string GameStarted = "game.started";
    public const string GameEnded = "game.ended";
    public const string DraftUpdated = "draft.updated";
    public const string DraftSaved = "draft.saved";
    public const string HiddenDraftTimer = "draft.hiddenTimer";
    public const string HiddenDraftRevealed = "draft.hiddenRevealed";
    public const string ConfirmationOpened = "confirmation.opened";
    public const string ConfirmationSelection = "confirmation.selectionSaved";
    public const string ConfirmationTeamConfirmed = "confirmation.teamConfirmed";
    public const string ConfirmationTimer = "confirmation.timer";
    public const string ConfirmationClosed = "confirmation.closed";
    public const string OverrideRequested = "override.requested";
    public const string OverrideResolved = "override.resolved";
    public const string Remade = "game.remade";
    public const string ResultChanged = "match.resultChanged";
    public const string PendingFinalization = "match.pendingFinalization";
    public const string Completed = "match.completed";
    public const string ConnectionChanged = "match.connectionChanged";
    public const string SnapshotInvalidated = "match.snapshotInvalidated";
}

/// <summary>Penalty effects on live operations (§31.8). Implemented by the Discipline module.</summary>
public interface IMatchPenaltyEffects
{
    /// <summary>Number of ban slots the team forfeits in this game (Ban Slot Deduction).</summary>
    Task<int> BanSlotDeductionAsync(Guid matchId, int gameNumber, Guid teamId, CancellationToken ct);
    /// <summary>True when the team lost its side-selection right for this game (Side Selection Loss).</summary>
    Task<bool> HasSideSelectionLossAsync(Guid matchId, int gameNumber, Guid teamId, CancellationToken ct);
    /// <summary>Maximum substitutions allowed for the team in this match by penalty (Substitution Restriction); null = no restriction.</summary>
    Task<int?> SubstitutionRestrictionAsync(Guid matchId, Guid teamId, CancellationToken ct);
}

/// <summary>Invoked inside the End Match / result-change transaction (e.g. Competition bracket progression).</summary>
public interface IMatchResultObserver
{
    Task OnMatchCompletedAsync(Guid matchId, CancellationToken ct);
    Task OnOfficialResultChangedAsync(Guid matchId, CancellationToken ct);
}

public sealed record ChangeCapture(object Original, object? Impact);

/// <summary>Applies one Change Request type (§28). Discipline registers the PenaltyEdit handler.</summary>
public interface IChangeRequestHandler
{
    ChangeRequestType Type { get; }
    string EntityType { get; }
    /// <summary>Captures the current data (for Original Data and Data Version) and validates the proposal.</summary>
    Task<ChangeCapture> CaptureAsync(Guid entityId, string proposedJson, CancellationToken ct);
    /// <summary>Applies the proposal. Throws AppException to report Apply Failed.</summary>
    Task ApplyAsync(ChangeRequest request, CancellationToken ct);
    /// <summary>Tournament / match / game scope of the entity, for filtering and audit.</summary>
    Task<(Guid? TournamentId, Guid? MatchId, Guid? GameId)> ScopeAsync(Guid entityId, CancellationToken ct);
}

/// <summary>Penalty → match result operations, used by the Discipline module (§31.5–§31.7).</summary>
public interface IMatchResultService
{
    Task ApplyGameLossAsync(Guid gameId, Guid losingTeamId, Guid penaltyId, bool countGlobalBanPick, bool countStatistics, string reason, CancellationToken ct);
    Task ApplyMatchLossAsync(Guid matchId, Guid losingTeamId, MatchResultType resultType, Guid penaltyId, string reason, CancellationToken ct);
    /// <summary>Restores official results affected by a revoked penalty; the actual results were never changed.</summary>
    Task RevertPenaltyAsync(Guid penaltyId, string reason, CancellationToken ct);
    /// <summary>Disqualification "void played results": official result Voided, actual kept (§31.7).</summary>
    Task VoidMatchResultAsync(Guid matchId, Guid penaltyId, string reason, CancellationToken ct);
    /// <summary>Disqualification: a not-yet-started match will not be played.</summary>
    Task CancelUnplayedMatchAsync(Guid matchId, Guid penaltyId, string reason, CancellationToken ct);
    /// <summary>Matches of a team in a season, for disqualification impact preview.</summary>
    Task<IReadOnlyList<MatchScopeInfo>> TeamMatchesAsync(Guid seasonId, Guid teamId, CancellationToken ct);
    Task<MatchScopeInfo?> GetScopeAsync(Guid matchId, CancellationToken ct);
}

public sealed record MatchScopeInfo(Guid MatchId, Guid TournamentId, Guid SeasonId, Guid? StageId, Guid TeamAId, Guid TeamBId, string Status);
