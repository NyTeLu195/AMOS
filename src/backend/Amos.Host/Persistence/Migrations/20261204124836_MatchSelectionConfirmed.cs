using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MatchSelectionConfirmed : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTime>(
                name: "SelectionConfirmedAt",
                schema: "match",
                table: "Matches",
                type: "datetime2(3)",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "SelectionConfirmedBy",
                schema: "match",
                table: "Matches",
                type: "uniqueidentifier",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SelectionConfirmedAt",
                schema: "match",
                table: "Matches");

            migrationBuilder.DropColumn(
                name: "SelectionConfirmedBy",
                schema: "match",
                table: "Matches");
        }
    }
}
