using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Matches.Domain;

/// <summary>Pure business rules of match operations — no I/O, fully unit-tested.</summary>
public static class MatchErrors
{
    public const string MatchNotFound = "MATCH_NOT_FOUND";
    public const string BanCheckNoGame = "BAN_CHECK_NO_GAME";
    public const string BanCheckImages = "BAN_CHECK_IMAGES";
    public const string BanCheckNoTiles = "BAN_CHECK_NO_TILES";
    public const string BanCheckExpired = "BAN_CHECK_EXPIRED";
    public const string BanCheckTilesInvalid = "BAN_CHECK_TILES_INVALID";
    public const string ResetDisabled = "MATCH_RESET_DISABLED";
    public const string ResetConfirmationMismatch = "MATCH_RESET_CONFIRMATION_MISMATCH";
    public const string ResetBlocked = "MATCH_RESET_BLOCKED";
    public const string ResetHasDiscipline = "MATCH_RESET_HAS_DISCIPLINE";
    public const string ResetBracketProgressed = "MATCH_RESET_BRACKET_PROGRESSED";
    public const string ResetLaterSwissRound = "MATCH_RESET_LATER_SWISS_ROUND";
    public const string GameNotFound = "GAME_NOT_FOUND";
    public const string AttemptNotFound = "ATTEMPT_NOT_FOUND";
    public const string MatchCodeTaken = "MATCH_CODE_TAKEN";
    public const string TeamsMustDiffer = "MATCH_TEAMS_MUST_DIFFER";
    public const string TeamNotInSeason = "MATCH_TEAM_NOT_IN_SEASON";
    public const string BestOfInvalid = "MATCH_BEST_OF_INVALID";
    /// <summary>Side-selection privilege: a team and a number of games between 1 and the Best Of.</summary>
    public const string SidePriorityInvalid = "MATCH_SIDE_PRIORITY_INVALID";
    public const string InvalidState = "MATCH_INVALID_STATE";
    public const string TeamNotInMatch = "MATCH_TEAM_NOT_IN_MATCH";
    public const string TeamAccountMissing = "MATCH_TEAM_ACCOUNT_MISSING";
    public const string AnotherMatchActive = "MATCH_ANOTHER_ACTIVE";
    public const string TeamInAnotherMatch = "MATCH_TEAM_IN_ANOTHER_MATCH";
    public const string NotEditable = "MATCH_NOT_EDITABLE";
    public const string RefereeNotAssigned = "MATCH_REFEREE_NOT_ASSIGNED";
    public const string TeamsNotJoined = "MATCH_TEAMS_NOT_JOINED";
    public const string ForceStartReasonRequired = "MATCH_FORCE_START_REASON_REQUIRED";
    public const string TeamSuspended = "MATCH_TEAM_SUSPENDED";
    public const string NotParticipant = "MATCH_NOT_PARTICIPANT";
    public const string SidesInvalid = "MATCH_SIDES_INVALID";
    public const string WinnerInvalid = "GAME_WINNER_INVALID";
    public const string GameInvalidState = "GAME_INVALID_STATE";
    public const string ConfirmationStillOpen = "GAME_CONFIRMATION_STILL_OPEN";
    public const string MatchNotFinished = "MATCH_NOT_FINISHED";
    public const string StatisticRequired = "GAME_STATISTIC_REQUIRED";
    public const string StatisticDisabled = "GAME_STATISTIC_DISABLED";
    public const string StatisticInvalid = "GAME_STATISTIC_INVALID";
    public const string DraftNotSaved = "DRAFT_NOT_SAVED";

    public const string LineupSize = "LINEUP_SIZE_INVALID";
    public const string LineupDuplicatePlayer = "LINEUP_DUPLICATE_PLAYER";
    public const string LineupDuplicatePosition = "LINEUP_DUPLICATE_POSITION";
    public const string LineupPlayerNotInRoster = "LINEUP_PLAYER_NOT_IN_ROSTER";
    public const string LineupPlayerIneligible = "LINEUP_PLAYER_INELIGIBLE";
    public const string LineupPlayerSuspended = "LINEUP_PLAYER_SUSPENDED";
    public const string LineupPositionSwap = "LINEUP_POSITION_SWAP_NOT_ALLOWED";
    public const string SubstitutionLimitGame = "SUBSTITUTION_LIMIT_PER_GAME";
    public const string SubstitutionLimitMatch = "SUBSTITUTION_LIMIT_PER_MATCH";
    public const string SubstitutionRestricted = "SUBSTITUTION_RESTRICTED_BY_PENALTY";

