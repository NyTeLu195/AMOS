using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TeamViewDraftAndDirectOverride : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Referee toggle: hide the live Ban/Pick board from the team workspace (shown by default).
            migrationBuilder.AddColumn<bool>(
                name: "TeamViewHideDraft",
                schema: "match",
                table: "Matches",
                type: "bit",
                nullable: false,
                defaultValue: false);

            // New permission Matches.OverrideWithoutAcceptance (ADR-046) for Referee Lead and Admin on existing installations.
            // Only roles that already have a permission set (seeded) are extended; nothing an Admin removed is re-added later.
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT r.[Role], N'Matches.OverrideWithoutAcceptance'
FROM (VALUES (N'RefereeLead'), (N'Admin')) AS r([Role])
WHERE EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role])
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role] AND x.[Permission] = N'Matches.OverrideWithoutAcceptance');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"DELETE FROM [iam].[RolePermissions] WHERE [Permission] = N'Matches.OverrideWithoutAcceptance';");

            migrationBuilder.DropColumn(
                name: "TeamViewHideDraft",
                schema: "match",
                table: "Matches");
        }
    }
}
