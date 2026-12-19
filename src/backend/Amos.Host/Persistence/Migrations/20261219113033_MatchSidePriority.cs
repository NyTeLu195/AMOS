using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MatchSidePriority : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SidePriorityGames",
                schema: "match",
                table: "Matches",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SidePriorityTeam",
                schema: "match",
                table: "Matches",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "CK_Matches_SidePriority",
                schema: "match",
                table: "Matches",
                sql: "([SidePriorityTeam] IS NULL AND [SidePriorityGames] IS NULL) OR ([SidePriorityTeam] IS NOT NULL AND [SidePriorityGames] BETWEEN 1 AND 7)");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_Matches_SidePriority",
                schema: "match",
                table: "Matches");

            migrationBuilder.DropColumn(
                name: "SidePriorityGames",
                schema: "match",
                table: "Matches");

            migrationBuilder.DropColumn(
                name: "SidePriorityTeam",
                schema: "match",
                table: "Matches");
        }
    }
}
