using System.Text.Json;
using System.Text.Json.Serialization;
using Amos.BuildingBlocks.Errors;

namespace Amos.Modules.Tournaments.Settings;

public enum DraftSide { Blue, Red }
public enum DraftActionType { Ban, Pick }
public enum DraftValidationMode { Strict, WarningOnly }
public enum StatisticRequirement { Disabled, Optional, Required }

/// <summary>One step of the configured Ban/Pick order.</summary>
public sealed record DraftStep(int Phase, DraftSide Side, DraftActionType Action);

/// <param name="MinimumBestOf">
/// Deciding game rules apply only to series of at least this Best Of (e.g. 7 = only game 7 of a BO7 resets
/// Global Ban/Pick; the deciding games of BO3/BO5 keep the normal rules). Null = every Best Of.
/// </param>
public sealed record DecidingGameSettings(
    bool IgnoreGlobalBanPick,
    bool AllowMirrorPick,
    bool HiddenDraft,
    int HiddenDraftDurationSeconds,
    IReadOnlyList<DraftStep>? DraftSequence,
    IReadOnlyList<Guid>? AvailableHeroIds,
    int? MinimumBestOf = null);

/// <summary>Ranking points by exact score for one Best Of (§32). Example only; never applied implicitly.</summary>
public sealed record ScorePointsRule(int BestOf, int WinnerGames, int LoserGames, decimal WinnerPoints, decimal LoserPoints);

public enum RankingPointsMode { PerMatchWin, PerGameWin, PerScore }

public sealed record RankingSettings(
    RankingPointsMode Mode,
    decimal PointsPerMatchWin,
    decimal PointsPerGameWin,
    IReadOnlyList<ScorePointsRule> ScoreRules,
    IReadOnlyList<string> TieBreakers);

public static class TieBreakerCriteria
{
    public const string MatchWins = "MatchWins";
    public const string RankingPoints = "RankingPoints";
    public const string GameDifference = "GameDifference";
    public const string HeadToHead = "HeadToHead";
    public const string TieBreakMatch = "TieBreakMatch";
    public const string GameWins = "GameWins";
    public const string TotalTowersDestroyed = "TotalTowersDestroyed";
    public const string TotalTowersLost = "TotalTowersLost";
    public const string TowerDifference = "TowerDifference";
    public const string HeadToHeadTowersDestroyed = "HeadToHeadTowersDestroyed";
    public const string HeadToHeadTowerDifference = "HeadToHeadTowerDifference";

    public static readonly IReadOnlyList<string> All =
    [
        MatchWins, RankingPoints, GameDifference, HeadToHead, TieBreakMatch, GameWins, TotalTowersDestroyed,
        TotalTowersLost, TowerDifference, HeadToHeadTowersDestroyed, HeadToHeadTowerDifference,
    ];

    public static readonly IReadOnlyList<string> Default = [MatchWins, RankingPoints, GameDifference, HeadToHead, TieBreakMatch];
}

public static class StatisticFields
{
    public const string TowersDestroyed = "TowersDestroyed";
    public const string Duration = "Duration";
    public const string Kills = "Kills";
    public const string Gold = "Gold";
    public const string PlayerKda = "PlayerKda";
    public const string Mvp = "Mvp";
    public const string Objectives = "Objectives";
    public const string ResultScreenshot = "ResultScreenshot";
    public const string RefereeNotes = "RefereeNotes";

    public static readonly IReadOnlyList<string> All = [TowersDestroyed, Duration, Kills, Gold, PlayerKda, Mvp, Objectives, ResultScreenshot, RefereeNotes];
}

