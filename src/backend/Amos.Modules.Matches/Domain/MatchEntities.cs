using Amos.BuildingBlocks.Domain;
using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Domain;

/// <summary>
/// Match states (§19). Prepare Match → <see cref="Preparing"/> ("Prepared": several at once, teams in the room, Game 1
/// signed); Ready to start → <see cref="WaitingForTeams"/> (takes the single-active lock); Start → <see cref="InProgress"/> (ADR-049).
/// </summary>
public enum MatchStatus { Scheduled, Preparing, WaitingForTeams, InProgress, PendingFinalization, Completed, Postponed, Cancelled }

/// <summary>One of the two teams of a match, by position (Team A / Team B): stays right when the bracket changes the teams.</summary>
public enum MatchTeamSlot { TeamA, TeamB }

/// <summary>
/// Normal = official derived from games. Penalty types = official set by a penalty. Adjusted = official score set
/// through the approval workflow. Voided = official result cancelled (excluded from standings).
/// </summary>
public enum MatchResultType { Normal, MatchLoss, Forfeit, Walkover, Disqualification, Adjusted, Voided }

public enum MatchKind { Regular, Friendly, TieBreak, Additional }

public sealed class Match : AggregateRoot
{
    public string Code { get; set; } = null!;
    public Guid TournamentId { get; set; }
    public Guid SeasonId { get; set; }
    public Guid? StageId { get; set; }
    public Guid? GroupId { get; set; }
    public int? Round { get; set; }
    public int? MatchOrder { get; set; }
    public string? BracketPosition { get; set; }
    public string? Description { get; set; }
    public MatchKind Kind { get; set; } = MatchKind.Regular;
    public Guid TeamAId { get; set; }
    public Guid TeamBId { get; set; }
    /// <summary>Best Of chosen at scheduling; null = inherited from configuration.</summary>
    public int? BestOfOverride { get; set; }
    /// <summary>
    /// Side-selection privilege (e.g. the team coming straight from the upper bracket in a grand final): this team
    /// chooses the side of games 1 to <see cref="SidePriorityGames"/>, whatever their results. null = normal rules
    /// (Game 1 by the referee, then the loser of the previous game).
    /// </summary>
    public MatchTeamSlot? SidePriorityTeam { get; set; }
    public int? SidePriorityGames { get; set; }

    /// <summary>Team that chooses the side of this game by the match's privilege, or null when the normal rules apply.</summary>
    public Guid? SidePriorityChooser(int gameNumber) =>
        SidePriorityTeam is { } slot && gameNumber <= (SidePriorityGames ?? 0) ? (slot == MatchTeamSlot.TeamA ? TeamAId : TeamBId) : null;
    public DateTime? ScheduledStartTime { get; set; }
    /// <summary>Venue chosen for this match; null = from the configuration (Stage round &gt; Stage &gt; Season, ADR-055).</summary>
    public Guid? VenueId { get; set; }
    public DateTime? ActualStartTime { get; set; }
    public DateTime? ActualEndTime { get; set; }
    /// <summary>Official score (used by standings/bracket).</summary>
    public int TeamAScore { get; set; }
    public int TeamBScore { get; set; }
    /// <summary>Actual score from played games, never overwritten by penalties (§15, §31.6).</summary>
    public int ActualTeamAScore { get; set; }
    public int ActualTeamBScore { get; set; }
    public Guid? WinnerTeamId { get; set; }
    public Guid? AssignedRefereeId { get; set; }
    public MatchStatus Status { get; set; } = MatchStatus.Scheduled;
    public MatchResultType ResultType { get; set; } = MatchResultType.Normal;
    public Guid? ResultPenaltyId { get; set; }
    /// <summary>JSON SettingsOverride at match level (§10).</summary>
    public string? SettingsOverrideJson { get; set; }
    /// <summary>JSON MatchSettings resolved at Prepare Match; immutable afterwards.</summary>
    public string? SettingsSnapshotJson { get; set; }
    public string? TeamASnapshotJson { get; set; }
    public string? TeamBSnapshotJson { get; set; }
    /// <summary>True while the match is active; a filtered unique index allows only one (ADR-010).</summary>
    public bool? OperationLock { get; set; }
    public bool ForceStarted { get; set; }
    /// <summary>The referee hid the Global Ban/Pick panel from the team workspace (both teams). Shown by default.</summary>
    public bool TeamViewHideGlobalBanPick { get; set; }
    /// <summary>The referee hid the games table ("Các ván") from the team workspace (both teams). Shown by default.</summary>
    public bool TeamViewHideGames { get; set; }
    /// <summary>The referee hid the live Ban/Pick board from the team workspace (both teams). Shown by default.</summary>
    public bool TeamViewHideDraft { get; set; }
    public string? ForceStartReason { get; set; }
    public Guid? PreparedBy { get; set; }
    public DateTime? PreparedAt { get; set; }
    /// <summary>
    /// "Confirm selection" on the referee desk (ADR-051): Game 1 sides, lineups and signatures are locked while the match
    /// is still Prepared (allowed while another match is played). "Ready to start" confirms implicitly.
    /// </summary>
    public DateTime? SelectionConfirmedAt { get; set; }
    public Guid? SelectionConfirmedBy { get; set; }
    public string? PostponeReason { get; set; }
    public string? CancelReason { get; set; }

