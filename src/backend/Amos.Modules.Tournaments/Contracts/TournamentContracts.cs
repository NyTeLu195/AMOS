using Amos.Modules.Tournaments.Domain;
using Amos.Modules.Tournaments.Settings;

namespace Amos.Modules.Tournaments;

public static class TournamentErrors
{
    public const string TournamentNotFound = "TOURNAMENT_NOT_FOUND";
    public const string TournamentCodeTaken = "TOURNAMENT_CODE_TAKEN";
    public const string SeasonNotFound = "SEASON_NOT_FOUND";
    public const string SeasonCodeTaken = "SEASON_CODE_TAKEN";
    public const string SeasonDatesInvalid = "SEASON_DATES_INVALID";
    public const string StageNotFound = "STAGE_NOT_FOUND";
    public const string StageNotInSeason = "STAGE_NOT_IN_SEASON";
    public const string GroupNotFound = "GROUP_NOT_FOUND";
    public const string GroupNotInStage = "GROUP_NOT_IN_STAGE";
    public const string TeamNotFound = "TEAM_NOT_FOUND";
    public const string TeamCodeTaken = "TEAM_CODE_TAKEN";
    public const string TeamAccountInvalid = "TEAM_ACCOUNT_INVALID";
    public const string TeamAccountInUse = "TEAM_ACCOUNT_IN_USE";
    public const string TeamNotInSeason = "TEAM_NOT_IN_SEASON";
    public const string TeamAlreadyInSeason = "TEAM_ALREADY_IN_SEASON";
    public const string TeamHasSeasonHistory = "TEAM_HAS_SEASON_HISTORY";
    public const string PlayerNotFound = "PLAYER_NOT_FOUND";
    public const string PlayerAlreadyInSeasonRoster = "PLAYER_ALREADY_IN_SEASON_ROSTER";
    public const string RosterEntryNotFound = "ROSTER_ENTRY_NOT_FOUND";
    public const string UserNotReferee = "REFEREE_USER_INVALID";
    public const string RefereeNotAssigned = "REFEREE_NOT_ASSIGNED";
    public const string HeroNotFound = "HERO_NOT_FOUND";
    public const string SettingsInvalid = "SETTINGS_INVALID";
    public const string TransferInvalid = "TRANSFER_INVALID";
    public const string VenueNotFound = "VENUE_NOT_FOUND";
    public const string VenueCodeTaken = "VENUE_CODE_TAKEN";
    public const string VenueAreaNotFound = "VENUE_AREA_NOT_FOUND";
    public const string VenueAreaNameTaken = "VENUE_AREA_NAME_TAKEN";
}

public sealed record SeasonInfo(Guid Id, Guid TournamentId, string TournamentName, string Code, string Name, ManagementMode ManagementMode, SeasonStatus Status);

public sealed record TeamInfo(Guid Id, string Code, string FullName, string ShortName, string? LogoPath, Guid? AccountUserId, TeamStatus Status);

public sealed record RosterPlayerInfo(Guid PlayerId, Guid TeamId, string InGameName, string FullName, bool IsEligible,
    RosterMemberType? MemberType, PlayerPosition? PrimaryPosition);

/// <summary>Read access to tournament structure for other modules (Matches, Discipline, Competition).</summary>
public interface ITournamentDirectory
{
    Task<SeasonInfo?> GetSeasonAsync(Guid seasonId, CancellationToken ct);
    Task<TeamInfo?> GetTeamAsync(Guid teamId, CancellationToken ct);
    Task<IReadOnlyDictionary<Guid, TeamInfo>> GetTeamsAsync(IReadOnlyCollection<Guid> teamIds, CancellationToken ct);
    Task<TeamInfo?> GetTeamByAccountAsync(Guid userId, CancellationToken ct);
    Task<bool> IsTeamInSeasonAsync(Guid seasonId, Guid teamId, CancellationToken ct);
    /// <summary>Active (not removed) roster of a team in a season.</summary>
    Task<IReadOnlyList<RosterPlayerInfo>> GetActiveRosterAsync(Guid seasonId, Guid teamId, CancellationToken ct);
    Task<bool> IsRefereeAssignedAsync(Guid userId, Guid tournamentId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetAssignedTournamentIdsAsync(Guid userId, CancellationToken ct);
    /// <summary>Validates stage/group belong to the season; creates the default stage when stageId is null and required.</summary>
    Task ValidateStructureAsync(Guid seasonId, Guid? stageId, Guid? groupId, CancellationToken ct);
}

public sealed record VenueAreaInfo(Guid Id, Guid VenueId, string Name, string? NameEn, string? Note, int Order, bool IsActive);
public sealed record VenueInfo(Guid Id, string Code, string Name, string? NameEn, string? Address, string? Note, bool IsActive, IReadOnlyList<VenueAreaInfo> Areas);

public static class VenueNames
{
    /// <summary>"Phòng chờ (Waiting room)": the bilingual form stored in pre-match histories, read by teams of every language.</summary>
    public static string Label(string name, string? nameEn) =>
        string.IsNullOrWhiteSpace(nameEn) || string.Equals(name.Trim(), nameEn.Trim(), StringComparison.OrdinalIgnoreCase) ? name : $"{name} ({nameEn})";

    public static bool Same(string? a, string? b) =>
        !string.IsNullOrWhiteSpace(a) && !string.IsNullOrWhiteSpace(b) && string.Equals(a.Trim(), b.Trim(), StringComparison.OrdinalIgnoreCase);
}

/// <summary>Venues and their areas for other modules (ADR-055).</summary>
public interface IVenueDirectory
{
    /// <summary>Venue of each scope from the configuration: Stage round &gt; Stage &gt; Season (the match override is applied by the caller).</summary>
    Task<IReadOnlyDictionary<(Guid SeasonId, Guid? StageId, int? Round), Guid?>> ResolveVenueIdsAsync(
        IReadOnlyCollection<(Guid SeasonId, Guid? StageId, int? Round)> scopes, CancellationToken ct);
    /// <summary>Venues with all their areas (active and inactive, by order).</summary>
    Task<IReadOnlyDictionary<Guid, VenueInfo>> GetVenuesAsync(IReadOnlyCollection<Guid> venueIds, CancellationToken ct);
    Task<IReadOnlyDictionary<Guid, VenueAreaInfo>> GetAreasAsync(IReadOnlyCollection<Guid> areaIds, CancellationToken ct);
}

/// <summary>Resolves Match &gt; Stage &gt; Season &gt; System Default configuration (§10).</summary>
public interface IMatchSettingsResolver
{
    Task<MatchSettings> ResolveAsync(Guid seasonId, Guid? stageId, SettingsOverride? matchOverride, CancellationToken ct);
}

/// <summary>
/// Suspension / loss of eligibility coming from Discipline (Player Suspension, Team Suspension penalties).
/// Implemented by the Discipline module; consulted by roster and lineup validation.
/// </summary>
public interface IParticipantSuspensionChecker
{
    Task<IReadOnlySet<Guid>> GetSuspendedPlayerIdsAsync(Guid seasonId, IReadOnlyCollection<Guid> playerIds, DateTime at, CancellationToken ct);
    Task<bool> IsTeamSuspendedAsync(Guid seasonId, Guid teamId, DateTime at, CancellationToken ct);
}
