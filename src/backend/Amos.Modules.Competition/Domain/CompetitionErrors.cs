namespace Amos.Modules.Competition.Domain;

/// <summary>Error codes (message keys) of the Competition module. The client translates them (§43).</summary>
public static class CompetitionErrors
{
    public const string StandingsTableNotFound = "STANDINGS_TABLE_NOT_FOUND";
    public const string StandingsTeamNotInTable = "STANDINGS_TEAM_NOT_IN_TABLE";
    public const string ManualRankOutOfRange = "STANDINGS_MANUAL_RANK_OUT_OF_RANGE";
    public const string ManualRankDuplicate = "STANDINGS_MANUAL_RANK_DUPLICATE";
    public const string ManualRankEmpty = "STANDINGS_MANUAL_RANK_EMPTY";
    public const string PendingTieBreak = "STANDINGS_PENDING_TIE_BREAK";
    public const string PublicationNotFound = "STANDINGS_PUBLICATION_NOT_FOUND";
    public const string QualificationEmpty = "STANDINGS_QUALIFICATION_EMPTY";
    public const string TieBreakTeamsNotTied = "STANDINGS_TIE_BREAK_TEAMS_NOT_TIED";

    public const string AdjustmentNotFound = "RANKING_ADJUSTMENT_NOT_FOUND";
    public const string AdjustmentPointsInvalid = "RANKING_ADJUSTMENT_POINTS_INVALID";
    public const string AdjustmentAlreadyRevoked = "RANKING_ADJUSTMENT_ALREADY_REVOKED";

    public const string StageNotFound = "COMPETITION_STAGE_NOT_FOUND";
    public const string GroupNotInStage = "COMPETITION_GROUP_NOT_IN_STAGE";
    public const string TeamNotInScope = "COMPETITION_TEAM_NOT_IN_SCOPE";
    public const string TeamsDuplicate = "COMPETITION_TEAMS_DUPLICATE";
    public const string NotEnoughTeams = "COMPETITION_NOT_ENOUGH_TEAMS";
    public const string LegsInvalid = "COMPETITION_LEGS_INVALID";
    public const string ScheduleAlreadyGenerated = "COMPETITION_SCHEDULE_ALREADY_GENERATED";
    public const string GroupsRequired = "COMPETITION_GROUPS_REQUIRED";
    public const string GroupHasMatches = "COMPETITION_GROUP_HAS_MATCHES";
    public const string DrawMethodInvalid = "COMPETITION_DRAW_METHOD_INVALID";
    public const string RoundInvalid = "COMPETITION_ROUND_INVALID";
    public const string RoundAlreadyPaired = "COMPETITION_ROUND_ALREADY_PAIRED";
    public const string PairingTeamsMustDiffer = "COMPETITION_PAIRING_TEAMS_MUST_DIFFER";
    public const string PairingRematch = "COMPETITION_PAIRING_REMATCH";
    public const string PairingIncomplete = "COMPETITION_PAIRING_INCOMPLETE";

    public const string BracketAlreadyExists = "BRACKET_ALREADY_EXISTS";
    public const string BracketNotFound = "BRACKET_NOT_FOUND";
    public const string BracketNodeNotFound = "BRACKET_NODE_NOT_FOUND";
    public const string BracketFormatInvalid = "BRACKET_FORMAT_INVALID";
    public const string BracketNodeNotReady = "BRACKET_NODE_NOT_READY";
    public const string BracketNodeHasMatch = "BRACKET_NODE_HAS_MATCH";
    public const string BracketNodeLocked = "BRACKET_NODE_LOCKED";
    public const string BracketTooManyTeams = "BRACKET_TOO_MANY_TEAMS";

    /// <summary>Swiss "first to N": the team already advanced or was eliminated and cannot be paired again.</summary>
    public const string SwissTeamFinished = "SWISS_TEAM_FINISHED";
    public const string SwissTeamAlreadyPaired = "SWISS_TEAM_ALREADY_PAIRED";
    public const string BracketBestOfInvalid = "BRACKET_BEST_OF_INVALID";

