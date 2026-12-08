using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Realtime;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Tournaments.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Discord;

public sealed class DiscordOptions
{
    public const string Section = "Discord";
    /// <summary>Bot token (environment / secrets only). Empty: the bot does not run.</summary>
    public string? BotToken { get; set; }
    /// <summary>Address of AMOS for the teams (links in messages), e.g. http://amostl.hopto.org:55555.</summary>
    public string? PublicBaseUrl { get; set; }
    public int LinkCodeHours { get; set; } = 24;
    public bool Enabled => !string.IsNullOrWhiteSpace(BotToken);
}

public static class DiscordErrors
{
    public const string TeamNotInTournament = "DISCORD_TEAM_NOT_IN_TOURNAMENT";
    public const string LinkNotFound = "DISCORD_LINK_NOT_FOUND";
    public const string CodeInvalid = "DISCORD_CODE_INVALID";
    public const string ChannelTaken = "DISCORD_CHANNEL_TAKEN";
    public const string NotLinked = "DISCORD_CHANNEL_NOT_LINKED";
}

/// <summary>Live state of the bot, kept by <see cref="DiscordBotService"/> for the management page.</summary>
public sealed class DiscordBotState
{
    public bool Configured { get; set; }
    public bool Connected { get; set; }
    public string? BotName { get; set; }
    public ulong? ApplicationId { get; set; }
    public string? LastError { get; set; }
    public IReadOnlyList<(ulong Id, string Name)> Guilds { get; set; } = [];
}

public sealed record DiscordMentionDto(string Kind, string Id, string Name);

public sealed record DiscordTeamLinkDto(
    Guid TeamId, string TeamCode, string TeamName, string? TeamLogo, Guid? LinkId, string? GuildId, string? GuildName, string? ChannelId,
    string? ChannelName, string? Language, IReadOnlyList<DiscordMentionDto> Mentions, string? Status, string? LastError, DateTime? LastErrorAt,
    DateTime? LastDeliveredAt, DateTime? ConnectedAt, string? ConnectedBy, DateTime? CodeExpiresAt);

public sealed record DiscordStatusDto(bool Configured, bool Connected, string? BotName, string? InviteUrl, string? LastError,
    IReadOnlyList<DiscordGuildDto> Guilds, string? PublicBaseUrl);

public sealed record DiscordGuildDto(string Id, string Name);

public sealed record DiscordCodeDto(string Code, DateTime ExpiresAt, string Command);

/// <summary>Result of a bot command, worded for the person who typed it.</summary>
public sealed record DiscordCommandResult(bool Ok, string Message, Guid? LinkId = null);