    public const string DraftSlotNotFound = "DRAFT_SLOT_NOT_FOUND";
    public const string DraftAlreadySaved = "DRAFT_ALREADY_SAVED";
    public const string DraftIncomplete = "DRAFT_INCOMPLETE";
    public const string DraftSlotForfeited = "DRAFT_SLOT_FORFEITED";
    public const string DraftHeroNotFound = "DRAFT_HERO_NOT_FOUND";
    public const string DraftHeroInactive = "DRAFT_HERO_INACTIVE";
    public const string DraftHeroDisabled = "DRAFT_HERO_DISABLED";
    public const string DraftHeroNotAvailable = "DRAFT_HERO_NOT_AVAILABLE";
    public const string DraftHeroAlreadyBanned = "DRAFT_HERO_ALREADY_BANNED";
    public const string DraftHeroAlreadyPicked = "DRAFT_HERO_ALREADY_PICKED";
    public const string DraftHeroPickedByOpponent = "DRAFT_HERO_PICKED_BY_OPPONENT";
    public const string DraftHeroGlobalUsed = "DRAFT_HERO_GLOBAL_BAN_PICK_USED";
    public const string DraftPlayerNotInLineup = "DRAFT_PLAYER_NOT_IN_LINEUP";
    public const string DraftPlayerAlreadyMapped = "DRAFT_PLAYER_ALREADY_MAPPED";
    public const string DraftValidationFailed = "DRAFT_VALIDATION_FAILED";
    public const string HiddenDraftNotActive = "HIDDEN_DRAFT_NOT_ACTIVE";
    public const string HiddenDraftAlreadyRevealed = "HIDDEN_DRAFT_ALREADY_REVEALED";

    public const string ConfirmationNotFound = "CONFIRMATION_NOT_FOUND";
    public const string ConfirmationClosed = "CONFIRMATION_CLOSED";
    public const string ConfirmationExpired = "CONFIRMATION_EXPIRED";
    public const string ConfirmationAlreadyConfirmed = "CONFIRMATION_ALREADY_CONFIRMED";
    public const string ConfirmationSideNotAllowed = "CONFIRMATION_SIDE_NOT_ALLOWED";
    public const string CampSignatureRequired = "CAMP_SIGNATURE_REQUIRED";
    public const string CampSignatureMissing = "CAMP_SIGNATURE_MISSING";
    public const string CampSignatureInvalid = "CAMP_SIGNATURE_INVALID";
    public const string CampSignatureNotFound = "CAMP_SIGNATURE_NOT_FOUND";
    /// <summary>The team receiving the side signs once the chooser has chosen it, not before (ADR-053).</summary>
    public const string CampSideNotChosen = "CAMP_SIDE_NOT_CHOSEN";
    public const string SelectionConfirmed = "MATCH_SELECTION_CONFIRMED";
    public const string SelectionNotConfirmed = "MATCH_SELECTION_NOT_CONFIRMED";
    public const string TimerInvalidAction = "TIMER_INVALID_ACTION";

    public const string OverrideNotFound = "OVERRIDE_NOT_FOUND";
    public const string OverrideNotPending = "OVERRIDE_NOT_PENDING";
    public const string OverrideUseAssist = "OVERRIDE_USE_ASSIST_BEFORE_CONFIRMATION";
    public const string OverrideNotTargetTeam = "OVERRIDE_NOT_TARGET_TEAM";
    public const string OverridePending = "OVERRIDE_ALREADY_PENDING";
    public const string OverrideDataChanged = "OVERRIDE_DATA_CHANGED";
    public const string SideDecisionNotAllowed = "SIDE_DECISION_REQUIRES_OVERRIDE";

    public const string RemakeCompletedGameNeedsApproval = "REMAKE_COMPLETED_GAME_REQUIRES_APPROVAL";
    public const string RemakeFullNeedsSetup = "REMAKE_FULL_REQUIRES_SIDES_AND_LINEUPS";

