using Amos.BuildingBlocks.Errors;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Amos.BuildingBlocks.Web;

/// <summary>Base for module controllers: authenticated by default, JSON API.</summary>
[ApiController]
[Authorize]
[Produces("application/json")]
public abstract class AmosControllerBase : ControllerBase;

/// <summary>Requires a permission (checked against the role→permission table on the server).</summary>
public sealed class RequirePermissionAttribute(string permission) : AuthorizeAttribute(PermissionPolicy.Prefix + permission);

public static class PermissionPolicy
{
    public const string Prefix = "perm:";
}

/// <summary>Body for operations that only need a mandatory reason.</summary>
public sealed record ReasonRequest(string Reason);

public static class RequestHeaders
{
    public const string DeviceId = "X-Device-Id";
    public const string DeviceSecret = "X-Device-Secret";
    public const string IdempotencyKey = "Idempotency-Key";
    public const string CorrelationId = "X-Correlation-Id";
}

public sealed record ErrorResponse(string Code, IReadOnlyDictionary<string, object?> Parameters,
    IReadOnlyDictionary<string, string[]>? FieldErrors, string? CorrelationId);

public static class ErrorResponseFactory
{
    public static ErrorResponse From(AppException ex, string? correlationId) =>
        new(ex.Code, ex.Parameters, (ex as ValidationException)?.FieldErrors, correlationId);
}
