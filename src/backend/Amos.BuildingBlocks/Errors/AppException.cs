namespace Amos.BuildingBlocks.Errors;

/// <summary>
/// Base exception carrying a localizable message key (error code) and parameters.
/// Business logic never builds display text; the client translates <see cref="Code"/>.
/// </summary>
public class AppException : Exception
{
    public AppException(string code, int statusCode, IReadOnlyDictionary<string, object?>? parameters = null, string? detail = null)
        : base(detail ?? code)
    {
        Code = code;
        StatusCode = statusCode;
        Parameters = parameters ?? new Dictionary<string, object?>();
    }

    public string Code { get; }
    public int StatusCode { get; }
    public IReadOnlyDictionary<string, object?> Parameters { get; }
}

public sealed class NotFoundException(string code, IReadOnlyDictionary<string, object?>? parameters = null)
    : AppException(code, 404, parameters);

public sealed class ForbiddenException(string code = ErrorCodes.Forbidden, IReadOnlyDictionary<string, object?>? parameters = null)
    : AppException(code, 403, parameters);

public sealed class ConflictException(string code, IReadOnlyDictionary<string, object?>? parameters = null)
    : AppException(code, 409, parameters);

/// <summary>A business rule was violated (HTTP 422).</summary>
public sealed class BusinessRuleException(string code, IReadOnlyDictionary<string, object?>? parameters = null)
    : AppException(code, 422, parameters);

public sealed class ValidationException : AppException
{
    public ValidationException(string code, IReadOnlyDictionary<string, object?>? parameters = null)
        : base(code, 400, parameters) { }

    public ValidationException(IReadOnlyDictionary<string, string[]> fieldErrors)
        : base(ErrorCodes.ValidationFailed, 400) => FieldErrors = fieldErrors;

    public IReadOnlyDictionary<string, string[]>? FieldErrors { get; }
}

public sealed class UnauthorizedException(string code = ErrorCodes.Unauthorized)
    : AppException(code, 401);

public static class Guard
{
    public static void Against(bool condition, string code, object? parameters = null)
    {
        if (condition) throw new BusinessRuleException(code, ToDictionary(parameters));
    }

    public static string NotBlank(string? value, string field, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
            throw new ValidationException(ErrorCodes.FieldRequired, new Dictionary<string, object?> { ["field"] = field });
        var trimmed = value.Trim();
        if (trimmed.Length > maxLength)
            throw new ValidationException(ErrorCodes.FieldTooLong, new Dictionary<string, object?> { ["field"] = field, ["max"] = maxLength });
        return trimmed;
    }

    public static string? Optional(string? value, string field, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        if (trimmed.Length > maxLength)
            throw new ValidationException(ErrorCodes.FieldTooLong, new Dictionary<string, object?> { ["field"] = field, ["max"] = maxLength });
        return trimmed;
    }

    public static string Reason(string? reason) => NotBlank(reason, "reason", 1000);

    public static IReadOnlyDictionary<string, object?>? ToDictionary(object? parameters)
    {
        if (parameters is null) return null;
        if (parameters is IReadOnlyDictionary<string, object?> d) return d;
        return parameters.GetType().GetProperties().ToDictionary(p => p.Name, p => p.GetValue(parameters));
    }
}