    public bool IsActive => Status is MatchStatus.Preparing or MatchStatus.WaitingForTeams or MatchStatus.InProgress or MatchStatus.PendingFinalization;
}

public enum GameStatus { AwaitingConfirmation, Ready, InProgress, Completed, NotPlayed }

public enum GameResultSource { Played, PenaltyGameLoss, PenaltyMatchLoss }

public sealed class Game : AggregateRoot
{
    public Guid MatchId { get; set; }
    public int GameNumber { get; set; }
    public GameStatus Status { get; set; }
    public bool IsDecidingGame { get; set; }
    /// <summary>Planned sides for the next attempt (inherited / confirmed).</summary>
    public Guid BlueTeamId { get; set; }
    public Guid RedTeamId { get; set; }
    /// <summary>Team entitled to choose the side (loser of the previous game, or Referee decision after Game Loss).</summary>
    public Guid? SideChooserTeamId { get; set; }
    public string? SideChooserDecisionReason { get; set; }
    public Guid? OfficialWinnerTeamId { get; set; }
    public Guid? OfficialLoserTeamId { get; set; }
    public GameResultSource? OfficialResultSource { get; set; }
    public Guid? OfficialAttemptId { get; set; }
    public Guid? PenaltyId { get; set; }
    /// <summary>Referee decision for a penalized game that was drafted and played (§21, §31.5).</summary>
    public bool CountsForGlobalBanPick { get; set; } = true;
    public bool CountsForStatistics { get; set; } = true;
    public string? PenaltyDecisionReason { get; set; }
}

public enum AttemptStatus { InProgress, Completed, Cancelled }

public enum DraftStatus { Editing, Saved }

public enum RemakeType { SameDraft, NewDraft, Full }

public enum TimerStatus { Running, Paused, Expired, Ended }

/// <summary>
/// Server-authoritative countdown (§26, ADR-012). Remaining time is always computed from server timestamps.
/// </summary>
public sealed class TimerState
{
    public DateTime StartedAt { get; set; }
    public int DurationSeconds { get; set; }
    public DateTime? PausedAt { get; set; }
    public double PausedSeconds { get; set; }
    public TimerStatus Status { get; set; }
    public DateTime? FinishedAt { get; set; }

    public static TimerState Start(DateTime now, int seconds) => new() { StartedAt = now, DurationSeconds = seconds, Status = TimerStatus.Running };

    public double RemainingSeconds(DateTime now)
    {
        if (Status is TimerStatus.Expired or TimerStatus.Ended) return 0;
        var pausedNow = Status == TimerStatus.Paused && PausedAt is { } p ? (now - p).TotalSeconds : 0;
        var elapsed = (now - StartedAt).TotalSeconds - PausedSeconds - pausedNow;
        return Math.Max(0, DurationSeconds - elapsed);
    }

    public DateTime? ExpiresAt => Status == TimerStatus.Running ? StartedAt.AddSeconds(DurationSeconds + PausedSeconds) : null;

    public bool IsFinished => Status is TimerStatus.Expired or TimerStatus.Ended;

    /// <summary>Returns true when the timer has just expired.</summary>
    public bool CheckExpiry(DateTime now)
    {
        if (Status != TimerStatus.Running || RemainingSeconds(now) > 0) return false;
        Status = TimerStatus.Expired;
        FinishedAt = now;
        return true;
    }
}

