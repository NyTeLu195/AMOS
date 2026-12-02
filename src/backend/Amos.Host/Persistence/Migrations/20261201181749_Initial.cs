using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class Initial : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "match");

            migrationBuilder.EnsureSchema(
                name: "infra");

            migrationBuilder.EnsureSchema(
                name: "iam");

            migrationBuilder.EnsureSchema(
                name: "tour");

            migrationBuilder.EnsureSchema(
                name: "hero");

            migrationBuilder.EnsureSchema(
                name: "disc");

            migrationBuilder.EnsureSchema(
                name: "notif");

            migrationBuilder.CreateTable(
                name: "AuditLogs",
                schema: "infra",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    ActorUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ActorRole = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: true),
                    Action = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    EntityType = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    EntityId = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OldValue = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    NewValue = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    Timestamp = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    SessionId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DeviceId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    IpAddress = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    CorrelationId = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AuditLogs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ChangeRequests",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RequestType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    RelatedEntityType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    RelatedEntityId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OriginalDataJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    ProposedDataJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    DataVersion = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    EvidencePath = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    RequestedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RequestedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ReviewedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ReviewNotes = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ApplyError = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ImpactJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    IsDirectEdit = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ChangeRequests", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "DevicePolicies",
                schema: "iam",
                columns: table => new
                {
                    Role = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    RequireRegisteredDevice = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DevicePolicies", x => x.Role);
                });

            migrationBuilder.CreateTable(
                name: "Devices",
                schema: "iam",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    DeviceType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    SecretHash = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    AllowedRoles = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: false),
                    AssignedRoom = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    RegisteredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RegisteredBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ApprovedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ApprovedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastConnectedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    RevokedReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Devices", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Heroes",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    DefaultName = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    DefaultNameSource = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    InactiveReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Heroes", x => x.Id);
                    table.CheckConstraint("CK_Heroes_DefaultNameSource", "[DefaultNameSource] IN ('Synced','Manual')");
                    table.CheckConstraint("CK_Heroes_Status", "[Status] IN ('Active','Inactive')");
                });

            migrationBuilder.CreateTable(
                name: "HeroSyncSources",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    SourceType = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Settings = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    IsEnabled = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroSyncSources", x => x.Id);
                    table.CheckConstraint("CK_HeroSyncSources_SourceType", "[SourceType] IN ('LienQuanHtml')");
                });

            migrationBuilder.CreateTable(
                name: "MatchRoomPresence",
                schema: "match",
                columns: table => new
                {
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SessionId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DeviceId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    FirstJoinedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    LastJoinedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    JoinCount = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_MatchRoomPresence", x => new { x.MatchId, x.SessionId });
                });

            migrationBuilder.CreateTable(
                name: "Notifications",
                schema: "notif",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Category = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Severity = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    MessageKey = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    ParametersJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RequiresAcknowledgement = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Notifications", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "OutboxMessages",
                schema: "infra",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    EventName = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    Targets = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    Payload = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    OccurredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    DispatchedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    Attempts = table.Column<int>(type: "int", nullable: false),
                    LastError = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OutboxMessages", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RolePermissions",
                schema: "iam",
                columns: table => new
                {
                    Role = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Permission = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RolePermissions", x => new { x.Role, x.Permission });
                });

            migrationBuilder.CreateTable(
                name: "SystemDefaultSettings",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    SettingsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SystemDefaultSettings", x => x.Id);
                    table.CheckConstraint("CK_SystemDefaultSettings_Single", "[Id] = 1");
                });

            migrationBuilder.CreateTable(
                name: "Tournaments",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    ShortName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    LogoPath = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    Description = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Tournaments", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Users",
                schema: "iam",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    NormalizedUserName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    DisplayName = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    PasswordHash = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    PreferredLanguage = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    LastLoginAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    PasswordChangedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Users", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "HeroLocalizedNames",
                schema: "hero",
                columns: table => new
                {
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    LanguageCode = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    ValueSource = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroLocalizedNames", x => new { x.HeroId, x.LanguageCode });
                    table.CheckConstraint("CK_HeroLocalizedNames_LanguageCode", "[LanguageCode] IN ('vi','en','th','id','zh-Hant','zh-Hans')");
                    table.CheckConstraint("CK_HeroLocalizedNames_ValueSource", "[ValueSource] IN ('Synced','Manual')");
                    table.ForeignKey(
                        name: "FK_HeroLocalizedNames_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "HeroPositions",
                schema: "hero",
                columns: table => new
                {
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Position = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    IsPrimary = table.Column<bool>(type: "bit", nullable: false),
                    ValueSource = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroPositions", x => new { x.HeroId, x.Position });
                    table.CheckConstraint("CK_HeroPositions_Position", "[Position] IN ('DarkSlayerLane','Jungle','MidLane','DragonLane','Support')");
                    table.CheckConstraint("CK_HeroPositions_ValueSource", "[ValueSource] IN ('Synced','Manual')");
                    table.ForeignKey(
                        name: "FK_HeroPositions_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "HeroClasses",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SourceId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SourceTypeId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Code = table.Column<string>(type: "nvarchar(129)", maxLength: 129, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroClasses", x => x.Id);
                    table.ForeignKey(
                        name: "FK_HeroClasses_HeroSyncSources_SourceId",
                        column: x => x.SourceId,
                        principalSchema: "hero",
                        principalTable: "HeroSyncSources",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "HeroSourceReferences",
                schema: "hero",
                columns: table => new
                {
                    SourceId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ExternalId = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ExternalSlug = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    LastSourceName = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    LastPayloadHash = table.Column<string>(type: "nchar(64)", fixedLength: true, maxLength: 64, nullable: true),
                    LastSeenAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastSeenRunId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroSourceReferences", x => new { x.SourceId, x.ExternalId });
                    table.ForeignKey(
                        name: "FK_HeroSourceReferences_HeroSyncSources_SourceId",
                        column: x => x.SourceId,
                        principalSchema: "hero",
                        principalTable: "HeroSyncSources",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_HeroSourceReferences_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "HeroSyncRuns",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SourceId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    TriggeredByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CorrelationId = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    StartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    FinishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    TotalReceived = table.Column<int>(type: "int", nullable: false),
                    Created = table.Column<int>(type: "int", nullable: false),
                    Updated = table.Column<int>(type: "int", nullable: false),
                    Unchanged = table.Column<int>(type: "int", nullable: false),
                    Failed = table.Column<int>(type: "int", nullable: false),
                    Warnings = table.Column<int>(type: "int", nullable: false),
                    MissingFromSource = table.Column<int>(type: "int", nullable: false),
                    AssetsDownloaded = table.Column<int>(type: "int", nullable: false),
                    AssetsFailed = table.Column<int>(type: "int", nullable: false),
                    FailureCode = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    FailureMessage = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroSyncRuns", x => x.Id);
                    table.CheckConstraint("CK_HeroSyncRuns_Status", "[Status] IN ('Running','Succeeded','PartiallySucceeded','Failed')");
                    table.ForeignKey(
                        name: "FK_HeroSyncRuns_HeroSyncSources_SourceId",
                        column: x => x.SourceId,
                        principalSchema: "hero",
                        principalTable: "HeroSyncSources",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Seasons",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    StartDate = table.Column<DateOnly>(type: "date", nullable: true),
                    EndDate = table.Column<DateOnly>(type: "date", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ManagementMode = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    SettingsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Seasons", x => x.Id);
                    table.CheckConstraint("CK_Seasons_Dates", "[StartDate] IS NULL OR [EndDate] IS NULL OR [StartDate] <= [EndDate]");
                    table.ForeignKey(
                        name: "FK_Seasons_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "TournamentDisabledHeroes",
                schema: "tour",
                columns: table => new
                {
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    DisabledAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    DisabledBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TournamentDisabledHeroes", x => new { x.TournamentId, x.HeroId });
                    table.ForeignKey(
                        name: "FK_TournamentDisabledHeroes_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_TournamentDisabledHeroes_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "TournamentPenaltyCatalog",
                schema: "disc",
                columns: table => new
                {
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PenaltyType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    IsEnabled = table.Column<bool>(type: "bit", nullable: false),
                    DefaultParametersJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    DefaultDurationDays = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TournamentPenaltyCatalog", x => new { x.TournamentId, x.PenaltyType });
                    table.ForeignKey(
                        name: "FK_TournamentPenaltyCatalog_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "NotificationRecipients",
                schema: "notif",
                columns: table => new
                {
                    NotificationId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RecipientUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    DeliveredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ReadAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    AcknowledgedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    AcknowledgedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    SessionId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DeviceId = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_NotificationRecipients", x => new { x.NotificationId, x.RecipientUserId });
                    table.ForeignKey(
                        name: "FK_NotificationRecipients_Notifications_NotificationId",
                        column: x => x.NotificationId,
                        principalSchema: "notif",
                        principalTable: "Notifications",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_NotificationRecipients_Users_RecipientUserId",
                        column: x => x.RecipientUserId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "RefereeAssignments",
                schema: "tour",
                columns: table => new
                {
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AssignedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    AssignedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RefereeAssignments", x => new { x.TournamentId, x.UserId });
                    table.ForeignKey(
                        name: "FK_RefereeAssignments_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_RefereeAssignments_Users_UserId",
                        column: x => x.UserId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Sessions",
                schema: "iam",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    DeviceId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    LoginAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    LastActivityAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    IpAddress = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    UserAgent = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    ConnectionStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ExpiresAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RevokedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RevokedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RevokedReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    RefreshTokenHash = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    RefreshTokenExpiresAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Sessions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Sessions_Devices_DeviceId",
                        column: x => x.DeviceId,
                        principalSchema: "iam",
                        principalTable: "Devices",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Sessions_Users_UserId",
                        column: x => x.UserId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Teams",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    FullName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    ShortName = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    LogoPath = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    CountryRegion = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    Description = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    AccountUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Teams", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Teams_Users_AccountUserId",
                        column: x => x.AccountUserId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "UserRoles",
                schema: "iam",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Role = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserRoles", x => new { x.UserId, x.Role });
                    table.CheckConstraint("CK_UserRoles_Role", "[Role] IN ('Team','OBS','Referee','RefereeLead','Admin')");
                    table.ForeignKey(
                        name: "FK_UserRoles_Users_UserId",
                        column: x => x.UserId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "HeroAssets",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    HeroClassId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    AssetType = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    StoragePath = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    OriginalUrl = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ContentHash = table.Column<string>(type: "nchar(64)", fixedLength: true, maxLength: 64, nullable: false),
                    ContentType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    FileSizeBytes = table.Column<long>(type: "bigint", nullable: false),
                    IsCurrent = table.Column<bool>(type: "bit", nullable: false),
                    ValueSource = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroAssets", x => x.Id);
                    table.CheckConstraint("CK_HeroAssets_AssetType", "[AssetType] IN ('Avatar','SplashArt','ClassIcon')");
                    table.CheckConstraint("CK_HeroAssets_Owner", "([HeroId] IS NOT NULL AND [HeroClassId] IS NULL AND [AssetType] IN ('Avatar','SplashArt')) OR ([HeroId] IS NULL AND [HeroClassId] IS NOT NULL AND [AssetType] = 'ClassIcon')");
                    table.CheckConstraint("CK_HeroAssets_ValueSource", "[ValueSource] IN ('Synced','Manual')");
                    table.ForeignKey(
                        name: "FK_HeroAssets_HeroClasses_HeroClassId",
                        column: x => x.HeroClassId,
                        principalSchema: "hero",
                        principalTable: "HeroClasses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_HeroAssets_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "HeroClassAssignments",
                schema: "hero",
                columns: table => new
                {
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    HeroClassId = table.Column<Guid>(type: "uniqueidentifier", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroClassAssignments", x => new { x.HeroId, x.HeroClassId });
                    table.ForeignKey(
                        name: "FK_HeroClassAssignments_HeroClasses_HeroClassId",
                        column: x => x.HeroClassId,
                        principalSchema: "hero",
                        principalTable: "HeroClasses",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_HeroClassAssignments_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "HeroSyncRunItems",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RunId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ExternalId = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Result = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    ChangedFields = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    ErrorCode = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    ErrorMessage = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroSyncRunItems", x => x.Id);
                    table.CheckConstraint("CK_HeroSyncRunItems_Result", "[Result] IN ('Created','Updated','Unchanged','Failed','Warning','MissingFromSource')");
                    table.ForeignKey(
                        name: "FK_HeroSyncRunItems_HeroSyncRuns_RunId",
                        column: x => x.RunId,
                        principalSchema: "hero",
                        principalTable: "HeroSyncRuns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_HeroSyncRunItems_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Incidents",
                schema: "disc",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RelatedTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RelatedPlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    IncidentType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Severity = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Description = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    StartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ResolvedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    EvidenceJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    ReportedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ResolvedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ResolutionNotes = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Incidents", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Incidents_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Stages",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Type = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Order = table.Column<int>(type: "int", nullable: false),
                    IsDefault = table.Column<bool>(type: "bit", nullable: false),
                    SettingsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Stages", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Stages_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Violations",
                schema: "disc",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ViolationType = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    RuleReference = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: true),
                    Description = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    Severity = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    EvidenceJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    ReportedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ReportedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Violations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Violations_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Players",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    FullName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    InGameName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    AvatarPath = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    DateOfBirth = table.Column<DateOnly>(type: "date", nullable: true),
                    Nationality = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    PrimaryPosition = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    SecondaryPosition = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    CurrentTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Players", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Players_Teams_CurrentTeamId",
                        column: x => x.CurrentTeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "SeasonTeams",
                schema: "tour",
                columns: table => new
                {
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Seed = table.Column<int>(type: "int", nullable: true),
                    AddedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SeasonTeams", x => new { x.SeasonId, x.TeamId });
                    table.ForeignKey(
                        name: "FK_SeasonTeams_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_SeasonTeams_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Groups",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Order = table.Column<int>(type: "int", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Groups", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Groups_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Penalties",
                schema: "disc",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ViolationId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PenaltyType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TargetType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TargetId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Scope = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    ParametersJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    EffectiveAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ExpiredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RequestedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RequestedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    IssuedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ApprovedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DecidedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ReviewNotes = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    RevokedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RevokedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RevokedReason = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ResultEffectApplied = table.Column<bool>(type: "bit", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Penalties", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Penalties_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Penalties_Violations_ViolationId",
                        column: x => x.ViolationId,
                        principalSchema: "disc",
                        principalTable: "Violations",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PlayerTransfers",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PreviousTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    NewTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TransferType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    JoinedDate = table.Column<DateOnly>(type: "date", nullable: true),
                    LeftDate = table.Column<DateOnly>(type: "date", nullable: true),
                    ContractStartDate = table.Column<DateOnly>(type: "date", nullable: true),
                    ContractEndDate = table.Column<DateOnly>(type: "date", nullable: true),
                    LoanStartDate = table.Column<DateOnly>(type: "date", nullable: true),
                    LoanEndDate = table.Column<DateOnly>(type: "date", nullable: true),
                    Notes = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlayerTransfers", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PlayerTransfers_Players_PlayerId",
                        column: x => x.PlayerId,
                        principalSchema: "tour",
                        principalTable: "Players",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_PlayerTransfers_Teams_NewTeamId",
                        column: x => x.NewTeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_PlayerTransfers_Teams_PreviousTeamId",
                        column: x => x.PreviousTeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "RosterEntries",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MemberType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    IsEligible = table.Column<bool>(type: "bit", nullable: false),
                    EligibilityNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    AddedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    AddedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RemovedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RemovedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RemovedReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RosterEntries", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RosterEntries_Players_PlayerId",
                        column: x => x.PlayerId,
                        principalSchema: "tour",
                        principalTable: "Players",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RosterEntries_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RosterEntries_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "GroupTeams",
                schema: "tour",
                columns: table => new
                {
                    GroupId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Seed = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GroupTeams", x => new { x.GroupId, x.TeamId });
                    table.ForeignKey(
                        name: "FK_GroupTeams_Groups_GroupId",
                        column: x => x.GroupId,
                        principalSchema: "tour",
                        principalTable: "Groups",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_GroupTeams_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Matches",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GroupId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Round = table.Column<int>(type: "int", nullable: true),
                    MatchOrder = table.Column<int>(type: "int", nullable: true),
                    BracketPosition = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    Description = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    Kind = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TeamAId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamBId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    BestOfOverride = table.Column<int>(type: "int", nullable: true),
                    ScheduledStartTime = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ActualStartTime = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ActualEndTime = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    TeamAScore = table.Column<int>(type: "int", nullable: false),
                    TeamBScore = table.Column<int>(type: "int", nullable: false),
                    ActualTeamAScore = table.Column<int>(type: "int", nullable: false),
                    ActualTeamBScore = table.Column<int>(type: "int", nullable: false),
                    WinnerTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    AssignedRefereeId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ResultType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ResultPenaltyId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    SettingsOverrideJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    SettingsSnapshotJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    TeamASnapshotJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    TeamBSnapshotJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    OperationLock = table.Column<bool>(type: "bit", nullable: true),
                    ForceStarted = table.Column<bool>(type: "bit", nullable: false),
                    ForceStartReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    PreparedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PreparedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    PostponeReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CancelReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Matches", x => x.Id);
                    table.CheckConstraint("CK_Matches_BestOf", "[BestOfOverride] IS NULL OR [BestOfOverride] IN (1,3,5,7)");
                    table.CheckConstraint("CK_Matches_DistinctTeams", "[TeamAId] <> [TeamBId]");
                    table.CheckConstraint("CK_Matches_OperationLock", "[OperationLock] IS NULL OR [OperationLock] = 1");
                    table.ForeignKey(
                        name: "FK_Matches_Groups_GroupId",
                        column: x => x.GroupId,
                        principalSchema: "tour",
                        principalTable: "Groups",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Teams_TeamAId",
                        column: x => x.TeamAId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Teams_TeamBId",
                        column: x => x.TeamBId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Teams_WinnerTeamId",
                        column: x => x.WinnerTeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_Matches_Users_AssignedRefereeId",
                        column: x => x.AssignedRefereeId,
                        principalSchema: "iam",
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Games",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameNumber = table.Column<int>(type: "int", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    IsDecidingGame = table.Column<bool>(type: "bit", nullable: false),
                    BlueTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RedTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SideChooserTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    SideChooserDecisionReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    OfficialWinnerTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OfficialLoserTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OfficialResultSource = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    OfficialAttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PenaltyId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CountsForGlobalBanPick = table.Column<bool>(type: "bit", nullable: false),
                    CountsForStatistics = table.Column<bool>(type: "bit", nullable: false),
                    PenaltyDecisionReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Games", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Games_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "ConfirmationWindows",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TimerStartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    TimerDurationSeconds = table.Column<int>(type: "int", nullable: false),
                    TimerPausedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    TimerPausedSeconds = table.Column<double>(type: "float", nullable: false),
                    TimerStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TimerFinishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ClosedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    CloseReason = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ConfirmationWindows", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ConfirmationWindows_Games_GameId",
                        column: x => x.GameId,
                        principalSchema: "match",
                        principalTable: "Games",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_ConfirmationWindows_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "GameAttempts",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AttemptNumber = table.Column<int>(type: "int", nullable: false),
                    BlueTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RedTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    StartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    EndedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ActualWinnerTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DraftStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    DraftSavedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    DraftSavedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    DraftVersion = table.Column<int>(type: "int", nullable: false),
                    IsHiddenDraft = table.Column<bool>(type: "bit", nullable: false),
                    HiddenTimerStartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    HiddenTimerDurationSeconds = table.Column<int>(type: "int", nullable: true),
                    HiddenTimerPausedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    HiddenTimerPausedSeconds = table.Column<double>(type: "float", nullable: true),
                    HiddenTimerStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    HiddenTimerFinishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    HiddenDraftRevealedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    IgnoreGlobalBanPick = table.Column<bool>(type: "bit", nullable: false),
                    AllowMirrorPick = table.Column<bool>(type: "bit", nullable: false),
                    DraftSequenceJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    CreatedByRemake = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    CancelReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CancelledBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CancelledAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GameAttempts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_GameAttempts_Games_GameId",
                        column: x => x.GameId,
                        principalSchema: "match",
                        principalTable: "Games",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "GameLineups",
                schema: "match",
                columns: table => new
                {
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Position = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PlayerName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GameLineups", x => new { x.GameId, x.TeamId, x.Position });
                    table.ForeignKey(
                        name: "FK_GameLineups_Games_GameId",
                        column: x => x.GameId,
                        principalSchema: "match",
                        principalTable: "Games",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_GameLineups_Players_PlayerId",
                        column: x => x.PlayerId,
                        principalSchema: "tour",
                        principalTable: "Players",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "OverrideRequests",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TargetTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OpponentTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PreviousDataJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    ProposedDataJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    RequestedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RequestedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    TimerStartedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    TimerDurationSeconds = table.Column<int>(type: "int", nullable: false),
                    TimerPausedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    TimerPausedSeconds = table.Column<double>(type: "float", nullable: false),
                    TimerStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TimerFinishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    RespondedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RespondedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ResponseNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OverrideRequests", x => x.Id);
                    table.ForeignKey(
                        name: "FK_OverrideRequests_Games_GameId",
                        column: x => x.GameId,
                        principalSchema: "match",
                        principalTable: "Games",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "TeamConfirmations",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    WindowId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CanChooseSide = table.Column<bool>(type: "bit", nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    PendingSide = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    PendingLineupJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ConfirmedSide = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    ConfirmedLineupJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ConfirmedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ConfirmedByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ConfirmedSessionId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ConfirmedDeviceId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RefereeAssisted = table.Column<bool>(type: "bit", nullable: false),
                    RefereeAssistReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TeamConfirmations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TeamConfirmations_ConfirmationWindows_WindowId",
                        column: x => x.WindowId,
                        principalSchema: "match",
                        principalTable: "ConfirmationWindows",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_TeamConfirmations_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "AttemptLineups",
                schema: "match",
                columns: table => new
                {
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Position = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PlayerName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AttemptLineups", x => new { x.AttemptId, x.TeamId, x.Position });
                    table.ForeignKey(
                        name: "FK_AttemptLineups_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_AttemptLineups_Players_PlayerId",
                        column: x => x.PlayerId,
                        principalSchema: "tour",
                        principalTable: "Players",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "AttemptResultDetails",
                schema: "match",
                columns: table => new
                {
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    DurationSeconds = table.Column<int>(type: "int", nullable: true),
                    MvpPlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ScreenshotPath = table.Column<string>(type: "nvarchar(512)", maxLength: 512, nullable: true),
                    RefereeNotes = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AttemptResultDetails", x => x.AttemptId);
                    table.ForeignKey(
                        name: "FK_AttemptResultDetails_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "DraftSlots",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActionOrder = table.Column<int>(type: "int", nullable: false),
                    Phase = table.Column<int>(type: "int", nullable: false),
                    Side = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActionType = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DraftSlots", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DraftSlots_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_DraftSlots_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_DraftSlots_Players_PlayerId",
                        column: x => x.PlayerId,
                        principalSchema: "tour",
                        principalTable: "Players",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "DraftViolations",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActionOrder = table.Column<int>(type: "int", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RecordedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RecordedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Resolved = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DraftViolations", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DraftViolations_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PlayerGameStatistics",
                schema: "match",
                columns: table => new
                {
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    PlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Kills = table.Column<int>(type: "int", nullable: true),
                    Deaths = table.Column<int>(type: "int", nullable: true),
                    Assists = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlayerGameStatistics", x => new { x.AttemptId, x.PlayerId });
                    table.ForeignKey(
                        name: "FK_PlayerGameStatistics_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Substitutions",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Position = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    OutPlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    InPlayerId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CountedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Substitutions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Substitutions_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "TeamGameStatistics",
                schema: "match",
                columns: table => new
                {
                    AttemptId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TowersDestroyed = table.Column<int>(type: "int", nullable: true),
                    Kills = table.Column<int>(type: "int", nullable: true),
                    Gold = table.Column<int>(type: "int", nullable: true),
                    Objectives = table.Column<int>(type: "int", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TeamGameStatistics", x => new { x.AttemptId, x.TeamId });
                    table.ForeignKey(
                        name: "FK_TeamGameStatistics_GameAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalSchema: "match",
                        principalTable: "GameAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AttemptLineups_AttemptId_PlayerId",
                schema: "match",
                table: "AttemptLineups",
                columns: new[] { "AttemptId", "PlayerId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_AttemptLineups_PlayerId",
                schema: "match",
                table: "AttemptLineups",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_AuditLogs_EntityType_EntityId",
                schema: "infra",
                table: "AuditLogs",
                columns: new[] { "EntityType", "EntityId" });

            migrationBuilder.CreateIndex(
                name: "IX_AuditLogs_MatchId",
                schema: "infra",
                table: "AuditLogs",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_AuditLogs_Timestamp",
                schema: "infra",
                table: "AuditLogs",
                column: "Timestamp");

            migrationBuilder.CreateIndex(
                name: "IX_AuditLogs_TournamentId",
                schema: "infra",
                table: "AuditLogs",
                column: "TournamentId");

            migrationBuilder.CreateIndex(
                name: "IX_ChangeRequests_MatchId",
                schema: "match",
                table: "ChangeRequests",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_ChangeRequests_Status_RequestedAt",
                schema: "match",
                table: "ChangeRequests",
                columns: new[] { "Status", "RequestedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_ConfirmationWindows_GameId",
                schema: "match",
                table: "ConfirmationWindows",
                column: "GameId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ConfirmationWindows_MatchId",
                schema: "match",
                table: "ConfirmationWindows",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_Devices_Code",
                schema: "iam",
                table: "Devices",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DraftSlots_AttemptId_ActionOrder",
                schema: "match",
                table: "DraftSlots",
                columns: new[] { "AttemptId", "ActionOrder" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DraftSlots_HeroId",
                schema: "match",
                table: "DraftSlots",
                column: "HeroId");

            migrationBuilder.CreateIndex(
                name: "IX_DraftSlots_PlayerId",
                schema: "match",
                table: "DraftSlots",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_DraftViolations_AttemptId",
                schema: "match",
                table: "DraftViolations",
                column: "AttemptId");

            migrationBuilder.CreateIndex(
                name: "IX_GameAttempts_GameId_AttemptNumber",
                schema: "match",
                table: "GameAttempts",
                columns: new[] { "GameId", "AttemptNumber" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "UX_GameAttempts_OneRunning",
                schema: "match",
                table: "GameAttempts",
                column: "GameId",
                unique: true,
                filter: "[Status] = 'InProgress'");

            migrationBuilder.CreateIndex(
                name: "IX_GameLineups_PlayerId",
                schema: "match",
                table: "GameLineups",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_Games_MatchId_GameNumber",
                schema: "match",
                table: "Games",
                columns: new[] { "MatchId", "GameNumber" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Groups_StageId_Name",
                schema: "tour",
                table: "Groups",
                columns: new[] { "StageId", "Name" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_GroupTeams_TeamId",
                schema: "tour",
                table: "GroupTeams",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "UX_HeroAssets_Class_Current",
                schema: "hero",
                table: "HeroAssets",
                column: "HeroClassId",
                unique: true,
                filter: "[IsCurrent] = 1 AND [HeroClassId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "UX_HeroAssets_Class_Hash",
                schema: "hero",
                table: "HeroAssets",
                columns: new[] { "HeroClassId", "ContentHash" },
                unique: true,
                filter: "[HeroClassId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "UX_HeroAssets_Hero_Type_Current",
                schema: "hero",
                table: "HeroAssets",
                columns: new[] { "HeroId", "AssetType" },
                unique: true,
                filter: "[IsCurrent] = 1 AND [HeroId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "UX_HeroAssets_Hero_Type_Hash",
                schema: "hero",
                table: "HeroAssets",
                columns: new[] { "HeroId", "AssetType", "ContentHash" },
                unique: true,
                filter: "[HeroId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_HeroClassAssignments_HeroClassId",
                schema: "hero",
                table: "HeroClassAssignments",
                column: "HeroClassId");

            migrationBuilder.CreateIndex(
                name: "IX_HeroClasses_Code",
                schema: "hero",
                table: "HeroClasses",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_HeroClasses_SourceId_SourceTypeId",
                schema: "hero",
                table: "HeroClasses",
                columns: new[] { "SourceId", "SourceTypeId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Heroes_Code",
                schema: "hero",
                table: "Heroes",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Heroes_DefaultName",
                schema: "hero",
                table: "Heroes",
                column: "DefaultName");

            migrationBuilder.CreateIndex(
                name: "IX_HeroSourceReferences_HeroId",
                schema: "hero",
                table: "HeroSourceReferences",
                column: "HeroId");

            migrationBuilder.CreateIndex(
                name: "UX_HeroSourceReferences_Source_Hero",
                schema: "hero",
                table: "HeroSourceReferences",
                columns: new[] { "SourceId", "HeroId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_HeroSyncRunItems_HeroId",
                schema: "hero",
                table: "HeroSyncRunItems",
                column: "HeroId");

            migrationBuilder.CreateIndex(
                name: "IX_HeroSyncRunItems_RunId_Result",
                schema: "hero",
                table: "HeroSyncRunItems",
                columns: new[] { "RunId", "Result" });

            migrationBuilder.CreateIndex(
                name: "IX_HeroSyncRuns_StartedAt",
                schema: "hero",
                table: "HeroSyncRuns",
                column: "StartedAt");

            migrationBuilder.CreateIndex(
                name: "UX_HeroSyncRuns_Source_Running",
                schema: "hero",
                table: "HeroSyncRuns",
                column: "SourceId",
                unique: true,
                filter: "[Status] = 'Running'");

            migrationBuilder.CreateIndex(
                name: "IX_HeroSyncSources_Code",
                schema: "hero",
                table: "HeroSyncSources",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Incidents_MatchId",
                schema: "disc",
                table: "Incidents",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_Incidents_SeasonId_Status",
                schema: "disc",
                table: "Incidents",
                columns: new[] { "SeasonId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Matches_AssignedRefereeId",
                schema: "match",
                table: "Matches",
                column: "AssignedRefereeId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_Code",
                schema: "match",
                table: "Matches",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Matches_GroupId",
                schema: "match",
                table: "Matches",
                column: "GroupId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_ScheduledStartTime",
                schema: "match",
                table: "Matches",
                column: "ScheduledStartTime");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_SeasonId_Status",
                schema: "match",
                table: "Matches",
                columns: new[] { "SeasonId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Matches_StageId",
                schema: "match",
                table: "Matches",
                column: "StageId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_TeamAId",
                schema: "match",
                table: "Matches",
                column: "TeamAId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_TeamBId",
                schema: "match",
                table: "Matches",
                column: "TeamBId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_TournamentId",
                schema: "match",
                table: "Matches",
                column: "TournamentId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_WinnerTeamId",
                schema: "match",
                table: "Matches",
                column: "WinnerTeamId");

            migrationBuilder.CreateIndex(
                name: "UX_Matches_SingleActive",
                schema: "match",
                table: "Matches",
                column: "OperationLock",
                unique: true,
                filter: "[OperationLock] = 1");

            migrationBuilder.CreateIndex(
                name: "IX_NotificationRecipients_RecipientUserId_ReadAt",
                schema: "notif",
                table: "NotificationRecipients",
                columns: new[] { "RecipientUserId", "ReadAt" });

            migrationBuilder.CreateIndex(
                name: "IX_Notifications_CreatedAt",
                schema: "notif",
                table: "Notifications",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_Notifications_MatchId",
                schema: "notif",
                table: "Notifications",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_OutboxMessages_DispatchedAt",
                schema: "infra",
                table: "OutboxMessages",
                column: "DispatchedAt",
                filter: "[DispatchedAt] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_OverrideRequests_GameId",
                schema: "match",
                table: "OverrideRequests",
                column: "GameId");

            migrationBuilder.CreateIndex(
                name: "IX_OverrideRequests_MatchId_Status",
                schema: "match",
                table: "OverrideRequests",
                columns: new[] { "MatchId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Penalties_MatchId",
                schema: "disc",
                table: "Penalties",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_Penalties_SeasonId_Status_PenaltyType",
                schema: "disc",
                table: "Penalties",
                columns: new[] { "SeasonId", "Status", "PenaltyType" });

            migrationBuilder.CreateIndex(
                name: "IX_Penalties_TargetId_Status",
                schema: "disc",
                table: "Penalties",
                columns: new[] { "TargetId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Penalties_ViolationId",
                schema: "disc",
                table: "Penalties",
                column: "ViolationId");

            migrationBuilder.CreateIndex(
                name: "IX_Players_CurrentTeamId",
                schema: "tour",
                table: "Players",
                column: "CurrentTeamId");

            migrationBuilder.CreateIndex(
                name: "IX_Players_InGameName",
                schema: "tour",
                table: "Players",
                column: "InGameName");

            migrationBuilder.CreateIndex(
                name: "IX_PlayerTransfers_NewTeamId",
                schema: "tour",
                table: "PlayerTransfers",
                column: "NewTeamId");

            migrationBuilder.CreateIndex(
                name: "IX_PlayerTransfers_PlayerId",
                schema: "tour",
                table: "PlayerTransfers",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_PlayerTransfers_PreviousTeamId",
                schema: "tour",
                table: "PlayerTransfers",
                column: "PreviousTeamId");

            migrationBuilder.CreateIndex(
                name: "IX_RefereeAssignments_UserId",
                schema: "tour",
                table: "RefereeAssignments",
                column: "UserId");

            migrationBuilder.CreateIndex(
                name: "IX_RosterEntries_PlayerId",
                schema: "tour",
                table: "RosterEntries",
                column: "PlayerId");

            migrationBuilder.CreateIndex(
                name: "IX_RosterEntries_SeasonId_TeamId",
                schema: "tour",
                table: "RosterEntries",
                columns: new[] { "SeasonId", "TeamId" });

            migrationBuilder.CreateIndex(
                name: "IX_RosterEntries_TeamId",
                schema: "tour",
                table: "RosterEntries",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "UX_Roster_ActivePlayerPerSeason",
                schema: "tour",
                table: "RosterEntries",
                columns: new[] { "SeasonId", "PlayerId" },
                unique: true,
                filter: "[RemovedAt] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Seasons_TournamentId_Code",
                schema: "tour",
                table: "Seasons",
                columns: new[] { "TournamentId", "Code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SeasonTeams_TeamId",
                schema: "tour",
                table: "SeasonTeams",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_DeviceId",
                schema: "iam",
                table: "Sessions",
                column: "DeviceId");

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_RefreshTokenHash",
                schema: "iam",
                table: "Sessions",
                column: "RefreshTokenHash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Sessions_UserId_RevokedAt",
                schema: "iam",
                table: "Sessions",
                columns: new[] { "UserId", "RevokedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_Stages_SeasonId_Order",
                schema: "tour",
                table: "Stages",
                columns: new[] { "SeasonId", "Order" });

            migrationBuilder.CreateIndex(
                name: "UX_Stages_DefaultPerSeason",
                schema: "tour",
                table: "Stages",
                column: "SeasonId",
                unique: true,
                filter: "[IsDefault] = 1");

            migrationBuilder.CreateIndex(
                name: "IX_Substitutions_AttemptId",
                schema: "match",
                table: "Substitutions",
                column: "AttemptId");

            migrationBuilder.CreateIndex(
                name: "IX_Substitutions_GameId",
                schema: "match",
                table: "Substitutions",
                column: "GameId");

            migrationBuilder.CreateIndex(
                name: "IX_Substitutions_MatchId_TeamId",
                schema: "match",
                table: "Substitutions",
                columns: new[] { "MatchId", "TeamId" });

            migrationBuilder.CreateIndex(
                name: "IX_TeamConfirmations_TeamId",
                schema: "match",
                table: "TeamConfirmations",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_TeamConfirmations_WindowId_TeamId",
                schema: "match",
                table: "TeamConfirmations",
                columns: new[] { "WindowId", "TeamId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Teams_AccountUserId",
                schema: "tour",
                table: "Teams",
                column: "AccountUserId",
                unique: true,
                filter: "[AccountUserId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_Teams_Code",
                schema: "tour",
                table: "Teams",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_TournamentDisabledHeroes_HeroId",
                schema: "tour",
                table: "TournamentDisabledHeroes",
                column: "HeroId");

            migrationBuilder.CreateIndex(
                name: "IX_Tournaments_Code",
                schema: "tour",
                table: "Tournaments",
                column: "Code",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Users_NormalizedUserName",
                schema: "iam",
                table: "Users",
                column: "NormalizedUserName",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Violations_MatchId",
                schema: "disc",
                table: "Violations",
                column: "MatchId");

            migrationBuilder.CreateIndex(
                name: "IX_Violations_SeasonId_Status",
                schema: "disc",
                table: "Violations",
                columns: new[] { "SeasonId", "Status" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "AttemptLineups",
                schema: "match");

            migrationBuilder.DropTable(
                name: "AttemptResultDetails",
                schema: "match");

            migrationBuilder.DropTable(
                name: "AuditLogs",
                schema: "infra");

            migrationBuilder.DropTable(
                name: "ChangeRequests",
                schema: "match");

            migrationBuilder.DropTable(
                name: "DevicePolicies",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "DraftSlots",
                schema: "match");

            migrationBuilder.DropTable(
                name: "DraftViolations",
                schema: "match");

            migrationBuilder.DropTable(
                name: "GameLineups",
                schema: "match");

            migrationBuilder.DropTable(
                name: "GroupTeams",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "HeroAssets",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroClassAssignments",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroLocalizedNames",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroPositions",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroSourceReferences",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroSyncRunItems",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "Incidents",
                schema: "disc");

            migrationBuilder.DropTable(
                name: "MatchRoomPresence",
                schema: "match");

            migrationBuilder.DropTable(
                name: "NotificationRecipients",
                schema: "notif");

            migrationBuilder.DropTable(
                name: "OutboxMessages",
                schema: "infra");

            migrationBuilder.DropTable(
                name: "OverrideRequests",
                schema: "match");

            migrationBuilder.DropTable(
                name: "Penalties",
                schema: "disc");

            migrationBuilder.DropTable(
                name: "PlayerGameStatistics",
                schema: "match");

            migrationBuilder.DropTable(
                name: "PlayerTransfers",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "RefereeAssignments",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "RolePermissions",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "RosterEntries",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "SeasonTeams",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Sessions",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "Substitutions",
                schema: "match");

            migrationBuilder.DropTable(
                name: "SystemDefaultSettings",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "TeamConfirmations",
                schema: "match");

            migrationBuilder.DropTable(
                name: "TeamGameStatistics",
                schema: "match");

            migrationBuilder.DropTable(
                name: "TournamentDisabledHeroes",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "TournamentPenaltyCatalog",
                schema: "disc");

            migrationBuilder.DropTable(
                name: "UserRoles",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "HeroClasses",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroSyncRuns",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "Notifications",
                schema: "notif");

            migrationBuilder.DropTable(
                name: "Violations",
                schema: "disc");

            migrationBuilder.DropTable(
                name: "Players",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Devices",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "ConfirmationWindows",
                schema: "match");

            migrationBuilder.DropTable(
                name: "GameAttempts",
                schema: "match");

            migrationBuilder.DropTable(
                name: "Heroes",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "HeroSyncSources",
                schema: "hero");

            migrationBuilder.DropTable(
                name: "Games",
                schema: "match");

            migrationBuilder.DropTable(
                name: "Matches",
                schema: "match");

            migrationBuilder.DropTable(
                name: "Groups",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Teams",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Stages",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Users",
                schema: "iam");

            migrationBuilder.DropTable(
                name: "Seasons",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Tournaments",
                schema: "tour");
        }
    }
}
