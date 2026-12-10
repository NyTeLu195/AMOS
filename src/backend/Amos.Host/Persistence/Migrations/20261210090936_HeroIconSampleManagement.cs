using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class HeroIconSampleManagement : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Heroes.ManageIconSamples (ADR-057): every role that may run the ban screen check.
            migrationBuilder.Sql(@"
INSERT INTO [iam].[RolePermissions] ([Role], [Permission])
SELECT DISTINCT x.[Role], N'Heroes.ManageIconSamples'
FROM [iam].[RolePermissions] x
WHERE x.[Permission] = N'Matches.CheckBanScreen'
  AND NOT EXISTS (SELECT 1 FROM [iam].[RolePermissions] y WHERE y.[Role] = x.[Role] AND y.[Permission] = N'Heroes.ManageIconSamples');");

            migrationBuilder.AddColumn<string>(
                name: "CreatedByName",
                schema: "hero",
                table: "HeroIconSamples",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DELETE FROM [iam].[RolePermissions] WHERE [Permission] = N'Heroes.ManageIconSamples';");

            migrationBuilder.DropColumn(
                name: "CreatedByName",
                schema: "hero",
                table: "HeroIconSamples");
        }
    }
}
