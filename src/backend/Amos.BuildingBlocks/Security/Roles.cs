namespace Amos.BuildingBlocks.Security;

/// <summary>The five roles defined by Master Requirements §2 / §39. No other roles are added.</summary>
public static class Roles
{
    public const string Team = "Team";
    public const string Obs = "OBS";
    public const string Referee = "Referee";
    public const string RefereeLead = "RefereeLead";
    public const string Admin = "Admin";

    public static readonly IReadOnlyList<string> All = [Team, Obs, Referee, RefereeLead, Admin];

    public static bool IsValid(string role) => All.Contains(role);
}

/// <summary>Custom JWT claim names.</summary>
public static class AmosClaims
{
    public const string UserId = "sub";
    public const string SessionId = "sid";
    public const string DeviceId = "did";
    public const string Role = "role";
    public const string UserName = "name";
    public const string Language = "lang";
}
