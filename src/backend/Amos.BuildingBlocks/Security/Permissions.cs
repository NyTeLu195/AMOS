namespace Amos.BuildingBlocks.Security;

/// <summary>
/// Permission catalog (§39). Role → permission assignment is stored in the database
/// and editable by Admin; <see cref="DefaultRolePermissions"/> is the seed baseline.
/// Every permission is enforced on the backend.
/// </summary>
public static class Permissions
{
    // Identity & Access
    public const string UsersManage = "Users.Manage";
    public const string RolesManage = "Roles.Manage";
    public const string PasswordReset = "Users.PasswordReset";
    public const string SessionsView = "Sessions.View";
    public const string SessionsForceLogout = "Sessions.ForceLogout";
    public const string DevicesView = "Devices.View";
    public const string DevicesManage = "Devices.Manage";
    public const string SystemConfigure = "System.Configure";
    public const string DataSyncManage = "DataSync.Manage";
    public const string AuditView = "Audit.View";

    // Tournament & participants
    public const string TournamentsView = "Tournaments.View";
    public const string TournamentsManage = "Tournaments.Manage";
    public const string TeamsManage = "Teams.Manage";
    public const string PlayersManage = "Players.Manage";
    public const string RostersManage = "Rosters.Manage";
    public const string TransfersManage = "Transfers.Manage";
    public const string RefereesAssign = "Referees.Assign";
    /// <summary>Open the Venues screen (venues and their areas, read only).</summary>
    public const string VenuesView = "Venues.View";
    /// <summary>Create and edit venues and their areas (ADR-055).</summary>
    public const string VenuesManage = "Venues.Manage";
    /// <summary>Open the Discord screen: bot state, team channels and their delivery state (ADR-056).</summary>
    public const string DiscordView = "Discord.View";
    /// <summary>Link codes, test messages, removing tags and disconnecting team channels (ADR-056).</summary>
    public const string DiscordManage = "Discord.Manage";

    // Heroes
    public const string HeroesView = "Heroes.View";
    public const string HeroesManage = "Heroes.Manage";
    public const string HeroesManageAvailability = "Heroes.ManageAvailability";
    /// <summary>Review, relabel and delete the in-game icons learned by the ban screen check (ADR-057).</summary>
    public const string HeroesManageIconSamples = "Heroes.ManageIconSamples";
    public const string HeroSyncExecute = "HeroSync.Execute";
    public const string HeroSyncViewHistory = "HeroSync.ViewHistory";

    // Matches
    public const string MatchesViewSchedule = "Matches.ViewSchedule";
    public const string MatchesSchedule = "Matches.Schedule";
    public const string MatchesCreateTieBreak = "Matches.CreateTieBreak";
    public const string MatchesOperate = "Matches.Operate";
    public const string MatchesForceStart = "Matches.ForceStart";
    public const string MatchesControlTimer = "Matches.ControlTimer";
    public const string MatchesOverride = "Matches.Override";
    /// <summary>Apply a Referee Override at once, without the opponent's acceptance (shows the option in the override popup).</summary>
    public const string MatchesOverrideWithoutAcceptance = "Matches.OverrideWithoutAcceptance";
    public const string MatchesRemake = "Matches.Remake";
    public const string MatchesViewLive = "Matches.ViewLive";
    public const string MatchesViewHistory = "Matches.ViewHistory";
    public const string MatchesDirectEdit = "Matches.DirectEdit";
    public const string TeamParticipate = "Team.Participate";
    /// <summary>Approve / reject the items teams register to bring into the venue areas (ADR-055).</summary>
    public const string ItemsReview = "Items.Review";
    /// <summary>Open the Item review screen read only (the teams' item requests per match, ADR-055).</summary>
    public const string ItemsView = "Items.View";
    /// <summary>Open and print the Match Report / Replacement Report of a match (ADR-048).</summary>
    public const string MatchesViewReport = "Matches.ViewReport";
    /// <summary>Check a screenshot of the in-game ban list against Global Ban/Pick, and see the results (ADR-057).</summary>
    public const string MatchesCheckBanScreen = "Matches.CheckBanScreen";
    /// <summary>Test support: return a match to Scheduled (only when Matches:ResetEnabled is true).</summary>
    public const string MatchesReset = "Matches.Reset";