    public const string ChangeRequestNotFound = "CHANGE_REQUEST_NOT_FOUND";
    public const string ChangeRequestNotPending = "CHANGE_REQUEST_NOT_PENDING";
    public const string ChangeRequestDataChanged = "CHANGE_REQUEST_DATA_VERSION_CHANGED";
    public const string ChangeRequestTypeUnsupported = "CHANGE_REQUEST_TYPE_UNSUPPORTED";
    public const string ChangeRequestPayloadInvalid = "CHANGE_REQUEST_PAYLOAD_INVALID";
    public const string ChangeRequestOwnOnly = "CHANGE_REQUEST_CANCEL_OWN_ONLY";
}

public static class LineupRules
{
    public const int LineupSize = 5;

    /// <summary>Validates a 5-player starting lineup against the season roster (§12.1, §16, §24.1).</summary>
    public static string? Validate(IReadOnlyList<LineupEntry> lineup, IReadOnlyDictionary<Guid, bool> rosterEligibility, IReadOnlySet<Guid> suspended)
    {
        if (lineup.Count != LineupSize) return MatchErrors.LineupSize;
        if (lineup.Select(l => l.PlayerId).Distinct().Count() != LineupSize) return MatchErrors.LineupDuplicatePlayer;
        if (lineup.Select(l => l.Position).Distinct().Count() != LineupSize) return MatchErrors.LineupDuplicatePosition;
        foreach (var entry in lineup)
        {
            if (!rosterEligibility.TryGetValue(entry.PlayerId, out var eligible)) return MatchErrors.LineupPlayerNotInRoster;
            if (!eligible) return MatchErrors.LineupPlayerIneligible;
            if (suspended.Contains(entry.PlayerId)) return MatchErrors.LineupPlayerSuspended;
        }
        return null;
    }

    /// <summary>
    /// After the match started, players who stay in the lineup keep their position (no direct swap);
    /// a player who was substituted out may return at any position (§24.1).
    /// </summary>
    public static string? ValidateNoSwap(IReadOnlyList<LineupEntry> previous, IReadOnlyList<LineupEntry> next)
    {
        var previousPositions = previous.ToDictionary(l => l.PlayerId, l => l.Position);
        foreach (var entry in next)
            if (previousPositions.TryGetValue(entry.PlayerId, out var pos) && pos != entry.Position)
                return MatchErrors.LineupPositionSwap;
        return null;
    }

    /// <summary>One substitution per position whose player changed (returning players count again).</summary>
    public static IReadOnlyList<(PlayerPosition Position, Guid Out, Guid In)> Substitutions(IReadOnlyList<LineupEntry> previous, IReadOnlyList<LineupEntry> next)
    {
        var prev = previous.ToDictionary(l => l.Position, l => l.PlayerId);
        return next.Where(n => prev.TryGetValue(n.Position, out var p) && p != n.PlayerId)
            .Select(n => (n.Position, prev[n.Position], n.PlayerId)).ToList();
    }

    public static string? CheckLimits(int plannedThisGame, int countedInMatchBefore, int? maxPerGame, int? maxPerMatch)
    {
        if (maxPerGame is { } g && plannedThisGame > g) return MatchErrors.SubstitutionLimitGame;
        if (maxPerMatch is { } m && countedInMatchBefore + plannedThisGame > m) return MatchErrors.SubstitutionLimitMatch;
        return null;
    }

    public static bool SameLineup(IReadOnlyList<LineupEntry> a, IReadOnlyList<LineupEntry> b) =>
        a.Count == b.Count && a.All(x => b.Any(y => y.Position == x.Position && y.PlayerId == x.PlayerId));
}

public static class SeriesRules
{
    public static int WinsRequired(int bestOf) => bestOf / 2 + 1;

    public static bool IsFinished(int scoreA, int scoreB, int bestOf) => Math.Max(scoreA, scoreB) >= WinsRequired(bestOf);

    /// <summary>Deciding game: both teams one win from victory (BO3 1–1, BO5 2–2, BO7 3–3) (§22).</summary>
    public static bool IsDecidingGame(int scoreA, int scoreB, int bestOf) =>
        bestOf > 1 && scoreA == scoreB && scoreA == WinsRequired(bestOf) - 1;