public sealed class GameAttempt : AggregateRoot
{
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public int AttemptNumber { get; set; }
    public Guid BlueTeamId { get; set; }
    public Guid RedTeamId { get; set; }
    public AttemptStatus Status { get; set; }
    public DateTime StartedAt { get; set; }
    public DateTime? EndedAt { get; set; }
    public Guid? ActualWinnerTeamId { get; set; }
    public DraftStatus DraftStatus { get; set; } = DraftStatus.Editing;
    public DateTime? DraftSavedAt { get; set; }
    public Guid? DraftSavedBy { get; set; }
    public int DraftVersion { get; set; }
    public bool IsHiddenDraft { get; set; }
    public TimerState? HiddenDraftTimer { get; set; }
    public DateTime? HiddenDraftRevealedAt { get; set; }
    public bool IgnoreGlobalBanPick { get; set; }
    public bool AllowMirrorPick { get; set; }
    /// <summary>JSON list of DraftStep used for this attempt.</summary>
    public string DraftSequenceJson { get; set; } = "[]";
    public RemakeType? CreatedByRemake { get; set; }
    public string? CancelReason { get; set; }
    public Guid? CancelledBy { get; set; }
    public DateTime? CancelledAt { get; set; }

    public bool IsDraftVisibleToPublic => !IsHiddenDraft || HiddenDraftRevealedAt is not null;
}

/// <summary>
/// Official planned lineup of a team for the next attempt of a game: inherited from the previous game,
/// replaced only by a valid confirmation / referee assist / accepted override (never by unconfirmed selections).
/// </summary>
public sealed class GameLineup
{
    public Guid GameId { get; set; }
    public Guid TeamId { get; set; }
    public PlayerPosition Position { get; set; }
    public Guid PlayerId { get; set; }
    public string PlayerName { get; set; } = null!;
}

/// <summary>Starting lineup of a team for one attempt (immutable once the attempt starts).</summary>
public sealed class AttemptLineup
{
    public Guid AttemptId { get; set; }
    public Guid TeamId { get; set; }
    public PlayerPosition Position { get; set; }
    public Guid PlayerId { get; set; }
    public string PlayerName { get; set; } = null!;
}

public enum DraftSlotStatus { Empty, Entered, Forfeited }

public sealed class DraftSlot
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AttemptId { get; set; }
    public int ActionOrder { get; set; }
    public int Phase { get; set; }
    public DraftSide Side { get; set; }
    public Guid TeamId { get; set; }
    public DraftActionType ActionType { get; set; }
    public Guid? HeroId { get; set; }
    public Guid? PlayerId { get; set; }
    public DraftSlotStatus Status { get; set; }
    public DateTime? UpdatedAt { get; set; }
    public Guid? UpdatedBy { get; set; }
}

/// <summary>Rule violations accepted in Warning Only mode (§20.4).</summary>
public sealed class DraftViolation
{
    public long Id { get; set; }
    public Guid AttemptId { get; set; }
    public int ActionOrder { get; set; }
    public string Code { get; set; } = null!;
    public Guid? HeroId { get; set; }
    public Guid? TeamId { get; set; }
    public DateTime RecordedAt { get; set; }
    public Guid? RecordedBy { get; set; }
    public bool Resolved { get; set; }
}

public enum ConfirmationWindowStatus { Open, Closed }
public enum ConfirmationCloseReason { BothConfirmed, Timeout, EndedEarly }

/// <summary>Deadline for both teams to confirm side + lineup for the next game (§25). Not a break timer.</summary>
public sealed class ConfirmationWindow : AggregateRoot
{
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public ConfirmationWindowStatus Status { get; set; }
    public TimerState Timer { get; set; } = null!;
    public DateTime? ClosedAt { get; set; }
    public ConfirmationCloseReason? CloseReason { get; set; }
}

public enum TeamConfirmationStatus { Pending, Confirmed, TimedOut }

