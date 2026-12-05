using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Amos.Host.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class MultipleResultScreenshots : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ScreenshotPathsJson",
                schema: "match",
                table: "AttemptResultDetails",
                type: "nvarchar(max)",
                maxLength: 6000,
                nullable: false,
                defaultValue: "[]");

            // Keep the screenshot already saved: one path becomes a one-item JSON array ("/" left as is: evidence lookup
            // matches the quoted path).
            migrationBuilder.Sql(@"
UPDATE [match].[AttemptResultDetails]
SET [ScreenshotPathsJson] = N'[""' + REPLACE(REPLACE([ScreenshotPath], N'\', N'\\'), N'""', N'\""') + N'""]'
WHERE [ScreenshotPath] IS NOT NULL AND LTRIM(RTRIM([ScreenshotPath])) <> N'';");

            migrationBuilder.DropColumn(
                name: "ScreenshotPath",
                schema: "match",
                table: "AttemptResultDetails");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ScreenshotPath",
                schema: "match",
                table: "AttemptResultDetails",
                type: "nvarchar(512)",
                maxLength: 512,
                nullable: true);

            migrationBuilder.Sql(
                "UPDATE [match].[AttemptResultDetails] SET [ScreenshotPath] = LEFT(JSON_VALUE([ScreenshotPathsJson], '$[0]'), 512) " +
                "WHERE ISJSON([ScreenshotPathsJson]) = 1;");

            migrationBuilder.DropColumn(
                name: "ScreenshotPathsJson",
                schema: "match",
                table: "AttemptResultDetails");
        }
    }
}
