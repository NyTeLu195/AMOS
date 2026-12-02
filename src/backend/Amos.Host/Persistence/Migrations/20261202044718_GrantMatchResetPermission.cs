using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class GrantMatchResetPermission : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // New permission Matches.Reset (ADR-040) for Referee Lead and Admin on existing installations. Only roles that
            // already have a permission set (seeded) are extended; nothing an Admin removed is re-added later.
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT r.[Role], N'Matches.Reset'
FROM (VALUES (N'RefereeLead'), (N'Admin')) AS r([Role])
WHERE EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role])
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = r.[Role] AND x.[Permission] = N'Matches.Reset');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"DELETE FROM [iam].[RolePermissions] WHERE [Permission] = N'Matches.Reset';");
        }
    }
}
