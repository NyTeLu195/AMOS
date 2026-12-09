using Amos.BuildingBlocks.Modules;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Notifications;
using Amos.Modules.Tournaments;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace Amos.Modules.Matches.Application;

/// <summary>
/// Deadline reminders of the pre-match submissions (ADR-056): while the Game 1 lineup or item window is open and the
/// deadline (or, without one, the match start) is within a reminder offset, the team account is notified (web bell,
/// and its Discord channel when connected). Lineup: teams that did not submit. Items: teams with nothing registered or
/// with drafts / rejected items not sent again. What and when come from <see cref="MatchSettings.Reminders"/> (Season /
/// Stage / Match configuration); <c>Reminders:Enabled=false</c> turns them off on the whole server. Not run on a Local
/// Server: Cloud (or a standalone server) reminds once.
/// </summary>
public sealed class PreMatchReminderWork(
    AmosDbContext db,
    PreMatchSupport support,
    ITournamentDirectory tournaments,
    INotificationService notifications,
    IClock clock,
    IConfiguration configuration,
    ILogger<PreMatchReminderWork> logger) : IPeriodicWork
{
    public const string LineupKey = "notifications.lineup.reminder";
    public const string ItemsKey = "notifications.items.reminder";
    /// <summary>"N days before the match day" deadlines lie well before the start: look this far ahead.</summary>
    private static readonly TimeSpan LookAhead = TimeSpan.FromDays(SubmissionDeadline.MaxDaysBefore + 2);

    /// <summary>A kind of reminder switched off in the configuration: treated as a closed window.</summary>
    private static readonly SubmissionWindow Off = new(nameof(DeadlineMode.Disabled), false, null, false, null);

    public TimeSpan Interval => TimeSpan.FromMinutes(1);

    public async Task ExecuteAsync(CancellationToken ct)
    {
        if (!configuration.GetValue("Reminders:Enabled", true)) return;
        if (string.Equals(configuration["Sync:Role"], "Local", StringComparison.OrdinalIgnoreCase)) return;

        var now = clock.UtcNow;
        var until = now + LookAhead;
        var matches = await db.Set<Match>().AsNoTracking()
            .Where(m => (m.Status == MatchStatus.Scheduled || m.Status == MatchStatus.Postponed || m.Status == MatchStatus.Preparing
                         || m.Status == MatchStatus.WaitingForTeams)
                        && m.ScheduledStartTime != null && m.ScheduledStartTime > now.AddDays(-1) && m.ScheduledStartTime < until)
            .ToListAsync(ct);
        if (matches.Count == 0) return;

        var cache = new Dictionary<(Guid, Guid?, string?), MatchSettings>();
        foreach (var match in matches)
        {
            try
            {
                var settings = await support.SettingsAsync(match, ct, cache);
                var rule = settings.RemindersRule;
                if (rule.MinutesBefore.Count == 0) continue;
                var lineup = rule.Lineup ? PreMatchSupport.LineupWindow(settings, match, now) : Off;
                var items = rule.Items ? PreMatchSupport.ItemWindow(settings, match, now) : Off;
                if (!lineup.Open && !items.Open) continue;
                if (await RemindAsync(match, lineup, items, rule.MinutesBefore, now, ct)) await db.SaveChangesAsync(ct);
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                db.ChangeTracker.Clear();
                logger.LogError(ex, "Pre-match reminders failed for match {MatchId}", match.Id);
            }
        }
    }

    private async Task<bool> RemindAsync(Match match, SubmissionWindow lineup, SubmissionWindow items, IReadOnlyList<int> offsets, DateTime now, CancellationToken ct)
    {
        var teams = await tournaments.GetTeamsAsync([match.TeamAId, match.TeamBId], ct);
        var sent = await db.Set<PreMatchReminder>().AsNoTracking().Where(r => r.MatchId == match.Id).ToListAsync(ct);
        var submitted = lineup.Open
            ? await db.Set<TeamLineupSubmission>().AsNoTracking().Where(s => s.MatchId == match.Id).Select(s => s.TeamId).ToListAsync(ct)
            : [];
        var counts = items.Open
            ? await db.Set<ItemRequest>().AsNoTracking().Where(i => i.MatchId == match.Id && i.Status != ItemRequestStatus.Cancelled)
                .GroupBy(i => new { i.TeamId, i.Status }).Select(g => new { g.Key.TeamId, g.Key.Status, Count = g.Count() }).ToListAsync(ct)
            : [];

        var any = false;
        foreach (var teamId in new[] { match.TeamAId, match.TeamBId })
        {
            if (teams.GetValueOrDefault(teamId)?.AccountUserId is not { } account) continue;
            var opponent = teams.GetValueOrDefault(teamId == match.TeamAId ? match.TeamBId : match.TeamAId)?.ShortName;

            if (lineup.Open && !submitted.Contains(teamId) && Due(PreMatchReminderKinds.Lineup, lineup) is { } l)
            {
                await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.StartingLineup, NotificationSeverity.Important, LineupKey,
                    new { matchCode = match.Code, opponent, deadline = l.Deadline }, [account], match.TournamentId, match.Id), ct);
                Record(PreMatchReminderKinds.Lineup, l.Deadline, l.Offset);
            }

            if (items.Open)
            {
                int C(ItemRequestStatus s) => counts.Where(c => c.TeamId == teamId && c.Status == s).Sum(c => c.Count);
                var total = counts.Where(c => c.TeamId == teamId).Sum(c => c.Count);
                int drafts = C(ItemRequestStatus.Draft), rejected = C(ItemRequestStatus.Rejected);
                if (PreMatchReminderRules.ItemsNeedReminder(total, drafts, rejected) && Due(PreMatchReminderKinds.Items, items) is { } it)
                {
                    await notifications.NotifyAsync(new NotificationDraft(NotificationCategory.ItemRequest, NotificationSeverity.Important, ItemsKey,
                        new { matchCode = match.Code, opponent, deadline = it.Deadline, total, drafts, rejected }, [account], match.TournamentId, match.Id), ct);
                    Record(PreMatchReminderKinds.Items, it.Deadline, it.Offset);
                }
            }

            (DateTime Deadline, int Offset)? Due(string kind, SubmissionWindow window)
            {
                if ((window.DeadlineUtc ?? match.ScheduledStartTime) is not { } raw) return null;
                var deadline = PreMatchReminderRules.Normalize(raw);
                var done = sent.Where(r => r.TeamId == teamId && r.Kind == kind && r.DeadlineUtc == deadline).Select(r => r.OffsetMinutes).ToHashSet();
                return PreMatchReminderRules.DueOffset(deadline, now, offsets, done) is { } o ? (deadline, o) : null;
            }

            void Record(string kind, DateTime deadline, int offset)
            {
                db.Set<PreMatchReminder>().Add(new PreMatchReminder
                {
                    MatchId = match.Id, TeamId = teamId, Kind = kind, DeadlineUtc = deadline, OffsetMinutes = offset, SentAt = now,
                });
                any = true;
            }
        }
        return any;
    }
}