/// <summary>Discord channel ↔ team links (ADR-056): management from AMOS and the bot's slash commands.</summary>
public sealed class DiscordLinkService(
    AmosDbContext db,
    ICurrentUser currentUser,
    IAuditLogger audit,
    IRealtimePublisher realtime,
    IClock clock,
    DiscordBotState bot,
    Microsoft.Extensions.Options.IOptions<DiscordOptions> options)
{
    public const string ChangedEvent = "discord.changed";
    /// <summary>View Channel, Send Messages, Embed Links.</summary>
    public const ulong InvitePermissions = 1024 | 2048 | 16384;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private const string CodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    // ------------------------------------------------------------------ AMOS management page

    public DiscordStatusDto Status() => new(bot.Configured, bot.Connected, bot.BotName,
        bot.ApplicationId is { } app ? $"https://discord.com/oauth2/authorize?client_id={app}&scope=bot%20applications.commands&permissions={InvitePermissions}" : null,
        bot.LastError, bot.Guilds.Select(g => new DiscordGuildDto(g.Id.ToString(), g.Name)).ToList(), options.Value.PublicBaseUrl);

    /// <summary>Every team of the tournament's seasons with its channel (if any).</summary>
    public async Task<IReadOnlyList<DiscordTeamLinkDto>> TeamsAsync(Guid tournamentId, CancellationToken ct)
    {
        var teamIds = await (from st in db.Set<SeasonTeam>().AsNoTracking()
                             join s in db.Set<Season>().AsNoTracking() on st.SeasonId equals s.Id
                             where s.TournamentId == tournamentId
                             select st.TeamId).Distinct().ToListAsync(ct);
        var links = await db.Set<DiscordLink>().AsNoTracking().Where(l => l.TournamentId == tournamentId).ToListAsync(ct);
        teamIds.AddRange(links.Select(l => l.TeamId).Where(id => !teamIds.Contains(id)));
        var teams = await db.Set<Team>().AsNoTracking().Where(t => teamIds.Contains(t.Id)).ToListAsync(ct);
        var now = clock.UtcNow;
        var codes = await db.Set<DiscordLinkCode>().AsNoTracking()
            .Where(c => c.TournamentId == tournamentId && c.UsedAt == null && c.ExpiresAt > now)
            .GroupBy(c => c.TeamId).Select(g => new { TeamId = g.Key, ExpiresAt = g.Max(c => c.ExpiresAt) }).ToListAsync(ct);
        return teams.OrderBy(t => t.ShortName, StringComparer.CurrentCultureIgnoreCase).Select(t =>
        {
            var l = links.FirstOrDefault(x => x.TeamId == t.Id);
            return new DiscordTeamLinkDto(t.Id, t.Code, t.ShortName, t.LogoPath, l?.Id, l?.GuildId.ToString(), l?.GuildName, l?.ChannelId.ToString(),
                l?.ChannelName, l?.Language, l is null ? [] : Mentions(l).Select(m => new DiscordMentionDto(m.Kind, m.Id, m.Name)).ToList(),
                l?.Status.ToString(), l?.LastError, l?.LastErrorAt, l?.LastDeliveredAt, l?.ConnectedAt, l?.ConnectedByDiscordName,
                codes.FirstOrDefault(c => c.TeamId == t.Id)?.ExpiresAt);
        }).ToList();
    }

    /// <summary>A new one-time code for the team; earlier unused codes of the team stop working.</summary>
    public async Task<DiscordCodeDto> CreateCodeAsync(Guid tournamentId, Guid teamId, CancellationToken ct)
    {
        var inTournament = await (from st in db.Set<SeasonTeam>()
                                  join s in db.Set<Season>() on st.SeasonId equals s.Id
                                  where s.TournamentId == tournamentId && st.TeamId == teamId
                                  select st).AnyAsync(ct);
        if (!inTournament) throw new BusinessRuleException(DiscordErrors.TeamNotInTournament);
        var now = clock.UtcNow;
        await db.Set<DiscordLinkCode>().Where(c => c.TeamId == teamId && c.TournamentId == tournamentId && c.UsedAt == null).ExecuteDeleteAsync(ct);
        var raw = RandomNumberGenerator.GetString(CodeAlphabet, 8);
        var code = $"{raw[..4]}-{raw[4..]}";
        var expires = now.AddHours(Math.Clamp(options.Value.LinkCodeHours, 1, 24 * 7));
        db.Set<DiscordLinkCode>().Add(new DiscordLinkCode
        {
            TournamentId = tournamentId, TeamId = teamId, CodeHash = Hash(code), CreatedAt = now, CreatedBy = currentUser.UserId, ExpiresAt = expires,
        });
        audit.Log(AuditActions.DiscordLink, nameof(DiscordLinkCode), teamId, null, new { action = "CodeCreated", teamId, expires }, null, new AuditScope(tournamentId));
        await db.SaveChangesAsync(ct);
        realtime.Publish(ChangedEvent, new { tournamentId }, RealtimeGroups.Operations);
        return new DiscordCodeDto(code, expires, $"/amos connect code:{code} language:");
    }

    public async Task DisconnectAsync(Guid linkId, CancellationToken ct)
    {
        var link = await db.Set<DiscordLink>().FirstOrDefaultAsync(l => l.Id == linkId, ct) ?? throw new NotFoundException(DiscordErrors.LinkNotFound);
        db.Set<DiscordLink>().Remove(link);
        audit.Log(AuditActions.DiscordLink, nameof(DiscordLink), link.TeamId, Snapshot(link), new { action = "Disconnected" }, null, new AuditScope(link.TournamentId));
        await db.SaveChangesAsync(ct);
        realtime.Publish(ChangedEvent, new { tournamentId = link.TournamentId }, RealtimeGroups.Operations);
    }

    public async Task RemoveMentionAsync(Guid linkId, string mentionId, CancellationToken ct)
    {
        var link = await db.Set<DiscordLink>().FirstOrDefaultAsync(l => l.Id == linkId, ct) ?? throw new NotFoundException(DiscordErrors.LinkNotFound);
        await SetMentionsAsync(link, Mentions(link).Where(m => m.Id != mentionId).ToList(), ct);
    }

    /// <summary>Queues a test message (the bot sends it within seconds).</summary>
    public async Task TestAsync(Guid linkId, CancellationToken ct)
    {
        var link = await db.Set<DiscordLink>().AsNoTracking().FirstOrDefaultAsync(l => l.Id == linkId, ct) ?? throw new NotFoundException(DiscordErrors.LinkNotFound);
        var now = clock.UtcNow;
        db.Set<DiscordDelivery>().Add(new DiscordDelivery { LinkId = link.Id, CreatedAt = now, NextAttemptAt = now, Status = DiscordDeliveryStatus.Pending });
        await db.SaveChangesAsync(ct);
    }

    // ------------------------------------------------------------------ bot commands

    /// <param name="channelName">Shown on the management page.</param>
    public async Task<DiscordCommandResult> ConnectAsync(string code, string language, ulong guildId, string guildName, ulong channelId, string channelName,
        ulong userId, string userName, DiscordMention? mention, bool vi, CancellationToken ct)
    {
        var now = clock.UtcNow;
        var hash = Hash(code.Trim().ToUpperInvariant());
        var linkCode = await db.Set<DiscordLinkCode>().FirstOrDefaultAsync(c => c.CodeHash == hash, ct);
        if (linkCode is null || linkCode.UsedAt is not null || linkCode.ExpiresAt <= now)
            return new(false, vi ? "Mã liên kết không đúng, đã dùng hoặc đã hết hạn. Hãy tạo mã mới trên AMOS." : "The link code is wrong, already used or expired. Create a new one in AMOS.");

        var taken = await db.Set<DiscordLink>().FirstOrDefaultAsync(l => l.ChannelId == channelId, ct);
        if (taken is not null && (taken.TeamId != linkCode.TeamId || taken.TournamentId != linkCode.TournamentId))
            return new(false, vi ? "Kênh này đã gắn với một đội khác. Dùng `/amos disconnect` trước." : "This channel is linked to another team. Use `/amos disconnect` first.");

        var link = await db.Set<DiscordLink>().FirstOrDefaultAsync(l => l.TournamentId == linkCode.TournamentId && l.TeamId == linkCode.TeamId, ct);
        var before = link is null ? null : Snapshot(link);
        var oldChannel = link?.ChannelId;
        if (link is null)
        {
            link = new DiscordLink { TournamentId = linkCode.TournamentId, TeamId = linkCode.TeamId };
            db.Set<DiscordLink>().Add(link);
        }
        link.GuildId = guildId;
        link.GuildName = Cut(guildName, 100);
        link.ChannelId = channelId;
        link.ChannelName = Cut(channelName, 100);
        link.Language = DiscordMessages.Normalize(language);
        if (oldChannel != channelId) link.MentionsJson = "[]";
        if (mention is not null) link.MentionsJson = JsonSerializer.Serialize(Mentions(link).Where(m => m.Id != mention.Id).Append(mention).ToList(), Json);
        link.ConnectedAt = now;
        link.ConnectedByDiscordId = userId;
        link.ConnectedByDiscordName = Cut(userName, 100);
        link.Status = DiscordLinkStatus.Active;
        link.LastError = null;
        link.LastErrorAt = null;
        linkCode.UsedAt = now;
        audit.Log(AuditActions.DiscordLink, nameof(DiscordLink), link.TeamId, before, new { action = "Connected", snapshot = Snapshot(link) }, null, new AuditScope(link.TournamentId));
        await db.SaveChangesAsync(ct);
        realtime.Publish(ChangedEvent, new { tournamentId = link.TournamentId }, RealtimeGroups.Operations);

        var team = await db.Set<Team>().AsNoTracking().Where(t => t.Id == link.TeamId).Select(t => t.ShortName).FirstAsync(ct);
        var tournament = await db.Set<Tournament>().AsNoTracking().Where(t => t.Id == link.TournamentId).Select(t => t.Name).FirstAsync(ct);
        return new(true, vi
            ? $"Đã kết nối kênh này với **{team}** – {tournament}. Ngôn ngữ: {(link.Language == "vi" ? "Tiếng Việt" : "English")}. Tag: {MentionText(link)}."
            : $"This channel is now linked to **{team}** – {tournament}. Language: {(link.Language == "vi" ? "Tiếng Việt" : "English")}. Tag: {MentionText(link)}.", link.Id);
    }

    public async Task<DiscordCommandResult> ChangeMentionAsync(ulong channelId, DiscordMention mention, bool add, bool vi, CancellationToken ct)
    {
        if (await ChannelLinkAsync(channelId, ct) is not { } link) return NotLinked(vi);
        var list = Mentions(link).Where(m => m.Id != mention.Id).ToList();
        if (add)
        {
            if (list.Count >= 10) return new(false, vi ? "Tối đa 10 người / role được tag." : "At most 10 people / roles can be tagged.");
            list.Add(mention);
        }
        await SetMentionsAsync(link, list, ct);
        return new(true, (vi ? "Tag hiện tại: " : "Tagged now: ") + MentionText(link) + ".");
    }

    public async Task<DiscordCommandResult> ChangeLanguageAsync(ulong channelId, string language, bool vi, CancellationToken ct)
    {
        if (await ChannelLinkAsync(channelId, ct) is not { } link) return NotLinked(vi);
        var before = Snapshot(link);
        link.Language = DiscordMessages.Normalize(language);
        audit.Log(AuditActions.DiscordLink, nameof(DiscordLink), link.TeamId, before, new { action = "LanguageChanged", link.Language }, null, new AuditScope(link.TournamentId));
        await db.SaveChangesAsync(ct);
        realtime.Publish(ChangedEvent, new { tournamentId = link.TournamentId }, RealtimeGroups.Operations);
        vi = link.Language == "vi";
        return new(true, vi ? "Kênh này sẽ nhận thông báo bằng Tiếng Việt." : "This channel will receive notifications in English.");
    }

    public async Task<DiscordCommandResult> StatusAsync(ulong channelId, bool vi, CancellationToken ct)
    {
        if (await ChannelLinkAsync(channelId, ct, tracked: false) is not { } link) return NotLinked(vi);
        var team = await db.Set<Team>().AsNoTracking().Where(t => t.Id == link.TeamId).Select(t => t.ShortName).FirstAsync(ct);
        var tournament = await db.Set<Tournament>().AsNoTracking().Where(t => t.Id == link.TournamentId).Select(t => t.Name).FirstAsync(ct);
        var last = link.LastDeliveredAt is { } d ? $"<t:{new DateTimeOffset(DateTime.SpecifyKind(d, DateTimeKind.Utc)).ToUnixTimeSeconds()}:R>" : "—";
        return new(true, vi
            ? $"Kênh gắn với **{team}** – {tournament}.\nNgôn ngữ: {(link.Language == "vi" ? "Tiếng Việt" : "English")} · Tag: {MentionText(link)} · Lần gửi cuối: {last}"
            : $"Linked to **{team}** – {tournament}.\nLanguage: {(link.Language == "vi" ? "Tiếng Việt" : "English")} · Tag: {MentionText(link)} · Last message: {last}", link.Id);
    }

    public async Task<DiscordCommandResult> DisconnectChannelAsync(ulong channelId, bool vi, CancellationToken ct)
    {
        if (await ChannelLinkAsync(channelId, ct) is not { } link) return NotLinked(vi);
        await DisconnectAsync(link.Id, ct);
        return new(true, vi ? "Đã ngắt: kênh này không nhận thông báo AMOS nữa." : "Disconnected: this channel no longer receives AMOS notifications.");
    }

    public async Task<DiscordCommandResult> TestChannelAsync(ulong channelId, bool vi, CancellationToken ct)
    {
        if (await ChannelLinkAsync(channelId, ct, tracked: false) is not { } link) return NotLinked(vi);
        await TestAsync(link.Id, ct);
        return new(true, vi ? "Đã gửi yêu cầu tin nhắn thử, tin sẽ xuất hiện trong vài giây." : "A test message is on its way.");
    }

    /// <summary>The bot saw the server or channel under a new name.</summary>
    public async Task RenameAsync(ulong? guildId, string? guildName, ulong? channelId, string? channelName, CancellationToken ct)
    {
        if (guildId is { } g && guildName is not null)
            await db.Set<DiscordLink>().Where(l => l.GuildId == g && l.GuildName != guildName).ExecuteUpdateAsync(s => s.SetProperty(l => l.GuildName, Cut(guildName, 100)), ct);
        if (channelId is { } c && channelName is not null)
            await db.Set<DiscordLink>().Where(l => l.ChannelId == c && l.ChannelName != channelName).ExecuteUpdateAsync(s => s.SetProperty(l => l.ChannelName, Cut(channelName, 100)), ct);
    }

    // ------------------------------------------------------------------ helpers

    public static IReadOnlyList<DiscordMention> Mentions(DiscordLink link)
    {
        try { return JsonSerializer.Deserialize<List<DiscordMention>>(link.MentionsJson, Json) ?? []; }
        catch (JsonException) { return []; }
    }

    public static string MentionMarkup(DiscordMention m) => m.Kind == "role" ? $"<@&{m.Id}>" : $"<@{m.Id}>";

    private static string MentionText(DiscordLink link) => Mentions(link) is { Count: > 0 } list ? string.Join(" ", list.Select(MentionMarkup)) : "—";

    private async Task SetMentionsAsync(DiscordLink link, List<DiscordMention> mentions, CancellationToken ct)
    {
        var before = Mentions(link);
        link.MentionsJson = JsonSerializer.Serialize(mentions, Json);
        audit.Log(AuditActions.DiscordLink, nameof(DiscordLink), link.TeamId, new { mentions = before }, new { action = "MentionsChanged", mentions }, null, new AuditScope(link.TournamentId));
        await db.SaveChangesAsync(ct);
        realtime.Publish(ChangedEvent, new { tournamentId = link.TournamentId }, RealtimeGroups.Operations);
    }

    private Task<DiscordLink?> ChannelLinkAsync(ulong channelId, CancellationToken ct, bool tracked = true) =>
        (tracked ? db.Set<DiscordLink>() : db.Set<DiscordLink>().AsNoTracking()).FirstOrDefaultAsync(l => l.ChannelId == channelId, ct);

    private static DiscordCommandResult NotLinked(bool vi) =>
        new(false, vi ? "Kênh này chưa gắn với đội nào. Dùng `/amos connect` với mã lấy từ AMOS." : "This channel is not linked to a team. Use `/amos connect` with a code from AMOS.");

    private static object Snapshot(DiscordLink l) => new
    {
        l.TeamId, GuildId = l.GuildId.ToString(), l.GuildName, ChannelId = l.ChannelId.ToString(), l.ChannelName, l.Language, Mentions = Mentions(l),
        l.ConnectedByDiscordName,
    };

    public static string Hash(string code) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(code.Trim().ToUpperInvariant())));

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];
}
