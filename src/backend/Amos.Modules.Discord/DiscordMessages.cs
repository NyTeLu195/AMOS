using System.Text.Json;

namespace Amos.Modules.Discord;

/// <summary>A message ready for Discord: an embed (title, text, colour, link) in the channel's language.</summary>
public sealed record DiscordMessage(string Title, string Text, uint Color, string? Url, string? LinkLabel);

/// <summary>
/// Which AMOS notifications go to the team channels, and their texts (ADR-056). The web renders notification keys in the
/// browser; Discord has no client of ours, so the English and Vietnamese texts live here. Times use Discord timestamps
/// (<c>&lt;t:…:F&gt;</c>): every reader sees them in their own time zone and language.
/// </summary>
public static class DiscordMessages
{
    public const string LineupReminder = "notifications.lineup.reminder";
    public const string ItemsReminder = "notifications.items.reminder";

    /// <summary>Notification keys sent to Discord.</summary>
    public static readonly IReadOnlyList<string> ForwardedKeys =
    [
        LineupReminder, ItemsReminder,
        "notifications.items.approved", "notifications.items.partiallyApproved", "notifications.items.approvedAll",
        "notifications.items.rejected", "notifications.items.unapproved",
    ];

    private const uint Blue = 0x2563EB, Green = 0x16A34A, Orange = 0xEA580C, Red = 0xDC2626;

    public static string Normalize(string? language) => language is not null && language.StartsWith("vi", StringComparison.OrdinalIgnoreCase) ? "vi" : "en";

    public static DiscordMessage Render(string key, string? parametersJson, string language, Guid? matchId, string? publicBaseUrl)
    {
        var p = Params.Parse(parametersJson);
        var vi = Normalize(language) == "vi";
        var match = p.Str("matchCode") ?? "?";
        var vs = p.Str("opponent") is { } o ? (vi ? $" (gặp {o})" : $" (vs {o})") : "";
        var item = p.Str("item") ?? "?";
        var reason = p.Str("reason");
        var deadline = p.Time("deadline") is { } d ? $"<t:{d.ToUnixTimeSeconds()}:F> (<t:{d.ToUnixTimeSeconds()}:R>)" : vi ? "trước giờ thi đấu" : "before the match";
        var why = string.IsNullOrWhiteSpace(reason) ? "" : vi ? $"\n**Lý do:** {reason}" : $"\n**Reason:** {reason}";

        var (title, text, color, tab) = key switch
        {
            LineupReminder => (
                vi ? "⏰ Nhắc nộp đội hình ván 1" : "⏰ Game 1 lineup reminder",
                vi ? $"Trận **{match}**{vs}: đội chưa nộp đội hình ván 1.\n**Hạn chót:** {deadline}"
                   : $"Match **{match}**{vs}: your Game 1 lineup has not been submitted yet.\n**Deadline:** {deadline}",
                Orange, "lineup"),
            ItemsReminder => (
                vi ? "⏰ Nhắc đăng ký vật dụng" : "⏰ Item registration reminder",
                ItemsReminderText(p, vi, match, vs, deadline), Orange, "items"),
            "notifications.items.approved" => (
                vi ? "✅ Vật dụng đã được duyệt" : "✅ Item approved",
                vi ? $"Trận **{match}**: vật dụng **{item}** đã được duyệt." : $"Match **{match}**: item **{item}** has been approved.",
                Green, "items"),
            "notifications.items.partiallyApproved" => (
                vi ? "✅ Vật dụng được duyệt một phần" : "✅ Item partly approved",
                (vi ? $"Trận **{match}**: vật dụng **{item}** chỉ được duyệt cho một số khu vực." : $"Match **{match}**: item **{item}** is approved for some areas only.") + why,
                Green, "items"),
            "notifications.items.approvedAll" => (
                vi ? "✅ Vật dụng đã được duyệt" : "✅ Items approved",
                vi ? $"Trận **{match}**: {p.Int("count") ?? 0} vật dụng đã được duyệt." : $"Match **{match}**: {p.Int("count") ?? 0} item(s) approved.",
                Green, "items"),
            "notifications.items.rejected" => (
                vi ? "❌ Vật dụng bị từ chối" : "❌ Item rejected",
                (vi ? $"Trận **{match}**: vật dụng **{item}** bị từ chối. Hãy sửa và gửi lại, hoặc hủy." : $"Match **{match}**: item **{item}** was rejected. Edit and resubmit it, or cancel it.") + why,
                Red, "items"),
            "notifications.items.unapproved" => (
                vi ? "↩️ Vật dụng bị hủy duyệt" : "↩️ Item approval withdrawn",
                (vi ? $"Trận **{match}**: vật dụng **{item}** bị hủy duyệt, đang chờ duyệt lại." : $"Match **{match}**: approval of item **{item}** was withdrawn; it is pending review again.") + why,
                Orange, "items"),
            _ => (vi ? "Thông báo AMOS" : "AMOS notification", key, Blue, (string?)null),
        };

        string? url = null;
        if (!string.IsNullOrWhiteSpace(publicBaseUrl) && matchId is { } id)
            url = $"{publicBaseUrl.TrimEnd('/')}/team/matches/{id}{(tab is null ? "" : $"?tab={tab}")}";
        return new DiscordMessage(title, text, color, url, url is null ? null : vi ? "Mở trên AMOS" : "Open in AMOS");
    }

