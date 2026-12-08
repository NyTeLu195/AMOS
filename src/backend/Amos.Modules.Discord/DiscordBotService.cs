using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments.Domain;
using Discord;
using Discord.WebSocket;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Amos.Modules.Discord;

/// <summary>
/// The AMOS Discord bot (ADR-056): a gateway connection (outbound only), the <c>/amos</c> slash command in every server it
/// is invited to, and the delivery loop that turns AMOS notifications into channel messages. Runs only when
/// <see cref="DiscordOptions.BotToken"/> is set.
/// </summary>
public sealed class DiscordBotService(
    IServiceScopeFactory scopes,
    IOptions<DiscordOptions> options,
    DiscordBotState state,
    ILogger<DiscordBotService> logger) : BackgroundService
{
    private const int MaxAttempts = 5;
    private static readonly TimeSpan Backlog = TimeSpan.FromDays(2);
    private DiscordSocketClient? client;
    private DateTime lastCleanup = DateTime.MinValue;
    // Servers whose /amos registration failed (e.g. a DNS hiccup right when the bot joined); retried from the main loop.
    private readonly System.Collections.Concurrent.ConcurrentDictionary<ulong, DateTime> pendingCommands = new();
    private static readonly TimeSpan CommandRetry = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var o = options.Value;
        state.Configured = o.Enabled;
        if (!o.Enabled) return;

        client = new DiscordSocketClient(new DiscordSocketConfig { GatewayIntents = GatewayIntents.Guilds, LogLevel = LogSeverity.Warning });
        client.Log += m =>
        {
            var level = m.Severity switch
            {
                LogSeverity.Critical => LogLevel.Critical, LogSeverity.Error => LogLevel.Error, LogSeverity.Warning => LogLevel.Warning,
                LogSeverity.Info => LogLevel.Information, _ => LogLevel.Debug,
            };
            logger.Log(level, m.Exception, "Discord: {Message}", m.Message);
            return Task.CompletedTask;
        };
        client.Ready += OnReadyAsync;
        client.JoinedGuild += g => RegisterCommandsAsync(g);
        client.LeftGuild += _ => { RefreshGuilds(); return Task.CompletedTask; };
        client.Disconnected += ex => { state.Connected = false; state.LastError = ex?.Message; return Task.CompletedTask; };
        client.Connected += () => { state.Connected = true; state.LastError = null; return Task.CompletedTask; };
        client.SlashCommandExecuted += c => { _ = Task.Run(() => HandleCommandAsync(c, stoppingToken), stoppingToken); return Task.CompletedTask; };
        client.GuildUpdated += (_, after) => RenameAsync(after.Id, after.Name, null, null);
        client.ChannelUpdated += (_, after) => after is SocketGuildChannel ch ? RenameAsync(null, null, ch.Id, ch.Name) : Task.CompletedTask;

        try
        {
            await client.LoginAsync(TokenType.Bot, o.BotToken);
            await client.StartAsync();
        }
        catch (Exception ex)
        {
            state.LastError = ex.Message;
            logger.LogError(ex, "Discord bot could not start");
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (client.ConnectionState == ConnectionState.Connected)
                {
                    await RetryCommandsAsync();
                    await DeliverAsync(stoppingToken);
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError(ex, "Discord delivery failed");
            }
            await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken).ContinueWith(_ => { }, CancellationToken.None);
        }

        await client.StopAsync();
        await client.LogoutAsync();
    }

    private async Task OnReadyAsync()
    {
        state.Connected = true;
        state.BotName = client!.CurrentUser?.Username;
        try { state.ApplicationId = (await client.GetApplicationInfoAsync()).Id; }
        catch (Exception ex) { logger.LogWarning(ex, "Discord: application info unavailable"); }
        foreach (var guild in client.Guilds) await RegisterCommandsAsync(guild);
        RefreshGuilds();
    }

    private void RefreshGuilds() => state.Guilds = client?.Guilds.Select(g => (g.Id, g.Name)).OrderBy(g => g.Name).ToList() ?? [];

    // ------------------------------------------------------------------ slash command

    private async Task RegisterCommandsAsync(SocketGuild guild)
    {
        RefreshGuilds();
        var mentionOption = new SlashCommandOptionBuilder().WithName("target").WithDescription("Person or role").WithType(ApplicationCommandOptionType.Mentionable)
            .WithRequired(true).WithDescriptionLocalizations(Vi("Người hoặc role"));
        var languageOption = new SlashCommandOptionBuilder().WithName("language").WithDescription("Language of the messages")
            .WithDescriptionLocalizations(Vi("Ngôn ngữ của tin nhắn")).WithType(ApplicationCommandOptionType.String).WithRequired(true)
            .AddChoice("English", "en").AddChoice("Tiếng Việt", "vi");
        var command = new SlashCommandBuilder()
            .WithName("amos").WithDescription("AMOS tournament notifications for this team channel")
            .WithDescriptionLocalizations(Vi("Thông báo giải đấu AMOS cho kênh của đội"))
            .WithDefaultMemberPermissions(GuildPermission.ManageChannels)
            .WithContextTypes(InteractionContextType.Guild)
            .AddOption(new SlashCommandOptionBuilder().WithName("connect").WithType(ApplicationCommandOptionType.SubCommand)
                .WithDescription("Link this channel to a team with a code from AMOS").WithDescriptionLocalizations(Vi("Gắn kênh này với đội bằng mã lấy từ AMOS"))
                .AddOption(new SlashCommandOptionBuilder().WithName("code").WithDescription("Link code (e.g. ABCD-2345)").WithDescriptionLocalizations(Vi("Mã liên kết (vd ABCD-2345)"))
                    .WithType(ApplicationCommandOptionType.String).WithRequired(true))
                .AddOption(languageOption)
                .AddOption(new SlashCommandOptionBuilder().WithName("mention").WithDescription("Person or role to tag (more with /amos mention add)")
                    .WithDescriptionLocalizations(Vi("Người hoặc role được tag (thêm bằng /amos mention add)")).WithType(ApplicationCommandOptionType.Mentionable).WithRequired(false)))
            .AddOption(new SlashCommandOptionBuilder().WithName("mention").WithType(ApplicationCommandOptionType.SubCommandGroup)
                .WithDescription("People and roles tagged in the messages").WithDescriptionLocalizations(Vi("Người và role được tag trong tin nhắn"))
                .AddOption(new SlashCommandOptionBuilder().WithName("add").WithType(ApplicationCommandOptionType.SubCommand)
                    .WithDescription("Tag this person or role").WithDescriptionLocalizations(Vi("Tag người hoặc role này")).AddOption(mentionOption))
                .AddOption(new SlashCommandOptionBuilder().WithName("remove").WithType(ApplicationCommandOptionType.SubCommand)
                    .WithDescription("Stop tagging this person or role").WithDescriptionLocalizations(Vi("Bỏ tag người hoặc role này")).AddOption(mentionOption)))
            .AddOption(new SlashCommandOptionBuilder().WithName("language").WithType(ApplicationCommandOptionType.SubCommand)
                .WithDescription("Change the language of the messages").WithDescriptionLocalizations(Vi("Đổi ngôn ngữ tin nhắn")).AddOption(languageOption))
            .AddOption(new SlashCommandOptionBuilder().WithName("status").WithType(ApplicationCommandOptionType.SubCommand)
                .WithDescription("Which team this channel is linked to").WithDescriptionLocalizations(Vi("Kênh này đang gắn với đội nào")))
            .AddOption(new SlashCommandOptionBuilder().WithName("test").WithType(ApplicationCommandOptionType.SubCommand)
                .WithDescription("Send a test message").WithDescriptionLocalizations(Vi("Gửi tin nhắn thử")))
            .AddOption(new SlashCommandOptionBuilder().WithName("disconnect").WithType(ApplicationCommandOptionType.SubCommand)
                .WithDescription("Stop AMOS notifications in this channel").WithDescriptionLocalizations(Vi("Ngừng nhận thông báo AMOS ở kênh này")));
        try
        {
            await guild.BulkOverwriteApplicationCommandAsync([command.Build()]);
            pendingCommands.TryRemove(guild.Id, out _);
        }
        catch (Exception ex)
        {
            pendingCommands[guild.Id] = DateTime.UtcNow + CommandRetry;
            logger.LogWarning(ex, "Discord: commands not registered in {Guild}, retrying in {Seconds}s", guild.Name, CommandRetry.TotalSeconds);
        }
    }

    private async Task RetryCommandsAsync()
    {
        foreach (var (guildId, due) in pendingCommands)
        {
            if (due > DateTime.UtcNow) continue;
            if (client!.GetGuild(guildId) is { } guild) await RegisterCommandsAsync(guild);
            else pendingCommands.TryRemove(guildId, out _);
        }
    }

    private static Dictionary<string, string> Vi(string text) => new() { ["vi"] = text };

    private async Task HandleCommandAsync(SocketSlashCommand command, CancellationToken ct)
    {
        var vi = DiscordMessages.Normalize(command.UserLocale) == "vi";
        try
        {
            await command.DeferAsync(ephemeral: true);
            if (command.CommandName != "amos" || command.GuildId is not { } guildId || command.ChannelId is not { } channelId) return;
            var sub = command.Data.Options.First();
            var options = sub.Type == ApplicationCommandOptionType.SubCommandGroup ? sub.Options.First() : sub;
            var name = sub.Type == ApplicationCommandOptionType.SubCommandGroup ? $"{sub.Name} {options.Name}" : sub.Name;
            T? Opt<T>(string n) where T : class => options.Options.FirstOrDefault(x => x.Name == n)?.Value as T;

            using var scope = scopes.CreateSystemScope();
            var links = scope.ServiceProvider.GetRequiredService<DiscordLinkService>();
            DiscordCommandResult result;
            switch (name)
            {
                case "connect":
                    var guild = client!.GetGuild(guildId);
                    var channel = guild?.GetChannel(channelId);
                    if (guild is null || channel is null)
                    {
                        result = new(false, vi ? "Bot không thấy kênh này." : "The bot cannot see this channel.");
                        break;
                    }
                    var perms = guild.CurrentUser.GetPermissions(channel);
                    if (!perms.ViewChannel || !perms.SendMessages || !perms.EmbedLinks)
                    {
                        result = new(false, vi ? "Bot cần quyền **Xem kênh**, **Gửi tin nhắn** và **Nhúng liên kết** trong kênh này."
                            : "The bot needs **View Channel**, **Send Messages** and **Embed Links** in this channel.");
                        break;
                    }
                    result = await links.ConnectAsync(Opt<string>("code") ?? "", Opt<string>("language") ?? "en", guildId, guild.Name, channelId, channel.Name,
                        command.User.Id, command.User.GlobalName ?? command.User.Username, ToMention(options.Options.FirstOrDefault(x => x.Name == "mention")?.Value), vi, ct);
                    break;
                case "mention add" or "mention remove":
                    if (ToMention(options.Options.FirstOrDefault(x => x.Name == "target")?.Value) is not { } m)
                    {
                        result = new(false, vi ? "Chọn một người hoặc một role." : "Pick a person or a role.");
                        break;
                    }
                    if (m.Kind == "role" && m.Name == "@everyone")
                    {
                        result = new(false, vi ? "Không tag @everyone." : "@everyone cannot be tagged.");
                        break;
                    }
                    result = await links.ChangeMentionAsync(channelId, m, name == "mention add", vi, ct);
                    break;
                case "language":
                    result = await links.ChangeLanguageAsync(channelId, Opt<string>("language") ?? "en", vi, ct);
                    break;
                case "status":
                    result = await links.StatusAsync(channelId, vi, ct);
                    break;
                case "test":
                    result = await links.TestChannelAsync(channelId, vi, ct);
                    break;
                case "disconnect":
                    result = await links.DisconnectChannelAsync(channelId, vi, ct);
                    break;
                default:
                    result = new(false, "?");
                    break;
            }
            await command.FollowupAsync((result.Ok ? "✅ " : "⚠️ ") + result.Message, ephemeral: true, allowedMentions: AllowedMentions.None);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Discord command failed");
            try { await command.FollowupAsync(vi ? "⚠️ Có lỗi, thử lại sau." : "⚠️ Something went wrong, try again later.", ephemeral: true); }
            catch { /* the interaction expired */ }
        }
    }

    private static DiscordMention? ToMention(object? value) => value switch
    {
        IRole r => new DiscordMention("role", r.Id.ToString(), r.Name),
        IGuildUser u => new DiscordMention("user", u.Id.ToString(), u.DisplayName),
        IUser u => new DiscordMention("user", u.Id.ToString(), u.GlobalName ?? u.Username),
        _ => null,
    };

    private async Task RenameAsync(ulong? guildId, string? guildName, ulong? channelId, string? channelName)
    {
        try
        {
            using var scope = scopes.CreateSystemScope();
            await scope.ServiceProvider.GetRequiredService<DiscordLinkService>().RenameAsync(guildId, guildName, channelId, channelName, CancellationToken.None);
        }
        catch (Exception ex) { logger.LogWarning(ex, "Discord: rename not saved"); }
        if (guildId is not null) RefreshGuilds();
    }

    // ------------------------------------------------------------------ delivery

    private async Task DeliverAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateSystemScope();
        var db = scope.ServiceProvider.GetRequiredService<AmosDbContext>();
        var now = scope.ServiceProvider.GetRequiredService<IClock>().UtcNow;
        await EnqueueAsync(db, now, ct);

        var due = await db.Set<DiscordDelivery>()
            .Where(d => d.Status == DiscordDeliveryStatus.Pending && d.NextAttemptAt <= now)
            .OrderBy(d => d.CreatedAt).Take(20).ToListAsync(ct);
        foreach (var delivery in due)
        {
            var link = await db.Set<DiscordLink>().FirstOrDefaultAsync(l => l.Id == delivery.LinkId, ct);
            if (link is null) continue; // cascade-deleted with the link
            try
            {
                var message = await RenderAsync(db, delivery, link, ct);
                var mentions = DiscordLinkService.Mentions(link);
                if (client!.GetChannel(link.ChannelId) is not IMessageChannel channel) throw new PermanentFailure("Channel not found or the bot was removed from the server");
                var embed = new EmbedBuilder().WithTitle(message.Title).WithDescription(message.Text).WithColor(new Color(message.Color))
                    .WithFooter("AMOS").WithCurrentTimestamp();
                if (message.Url is not null) embed.WithUrl(message.Url);
                var allowed = new AllowedMentions
                {
                    UserIds = mentions.Where(m => m.Kind == "user").Select(m => ulong.Parse(m.Id)).ToList(),
                    RoleIds = mentions.Where(m => m.Kind == "role").Select(m => ulong.Parse(m.Id)).ToList(),
                };
                var content = mentions.Count > 0 ? string.Join(" ", mentions.Select(DiscordLinkService.MentionMarkup)) : null;
                MessageComponent? components = message.Url is null ? null
                    : new ComponentBuilder().WithButton(message.LinkLabel, style: ButtonStyle.Link, url: message.Url).Build();
                await channel.SendMessageAsync(content, embed: embed.Build(), allowedMentions: allowed, components: components);
                delivery.Status = DiscordDeliveryStatus.Sent;
                delivery.SentAt = now;
                delivery.LastError = null;
                link.LastDeliveredAt = now;
                link.Status = DiscordLinkStatus.Active;
                link.LastError = null;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                var permanent = ex is PermanentFailure || ex is global::Discord.Net.HttpException { DiscordCode: not null } h && (int)h.DiscordCode!.Value is 10003 or 50001 or 50013;
                delivery.Attempts++;
                delivery.LastError = Cut(ex.Message, 500);
                if (permanent || delivery.Attempts >= MaxAttempts) delivery.Status = DiscordDeliveryStatus.Failed;
                else delivery.NextAttemptAt = now.AddSeconds(15 * Math.Pow(2, delivery.Attempts));
                if (permanent || delivery.Status == DiscordDeliveryStatus.Failed)
                {
                    link.Status = DiscordLinkStatus.Error;
                    link.LastError = Cut(ex.Message, 500);
                    link.LastErrorAt = now;
                }
                logger.LogWarning(ex, "Discord message to #{Channel} failed (attempt {Attempt})", link.ChannelName, delivery.Attempts);
            }
            await db.SaveChangesAsync(ct);
        }

        if (now - lastCleanup > TimeSpan.FromHours(1))
        {
            lastCleanup = now;
            var before = now.AddDays(-30);
            await db.Set<DiscordDelivery>().Where(d => d.Status != DiscordDeliveryStatus.Pending && d.CreatedAt < before).ExecuteDeleteAsync(ct);
            await db.Set<DiscordLinkCode>().Where(c => c.ExpiresAt < before).ExecuteDeleteAsync(ct);
        }
    }

    /// <summary>
    /// Forwarded notifications whose recipient is a team account with a channel in the notification's tournament, created
    /// after the channel was connected, not queued yet.
    /// </summary>
    private static async Task EnqueueAsync(AmosDbContext db, DateTime now, CancellationToken ct)
    {
        var fresh = await NewDeliveries(db, now - Backlog).Take(200).ToListAsync(ct);
        if (fresh.Count == 0) return;
        foreach (var x in fresh)
            db.Set<DiscordDelivery>().Add(new DiscordDelivery
            {
                NotificationId = x.NotificationId, LinkId = x.LinkId, CreatedAt = now, NextAttemptAt = now, Status = DiscordDeliveryStatus.Pending,
            });
        await db.SaveChangesAsync(ct);
    }

    /// <summary>(notification, channel) pairs to queue; public for the SQL translation test.</summary>
    public static IQueryable<NewDelivery> NewDeliveries(AmosDbContext db, DateTime since)
    {
        var keys = DiscordMessages.ForwardedKeys.ToList();
        return (from n in db.Set<Notification>()
                join r in db.Set<NotificationRecipient>() on n.Id equals r.NotificationId
                join t in db.Set<Team>() on (Guid?)r.RecipientUserId equals t.AccountUserId
                join l in db.Set<DiscordLink>() on t.Id equals l.TeamId
                where n.CreatedAt >= since && keys.Contains(n.MessageKey) && n.TournamentId == l.TournamentId && n.CreatedAt >= l.ConnectedAt
                      && !db.Set<DiscordDelivery>().Any(d => d.NotificationId == n.Id && d.LinkId == l.Id)
                select new { NotificationId = n.Id, LinkId = l.Id }).Distinct().Select(x => new NewDelivery(x.NotificationId, x.LinkId));
    }

    private async Task<DiscordMessage> RenderAsync(AmosDbContext db, DiscordDelivery delivery, DiscordLink link, CancellationToken ct)
    {
        if (delivery.NotificationId is not { } id)
        {
            var team = await db.Set<Team>().AsNoTracking().Where(t => t.Id == link.TeamId).Select(t => t.ShortName).FirstAsync(ct);
            var tournament = await db.Set<Tournament>().AsNoTracking().Where(t => t.Id == link.TournamentId).Select(t => t.Name).FirstAsync(ct);
            return DiscordMessages.Test(link.Language, team, tournament);
        }
        var n = await db.Set<Notification>().AsNoTracking().FirstAsync(x => x.Id == id, ct);
        return DiscordMessages.Render(n.MessageKey, n.ParametersJson, link.Language, n.MatchId, options.Value.PublicBaseUrl);
    }

    private static string Cut(string s, int max) => s.Length <= max ? s : s[..max];

    public sealed record NewDelivery(Guid NotificationId, Guid LinkId);

    private sealed class PermanentFailure(string message) : Exception(message);
}