    // Discipline
    public const string IncidentsManage = "Incidents.Manage";
    public const string ViolationsRecord = "Violations.Record";
    public const string PenaltiesWarn = "Penalties.Warn";
    public const string PenaltiesRequest = "Penalties.Request";
    public const string PenaltiesManage = "Penalties.Manage";

    // Approval
    public const string ChangeRequestsCreate = "ChangeRequests.Create";
    public const string ChangeRequestsReview = "ChangeRequests.Review";

    // Competition (§34)
    public const string StandingsView = "Standings.View";
    public const string StandingsConfigureRankingPoints = "Standings.ConfigureRankingPoints";
    public const string StandingsConfigureTieBreaker = "Standings.ConfigureTieBreaker";
    public const string StandingsManualRank = "Standings.ManualRank";
    public const string StandingsAdjustPoints = "Standings.AdjustPoints";
    public const string StandingsPublish = "Standings.Publish";
    public const string StandingsRestoreAutomaticRank = "Standings.RestoreAutomaticRank";
    public const string StandingsManageQualification = "Standings.ManageQualification";
    public const string CompetitionManage = "Competition.Manage";

    // Notifications
    public const string NotificationsAcknowledge = "Notifications.Acknowledge";
    public const string NotificationsMonitor = "Notifications.Monitor";

    public static IReadOnlyList<string> All { get; } = typeof(Permissions)
        .GetFields(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static)
        .Where(f => f.IsLiteral && f.FieldType == typeof(string))
        .Select(f => (string)f.GetRawConstantValue()!)
        .ToArray();

    private static readonly string[] RefereePermissions =
    [
        TournamentsView, HeroesView, MatchesViewSchedule, MatchesOperate, MatchesForceStart, MatchesControlTimer,
        MatchesOverride, MatchesRemake, MatchesViewLive, MatchesViewHistory, IncidentsManage, ViolationsRecord,
        PenaltiesWarn, PenaltiesRequest, ChangeRequestsCreate, StandingsView, NotificationsMonitor, DevicesView,
        ItemsView, MatchesViewReport, MatchesCheckBanScreen, HeroesManageIconSamples,
    ];

    private static readonly string[] RefereeLeadExtra =
    [
        TournamentsManage, TeamsManage, PlayersManage, RostersManage, TransfersManage, RefereesAssign,
        HeroesManageAvailability, MatchesSchedule, MatchesCreateTieBreak, MatchesDirectEdit, PenaltiesManage,
        ChangeRequestsReview, StandingsConfigureRankingPoints, StandingsConfigureTieBreaker, StandingsManualRank,
        StandingsAdjustPoints, StandingsPublish, StandingsRestoreAutomaticRank, StandingsManageQualification,
        CompetitionManage, DevicesManage, SessionsView, SessionsForceLogout, AuditView, MatchesReset, MatchesOverrideWithoutAcceptance,
        ItemsReview, VenuesView, VenuesManage, DiscordView, DiscordManage,
    ];

    private static readonly string[] AdminExtra =
    [
        UsersManage, RolesManage, PasswordReset, SystemConfigure, DataSyncManage, HeroesManage,
        HeroSyncExecute, HeroSyncViewHistory,
    ];

    public static IReadOnlyDictionary<string, string[]> DefaultRolePermissions { get; } = new Dictionary<string, string[]>
    {
        [Roles.Team] = [TeamParticipate, HeroesView, NotificationsAcknowledge],
        [Roles.Obs] = [MatchesViewLive, MatchesViewHistory, MatchesViewSchedule, StandingsView, HeroesView, NotificationsAcknowledge, TournamentsView, MatchesCheckBanScreen, HeroesManageIconSamples],
        [Roles.Referee] = RefereePermissions,
        [Roles.RefereeLead] = RefereePermissions.Concat(RefereeLeadExtra).Distinct().ToArray(),
        [Roles.Admin] = RefereePermissions.Concat(RefereeLeadExtra).Concat(AdminExtra).Distinct().ToArray(),
    };
}
