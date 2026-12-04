using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DesktopRecordScreen : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "RecordScreen",
                schema: "iam",
                table: "DesktopSettings",
                type: "bit",
                nullable: false,
                defaultValue: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "RecordScreen",
                schema: "iam",
                table: "DesktopSettings");
        }
    }
}
