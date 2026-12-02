using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddTeamViewToggles : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Referee toggles for the team workspace: hide the Global Ban/Pick panel / the games table (shown by default).
            migrationBuilder.AddColumn<bool>(
                name: "TeamViewHideGames",
                schema: "match",
                table: "Matches",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<bool>(
                name: "TeamViewHideGlobalBanPick",
                schema: "match",
                table: "Matches",
                type: "bit",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(name: "TeamViewHideGames", schema: "match", table: "Matches");
            migrationBuilder.DropColumn(name: "TeamViewHideGlobalBanPick", schema: "match", table: "Matches");
        }
    }
}
