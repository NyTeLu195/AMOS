using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCloudSync : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "sync");

            migrationBuilder.AddColumn<Guid>(
                name: "SyncId",
                schema: "match",
                table: "Substitutions",
                type: "uniqueidentifier",
                nullable: false,
                defaultValueSql: "NEWID()");

            migrationBuilder.AddColumn<Guid>(
                name: "SyncId",
                schema: "match",
                table: "DraftViolations",
                type: "uniqueidentifier",
                nullable: false,
                defaultValueSql: "NEWID()");

            migrationBuilder.AddColumn<Guid>(
                name: "SyncId",
                schema: "infra",
                table: "AuditLogs",
                type: "uniqueidentifier",
                nullable: false,
                defaultValueSql: "NEWID()");

            migrationBuilder.CreateTable(
                name: "Conflicts",
                schema: "sync",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    DetectedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    SourceNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    EntityType = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    EntityKey = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    IncomingOperation = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    IncomingPayload = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    IncomingOriginNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    IncomingOriginSequence = table.Column<long>(type: "bigint", nullable: false),
                    IncomingOccurredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    CurrentPayload = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    CurrentOriginNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CurrentOriginSequence = table.Column<long>(type: "bigint", nullable: true),
                    Error = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ResolvedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ResolvedByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ResolutionReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Conflicts", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Counters",
                schema: "sync",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    Value = table.Column<long>(type: "bigint", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Counters", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "EntityVersions",
                schema: "sync",
                columns: table => new
                {
                    EntityType = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    EntityKey = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    OriginNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OriginSequence = table.Column<long>(type: "bigint", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_EntityVersions", x => new { x.EntityType, x.EntityKey });
                });

            migrationBuilder.CreateTable(
                name: "Leases",
                schema: "sync",
                columns: table => new
                {
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OwnerNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentName = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: true),
                    AcquiredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    AcquiredByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Leases", x => x.TournamentId);
                });

            migrationBuilder.CreateTable(
                name: "LocalState",
                schema: "sync",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    CloudCursor = table.Column<long>(type: "bigint", nullable: false),
                    LastPushedSequence = table.Column<long>(type: "bigint", nullable: false),
                    SnapshotCompletedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastPushAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastPullAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastContactAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastErrorAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastError = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ConsecutiveFailures = table.Column<int>(type: "int", nullable: false),
                    CloudReportedConflicts = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LocalState", x => x.Id);
                    table.CheckConstraint("CK_LocalState_Single", "[Id] = 1");
                });

            migrationBuilder.CreateTable(
                name: "Nodes",
                schema: "sync",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    KeyHash = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    LastSeenAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastPushAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    LastAppliedSequence = table.Column<long>(type: "bigint", nullable: false),
                    ReportedPendingCount = table.Column<int>(type: "int", nullable: true),
                    ReportedVersion = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Nodes", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Outbox",
                schema: "sync",
                columns: table => new
                {
                    Sequence = table.Column<long>(type: "bigint", nullable: false),
                    OriginNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OriginSequence = table.Column<long>(type: "bigint", nullable: false),
                    BaseOriginNodeId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    BaseSequence = table.Column<long>(type: "bigint", nullable: true),
                    EntityType = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    EntityKey = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    Operation = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Payload = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OccurredAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Outbox", x => x.Sequence);
                });

            migrationBuilder.CreateTable(
                name: "SessionRevocationNotices",
                schema: "sync",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UserId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RevokedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ReasonKey = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SessionRevocationNotices", x => x.Id);
                });

            migrationBuilder.InsertData(
                schema: "sync",
                table: "Counters",
                columns: new[] { "Id", "Value" },
                values: new object[] { 1, 0L });

            migrationBuilder.CreateIndex(
                name: "IX_Substitutions_SyncId",
                schema: "match",
                table: "Substitutions",
                column: "SyncId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DraftViolations_SyncId",
                schema: "match",
                table: "DraftViolations",
                column: "SyncId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_AuditLogs_SyncId",
                schema: "infra",
                table: "AuditLogs",
                column: "SyncId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Conflicts_EntityType_EntityKey",
                schema: "sync",
                table: "Conflicts",
                columns: new[] { "EntityType", "EntityKey" });

            migrationBuilder.CreateIndex(
                name: "IX_Conflicts_Status_DetectedAt",
                schema: "sync",
                table: "Conflicts",
                columns: new[] { "Status", "DetectedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_Leases_OwnerNodeId",
                schema: "sync",
                table: "Leases",
                column: "OwnerNodeId");

            migrationBuilder.CreateIndex(
                name: "IX_Nodes_Name",
                schema: "sync",
                table: "Nodes",
                column: "Name",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Outbox_OriginNodeId_OriginSequence",
                schema: "sync",
                table: "Outbox",
                columns: new[] { "OriginNodeId", "OriginSequence" });

            migrationBuilder.CreateIndex(
                name: "IX_SessionRevocationNotices_UserId",
                schema: "sync",
                table: "SessionRevocationNotices",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Conflicts",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "Counters",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "EntityVersions",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "Leases",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "LocalState",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "Nodes",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "Outbox",
                schema: "sync");

            migrationBuilder.DropTable(
                name: "SessionRevocationNotices",
                schema: "sync");

            migrationBuilder.DropIndex(
                name: "IX_Substitutions_SyncId",
                schema: "match",
                table: "Substitutions");

            migrationBuilder.DropIndex(
                name: "IX_DraftViolations_SyncId",
                schema: "match",
                table: "DraftViolations");

            migrationBuilder.DropIndex(
                name: "IX_AuditLogs_SyncId",
                schema: "infra",
                table: "AuditLogs");

            migrationBuilder.DropColumn(
                name: "SyncId",
                schema: "match",
                table: "Substitutions");

            migrationBuilder.DropColumn(
                name: "SyncId",
                schema: "match",
                table: "DraftViolations");

            migrationBuilder.DropColumn(
                name: "SyncId",
                schema: "infra",
                table: "AuditLogs");
        }
    }
}
