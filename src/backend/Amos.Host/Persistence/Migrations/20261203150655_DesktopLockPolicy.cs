using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class DesktopLockPolicy : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "EnforceLock",
                schema: "iam",
                table: "DesktopSettings",
                type: "bit",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<int>(
                name: "LockAfterSeconds",
                schema: "iam",
                table: "DesktopSettings",
                type: "int",
                nullable: false,
                defaultValue: 60);

            migrationBuilder.AddColumn<DateTime>(
                name: "PolicyUpdatedAt",
                schema: "iam",
                table: "DesktopSettings",
                type: "datetime2(3)",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "PolicyUpdatedBy",
                schema: "iam",
                table: "DesktopSettings",
                type: "uniqueidentifier",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EnforceLock",
                schema: "iam",
                table: "DesktopSettings");

            migrationBuilder.DropColumn(
                name: "LockAfterSeconds",
                schema: "iam",
                table: "DesktopSettings");

            migrationBuilder.DropColumn(
                name: "PolicyUpdatedAt",
                schema: "iam",
                table: "DesktopSettings");

            migrationBuilder.DropColumn(
                name: "PolicyUpdatedBy",
                schema: "iam",
                table: "DesktopSettings");
        }
    }
}
