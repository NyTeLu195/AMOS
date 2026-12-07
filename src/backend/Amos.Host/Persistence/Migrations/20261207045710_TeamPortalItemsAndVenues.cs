using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TeamPortalItemsAndVenues : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "VenueId",
                schema: "tour",
                table: "Stages",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "VenueId",
                schema: "tour",
                table: "Seasons",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "VenueId",
                schema: "match",
                table: "Matches",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ItemRequests",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Quantity = table.Column<int>(type: "int", nullable: false),
                    Note = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    Status = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    ImagesJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    AreaIdsJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    ApprovedAreaIdsJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true),
                    ReviewNote = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ReviewedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ReviewedByName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    ReviewedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    SubmittedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    CopiedFromItemId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedByName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ItemRequests", x => x.Id);
                    table.CheckConstraint("CK_ItemRequests_Quantity", "[Quantity] BETWEEN 1 AND 999");
                    table.ForeignKey(
                        name: "FK_ItemRequests_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_ItemRequests_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "PreMatchHistory",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ItemId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Action = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    At = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ActorId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ActorName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    ActorRole = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    ChangesJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PreMatchHistory", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PreMatchHistory_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "TeamLineupSubmissions",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    LineupJson = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: false),
                    SubmittedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    SubmittedByName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    SubmittedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TeamLineupSubmissions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TeamLineupSubmissions_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_TeamLineupSubmissions_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Venues",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Code = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    Address = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: true),
                    Note = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Venues", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "StageRoundVenues",
                schema: "tour",
                columns: table => new
                {
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Round = table.Column<int>(type: "int", nullable: false),
                    VenueId = table.Column<Guid>(type: "uniqueidentifier", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StageRoundVenues", x => new { x.StageId, x.Round });
                    table.ForeignKey(
                        name: "FK_StageRoundVenues_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_StageRoundVenues_Venues_VenueId",
                        column: x => x.VenueId,
                        principalSchema: "tour",
                        principalTable: "Venues",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "VenueAreas",
                schema: "tour",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    VenueId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Name = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    Order = table.Column<int>(type: "int", nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VenueAreas", x => x.Id);
                    table.ForeignKey(
                        name: "FK_VenueAreas_Venues_VenueId",
                        column: x => x.VenueId,
                        principalSchema: "tour",
                        principalTable: "Venues",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Stages_VenueId",
                schema: "tour",
                table: "Stages",
                column: "VenueId");

            migrationBuilder.CreateIndex(
                name: "IX_Seasons_VenueId",
                schema: "tour",
                table: "Seasons",
                column: "VenueId");

            migrationBuilder.CreateIndex(
                name: "IX_Matches_VenueId",
                schema: "match",
                table: "Matches",
                column: "VenueId");

            migrationBuilder.CreateIndex(
                name: "IX_ItemRequests_MatchId_TeamId_Status",
                schema: "match",
                table: "ItemRequests",
                columns: new[] { "MatchId", "TeamId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_ItemRequests_TeamId",
                schema: "match",
                table: "ItemRequests",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_PreMatchHistory_MatchId_TeamId_ItemId",
                schema: "match",
                table: "PreMatchHistory",
                columns: new[] { "MatchId", "TeamId", "ItemId" });

            migrationBuilder.CreateIndex(
                name: "IX_StageRoundVenues_VenueId",
                schema: "tour",
                table: "StageRoundVenues",
                column: "VenueId");

            migrationBuilder.CreateIndex(
                name: "IX_TeamLineupSubmissions_MatchId_TeamId",
                schema: "match",
                table: "TeamLineupSubmissions",
                columns: new[] { "MatchId", "TeamId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_TeamLineupSubmissions_TeamId",
                schema: "match",
                table: "TeamLineupSubmissions",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_VenueAreas_VenueId_Name",
                schema: "tour",
                table: "VenueAreas",
                columns: new[] { "VenueId", "Name" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Venues_Code",
                schema: "tour",
                table: "Venues",
                column: "Code",
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Matches_Venues_VenueId",
                schema: "match",
                table: "Matches",
                column: "VenueId",
                principalSchema: "tour",
                principalTable: "Venues",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Seasons_Venues_VenueId",
                schema: "tour",
                table: "Seasons",
                column: "VenueId",
                principalSchema: "tour",
                principalTable: "Venues",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Stages_Venues_VenueId",
                schema: "tour",
                table: "Stages",
                column: "VenueId",
                principalSchema: "tour",
                principalTable: "Venues",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            // New permission Items.Review (ADR-055) for Referee Lead and Admin on existing installations.
            // Only roles that already have a permission set (seeded) are extended; nothing an Admin removed is re-added later.
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT r.[Role], N'Items.Review'
FROM (VALUES (N'RefereeLead'), (N'Admin')) AS r([Role])
WHERE EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role])
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role] AND x.[Permission] = N'Items.Review');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"DELETE FROM [iam].[RolePermissions] WHERE [Permission] = N'Items.Review';");

            migrationBuilder.DropForeignKey(
                name: "FK_Matches_Venues_VenueId",
                schema: "match",
                table: "Matches");

            migrationBuilder.DropForeignKey(
                name: "FK_Seasons_Venues_VenueId",
                schema: "tour",
                table: "Seasons");

            migrationBuilder.DropForeignKey(
                name: "FK_Stages_Venues_VenueId",
                schema: "tour",
                table: "Stages");

            migrationBuilder.DropTable(
                name: "ItemRequests",
                schema: "match");

            migrationBuilder.DropTable(
                name: "PreMatchHistory",
                schema: "match");

            migrationBuilder.DropTable(
                name: "StageRoundVenues",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "TeamLineupSubmissions",
                schema: "match");

            migrationBuilder.DropTable(
                name: "VenueAreas",
                schema: "tour");

            migrationBuilder.DropTable(
                name: "Venues",
                schema: "tour");

            migrationBuilder.DropIndex(
                name: "IX_Stages_VenueId",
                schema: "tour",
                table: "Stages");

            migrationBuilder.DropIndex(
                name: "IX_Seasons_VenueId",
                schema: "tour",
                table: "Seasons");

            migrationBuilder.DropIndex(
                name: "IX_Matches_VenueId",
                schema: "match",
                table: "Matches");

            migrationBuilder.DropColumn(
                name: "VenueId",
                schema: "tour",
                table: "Stages");

            migrationBuilder.DropColumn(
                name: "VenueId",
                schema: "tour",
                table: "Seasons");

            migrationBuilder.DropColumn(
                name: "VenueId",
                schema: "match",
                table: "Matches");
        }
    }
}