/// <summary>
/// Fully resolved configuration (§10). Snapshotted into the match at Prepare Match; later changes to
/// Season/Stage configuration never affect a prepared match.
/// </summary>
/// <param name="TeamConfirmationPassword">
/// Teams re-enter their account password to Confirm side / lineup between games (§25.1, default true). Optional
/// parameter so snapshots and defaults stored before the setting existed keep requiring the password.
/// </param>
/// <param name="TeamWebMatchAccess">
/// Team accounts may open the match room in a web browser (default true). False: only the Team Desktop app enters the
/// match; on the web teams see their schedule, Game 1 lineup and item requests (ADR-055).
/// </param>
/// <param name="LineupDeadline">Teams submit their Game 1 lineup before the match (null = disabled, ADR-055).</param>
/// <param name="ItemDeadline">Teams register the items they bring into the venue areas (null = disabled, ADR-055).</param>
/// <param name="EventTimeZone">Time zone of fixed-time deadlines (null = Asia/Ho_Chi_Minh).</param>
/// <param name="Reminders">Deadline reminders of the lineup / item submissions (null = <see cref="SubmissionReminders.Default"/>, ADR-056).</param>
/// <param name="CampSignatureRequired">
/// Both teams must sign the camp (side) selection of every game before it can go on: Game 1 on the referee desk after
/// Prepare, Game 2+ in the team confirmation (ADR-049, default false). Signatures always show on the Match Report.
/// </param>
public sealed record MatchSettings(
    int BestOf,
    int ConfirmationTimeLimitSeconds,
    int OverrideConfirmationTimeLimitSeconds,
    bool OverridePasswordConfirmation,
    bool GlobalBanPickEnabled,
    DraftValidationMode DraftValidationMode,
    IReadOnlyList<DraftStep> DraftSequence,
    int HiddenDraftDurationSeconds,
    DecidingGameSettings DecidingGame,
    IReadOnlyList<Guid>? AvailableHeroIds,
    IReadOnlyList<Guid> DisabledHeroIds,
    int? MaxSubstitutionsPerGame,
    int? MaxSubstitutionsPerMatch,
    IReadOnlyDictionary<string, StatisticRequirement> GameStatistics,
    RankingSettings Ranking,
    bool TeamConfirmationPassword = true,
    bool CampSignatureRequired = false,
    bool TeamWebMatchAccess = true,
    SubmissionDeadline? LineupDeadline = null,
    SubmissionDeadline? ItemDeadline = null,
    string? EventTimeZone = null,
    SubmissionReminders? Reminders = null)
{
    [JsonIgnore] public SubmissionDeadline LineupDeadlineRule => LineupDeadline ?? SubmissionDeadline.Off;
    [JsonIgnore] public SubmissionDeadline ItemDeadlineRule => ItemDeadline ?? SubmissionDeadline.Off;
    [JsonIgnore] public SubmissionReminders RemindersRule => Reminders ?? SubmissionReminders.Default;
    [JsonIgnore] public TimeZoneInfo EventZone => Settings.EventTimeZone.Resolve(EventTimeZone);

    public bool UnlimitedSubstitutions => MaxSubstitutionsPerGame is null && MaxSubstitutionsPerMatch is null;

    /// <summary>True when the deciding game of this series uses the Deciding Game rules (see <see cref="DecidingGameSettings.MinimumBestOf"/>).</summary>
    public bool DecidingGameRulesApply => DecidingGame.MinimumBestOf is not { } min || BestOf >= min;
    public int WinsRequired => BestOf / 2 + 1;

    // Declared before TechnicalDefault: static initializers run in textual order.
    public static IReadOnlyList<DraftStep> StandardSequence { get; } =
    [
        new(1, DraftSide.Blue, DraftActionType.Ban), new(1, DraftSide.Red, DraftActionType.Ban),
        new(1, DraftSide.Blue, DraftActionType.Ban), new(1, DraftSide.Red, DraftActionType.Ban),
        new(1, DraftSide.Blue, DraftActionType.Pick), new(1, DraftSide.Red, DraftActionType.Pick),
        new(1, DraftSide.Red, DraftActionType.Pick), new(1, DraftSide.Blue, DraftActionType.Pick),
        new(1, DraftSide.Blue, DraftActionType.Pick), new(1, DraftSide.Red, DraftActionType.Pick),
        new(2, DraftSide.Red, DraftActionType.Ban), new(2, DraftSide.Blue, DraftActionType.Ban),
        new(2, DraftSide.Red, DraftActionType.Ban), new(2, DraftSide.Blue, DraftActionType.Ban),
        new(2, DraftSide.Red, DraftActionType.Pick), new(2, DraftSide.Blue, DraftActionType.Pick),
        new(2, DraftSide.Blue, DraftActionType.Pick), new(2, DraftSide.Red, DraftActionType.Pick),
    ];

    /// <summary>Technical Proposal defaults (architecture-decisions.md). Configurable by Admin.</summary>
    public static MatchSettings TechnicalDefault { get; } = new(
        BestOf: 3,
        ConfirmationTimeLimitSeconds: 120,
        OverrideConfirmationTimeLimitSeconds: 60,
        OverridePasswordConfirmation: true,
        GlobalBanPickEnabled: false,
        DraftValidationMode: DraftValidationMode.Strict,
        DraftSequence: StandardSequence,
        HiddenDraftDurationSeconds: 60,
        DecidingGame: new DecidingGameSettings(true, true, true, 60, null, null),
        AvailableHeroIds: null,
        DisabledHeroIds: [],
        MaxSubstitutionsPerGame: null,
        MaxSubstitutionsPerMatch: null,
        GameStatistics: StatisticFields.All.ToDictionary(f => f, f => StatisticRequirement.Optional),
        Ranking: new RankingSettings(RankingPointsMode.PerMatchWin, 1, 0, [], TieBreakerCriteria.Default),
        TeamConfirmationPassword: true,
        CampSignatureRequired: false,
        TeamWebMatchAccess: true,
        LineupDeadline: SubmissionDeadline.Off,
        ItemDeadline: SubmissionDeadline.Off,
        EventTimeZone: Settings.EventTimeZone.Default,
        Reminders: SubmissionReminders.Default);


    public void Validate()
    {
        static void Fail(string field) => throw new ValidationException(TournamentErrors.SettingsInvalid, new Dictionary<string, object?> { ["field"] = field });
        if (BestOf is not (1 or 3 or 5 or 7)) Fail("bestOf");
        if (ConfirmationTimeLimitSeconds is < 10 or > 3600) Fail("confirmationTimeLimitSeconds");
        if (OverrideConfirmationTimeLimitSeconds is < 10 or > 3600) Fail("overrideConfirmationTimeLimitSeconds");
        if (HiddenDraftDurationSeconds is < 5 or > 3600) Fail("hiddenDraftDurationSeconds");
        if (DecidingGame.HiddenDraftDurationSeconds is < 5 or > 3600) Fail("decidingGame.hiddenDraftDurationSeconds");
        ValidateSequence(DraftSequence, "draftSequence");
        if (DecidingGame.DraftSequence is { } ds) ValidateSequence(ds, "decidingGame.draftSequence");
        if (DecidingGame.MinimumBestOf is not (null or 3 or 5 or 7)) Fail("decidingGame.minimumBestOf");
        if (MaxSubstitutionsPerGame is < 0 || MaxSubstitutionsPerMatch is < 0) Fail("maxSubstitutions");
        if (GameStatistics.Keys.Any(k => !StatisticFields.All.Contains(k))) Fail("gameStatistics");
        if (Ranking.TieBreakers.Any(t => !TieBreakerCriteria.All.Contains(t)) || Ranking.TieBreakers.Distinct().Count() != Ranking.TieBreakers.Count) Fail("ranking.tieBreakers");
        if (Ranking.ScoreRules.Any(r => r.WinnerGames != r.BestOf / 2 + 1 || r.LoserGames < 0 || r.LoserGames >= r.WinnerGames)) Fail("ranking.scoreRules");
        if (LineupDeadline?.Problem() is { } lp) Fail("lineupDeadline." + lp);
        if (ItemDeadline?.Problem() is { } ip) Fail("itemDeadline." + ip);
        if (EventTimeZone is not null && !Settings.EventTimeZone.TryResolve(EventTimeZone, out _)) Fail("eventTimeZone");
        if (Reminders?.Problem() is { } rp) Fail("reminders." + rp);
    }

    private static void ValidateSequence(IReadOnlyList<DraftStep> steps, string field)
    {
        var picksBlue = steps.Count(s => s.Side == DraftSide.Blue && s.Action == DraftActionType.Pick);
        var picksRed = steps.Count(s => s.Side == DraftSide.Red && s.Action == DraftActionType.Pick);
        if (steps.Count == 0 || steps.Count > 40 || picksBlue != 5 || picksRed != 5 || steps.Any(s => s.Phase < 1))
            throw new ValidationException(TournamentErrors.SettingsInvalid, new Dictionary<string, object?> { ["field"] = field });
    }
}

