using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class StrategyRoomDesktop : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "AssignedAt",
                schema: "iam",
                table: "Devices",
                type: "datetime2(3)",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AssignedBy",
                schema: "iam",
                table: "Devices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AssignedMatchId",
                schema: "iam",
                table: "Devices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "AssignedUserId",
                schema: "iam",
                table: "Devices",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "DesktopSettings",
                schema: "iam",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false),
                    PinHash = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: true),
                    PinUpdatedAt = table.Column<DateTime>(type: "datetime2(3)", nullable: true),
                    PinUpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DesktopSettings", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Devices_AssignedUserId",
                schema: "iam",
                table: "Devices",
                column: "AssignedUserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DesktopSettings",
                schema: "iam");

            migrationBuilder.DropIndex(
                name: "IX_Devices_AssignedUserId",
                schema: "iam",
                table: "Devices");

            migrationBuilder.DropColumn(
                name: "AssignedAt",
                schema: "iam",
                table: "Devices");

            migrationBuilder.DropColumn(
                name: "AssignedBy",
                schema: "iam",
                table: "Devices");

            migrationBuilder.DropColumn(
                name: "AssignedMatchId",
                schema: "iam",
                table: "Devices");

            migrationBuilder.DropColumn(
                name: "AssignedUserId",
                schema: "iam",
                table: "Devices");
        }
    }
}
