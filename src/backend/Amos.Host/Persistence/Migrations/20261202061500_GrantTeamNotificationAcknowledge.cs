using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class GrantTeamNotificationAcknowledge : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Team accounts acknowledge the opponent's side / lineup change notifications. Only a Team role that already has a
            // permission set (seeded) is extended; nothing an Admin removed is re-added later.
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT N'Team', N'Notifications.Acknowledge'
WHERE EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = N'Team')
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] x WHERE x.[Role] = N'Team' AND x.[Permission] = N'Notifications.Acknowledge');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(@"DELETE FROM [iam].[RolePermissions] WHERE [Role] = N'Team' AND [Permission] = N'Notifications.Acknowledge';");
        }
    }
}