/// <summary>Partial configuration at Season / Stage / Match level. Null = inherit.</summary>
public sealed record SettingsOverride
{
    public int? BestOf { get; init; }
    public int? ConfirmationTimeLimitSeconds { get; init; }
    public int? OverrideConfirmationTimeLimitSeconds { get; init; }
    public bool? OverridePasswordConfirmation { get; init; }
    public bool? TeamConfirmationPassword { get; init; }
    public bool? CampSignatureRequired { get; init; }
    public bool? TeamWebMatchAccess { get; init; }
    public SubmissionDeadline? LineupDeadline { get; init; }
    public SubmissionDeadline? ItemDeadline { get; init; }
    public string? EventTimeZone { get; init; }
    public SubmissionReminders? Reminders { get; init; }
    public bool? GlobalBanPickEnabled { get; init; }
    public DraftValidationMode? DraftValidationMode { get; init; }
    public IReadOnlyList<DraftStep>? DraftSequence { get; init; }
    public int? HiddenDraftDurationSeconds { get; init; }
    public DecidingGameSettings? DecidingGame { get; init; }
    public IReadOnlyList<Guid>? AvailableHeroIds { get; init; }
    public IReadOnlyList<Guid>? DisabledHeroIds { get; init; }
    /// <summary>Set true to clear substitution limits at this level (unlimited).</summary>
    public bool? UnlimitedSubstitutions { get; init; }
    public int? MaxSubstitutionsPerGame { get; init; }
    public int? MaxSubstitutionsPerMatch { get; init; }
    public IReadOnlyDictionary<string, StatisticRequirement>? GameStatistics { get; init; }
    public RankingSettings? Ranking { get; init; }