    /// <summary>Official result for a whole-match loss (§31.6): 0–2 / 0–3 / 0–4.</summary>
    public static (int Winner, int Loser) MatchLossScore(int bestOf) => (WinsRequired(bestOf), 0);
}

public sealed record DraftValidationContext(
    IReadOnlySet<Guid> ActiveHeroIds,
    IReadOnlySet<Guid> AllHeroIds,
    IReadOnlySet<Guid>? AvailableHeroIds,
    IReadOnlySet<Guid> DisabledHeroIds,
    IReadOnlyList<DraftSlot> OtherSlots,
    IReadOnlySet<Guid> TeamPreviouslyUsedHeroIds,
    bool GlobalBanPickApplies,
    bool AllowMirrorPick);

public static class DraftRules
{
    /// <summary>Codes that are never bypassed by Warning Only mode (data integrity, §20.4).</summary>
    public static readonly IReadOnlySet<string> IntegrityCodes = new HashSet<string> { MatchErrors.DraftHeroNotFound };

    /// <summary>Returns all rule violations for putting <paramref name="heroId"/> in <paramref name="slot"/>.</summary>
    public static IReadOnlyList<string> Validate(DraftSlot slot, Guid heroId, DraftValidationContext ctx)
    {
        var errors = new List<string>();
        if (!ctx.AllHeroIds.Contains(heroId)) return [MatchErrors.DraftHeroNotFound];
        if (!ctx.ActiveHeroIds.Contains(heroId)) errors.Add(MatchErrors.DraftHeroInactive);
        if (ctx.DisabledHeroIds.Contains(heroId)) errors.Add(MatchErrors.DraftHeroDisabled);
        if (ctx.AvailableHeroIds is { } available && !available.Contains(heroId)) errors.Add(MatchErrors.DraftHeroNotAvailable);

        var others = ctx.OtherSlots.Where(s => s.Id != slot.Id && s.HeroId == heroId && s.Status == DraftSlotStatus.Entered).ToList();
        if (others.Any(s => s.ActionType == DraftActionType.Ban)) errors.Add(MatchErrors.DraftHeroAlreadyBanned);
        if (slot.ActionType == DraftActionType.Ban)
        {
            if (others.Any(s => s.ActionType == DraftActionType.Pick)) errors.Add(MatchErrors.DraftHeroAlreadyPicked);
        }
        else
        {
            if (others.Any(s => s.ActionType == DraftActionType.Pick && s.TeamId == slot.TeamId)) errors.Add(MatchErrors.DraftHeroAlreadyPicked);
            if (!ctx.AllowMirrorPick && others.Any(s => s.ActionType == DraftActionType.Pick && s.TeamId != slot.TeamId))
                errors.Add(MatchErrors.DraftHeroPickedByOpponent);
            // Global Ban/Pick: only the team's own previous picks are blocked; bans never count (§21).
            if (ctx.GlobalBanPickApplies && ctx.TeamPreviouslyUsedHeroIds.Contains(heroId)) errors.Add(MatchErrors.DraftHeroGlobalUsed);
        }
        return errors.Distinct().ToList();
    }

    /// <summary>Builds the empty slot list for an attempt from the configured sequence.</summary>
    public static List<DraftSlot> BuildSlots(Guid attemptId, IReadOnlyList<DraftStep> sequence, Guid blueTeamId, Guid redTeamId)
    {
        var order = 1;
        return sequence.Select(step => new DraftSlot
        {
            AttemptId = attemptId,
            ActionOrder = order++,
            Phase = step.Phase,
            Side = step.Side,
            TeamId = step.Side == DraftSide.Blue ? blueTeamId : redTeamId,
            ActionType = step.Action,
            Status = DraftSlotStatus.Empty,
        }).ToList();
    }

    /// <summary>Ban Slot Deduction penalty (§31.3): the team's last N ban slots are forfeited.</summary>
    public static void ApplyBanDeduction(List<DraftSlot> slots, Guid teamId, int count)
    {
        foreach (var slot in slots.Where(s => s.TeamId == teamId && s.ActionType == DraftActionType.Ban)
                     .OrderByDescending(s => s.ActionOrder).Take(Math.Max(0, count)))
            slot.Status = DraftSlotStatus.Forfeited;
    }
}
