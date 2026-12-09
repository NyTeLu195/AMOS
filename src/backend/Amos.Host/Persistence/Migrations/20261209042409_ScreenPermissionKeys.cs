using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <summary>
    /// Own permission keys for screens that borrowed another one: Venues.View / Venues.Manage and Discord.View /
    /// Discord.Manage (were Tournaments.Manage), Items.View (viewing item review was Matches.Operate) and
    /// Matches.ViewReport (the printed match report was Matches.Operate). Every role that held the old key gets the new
    /// one, so nobody loses a screen; Admins can then take it away per role.
    /// </summary>
    public partial class ScreenPermissionKeys : Migration
    {
        private static readonly (string Permission, string[] From)[] Grants =
        [
            ("Venues.View", ["Tournaments.Manage"]),
            ("Venues.Manage", ["Tournaments.Manage"]),
            ("Discord.View", ["Tournaments.Manage"]),
            ("Discord.Manage", ["Tournaments.Manage"]),
            ("Items.View", ["Items.Review", "Matches.Operate"]),
            ("Matches.ViewReport", ["Matches.Operate"]),
        ];

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            foreach (var (permission, from) in Grants)
            {
                var sources = string.Join(", ", from.Select(p => $"N'{p}'"));
                migrationBuilder.Sql($@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT DISTINCT x.[Role], N'{permission}'
FROM [iam].[RolePermissions] x
WHERE x.[Permission] IN ({sources})
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] y WHERE y.[Role] = x.[Role] AND y.[Permission] = N'{permission}');");
            }
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            var all = string.Join(", ", Grants.Select(g => $"N'{g.Permission}'"));
            migrationBuilder.Sql($"DELETE FROM [iam].[RolePermissions] WHERE [Permission] IN ({all});");
        }
    }
}
