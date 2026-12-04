using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Amos.TeamDesktop;

/// <summary>Error returned by the AMOS API (code such as AUTH_INVALID_CREDENTIALS) or a network failure (code null).</summary>
internal sealed class AmosApiException(string? code, string message, HttpStatusCode? status = null) : Exception(message)
{
    public string? Code { get; } = code;
    public HttpStatusCode? Status { get; } = status;
    public bool IsNetwork => Status is null;
}

internal sealed record DeviceAssignment(bool Valid, string? Status, string? Name, string? Code, string? Room, bool Assigned,
    string? UserId, string? DisplayName, bool PinConfigured);

internal sealed record RegisteredDevice(string Id, string Code, string Secret);

internal enum PinCheck { Ok, Wrong, Offline, DeviceInvalid }

/// <summary>Signed-in account: access token (to sign out right after) and roles.</summary>
internal sealed record SignedInUser(string AccessToken, string UserName, string DisplayName, IReadOnlyList<string> Roles);

/// <summary>The few AMOS endpoints the app calls itself; everything else happens in the web page.</summary>
internal sealed class AmosClient : IDisposable
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _http;

    public AmosClient(Uri server)
    {
        _http = new HttpClient { BaseAddress = server, Timeout = TimeSpan.FromSeconds(10) };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd("AmosTeamDesktop/1.0");
    }

    public void Dispose() => _http.Dispose();

    /// <summary>Anonymous call: confirms that the address is an AMOS server (and reads the device state when registered).</summary>
    public async Task<DeviceAssignment> GetAssignmentAsync(string? deviceId, string? secret, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, "api/auth/device-assignment");
        AddDevice(req, deviceId, secret);
        return await SendAsync<DeviceAssignment>(req, ct);
    }

    public async Task<string> LoginAsync(string userName, string password, CancellationToken ct = default) =>
        (await SignInAsync(userName, password, ct)).AccessToken;

    /// <summary>Password sign-in (no device credential: the account's own device policy applies).</summary>
    public async Task<SignedInUser> SignInAsync(string userName, string password, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "api/auth/login") { Content = JsonContent.Create(new { userName, password }) };
        var result = await SendAsync<JsonElement>(req, ct);
        var token = result.GetProperty("accessToken").GetString() ?? throw new AmosApiException(null, "No access token");
        var user = result.TryGetProperty("user", out var u) ? u : default;
        string? Text(string name) => user.ValueKind == JsonValueKind.Object && user.TryGetProperty(name, out var v) ? v.GetString() : null;
        var roles = user.ValueKind == JsonValueKind.Object && user.TryGetProperty("roles", out var r) && r.ValueKind == JsonValueKind.Array
            ? r.EnumerateArray().Select(x => x.GetString() ?? "").ToArray()
            : [];
        return new SignedInUser(token, Text("userName") ?? userName, Text("displayName") ?? userName, roles);
    }

    public async Task LogoutAsync(string accessToken)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "api/auth/logout");
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            using var _ = await _http.SendAsync(req);
        }
        catch
        {
            /* best effort: the short-lived token expires anyway */
        }
    }

    /// <summary>Registers this machine (Devices.Manage): type TeamDesktop, Team role only, approved at once.</summary>
    public async Task<RegisteredDevice> RegisterDeviceAsync(string accessToken, string code, string name, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "api/admin/devices")
        {
            Content = JsonContent.Create(new
            {
                code,
                name,
                deviceType = "TeamDesktop",
                allowedRoles = new[] { "Team" },
                assignedRoom = name,
                approveImmediately = true,
            }),
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        var result = await SendAsync<JsonElement>(req, ct);
        var device = result.GetProperty("device");
        return new RegisteredDevice(device.GetProperty("id").GetString()!, device.GetProperty("code").GetString()!, result.GetProperty("deviceSecret").GetString()!);
    }

    public async Task<PinCheck> VerifyPinAsync(string deviceId, string secret, string pin, CancellationToken ct = default)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "api/auth/device-pin") { Content = JsonContent.Create(new { pin }) };
        AddDevice(req, deviceId, secret);
        try
        {
            using var res = await _http.SendAsync(req, ct);
            if (res.IsSuccessStatusCode) return PinCheck.Ok;
            var code = await ReadCodeAsync(res, ct);
            if (code == "DESKTOP_PIN_INCORRECT") return PinCheck.Wrong;
            if (res.StatusCode == HttpStatusCode.Unauthorized) return PinCheck.DeviceInvalid;
            return res.StatusCode == HttpStatusCode.TooManyRequests ? PinCheck.Wrong : PinCheck.Offline;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            return PinCheck.Offline;
        }
    }

    private static void AddDevice(HttpRequestMessage req, string? deviceId, string? secret)
    {
        if (string.IsNullOrEmpty(deviceId) || string.IsNullOrEmpty(secret)) return;
        req.Headers.Add("X-Device-Id", deviceId);
        req.Headers.Add("X-Device-Secret", secret);
    }

    private async Task<T> SendAsync<T>(HttpRequestMessage req, CancellationToken ct)
    {
        HttpResponseMessage res;
        try
        {
            res = await _http.SendAsync(req, ct);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            throw new AmosApiException(null, e.Message);
        }
        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                var code = await ReadCodeAsync(res, ct);
                throw new AmosApiException(code, $"HTTP {(int)res.StatusCode} {code}", res.StatusCode);
            }
            try
            {
                return (await res.Content.ReadFromJsonAsync<T>(Json, ct))!;
            }
            catch (JsonException)
            {
                // e.g. the address serves another web site (HTML): not an AMOS server.
                throw new AmosApiException("NOT_AMOS", "Unexpected response", res.StatusCode);
            }
        }
    }

    private static async Task<string?> ReadCodeAsync(HttpResponseMessage res, CancellationToken ct)
    {
        try
        {
            var body = await res.Content.ReadFromJsonAsync<JsonElement>(Json, ct);
            return body.TryGetProperty("code", out var c) ? c.GetString() : null;
        }
        catch
        {
            return null;
        }
    }
}
