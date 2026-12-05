using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Web;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Amos.Host.Infrastructure;

/// <summary>Maps exceptions to a stable error contract: { code, parameters, fieldErrors, correlationId }.</summary>
public sealed class AppExceptionHandler(ILogger<AppExceptionHandler> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken ct)
    {
        var correlationId = context.Items[RequestHeaders.CorrelationId] as string ?? context.TraceIdentifier;
        if (context.RequestAborted.IsCancellationRequested)
        {
            // The client went away (page closed, poll replaced, refresh): whatever was interrupted (EF reports a cancelled
            // SQL batch as InvalidOperationException), it is not a server error, and there is nobody to answer.
            logger.LogDebug("Request aborted by the client ({Type})", exception.GetType().Name);
            context.Response.StatusCode = 499;
            return true;
        }
        ErrorResponse body;
        int status;
        switch (exception)
        {
            case AppException app:
                status = app.StatusCode;
                body = ErrorResponseFactory.From(app, correlationId);
                if (status >= 500) logger.LogError(exception, "Application error {Code}", app.Code);
                else logger.LogInformation("Request rejected {Code} ({Status})", app.Code, status);
                break;
            case BadHttpRequestException:
                status = 400;
                body = new ErrorResponse(ErrorCodes.ValidationFailed, new Dictionary<string, object?>(), null, correlationId);
                break;
            default:
                status = 500;
                body = new ErrorResponse(ErrorCodes.Internal, new Dictionary<string, object?>(), null, correlationId);
                logger.LogError(exception, "Unhandled exception");
                break;
        }

        context.Response.StatusCode = status;
        try
        {
            await context.Response.WriteAsJsonAsync(body, ct);
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // The client left while the error was being written.
        }
        return true;
    }
}

public static class ModelValidation
{
    /// <summary>Converts [ApiController] model binding errors into the shared error contract.</summary>
    public static IActionResult InvalidModelStateResponse(ActionContext context)
    {
        var errors = context.ModelState
            .Where(e => e.Value?.Errors.Count > 0)
            .ToDictionary(e => e.Key, e => e.Value!.Errors.Select(x => string.IsNullOrEmpty(x.ErrorMessage) ? "invalid" : x.ErrorMessage).ToArray());
        var correlationId = context.HttpContext.Items[RequestHeaders.CorrelationId] as string ?? context.HttpContext.TraceIdentifier;
        return new BadRequestObjectResult(new ErrorResponse(ErrorCodes.ValidationFailed, new Dictionary<string, object?>(), errors, correlationId));
    }
}
