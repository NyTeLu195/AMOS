using System.Security.Cryptography;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.BuildingBlocks.Web;
using Amos.Host.Infrastructure;
using Amos.Host.Realtime;
using Amos.Modules.Identity.Api;
using Amos.Modules.Identity.Application;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

builder.Host.UseSerilog((ctx, cfg) => cfg.ReadFrom.Configuration(ctx.Configuration).Enrich.FromLogContext().WriteTo.Console());

// ---------------------------------------------------------------- Modules
IModule[] modules = HostModules.All;
foreach (var module in modules) module.Register(builder.Services, builder.Configuration);

// ---------------------------------------------------------------- Persistence
var connectionString = builder.Configuration.GetConnectionString("Amos")
                       ?? throw new InvalidOperationException("ConnectionStrings:Amos is not configured");
builder.Services.AddSingleton(new ModelAssemblies(modules.Select(m => m.Assembly)));
var allowPendingModelChanges = builder.Environment.IsDevelopment() && builder.Configuration.GetValue<bool>("Database:AllowPendingModelChanges");
builder.Services.AddDbContext<AmosDbContext>((sp, o) => o.AddInterceptors(sp.GetServices<Microsoft.EntityFrameworkCore.Diagnostics.IInterceptor>()).ConfigureWarnings(w =>
{
    // Development only, while modules are still being added: never enabled outside Development.
    if (allowPendingModelChanges) w.Log(Microsoft.EntityFrameworkCore.Diagnostics.RelationalEventId.PendingModelChangesWarning);
}).UseSqlServer(connectionString, sql =>
{
    sql.MigrationsAssembly(typeof(Program).Assembly.FullName);
    sql.MigrationsHistoryTable("__EFMigrationsHistory", "infra");
    // No automatic retry strategy: multi-step operations use explicit transactions (UnitOfWork.InTransactionAsync).
}));
builder.Services.AddSingleton<IClock, SystemClock>();
builder.Services.AddScoped<IAuditLogger, AuditLogger>();
builder.Services.AddScoped<IRealtimePublisher, OutboxRealtimePublisher>();
builder.Services.AddSingleton<Amos.BuildingBlocks.Files.IFileStore, Amos.BuildingBlocks.Files.LocalFileStore>();

// ---------------------------------------------------------------- Security
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<CurrentUserHolder>();
builder.Services.AddScoped<HttpCurrentUser>();
builder.Services.AddScoped<ICurrentUser>(sp => sp.GetRequiredService<CurrentUserHolder>().Override ?? sp.GetRequiredService<HttpCurrentUser>());
builder.Services.AddMemoryCache();

var jwtSection = builder.Configuration.GetSection(JwtOptions.Section);
var jwt = jwtSection.Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.SigningKey))
{
    if (!builder.Environment.IsDevelopment())
        throw new InvalidOperationException("Jwt:SigningKey must be configured outside Development");
    jwt.SigningKey = DevelopmentKeys.LoadOrCreate(builder.Environment.ContentRootPath);
    builder.Services.PostConfigure<JwtOptions>(o => o.SigningKey = jwt.SigningKey);
}

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidIssuer = jwt.Issuer,
        ValidAudience = jwt.Audience,
        IssuerSigningKey = jwt.GetKey(),
        ValidateIssuerSigningKey = true,
        ValidateLifetime = true,
        ClockSkew = TimeSpan.FromSeconds(30),
        NameClaimType = AmosClaims.UserName,
        RoleClaimType = AmosClaims.Role,
    };
    o.Events = new JwtBearerEvents
    {
        // SignalR sends the token in the query string for WebSockets.
        OnMessageReceived = ctx =>
        {
            var token = ctx.Request.Query["access_token"];
            if (!string.IsNullOrEmpty(token) && ctx.HttpContext.Request.Path.StartsWithSegments(AmosHub.Path))
                ctx.Token = token;
            return Task.CompletedTask;
        },
        // 401 with the shared error contract (frontend translates the code).
        OnChallenge = async ctx =>
        {
            ctx.HandleResponse();
            ctx.Response.StatusCode = 401;
            var code = ctx.AuthenticateFailure?.Message == IdentityErrors.SessionRevoked ? IdentityErrors.SessionRevoked : Amos.BuildingBlocks.Errors.ErrorCodes.Unauthorized;
            await ctx.Response.WriteAsJsonAsync(new ErrorResponse(code, new Dictionary<string, object?>(), null, ctx.HttpContext.TraceIdentifier));
        },
        OnForbidden = async ctx =>
        {
            ctx.Response.StatusCode = 403;
            await ctx.Response.WriteAsJsonAsync(new ErrorResponse(Amos.BuildingBlocks.Errors.ErrorCodes.Forbidden, new Dictionary<string, object?>(), null, ctx.HttpContext.TraceIdentifier));
        },
        // Reject access tokens whose session was revoked (Force Logout, §38.1).
        OnTokenValidated = async ctx =>
        {
            var validator = ctx.HttpContext.RequestServices.GetRequiredService<ISessionValidator>();
            if (!Guid.TryParse(ctx.Principal?.FindFirst(AmosClaims.SessionId)?.Value, out var sid) ||
                !await validator.IsActiveAsync(sid, ctx.HttpContext.RequestAborted))
                ctx.Fail(IdentityErrors.SessionRevoked);
        },
    };
});
builder.Services.AddSingleton<IAuthorizationPolicyProvider, PermissionPolicyProvider>();
builder.Services.AddScoped<IAuthorizationHandler, PermissionHandler>();
builder.Services.AddAuthorization();