    public MatchSettings ApplyTo(MatchSettings b)
    {
        var maxGame = b.MaxSubstitutionsPerGame;
        var maxMatch = b.MaxSubstitutionsPerMatch;
        if (UnlimitedSubstitutions == true) { maxGame = null; maxMatch = null; }
        if (MaxSubstitutionsPerGame.HasValue) maxGame = MaxSubstitutionsPerGame;
        if (MaxSubstitutionsPerMatch.HasValue) maxMatch = MaxSubstitutionsPerMatch;
        var stats = new Dictionary<string, StatisticRequirement>(b.GameStatistics);
        if (GameStatistics is not null) foreach (var (k, v) in GameStatistics) stats[k] = v;

        return b with
        {
            BestOf = BestOf ?? b.BestOf,
            ConfirmationTimeLimitSeconds = ConfirmationTimeLimitSeconds ?? b.ConfirmationTimeLimitSeconds,
            OverrideConfirmationTimeLimitSeconds = OverrideConfirmationTimeLimitSeconds ?? b.OverrideConfirmationTimeLimitSeconds,
            OverridePasswordConfirmation = OverridePasswordConfirmation ?? b.OverridePasswordConfirmation,
            TeamConfirmationPassword = TeamConfirmationPassword ?? b.TeamConfirmationPassword,
            CampSignatureRequired = CampSignatureRequired ?? b.CampSignatureRequired,
            TeamWebMatchAccess = TeamWebMatchAccess ?? b.TeamWebMatchAccess,
            LineupDeadline = LineupDeadline ?? b.LineupDeadline,
            ItemDeadline = ItemDeadline ?? b.ItemDeadline,
            EventTimeZone = EventTimeZone ?? b.EventTimeZone,
            Reminders = Reminders ?? b.Reminders,
            GlobalBanPickEnabled = GlobalBanPickEnabled ?? b.GlobalBanPickEnabled,
            DraftValidationMode = DraftValidationMode ?? b.DraftValidationMode,
            DraftSequence = DraftSequence ?? b.DraftSequence,
            HiddenDraftDurationSeconds = HiddenDraftDurationSeconds ?? b.HiddenDraftDurationSeconds,
            DecidingGame = DecidingGame ?? b.DecidingGame,
            AvailableHeroIds = AvailableHeroIds ?? b.AvailableHeroIds,
            DisabledHeroIds = DisabledHeroIds is null ? b.DisabledHeroIds : b.DisabledHeroIds.Union(DisabledHeroIds).ToList(),
            MaxSubstitutionsPerGame = maxGame,
            MaxSubstitutionsPerMatch = maxMatch,
            GameStatistics = stats,
            Ranking = Ranking ?? b.Ranking,
        };
    }
}

public static class SettingsJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static string Serialize<T>(T value) => JsonSerializer.Serialize(value, Options);
    public static T? Deserialize<T>(string? json) => string.IsNullOrWhiteSpace(json) ? default : JsonSerializer.Deserialize<T>(json, Options);
}