public sealed class TeamConfirmation : AggregateRoot
{
    public Guid WindowId { get; set; }
    public Guid TeamId { get; set; }
    public bool CanChooseSide { get; set; }
    public TeamConfirmationStatus Status { get; set; }
    /// <summary>Unconfirmed working selection, visible only to the team itself (§25.2).</summary>
    public DraftSide? PendingSide { get; set; }
    public string? PendingLineupJson { get; set; }
    public DraftSide? ConfirmedSide { get; set; }
    public string? ConfirmedLineupJson { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public Guid? ConfirmedByUserId { get; set; }
    public Guid? ConfirmedSessionId { get; set; }
    public Guid? ConfirmedDeviceId { get; set; }
    public bool RefereeAssisted { get; set; }
    public string? RefereeAssistReason { get; set; }
}

public enum CampSignatureSource { Team, Referee }

/// <summary>
/// Signature of a team on the camp (side) selection of one game, shown in "Sign for Camp Selection" of the Match
/// Report (ADR-049). Game 1: signed on the referee desk after Prepare; Game 2+: with the team confirmation. One per
/// game and team; signing again replaces it. The PNG lives in the private file category "signatures".
/// </summary>
public sealed class CampSignature : Entity
{
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public Guid TeamId { get; set; }
    public string FilePath { get; set; } = string.Empty;
    public CampSignatureSource Source { get; set; }
    public DateTime SignedAt { get; set; }
    public Guid? SignedByUserId { get; set; }
}

/// <summary>
/// Check of the in-game ban list against Global Ban/Pick (ADR-057): OBS / referee uploads screenshots of one team's
/// "Ban heroes" list, confirms the recognised heroes, and the result is kept per game and team for the referees.
/// Hero id lists are JSON arrays; <c>Expected</c> is the list that applied when the check was saved.
/// </summary>
public sealed class BanScreenCheck : Entity
{
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public int GameNumber { get; set; }
    public Guid TeamId { get; set; }
    /// <summary>Global Ban/Pick counted for this game (off, or reset for a deciding game → only locked heroes expected).</summary>
    public bool GlobalBanPickApplied { get; set; }
    public string ExpectedHeroIdsJson { get; set; } = "[]";
    /// <summary>Heroes found on the screenshots, as confirmed.</summary>
    public string FoundHeroIdsJson { get; set; } = "[]";
    public string MissingHeroIdsJson { get; set; } = "[]";
    public string ExtraHeroIdsJson { get; set; } = "[]";
    public bool IsCorrect { get; set; }
    /// <summary>File store paths of the screenshots (evidence).</summary>
    public string ScreenshotPathsJson { get; set; } = "[]";
    /// <summary>Each tile as reviewed (<see cref="BanScreenCheckTile"/>): the crop, the hero chosen and the one suggested.</summary>
    public string TilesJson { get; set; } = "[]";
    public DateTime CheckedAt { get; set; }
    public Guid? CheckedByUserId { get; set; }
    public string? CheckedByName { get; set; }
}

/// <summary>A tile of a saved ban screen check. <c>HeroId</c> null = not a hero; <c>CropPath</c> = file store path of the crop.</summary>
public sealed record BanScreenCheckTile(int ImageIndex, int Index, string CropPath, Guid? HeroId, Guid? SuggestedHeroId, string Confidence);

/// <summary>Substitutions counted when a game attempt starts (§24.1).</summary>
public sealed class SubstitutionRecord
{
    public long Id { get; set; }
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public Guid AttemptId { get; set; }
    public Guid TeamId { get; set; }
    public PlayerPosition Position { get; set; }
    public Guid OutPlayerId { get; set; }
    public Guid InPlayerId { get; set; }
    public DateTime CountedAt { get; set; }
}

/// <summary>`Applied`: applied at once by a referee with Matches.OverrideWithoutAcceptance (no acceptance by the target team).</summary>
public enum OverrideStatus { Pending, Accepted, Rejected, Expired, Cancelled, Applied }

/// <summary>Referee Override Case 2 (§27.2, ADR-052): change after confirm/timeout that the target team must accept.</summary>
public sealed class OverrideRequest : AggregateRoot
{
    public Guid MatchId { get; set; }
    public Guid GameId { get; set; }
    public Guid TargetTeamId { get; set; }
    public Guid OpponentTeamId { get; set; }
    public string PreviousDataJson { get; set; } = null!;
    public string ProposedDataJson { get; set; } = null!;
    public string Reason { get; set; } = null!;
    public Guid RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; }
    public TimerState Timer { get; set; } = null!;
    public OverrideStatus Status { get; set; }
    public Guid? RespondedBy { get; set; }
    public DateTime? RespondedAt { get; set; }
    public string? ResponseNote { get; set; }
}

[Amos.BuildingBlocks.Persistence.NotSynchronized]
public sealed class MatchRoomPresence
{
    public Guid MatchId { get; set; }
    public Guid SessionId { get; set; }
    public Guid UserId { get; set; }
    public Guid? TeamId { get; set; }
    public Guid? DeviceId { get; set; }
    public DateTime FirstJoinedAt { get; set; }
    public DateTime LastJoinedAt { get; set; }
    public int JoinCount { get; set; }
}

public sealed class TeamGameStatistics
{
    public Guid AttemptId { get; set; }
    public Guid TeamId { get; set; }
    public int? TowersDestroyed { get; set; }
    public int? Kills { get; set; }
    public int? Gold { get; set; }
    public int? Objectives { get; set; }
    // Detail of the game summary export (imported from the game server's file, not typed by the referee).
    public int? Deaths { get; set; }
    public int? Assists { get; set; }
    public int? DamageDealt { get; set; }
    public int? DamageTaken { get; set; }
    public int? Dragons { get; set; }
    public int? DarkSlayers { get; set; }
    public int? AncientDragons { get; set; }
    public bool? FirstTower { get; set; }
    /// <summary>Game time of the team's first tower, in seconds.</summary>
    public int? FirstTowerSeconds { get; set; }
}

