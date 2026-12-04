using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TournamentReportSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ReplacementNote",
                schema: "tour",
                table: "Tournaments",
                type: "nvarchar(1000)",
                maxLength: 1000,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReportLogoPath",
                schema: "tour",
                table: "Tournaments",
                type: "nvarchar(512)",
                maxLength: 512,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ReportTitle",
                schema: "tour",
                table: "Tournaments",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ReplacementNote",
                schema: "tour",
                table: "Tournaments");

            migrationBuilder.DropColumn(
                name: "ReportLogoPath",
                schema: "tour",
                table: "Tournaments");

            migrationBuilder.DropColumn(
                name: "ReportTitle",
                schema: "tour",
                table: "Tournaments");
        }
    }
}
