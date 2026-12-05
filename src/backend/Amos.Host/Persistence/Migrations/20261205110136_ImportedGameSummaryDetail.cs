using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class ImportedGameSummaryDetail : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "AncientDragons",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Assists",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DamageDealt",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DamageTaken",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DarkSlayers",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Deaths",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Dragons",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "FirstTower",
                schema: "match",
                table: "TeamGameStatistics",
                type: "bit",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "FirstTowerSeconds",
                schema: "match",
                table: "TeamGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DamageDealt",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "DamageTaken",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "GameHeroId",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Gold",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Healing",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "JungleKills",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "KdaScore",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "KillParticipation",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "LastHits",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Level",
                schema: "match",
                table: "PlayerGameStatistics",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ImportedBattleId",
                schema: "match",
                table: "AttemptResultDetails",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ImportedSummaryJson",
                schema: "match",
                table: "AttemptResultDetails",
                type: "nvarchar(max)",
                maxLength: -1,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AncientDragons",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "Assists",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "DamageDealt",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "DamageTaken",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "DarkSlayers",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "Deaths",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "Dragons",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "FirstTower",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "FirstTowerSeconds",
                schema: "match",
                table: "TeamGameStatistics");

            migrationBuilder.DropColumn(
                name: "DamageDealt",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "DamageTaken",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "GameHeroId",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "Gold",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "Healing",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "JungleKills",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "KdaScore",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "KillParticipation",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "LastHits",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "Level",
                schema: "match",
                table: "PlayerGameStatistics");

            migrationBuilder.DropColumn(
                name: "ImportedBattleId",
                schema: "match",
                table: "AttemptResultDetails");

            migrationBuilder.DropColumn(
                name: "ImportedSummaryJson",
                schema: "match",
                table: "AttemptResultDetails");
        }
    }
}