    private static string ItemsReminderText(Params p, bool vi, string match, string vs, string deadline)
    {
        var total = p.Int("total") ?? 0;
        var drafts = p.Int("drafts") ?? 0;
        var rejected = p.Int("rejected") ?? 0;
        var lines = new List<string>
        {
            vi ? $"Trận **{match}**{vs}: hạn đăng ký vật dụng mang vào khu thi đấu sắp đến." : $"Match **{match}**{vs}: the deadline to register the items you bring into the venue is near.",
        };
        if (total == 0) lines.Add(vi ? "Đội chưa đăng ký vật dụng nào. Nếu không mang vật dụng thì bỏ qua tin này." : "No item registered yet. Ignore this message if you bring none.");
        if (drafts > 0) lines.Add(vi ? $"• {drafts} vật dụng còn **nháp**, chưa gửi duyệt." : $"• {drafts} item(s) still **draft**, not sent for review.");
        if (rejected > 0) lines.Add(vi ? $"• {rejected} vật dụng **bị từ chối** chưa gửi lại." : $"• {rejected} **rejected** item(s) not sent again.");
        lines.Add(vi ? $"**Hạn chót:** {deadline}" : $"**Deadline:** {deadline}");
        return string.Join('\n', lines);
    }

    public static DiscordMessage Test(string language, string teamName, string tournamentName)
    {
        var vi = Normalize(language) == "vi";
        return new DiscordMessage(vi ? "🔔 Tin nhắn thử" : "🔔 Test message",
            vi ? $"Kênh này nhận thông báo AMOS của **{teamName}** – {tournamentName}." : $"This channel receives the AMOS notifications of **{teamName}** – {tournamentName}.",
            Blue, null, null);
    }

    private sealed class Params(JsonElement? root)
    {
        public static Params Parse(string? json)
        {
            if (string.IsNullOrWhiteSpace(json)) return new Params(null);
            try { return new Params(JsonSerializer.Deserialize<JsonElement>(json)); }
            catch (JsonException) { return new Params(null); }
        }

        private JsonElement? Get(string name) =>
            root is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null ? v : null;

        public string? Str(string name) => Get(name) is { } v ? v.ValueKind == JsonValueKind.String ? v.GetString() : v.ToString() : null;
        public int? Int(string name) => Get(name) is { ValueKind: JsonValueKind.Number } v && v.TryGetInt32(out var i) ? i : null;
        public DateTimeOffset? Time(string name) =>
            Get(name) is { ValueKind: JsonValueKind.String } v && v.TryGetDateTimeOffset(out var t) ? t : null;
    }
}