var loginPermits = builder.Configuration.GetValue("RateLimiting:LoginPerMinute", 10);
var reauthPermits = builder.Configuration.GetValue("RateLimiting:ReauthenticationPerMinute", 10);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy(RateLimitPolicies.Login, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = loginPermits, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy(RateLimitPolicies.Reauthentication, ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.FindFirst(AmosClaims.UserId)?.Value ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = reauthPermits, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.OnRejected = async (ctx, ct) => await ctx.HttpContext.Response.WriteAsJsonAsync(
        new ErrorResponse(Amos.BuildingBlocks.Errors.ErrorCodes.RateLimited, new Dictionary<string, object?>(), null, ctx.HttpContext.TraceIdentifier), ct);
});

// ---------------------------------------------------------------- Web
var mvc = builder.Services.AddControllers()
    .AddJsonOptions(o => o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()))
    .ConfigureApiBehaviorOptions(o => o.InvalidModelStateResponseFactory = ModelValidation.InvalidModelStateResponse);
foreach (var module in modules) mvc.AddApplicationPart(module.Assembly);

builder.Services.AddSignalR(o => o.EnableDetailedErrors = builder.Environment.IsDevelopment())
    .AddJsonProtocol(o => o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddSingleton<ConnectionRegistry>();
builder.Services.AddHostedService<OutboxDispatcher>();
builder.Services.AddHostedService<PeriodicWorkScheduler>();
builder.Services.AddExceptionHandler<AppExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(o =>
{
    o.CustomSchemaIds(t => t.FullName!.Replace("+", "."));
    o.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.OpenApiSecurityScheme
    {
        Type = Microsoft.OpenApi.SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
    });
});

var redis = builder.Configuration.GetConnectionString("Redis");
if (!string.IsNullOrWhiteSpace(redis)) builder.Services.AddStackExchangeRedisCache(o => o.Configuration = redis);
else builder.Services.AddDistributedMemoryCache();

var corsOrigins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(corsOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));
builder.Services.AddHealthChecks().AddDbContextCheck<AmosDbContext>();

builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedFor | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto;
    // Behind the bundled Nginx on the Docker network; additional proxies must be configured explicitly.
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
    o.ForwardLimit = 1;
});

var app = builder.Build();
if (app.Configuration.GetValue("ForwardedHeaders:Enabled", !app.Environment.IsDevelopment())) app.UseForwardedHeaders();

app.Use(async (ctx, next) =>
{
    var correlationId = ctx.Request.Headers[RequestHeaders.CorrelationId].FirstOrDefault();
    if (string.IsNullOrWhiteSpace(correlationId) || correlationId.Length > 100) correlationId = ctx.TraceIdentifier;
    ctx.Items[RequestHeaders.CorrelationId] = correlationId;
    ctx.Response.Headers[RequestHeaders.CorrelationId] = correlationId;
    using (Serilog.Context.LogContext.PushProperty("CorrelationId", correlationId))
        await next();
});
// Request logging outside the exception handler: it logs the status the client really gets (403, 409, 499...), not a
// "500" for every exception that the handler then maps to its own status.
app.UseSerilogRequestLogging();
app.UseExceptionHandler();
if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("Swagger:Enabled"))
{
    app.UseSwagger();
    app.UseSwaggerUI();
}
app.UseCors();
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();
app.MapControllers();
app.MapHub<AmosHub>(AmosHub.Path, o => o.CloseOnAuthenticationExpiration = true);
app.MapHealthChecks("/health");
app.MapGet("/api/system/time", (IClock clock) => new { utcNow = clock.UtcNow }).AllowAnonymous();
HostModules.MapStaticContent(app);

await DatabaseStartup.InitializeAsync(app);
app.Run();

public partial class Program;

internal static class DevelopmentKeys
{
    /// <summary>Development only: a random signing key persisted outside source control (.local/).</summary>
    public static string LoadOrCreate(string contentRoot)
    {
        var dir = Path.Combine(contentRoot, ".local");
        var file = Path.Combine(dir, "jwt-signing.key");
        if (File.Exists(file)) return File.ReadAllText(file).Trim();
        Directory.CreateDirectory(dir);
        var key = Convert.ToBase64String(RandomNumberGenerator.GetBytes(64));
        File.WriteAllText(file, key);
        return key;
    }
}

internal static class DatabaseStartup
{
    public static async Task InitializeAsync(WebApplication app)
    {
        using var scope = app.Services.GetRequiredService<IServiceScopeFactory>().CreateSystemScope();
        var sp = scope.ServiceProvider;
        var logger = sp.GetRequiredService<ILogger<Program>>();
        var db = sp.GetRequiredService<AmosDbContext>();
        if (app.Configuration.GetValue("Database:AutoMigrate", app.Environment.IsDevelopment()))
        {
            logger.LogInformation("Applying database migrations");
            await db.Database.MigrateAsync();
        }

        if (Amos.Modules.Sync.SyncModule.SkipsSeeding(app.Configuration))
        {
            logger.LogInformation("Local Server: reference data is provisioned from the Cloud snapshot (seeders skipped)");
            return;
        }
        foreach (var seeder in sp.GetServices<IDataSeeder>().OrderBy(s => s.Order))
            await seeder.SeedAsync(CancellationToken.None);
    }
}
