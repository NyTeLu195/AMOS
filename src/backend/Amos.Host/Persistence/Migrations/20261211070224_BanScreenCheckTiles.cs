using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class BanScreenCheckTiles : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "TilesJson",
                schema: "match",
                table: "BanScreenChecks",
                type: "nvarchar(max)",
                maxLength: -1,
                nullable: false,
                defaultValue: "[]");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "TilesJson",
                schema: "match",
                table: "BanScreenChecks");
        }
    }
}