public sealed class PlayerGameStatistics
{
    public Guid AttemptId { get; set; }
    public Guid PlayerId { get; set; }
    public Guid TeamId { get; set; }
    public int? Kills { get; set; }
    public int? Deaths { get; set; }
    public int? Assists { get; set; }
    // Detail of the game summary export (imported from the game server's file, not typed by the referee).
    public int? Gold { get; set; }
    public int? DamageDealt { get; set; }
    public int? DamageTaken { get; set; }
    public int? Healing { get; set; }
    public int? LastHits { get; set; }
    public int? JungleKills { get; set; }
    public int? Level { get; set; }
    /// <summary>Kill participation in percent (GroupRatio of the export).</summary>
    public int? KillParticipation { get; set; }
    /// <summary>Game score of the performance (KDAScore of the export).</summary>
    public int? KdaScore { get; set; }
    /// <summary>Hero id of the game server (HeroID of the export), not the AMOS hero id.</summary>
    public int? GameHeroId { get; set; }
}

public sealed class AttemptResultDetails
{
    public Guid AttemptId { get; set; }
    public int? DurationSeconds { get; set; }
    public Guid? MvpPlayerId { get; set; }
    /// <summary>JSON array of private result screenshot paths ("evidence/..."), in upload order.</summary>
    public string ScreenshotPathsJson { get; set; } = "[]";
    public string? RefereeNotes { get; set; }
    /// <summary>Battle id of the game server when the statistics were imported from its game summary export.</summary>
    public string? ImportedBattleId { get; set; }
    /// <summary>
    /// The imported export row as is (JSON object: params, info, teams, players), so nothing of the file is lost
    /// (items, arcana, runes, summoner spells, ban / pick timing, ...). Null = nothing imported.
    /// </summary>
    public string? ImportedSummaryJson { get; set; }
}

/// <summary>Result screenshots of a game (several images of the in-game result screens), stored as a JSON array.</summary>
public static class ResultScreenshots
{
    public const int Max = 10;
    public const int MaxPathLength = 512;

    public static IReadOnlyList<string> Normalize(IReadOnlyList<string>? paths) =>
        (paths ?? []).Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p.Trim()).Distinct(StringComparer.Ordinal).ToList();

    public static bool IsValid(IReadOnlyList<string>? paths)
    {
        var list = Normalize(paths);
        return list.Count <= Max && list.All(p => p.Length <= MaxPathLength && p.StartsWith("evidence/", StringComparison.Ordinal));
    }

    public static string Serialize(IReadOnlyList<string>? paths) => System.Text.Json.JsonSerializer.Serialize(Normalize(paths));

    public static IReadOnlyList<string> Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return [];
        try { return System.Text.Json.JsonSerializer.Deserialize<List<string>>(json) ?? []; }
        catch (System.Text.Json.JsonException) { return []; }
    }
}

public enum ChangeRequestType
{
    DraftEdit, SideEdit, LineupEdit, GameResultEdit, MatchResultEdit, ResultCancellation, RemakeCompletedGame, PenaltyEdit,
}

public enum ChangeRequestStatus { Pending, Approved, Rejected, Cancelled, Applied, ApplyFailed }

/// <summary>Approval workflow request (§28). One Referee Lead or Admin approval is enough.</summary>
public sealed class ChangeRequest : AggregateRoot
{
    public ChangeRequestType RequestType { get; set; }
    public string RelatedEntityType { get; set; } = null!;
    public Guid RelatedEntityId { get; set; }
    public Guid? TournamentId { get; set; }
    public Guid? MatchId { get; set; }
    public Guid? GameId { get; set; }
    public string OriginalDataJson { get; set; } = null!;
    public string ProposedDataJson { get; set; } = null!;
    /// <summary>Hash of the original data; Apply fails if the data changed since the request (§28 Data Version).</summary>
    public string DataVersion { get; set; } = null!;
    public string Reason { get; set; } = null!;
    public string? EvidencePath { get; set; }
    public Guid RequestedBy { get; set; }
    public DateTime RequestedAt { get; set; }
    public Guid? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? ReviewNotes { get; set; }
    public ChangeRequestStatus Status { get; set; }
    public string? ApplyError { get; set; }
    public string? ImpactJson { get; set; }
    public bool IsDirectEdit { get; set; }
}

public sealed record TeamSnapshot(Guid Id, string Code, string FullName, string ShortName, string? LogoPath);

public sealed record LineupEntry(PlayerPosition Position, Guid PlayerId);
