using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Identity.Domain;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;

namespace Amos.Modules.Identity.Application;

public sealed class JwtOptions
{
    public const string Section = "Jwt";
    public string Issuer { get; set; } = "amos";
    public string Audience { get; set; } = "amos-clients";
    /// <summary>Base64 HMAC key (≥ 256 bit). Provided via configuration / secret store, never source code.</summary>
    public string SigningKey { get; set; } = string.Empty;
    public int AccessTokenMinutes { get; set; } = 15;
    /// <summary>Lifetime of a normal session, counted from sign-in (not extended by use).</summary>
    public int RefreshTokenHours { get; set; } = 12;
    /// <summary>"Keep me signed in": the session ends after this many days without use; every refresh extends it.</summary>
    public int RememberMeDays { get; set; } = 30;

    public SymmetricSecurityKey GetKey() => new(Convert.FromBase64String(SigningKey));
}

public sealed record IssuedTokens(string AccessToken, DateTime AccessTokenExpiresAt, string RefreshToken, DateTime RefreshTokenExpiresAt);

public sealed class TokenService(IOptions<JwtOptions> options, IClock clock)
{
    private readonly JwtOptions _options = options.Value;

    public string CreateAccessToken(User user, Session session, out DateTime expiresAt)
    {
        expiresAt = clock.UtcNow.AddMinutes(_options.AccessTokenMinutes);
        var claims = new List<Claim>
        {
            new(AmosClaims.UserId, user.Id.ToString()),
            new(AmosClaims.SessionId, session.Id.ToString()),
            new(AmosClaims.UserName, user.UserName),
            new(AmosClaims.Language, user.PreferredLanguage),
        };
        if (session.DeviceId is { } deviceId) claims.Add(new Claim(AmosClaims.DeviceId, deviceId.ToString()));
        claims.AddRange(user.Roles.Select(r => new Claim(AmosClaims.Role, r.Role)));

        var descriptor = new SecurityTokenDescriptor
        {
            Issuer = _options.Issuer,
            Audience = _options.Audience,
            Subject = new ClaimsIdentity(claims),
            NotBefore = clock.UtcNow,
            IssuedAt = clock.UtcNow,
            Expires = expiresAt,
            SigningCredentials = new SigningCredentials(_options.GetKey(), SecurityAlgorithms.HmacSha256),
        };
        return new JsonWebTokenHandler().CreateToken(descriptor);
    }

    public static string CreateOpaqueToken() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static string Hash(string value) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    public DateTime RefreshExpiry(bool rememberMe = false) =>
        rememberMe ? clock.UtcNow.AddDays(_options.RememberMeDays) : clock.UtcNow.AddHours(_options.RefreshTokenHours);
}
