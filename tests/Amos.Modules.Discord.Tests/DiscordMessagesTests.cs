namespace Amos.Modules.Discord.Tests;

public class DiscordMessagesTests
{
    private static readonly Guid Match = Guid.Parse("00ad8a6a-b7f8-4cbc-8087-4f2dbb7140c4");

    [Fact]
    public void Rejected_item_in_vietnamese_with_reason_and_link()
    {
        var m = DiscordMessages.Render("notifications.items.rejected", """{"matchCode":"AIC26-M027","item":"Headset","reason":"Dùng tai nghe BTC"}""",
            "vi", Match, "http://amos.test:55555/");
        Assert.Equal("❌ Vật dụng bị từ chối", m.Title);
        Assert.Contains("**AIC26-M027**", m.Text);
        Assert.Contains("**Headset**", m.Text);
        Assert.Contains("**Lý do:** Dùng tai nghe BTC", m.Text);
        Assert.Equal($"http://amos.test:55555/team/matches/{Match}?tab=items", m.Url);
        Assert.Equal("Mở trên AMOS", m.LinkLabel);
    }

    [Fact]
    public void Lineup_reminder_in_english_uses_a_discord_timestamp()
    {
        var m = DiscordMessages.Render(DiscordMessages.LineupReminder, """{"matchCode":"M1","opponent":"FPL","deadline":"2026-12-09T06:00:00Z"}""", "en", Match, null);
        Assert.Contains("Game 1 lineup", m.Title);
        Assert.Contains("(vs FPL)", m.Text);
        var unix = new DateTimeOffset(2026, 12, 9, 6, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds();
        Assert.Contains($"<t:{unix}:F>", m.Text);
        Assert.Null(m.Url);
    }

    [Fact]
    public void Items_reminder_lists_what_is_missing()
    {
        var m = DiscordMessages.Render(DiscordMessages.ItemsReminder, """{"matchCode":"M1","deadline":"2026-12-09T06:00:00Z","total":3,"drafts":1,"rejected":2}""", "vi", Match, null);
        Assert.Contains("1 vật dụng còn **nháp**", m.Text);
        Assert.Contains("2 vật dụng **bị từ chối**", m.Text);
        Assert.DoesNotContain("chưa đăng ký vật dụng nào", m.Text);
    }

    [Fact]
    public void Every_forwarded_key_has_its_own_text()
    {
        foreach (var key in DiscordMessages.ForwardedKeys)
        {
            var en = DiscordMessages.Render(key, "{}", "en", null, null);
            Assert.NotEqual("AMOS notification", en.Title);
            Assert.NotEqual(en.Title, DiscordMessages.Render(key, "{}", "vi", null, null).Title);
        }
    }

    [Fact]
    public void Language_defaults_to_english() => Assert.Equal("en", DiscordMessages.Normalize("fr"));

    [Fact]
    public void Link_codes_are_hashed_case_insensitively() =>
        Assert.Equal(DiscordLinkService.Hash("abcd-2345 "), DiscordLinkService.Hash("ABCD-2345"));
}
