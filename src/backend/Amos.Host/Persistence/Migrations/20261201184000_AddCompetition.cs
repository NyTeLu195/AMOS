using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCompetition : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "comp");

            migrationBuilder.CreateTable(
                name: "BracketNodes",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Format = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Code = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: false),
                    Section = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    Round = table.Column<int>(type: "int", nullable: false),
                    Position = table.Column<int>(type: "int", nullable: false),
                    SeedA = table.Column<int>(type: "int", nullable: true),
                    SeedB = table.Column<int>(type: "int", nullable: true),
                    TeamAId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TeamBId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    WinnerToCode = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    WinnerToSlot = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    LoserToCode = table.Column<string>(type: "nvarchar(32)", maxLength: 32, nullable: true),
                    LoserToSlot = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    State = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    WinnerTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    LoserTeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Warning = table.Column<string>(type: "nvarchar(128)", maxLength: 128, nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BracketNodes", x => x.Id);
                    table.ForeignKey(
                        name: "FK_BracketNodes_Matches_MatchId",
                        column: x => x.MatchId,
                        principalSchema: "match",
                        principalTable: "Matches",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_BracketNodes_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_BracketNodes_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "RankingPointAdjustments",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Points = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RevokedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RevokedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RevokeReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RankingPointAdjustments", x => x.Id);
                    table.CheckConstraint("CK_RankingPointAdjustments_NonZero", "[Points] <> 0");
                    table.ForeignKey(
                        name: "FK_RankingPointAdjustments_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RankingPointAdjustments_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RankingPointAdjustments_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "Signals",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    MatchId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Kind = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    ProcessedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    Attempts = table.Column<int>(type: "int", nullable: false),
                    LastError = table.Column<string>(type: "nvarchar(2000)", maxLength: 2000, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Signals", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "StageSettings",
                schema: "comp",
                columns: table => new
                {
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    AutoProgression = table.Column<bool>(type: "bit", nullable: false),
                    QualifiedCount = table.Column<int>(type: "int", nullable: true),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StageSettings", x => x.StageId);
                    table.CheckConstraint("CK_StageSettings_QualifiedCount", "[QualifiedCount] IS NULL OR [QualifiedCount] >= 0");
                    table.ForeignKey(
                        name: "FK_StageSettings_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "StandingsTables",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TournamentId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    SeasonId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    GroupId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Version = table.Column<int>(type: "int", nullable: false),
                    CalculatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    RankingSettingsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    WarningsJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: true),
                    TowerDataComplete = table.Column<bool>(type: "bit", nullable: false),
                    HasPendingTieBreak = table.Column<bool>(type: "bit", nullable: false),
                    HasRankWarning = table.Column<bool>(type: "bit", nullable: false),
                    ScopeCompleted = table.Column<bool>(type: "bit", nullable: false),
                    IsPublished = table.Column<bool>(type: "bit", nullable: false),
                    PublishedVersion = table.Column<int>(type: "int", nullable: false),
                    PublishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    PublishedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    RowVersion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StandingsTables", x => x.Id);
                    table.CheckConstraint("CK_StandingsTables_GroupNeedsStage", "[GroupId] IS NULL OR [StageId] IS NOT NULL");
                    table.ForeignKey(
                        name: "FK_StandingsTables_Groups_GroupId",
                        column: x => x.GroupId,
                        principalSchema: "tour",
                        principalTable: "Groups",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_StandingsTables_Seasons_SeasonId",
                        column: x => x.SeasonId,
                        principalSchema: "tour",
                        principalTable: "Seasons",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_StandingsTables_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_StandingsTables_Tournaments_TournamentId",
                        column: x => x.TournamentId,
                        principalSchema: "tour",
                        principalTable: "Tournaments",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "SwissByes",
                schema: "comp",
                columns: table => new
                {
                    StageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Round = table.Column<int>(type: "int", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    GroupId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SwissByes", x => new { x.StageId, x.Round, x.TeamId });
                    table.ForeignKey(
                        name: "FK_SwissByes_Stages_StageId",
                        column: x => x.StageId,
                        principalSchema: "tour",
                        principalTable: "Stages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_SwissByes_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "StandingEntries",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TableId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TeamId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    MatchesPlayed = table.Column<int>(type: "int", nullable: false),
                    MatchesWon = table.Column<int>(type: "int", nullable: false),
                    MatchesLost = table.Column<int>(type: "int", nullable: false),
                    GamesWon = table.Column<int>(type: "int", nullable: false),
                    GamesLost = table.Column<int>(type: "int", nullable: false),
                    GameDifference = table.Column<int>(type: "int", nullable: false),
                    BasePoints = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    DeductionPoints = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    AdjustmentPoints = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    RankingPoints = table.Column<decimal>(type: "decimal(18,4)", precision: 18, scale: 4, nullable: false),
                    TowersDestroyed = table.Column<int>(type: "int", nullable: true),
                    TowersLost = table.Column<int>(type: "int", nullable: true),
                    TowerDifference = table.Column<int>(type: "int", nullable: true),
                    TowerDataComplete = table.Column<bool>(type: "bit", nullable: false),
                    IsDisqualified = table.Column<bool>(type: "bit", nullable: false),
                    CalculatedRank = table.Column<int>(type: "int", nullable: false),
                    IsPendingTieBreak = table.Column<bool>(type: "bit", nullable: false),
                    TieGroup = table.Column<int>(type: "int", nullable: true),
                    ExplanationJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false),
                    ManualRank = table.Column<int>(type: "int", nullable: true),
                    ManualRankReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    ManualRankAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    ManualRankBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    OfficialRank = table.Column<int>(type: "int", nullable: true),
                    OfficialRankIsManual = table.Column<bool>(type: "bit", nullable: false),
                    RankWarning = table.Column<bool>(type: "bit", nullable: false),
                    QualificationStatus = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    QualificationSource = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    QualificationReason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    QualificationDecidedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    QualificationDecidedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StandingEntries", x => x.Id);
                    table.CheckConstraint("CK_StandingEntries_ManualRank", "[ManualRank] IS NULL OR [ManualRank] >= 1");
                    table.CheckConstraint("CK_StandingEntries_OfficialRank", "[OfficialRank] IS NULL OR [OfficialRank] >= 1");
                    table.ForeignKey(
                        name: "FK_StandingEntries_StandingsTables_TableId",
                        column: x => x.TableId,
                        principalSchema: "comp",
                        principalTable: "StandingsTables",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_StandingEntries_Teams_TeamId",
                        column: x => x.TeamId,
                        principalSchema: "tour",
                        principalTable: "Teams",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "StandingsPublications",
                schema: "comp",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    TableId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    PublishedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: false),
                    PublishedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    IsAutomatic = table.Column<bool>(type: "bit", nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: true),
                    SnapshotJson = table.Column<string>(type: "nvarchar(max)", maxLength: -1, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StandingsPublications", x => x.Id);
                    table.ForeignKey(
                        name: "FK_StandingsPublications_StandingsTables_TableId",
                        column: x => x.TableId,
                        principalSchema: "comp",
                        principalTable: "StandingsTables",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_BracketNodes_MatchId",
                schema: "comp",
                table: "BracketNodes",
                column: "MatchId",
                unique: true,
                filter: "[MatchId] IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_BracketNodes_SeasonId",
                schema: "comp",
                table: "BracketNodes",
                column: "SeasonId");

            migrationBuilder.CreateIndex(
                name: "IX_BracketNodes_StageId_Code",
                schema: "comp",
                table: "BracketNodes",
                columns: new[] { "StageId", "Code" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RankingPointAdjustments_SeasonId_StageId_TeamId",
                schema: "comp",
                table: "RankingPointAdjustments",
                columns: new[] { "SeasonId", "StageId", "TeamId" });

            migrationBuilder.CreateIndex(
                name: "IX_RankingPointAdjustments_StageId",
                schema: "comp",
                table: "RankingPointAdjustments",
                column: "StageId");

            migrationBuilder.CreateIndex(
                name: "IX_RankingPointAdjustments_TeamId",
                schema: "comp",
                table: "RankingPointAdjustments",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_Signals_ProcessedAt",
                schema: "comp",
                table: "Signals",
                column: "ProcessedAt",
                filter: "[ProcessedAt] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_StandingEntries_TableId_TeamId",
                schema: "comp",
                table: "StandingEntries",
                columns: new[] { "TableId", "TeamId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_StandingEntries_TeamId",
                schema: "comp",
                table: "StandingEntries",
                column: "TeamId");

            migrationBuilder.CreateIndex(
                name: "IX_StandingsPublications_TableId_Version",
                schema: "comp",
                table: "StandingsPublications",
                columns: new[] { "TableId", "Version" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_StandingsTables_GroupId",
                schema: "comp",
                table: "StandingsTables",
                column: "GroupId");

            migrationBuilder.CreateIndex(
                name: "IX_StandingsTables_StageId",
                schema: "comp",
                table: "StandingsTables",
                column: "StageId");

            migrationBuilder.CreateIndex(
                name: "IX_StandingsTables_TournamentId",
                schema: "comp",
                table: "StandingsTables",
                column: "TournamentId");

            migrationBuilder.CreateIndex(
                name: "UX_StandingsTables_Scope",
                schema: "comp",
                table: "StandingsTables",
                columns: new[] { "SeasonId", "StageId", "GroupId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SwissByes_TeamId",
                schema: "comp",
                table: "SwissByes",
                column: "TeamId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "BracketNodes",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "RankingPointAdjustments",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "Signals",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "StageSettings",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "StandingEntries",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "StandingsPublications",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "SwissByes",
                schema: "comp");

            migrationBuilder.DropTable(
                name: "StandingsTables",
                schema: "comp");
        }
    }
}
