using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Amos.TeamDesktop;

/// <summary>
/// Local settings of the machine (%LOCALAPPDATA%\AMOS\TeamDesktop\settings.json). The device secret and the cached PIN
/// hash are protected with Windows DPAPI (current user); nothing secret is stored in clear text.
/// </summary>
internal sealed class AppSettings
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("AMOS.TeamDesktop.v1");
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public string ServerUrl { get; set; } = string.Empty;
    public string MachineName { get; set; } = string.Empty;
    public string? DeviceId { get; set; }
    public string? DeviceCode { get; set; }
    public string? ProtectedSecret { get; set; }
    /// <summary>PBKDF2 hash of the last PIN the server accepted, used when the server cannot be reached.</summary>
    public string? ProtectedPinHash { get; set; }
    public bool AutoStart { get; set; } = true;
    /// <summary>Last reminder / lock policy of the server (kept so it applies before the page has loaded).</summary>
    public bool EnforceLock { get; set; } = true;
    public int LockAfterSeconds { get; set; } = 60;
    /// <summary>Server policy: record the screen while the team confirms / answers a proposal (ADR-050).</summary>
    public bool RecordScreen { get; set; } = true;
    /// <summary>Recordings older than this are removed (days).</summary>
    public int RecordingRetentionDays { get; set; } = 30;
    /// <summary>Above this size the oldest recordings are removed (GB).</summary>
    public double RecordingMaxGb { get; set; } = 20;

    /// <summary>
    /// Optional profile (environment variable AMOS_TEAMDESKTOP_PROFILE): separate settings and instance, so a second copy
    /// can run on the same PC for tests. Empty on the strategy-room machines.
    /// </summary>
    public static string Profile { get; } =
        new((Environment.GetEnvironmentVariable("AMOS_TEAMDESKTOP_PROFILE") ?? "").Where(char.IsLetterOrDigit).Take(32).ToArray());

    public static string Folder { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AMOS", Profile.Length == 0 ? "TeamDesktop" : $"TeamDesktop-{Profile}");

    private static string FilePath => Path.Combine(Folder, "settings.json");

    public bool IsRegistered => !string.IsNullOrEmpty(DeviceId) && !string.IsNullOrEmpty(ProtectedSecret);

    /// <summary>Server origin (http/https), or null when the address is not valid.</summary>
    public Uri? ServerUri =>
        Uri.TryCreate(ServerUrl.Trim().TrimEnd('/') + "/", UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttp || u.Scheme == Uri.UriSchemeHttps)
            ? new Uri(u.GetLeftPart(UriPartial.Authority) + "/")
            : null;

    public static AppSettings Load()
    {
        try
        {
            if (File.Exists(FilePath)) return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(FilePath)) ?? new AppSettings();
        }
        catch
        {
            /* corrupt file: start from defaults */
        }
        return new AppSettings { MachineName = Environment.MachineName };
    }

    public void Save()
    {
        Directory.CreateDirectory(Folder);
        var tmp = FilePath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(this, Json));
        File.Move(tmp, FilePath, overwrite: true);
    }

    public AppSettings Clone() => JsonSerializer.Deserialize<AppSettings>(JsonSerializer.Serialize(this, Json))!;

    // ------------------------------------------------------------------ device credential

    public string? GetSecret() => Unprotect(ProtectedSecret);

    public void SetRegistration(string deviceId, string code, string secret)
    {
        DeviceId = deviceId;
        DeviceCode = code;
        ProtectedSecret = Protect(secret);
    }

    public void ClearRegistration()
    {
        DeviceId = null;
        DeviceCode = null;
        ProtectedSecret = null;
        ProtectedPinHash = null;
    }

    // ------------------------------------------------------------------ PIN cache (offline)

    public void CachePin(string pin)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(pin, salt, 200_000, HashAlgorithmName.SHA256, 32);
        ProtectedPinHash = Protect($"{Convert.ToBase64String(salt)}:{Convert.ToBase64String(hash)}");
    }

    /// <summary>True/false against the cached hash; null when there is no cached PIN.</summary>
    public bool? CheckCachedPin(string pin)
    {
        var value = Unprotect(ProtectedPinHash);
        if (value is null) return null;
        var parts = value.Split(':');
        if (parts.Length != 2) return null;
        var salt = Convert.FromBase64String(parts[0]);
        var expected = Convert.FromBase64String(parts[1]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(pin, salt, 200_000, HashAlgorithmName.SHA256, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    private static string Protect(string value) =>
        Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(value), Entropy, DataProtectionScope.CurrentUser));

    private static string? Unprotect(string? value)
    {
        if (string.IsNullOrEmpty(value)) return null;
        try
        {
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(value), Entropy, DataProtectionScope.CurrentUser));
        }
        catch
        {
            return null; // copied from another Windows user / machine: unusable
        }
    }
}