    // Hand-drawn bracket layouts (ADR-058).
    public const string BracketLayoutEmpty = "BRACKET_LAYOUT_EMPTY";
    public const string BracketLayoutCodeInvalid = "BRACKET_LAYOUT_CODE_INVALID";
    public const string BracketLayoutCodeDuplicate = "BRACKET_LAYOUT_CODE_DUPLICATE";
    public const string BracketLayoutPositionInvalid = "BRACKET_LAYOUT_POSITION_INVALID";
    public const string BracketLayoutTargetInvalid = "BRACKET_LAYOUT_TARGET_INVALID";
    public const string BracketLayoutSlotTaken = "BRACKET_LAYOUT_SLOT_TAKEN";
    public const string BracketLayoutCycle = "BRACKET_LAYOUT_CYCLE";
    public const string BracketLayoutFinalCount = "BRACKET_LAYOUT_FINAL_COUNT";
    public const string BracketLayoutEntriesMissing = "BRACKET_LAYOUT_ENTRIES_MISSING";
    /// <summary>The layout cannot be redrawn / re-paired once a bracket match exists.</summary>
    public const string BracketLayoutLocked = "BRACKET_LAYOUT_LOCKED";
    /// <summary>Re-drawing a started bracket: a match that already has a bracket match cannot be removed or renamed.</summary>
    public const string BracketLayoutMatchRemoved = "BRACKET_LAYOUT_MATCH_REMOVED";
    /// <summary>Re-drawing a started bracket: the new routes would send another team into a match already played or in progress.</summary>
    public const string BracketLayoutPlayedConflict = "BRACKET_LAYOUT_PLAYED_CONFLICT";
    /// <summary>Re-drawing a started bracket: a created match (not started) would lose one of its teams.</summary>
    public const string BracketLayoutMatchTeamsLost = "BRACKET_LAYOUT_MATCH_TEAMS_LOST";
    /// <summary>The layout has no first-round pairs yet: enter them before changing single slots.</summary>
    public const string BracketAwaitingEntries = "BRACKET_AWAITING_ENTRIES";
    public const string BracketEntrySlotInvalid = "BRACKET_ENTRY_SLOT_INVALID";
}

public static class CompetitionWarnings
{
    public const string ScoreRuleMissing = "SCORE_RULE_MISSING";
    public const string MatchWithoutWinner = "MATCH_WITHOUT_WINNER";
    public const string TowerDataIncomplete = "TOWER_DATA_INCOMPLETE";
    public const string PenaltySourceUnavailable = "PENALTY_SOURCE_UNAVAILABLE";
    public const string PendingTieBreak = "PENDING_TIE_BREAK";
    public const string CalculatedRankChanged = "CALCULATED_RANK_CHANGED";
    public const string BracketExistsInLaterStage = "BRACKET_EXISTS_IN_LATER_STAGE";
    public const string QualificationChanged = "QUALIFICATION_CHANGED";
    public const string SwissRematchUnavoidable = "SWISS_REMATCH_UNAVOIDABLE";
    public const string SwissRematch = "SWISS_REMATCH";
    public const string SwissFloat = "SWISS_FLOAT";
    public const string BracketMatchAlreadyStarted = "BRACKET_MATCH_ALREADY_STARTED";
    public const string BracketResultChangedDownstreamLocked = "BRACKET_RESULT_CHANGED_DOWNSTREAM_LOCKED";
    public const string BracketMatchWithoutWinner = "BRACKET_MATCH_WITHOUT_WINNER";
    public const string BracketMatchTeamsMismatch = "BRACKET_MATCH_TEAMS_MISMATCH";
}

/// <summary>Realtime events of the Competition module.</summary>
public static class CompetitionEvents
{
    public const string StandingsUpdated = "standings.updated";
    public const string StandingsPublished = "standings.published";
    public const string PendingTieBreak = "standings.pendingTieBreak";
    public const string CalculatedRankChanged = "standings.calculatedRankChanged";
    public const string BracketUpdated = "bracket.updated";
    public const string BracketWarning = "bracket.warning";
    public const string ScheduleGenerated = "competition.scheduleGenerated";

}
