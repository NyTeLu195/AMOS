using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddCompetitionFormatRules : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "BracketBestOfJson",
                schema: "comp",
                table: "StageSettings",
                type: "nvarchar(256)",
                maxLength: 256,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SwissDecisiveBestOf",
                schema: "comp",
                table: "StageSettings",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SwissLossesToEliminate",
                schema: "comp",
                table: "StageSettings",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "SwissWinsToAdvance",
                schema: "comp",
                table: "StageSettings",
                type: "int",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "BracketBestOfJson",
                schema: "comp",
                table: "StageSettings");

            migrationBuilder.DropColumn(
                name: "SwissDecisiveBestOf",
                schema: "comp",
                table: "StageSettings");

            migrationBuilder.DropColumn(
                name: "SwissLossesToEliminate",
                schema: "comp",
                table: "StageSettings");

            migrationBuilder.DropColumn(
                name: "SwissWinsToAdvance",
                schema: "comp",
                table: "StageSettings");
        }
    }
}
