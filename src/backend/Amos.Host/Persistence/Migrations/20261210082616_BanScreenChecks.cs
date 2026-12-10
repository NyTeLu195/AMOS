using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class BanScreenChecks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Matches.CheckBanScreen (ADR-057): OBS and every role that operates matches (Referee, Lead, Admin).
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT r.[Role], N'Matches.CheckBanScreen'
FROM (SELECT DISTINCT [Role] FROM [iam].[RolePermissions] WHERE [Permission] = N'Matches.Operate' OR [Role] = N'OBS') r
WHERE NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] y WHERE y.[Role] = r.[Role] AND y.[Permission] = N'Matches.CheckBanScreen');");

            migrationBuilder.CreateTable(
                name: "BanScreenChecks",
                schema: "match",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GameNumber = table.Column<int>(type: "int", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GlobalBanPickApplied = table.Column<bool>(type: "bit", nullable: false),
                    ExpectedHeroIdsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    FoundHeroIdsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    MissingHeroIdsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    ExtraHeroIdsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    IsCorrect = table.Column<bool>(type: "bit", nullable: false),
                    ScreenshotPathsJson = table.Column<string>(type: "nvarchar(4000)", maxLength: 4000, nullable: false),
                    CheckedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    CheckedByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CheckedByName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BanScreenChecks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_BanScreenChecks_Games_GameId",
                        column: x => x.GameId,
                        principalSchema: "match",
                        principalTable: "Games",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_BanScreenChecks_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_BanScreenChecks_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "HeroIconSamples",
                schema: "hero",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    HeroId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StoragePath = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: false),
                    ContentHash = table.Column<string>(type: "nchar(64)", fixedLength: true, maxLength: 64, nullable: false),
                    CreatedByUserId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HeroIconSamples", x => x.Id);
                    table.ForeignKey(
                        name: "FK_HeroIconSamples_Heroes_HeroId",
                        column: x => x.HeroId,
                        principalSchema: "hero",
                        principalTable: "Heroes",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_BanScreenChecks_GameId",
                schema: "match",
                table: "BanScreenChecks",
                column: "GameId");

            migrationBuilder.CreateIndex(
                name: "IX_BanScreenChecks_MatchId_GameId_TeamId_CheckedAt",
                schema: "match",
                table: "BanScreenChecks",
                columns: new[] { "MatchId", "GameId", "TeamId", "CheckedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_BanScreenChecks_TeamId",
                schema: "match",
                table: "BanScreenChecks",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_HeroIconSamples_HeroId_ContentHash",
                schema: "hero",
                table: "HeroIconSamples",
                columns: new[] { "HeroId", "ContentHash" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DELETE FROM [iam].[RolePermissions] WHERE [Permission] = N'Matches.CheckBanScreen';");

            migrationBuilder.DropTable(
                name: "BanScreenChecks",
                schema: "match");

            migrationBuilder.DropTable(
                name: "HeroIconSamples",
                schema: "hero");
        }
    }
}
