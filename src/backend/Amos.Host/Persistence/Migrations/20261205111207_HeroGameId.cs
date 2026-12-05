using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class HeroGameId : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "GameHeroId",
                schema: "hero",
                table: "Heroes",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Heroes_GameHeroId",
                schema: "hero",
                table: "Heroes",
                column: "GameHeroId",
                unique: true,
                filter: "[GameHeroId] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Heroes_GameHeroId",
                schema: "hero",
                table: "Heroes");

            migrationBuilder.DropColumn(
                name: "GameHeroId",
                schema: "hero",
                table: "Heroes");
        }
    }
}
