using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class BracketNodeSidePriority : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SidePriorityGames",
                schema: "comp",
                table: "BracketNodes",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SidePriorityTeam",
                schema: "comp",
                table: "BracketNodes",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SidePriorityGames",
                schema: "comp",
                table: "BracketNodes");

            migrationBuilder.DropColumn(
                name: "SidePriorityTeam",
                schema: "comp",
                table: "BracketNodes");
        }
    }
}
