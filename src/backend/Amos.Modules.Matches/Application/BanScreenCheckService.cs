using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Heroes.Contracts;
using Amos.Modules.Matches.Domain;
using Amos.Modules.Tournaments.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace Amos.Modules.Matches.Application;

public sealed record BanCheckCandidateDto(Guid HeroId, double Distance);

/// <summary>A hero tile found on a screenshot. <c>HeroId</c> = suggested hero (best candidate), null when nothing is close.</summary>
public sealed record BanCheckTileDto(int ImageIndex, int Index, string CropDataUrl, Guid? HeroId, string Confidence, IReadOnlyList<BanCheckCandidateDto> Candidates);

public sealed record BanCheckScanDto(
    Guid CheckId, Guid GameId, int GameNumber, Guid TeamId, bool GlobalBanPickApplied, IReadOnlyList<Guid> ExpectedHeroIds, IReadOnlyList<BanCheckTileDto> Tiles);

/// <summary>Hero of a tile as confirmed by staff; null = not a hero (wrongly detected tile).</summary>
public sealed record ConfirmBanTile(int Index, Guid? HeroId);

/// <summary><c>AddedHeroIds</c>: heroes on the screenshots that the scan did not find as a tile.</summary>
public sealed record ConfirmBanCheckRequest(IReadOnlyList<ConfirmBanTile> Tiles, IReadOnlyList<Guid>? AddedHeroIds);

/// <summary>A tile of a saved check: <c>HeroId</c> as confirmed (null = not a hero), <c>SuggestedHeroId</c> as recognised.</summary>
public sealed record BanCheckSavedTileDto(int ImageIndex, int Index, string? CropDataUrl, Guid? HeroId, Guid? SuggestedHeroId, string Confidence);

/// <summary>A saved check as it was reviewed: its tiles and the heroes added by hand (empty tiles for checks saved before tiles were kept).</summary>
public sealed record BanCheckDetailDto(BanCheckDto Check, IReadOnlyList<BanCheckSavedTileDto> Tiles, IReadOnlyList<Guid> AddedHeroIds);

public sealed record BanCheckDto(
    Guid Id, Guid GameId, int GameNumber, Guid TeamId, bool GlobalBanPickApplied, bool IsCorrect,
    IReadOnlyList<Guid> ExpectedHeroIds, IReadOnlyList<Guid> FoundHeroIds, IReadOnlyList<Guid> MissingHeroIds, IReadOnlyList<Guid> ExtraHeroIds,
    int ScreenshotCount, DateTime CheckedAt, string? CheckedByName,
    /// <summary>The expected list changed since (e.g. a result was corrected): check again.</summary>
    bool Outdated);

/// <summary>
/// Ban screen check (ADR-057): OBS / referees upload screenshots of one team's in-game "Ban heroes" list; the heroes are
/// recognised on the server (Heroes module, no external service), staff confirm or correct each tile, and the result is
/// compared with the heroes that must be banned for that team in the current game: the team's heroes of counted previous
/// games when Global Ban/Pick applies, plus the heroes locked in the match settings. Confirmed tiles teach the recogniser.
/// </summary>
public sealed class BanScreenCheckService(
    AmosDbContext db,
    MatchAccess access,
    IHeroIconRecognizer recognizer,
    IFileStore files,
    IMemoryCache cache,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    public const string FileCategory = "ban-checks";
    public const int MaxImages = 4;
    public const long MaxImageBytes = 10 * 1024 * 1024;
    private static readonly TimeSpan PendingLifetime = TimeSpan.FromMinutes(30);

    private sealed record PendingTile(int ImageIndex, int Index, byte[] Png, Guid? Suggested, IconConfidence Confidence, bool Cut = false);
    private sealed record PendingCheck(Guid MatchId, Guid GameId, Guid TeamId, Guid? UserId, IReadOnlyList<string> ScreenshotPaths, IReadOnlyList<PendingTile> Tiles);

    private static string Key(Guid checkId) => $"ban-check:{checkId}";

    /// <summary>OBS (with the permission) or a referee of the match.</summary>
    private async Task<Match> AuthorizeAsync(Guid matchId, CancellationToken ct)
    {
        currentUser.RequirePermission(Permissions.MatchesCheckBanScreen);
        var match = await access.GetMatchAsync(matchId, ct);
        var viewer = await access.ResolveViewerAsync(match, ct);
        if (viewer.IsTeam) throw new ForbiddenException(MatchErrors.NotParticipant);
        return match;
    }

    /// <summary>The game being checked: the latest game of the match (the one about to be played or being played).</summary>
    private async Task<Game> CurrentGameAsync(Match match, CancellationToken ct) =>
        await db.Set<Game>().Where(g => g.MatchId == match.Id).OrderByDescending(g => g.GameNumber).FirstOrDefaultAsync(ct)
        ?? throw new BusinessRuleException(MatchErrors.BanCheckNoGame);

    /// <summary>Heroes that must be banned for the team in the game, and whether Global Ban/Pick counts for it.</summary>
    internal async Task<(bool Applied, List<Guid> Heroes)> ExpectedAsync(Match match, Game game, Guid teamId, CancellationToken ct)
    {
        var settings = MatchAccess.Settings(match);
        var deciding = game.IsDecidingGame && settings.DecidingGameRulesApply;
        var applied = settings.GlobalBanPickEnabled && !(deciding && settings.DecidingGame.IgnoreGlobalBanPick);
        var heroes = new HashSet<Guid>(settings.DisabledHeroIds);
        if (applied)
        {
            var used = await access.UsedHeroesAsync(match, game.GameNumber, ct);
            if (used.TryGetValue(teamId, out var own)) heroes.UnionWith(own);
        }
        return (applied, heroes.ToList());
    }

    public async Task<BanCheckScanDto> ScanAsync(Guid matchId, Guid teamId, IReadOnlyList<(Stream Stream, long Length)> images, CancellationToken ct)
    {
        var match = await AuthorizeAsync(matchId, ct);
        if (teamId != match.TeamAId && teamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.TeamNotInMatch);
        if (images.Count is 0 or > MaxImages || images.Any(i => i.Length is 0 or > MaxImageBytes)) throw new ValidationException(MatchErrors.BanCheckImages);
        var game = await CurrentGameAsync(match, ct);

        var bytes = new List<byte[]>();
        foreach (var (stream, _) in images)
        {
            using var buffer = new MemoryStream();
            await stream.CopyToAsync(buffer, ct);
            bytes.Add(buffer.ToArray());
        }
        var tiles = await recognizer.ScanAsync(bytes, ct);
        if (tiles.Count == 0) throw new BusinessRuleException(MatchErrors.BanCheckNoTiles);

        // Evidence: kept privately (content-addressed, so a re-upload does not duplicate it).
        var paths = new List<string>();
        foreach (var b in bytes)
            paths.Add((await files.SaveAsync(FileCategory, new MemoryStream(b), LocalFileStore.Images, MaxImageBytes, ct)).RelativePath);

        var (applied, expected) = await ExpectedAsync(match, game, teamId, ct);
        var checkId = Guid.NewGuid();
        var pending = tiles.Select(t => new PendingTile(t.ImageIndex, t.Index, t.CropPng,
            t.Confidence == IconConfidence.Unsure && t.Candidates.Count == 0 ? null : t.Candidates.FirstOrDefault()?.HeroId, t.Confidence, t.Cut)).ToList();
        cache.Set(Key(checkId), new PendingCheck(match.Id, game.Id, teamId, currentUser.UserId, paths, pending), PendingLifetime);

        return new BanCheckScanDto(checkId, game.Id, game.GameNumber, teamId, applied, expected,
            tiles.Select(t => new BanCheckTileDto(t.ImageIndex, t.Index, "data:image/png;base64," + Convert.ToBase64String(t.CropPng),
                t.Candidates.FirstOrDefault()?.HeroId, t.Confidence.ToString(),
                t.Candidates.Select(c => new BanCheckCandidateDto(c.HeroId, Math.Round(c.Distance, 3))).ToList())).ToList());
    }

    public async Task<BanCheckDto> ConfirmAsync(Guid matchId, Guid checkId, ConfirmBanCheckRequest r, CancellationToken ct)
    {
        var match = await AuthorizeAsync(matchId, ct);
        if (!cache.TryGetValue(Key(checkId), out PendingCheck? pending) || pending is null || pending.MatchId != match.Id)
            throw new BusinessRuleException(MatchErrors.BanCheckExpired);
        var byIndex = pending.Tiles.ToDictionary(t => t.Index);
        if (r.Tiles.Count != pending.Tiles.Count || r.Tiles.Any(t => !byIndex.ContainsKey(t.Index)) || r.Tiles.Select(t => t.Index).Distinct().Count() != r.Tiles.Count)
            throw new ValidationException(MatchErrors.BanCheckTilesInvalid);

        var game = await access.GetGameAsync(pending.GameId, ct);
        var (applied, expected) = await ExpectedAsync(match, game, pending.TeamId, ct);
        var found = r.Tiles.Where(t => t.HeroId is not null).Select(t => t.HeroId!.Value).Concat(r.AddedHeroIds ?? []).Distinct().ToList();
        var missing = expected.Except(found).ToList();
        var extra = found.Except(expected).ToList();
        var now = clock.UtcNow;

        // The tiles as reviewed, to show the check again later (crops kept with the screenshots, content-addressed).
        var savedTiles = new List<BanScreenCheckTile>();
        foreach (var t in r.Tiles.OrderBy(t => t.Index))
        {
            var p = byIndex[t.Index];
            var crop = await files.SaveAsync(FileCategory, new MemoryStream(p.Png), LocalFileStore.Images, MaxImageBytes, ct);
            savedTiles.Add(new BanScreenCheckTile(p.ImageIndex, p.Index, crop.RelativePath, t.HeroId, p.Suggested, p.Confidence.ToString()));
        }

        var check = new BanScreenCheck
        {
            MatchId = match.Id,
            GameId = game.Id,
            GameNumber = game.GameNumber,
            TeamId = pending.TeamId,
            GlobalBanPickApplied = applied,
            ExpectedHeroIdsJson = SettingsJson.Serialize(expected),
            FoundHeroIdsJson = SettingsJson.Serialize(found),
            MissingHeroIdsJson = SettingsJson.Serialize(missing),
            ExtraHeroIdsJson = SettingsJson.Serialize(extra),
            IsCorrect = missing.Count == 0 && extra.Count == 0,
            ScreenshotPathsJson = SettingsJson.Serialize(pending.ScreenshotPaths),
            TilesJson = SettingsJson.Serialize(savedTiles),
            CheckedAt = now,
            CheckedByUserId = currentUser.UserId,
            CheckedByName = currentUser.UserName,
        };
        db.Set<BanScreenCheck>().Add(check);
        audit.Log(AuditActions.BanScreenCheck, nameof(BanScreenCheck), check.Id, null,
            new { game.GameNumber, teamId = pending.TeamId, check.IsCorrect, missing, extra, screenshots = pending.ScreenshotPaths.Count },
            scope: new AuditScope(match.TournamentId, match.Id, game.Id));
        await db.SaveChangesAsync(ct);
        cache.Remove(Key(checkId));

        // Teach the recogniser the tiles it was not sure about or got wrong (separate unit of work, Heroes module). A cut
        // tile is not learned: its preview shows whatever covered it.
        var learn = r.Tiles.Where(t => t.HeroId is { } h && !byIndex[t.Index].Cut && (byIndex[t.Index].Confidence != IconConfidence.Certain || byIndex[t.Index].Suggested != h))
            .Select(t => (t.HeroId!.Value, byIndex[t.Index].Png)).ToList();
        if (learn.Count > 0) await recognizer.LearnAsync(learn, currentUser.UserId, currentUser.UserName, ct);

        access.PublishStaff(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id });
        return ToDto(check, expected);
    }

    /// <summary>Latest check of each team for the latest game, for the live snapshot (referees and OBS).</summary>
    internal async Task<IReadOnlyList<BanCheckDto>> LatestAsync(Match match, Game? game, CancellationToken ct)
    {
        if (game is null || match.SettingsSnapshotJson is null) return [];
        var checks = await db.Set<BanScreenCheck>().AsNoTracking().Where(c => c.GameId == game.Id).ToListAsync(ct);
        var result = new List<BanCheckDto>();
        foreach (var check in checks.GroupBy(c => c.TeamId).Select(g => g.OrderByDescending(c => c.CheckedAt).First()))
            result.Add(ToDto(check, (await ExpectedAsync(match, game, check.TeamId, ct)).Heroes));
        return result.OrderBy(c => c.TeamId == match.TeamAId ? 0 : 1).ToList();
    }

    /// <summary>A saved check as it was reviewed: each tile (crop, hero chosen, hero suggested) and the heroes added by hand.</summary>
    public async Task<BanCheckDetailDto> GetAsync(Guid matchId, Guid checkId, CancellationToken ct)
    {
        var match = await AuthorizeAsync(matchId, ct);
        var check = await db.Set<BanScreenCheck>().AsNoTracking().FirstOrDefaultAsync(c => c.Id == checkId && c.MatchId == matchId, ct)
            ?? throw new NotFoundException(MatchErrors.MatchNotFound);
        var game = await access.GetGameAsync(check.GameId, ct);
        var current = (await ExpectedAsync(match, game, check.TeamId, ct)).Heroes;
        var stored = SettingsJson.Deserialize<List<BanScreenCheckTile>>(check.TilesJson) ?? [];
        var tiles = new List<BanCheckSavedTileDto>();
        foreach (var t in stored)
            tiles.Add(new BanCheckSavedTileDto(t.ImageIndex, t.Index, await CropDataUrlAsync(t.CropPath, ct), t.HeroId, t.SuggestedHeroId, t.Confidence));
        var onTiles = stored.Where(t => t.HeroId is not null).Select(t => t.HeroId!.Value).ToHashSet();
        var added = stored.Count == 0 ? [] : Ids(check.FoundHeroIdsJson).Where(id => !onTiles.Contains(id)).ToList();
        return new BanCheckDetailDto(ToDto(check, current), tiles, added);
    }

    private async Task<string?> CropDataUrlAsync(string path, CancellationToken ct)
    {
        if (files.Open(path) is not { } opened) return null;
        await using var stream = opened.Stream;
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, ct);
        return $"data:{opened.ContentType};base64,{Convert.ToBase64String(buffer.ToArray())}";
    }

    /// <summary>A screenshot of a saved check (evidence).</summary>
    public async Task<(Stream Stream, string ContentType)> OpenScreenshotAsync(Guid matchId, Guid checkId, int index, CancellationToken ct)
    {
        await AuthorizeAsync(matchId, ct);
        var check = await db.Set<BanScreenCheck>().AsNoTracking().FirstOrDefaultAsync(c => c.Id == checkId && c.MatchId == matchId, ct)
            ?? throw new NotFoundException(MatchErrors.MatchNotFound);
        var paths = SettingsJson.Deserialize<List<string>>(check.ScreenshotPathsJson) ?? [];
        if (index < 0 || index >= paths.Count || files.Open(paths[index]) is not { } opened) throw new NotFoundException(MatchErrors.MatchNotFound);
        return opened;
    }

    private static List<Guid> Ids(string json) => SettingsJson.Deserialize<List<Guid>>(json) ?? [];

    private static BanCheckDto ToDto(BanScreenCheck c, IReadOnlyCollection<Guid> currentExpected)
    {
        var expected = Ids(c.ExpectedHeroIdsJson);
        return new BanCheckDto(c.Id, c.GameId, c.GameNumber, c.TeamId, c.GlobalBanPickApplied, c.IsCorrect,
            expected, Ids(c.FoundHeroIdsJson), Ids(c.MissingHeroIdsJson), Ids(c.ExtraHeroIdsJson),
            (SettingsJson.Deserialize<List<string>>(c.ScreenshotPathsJson) ?? []).Count, c.CheckedAt, c.CheckedByName,
            !expected.ToHashSet().SetEquals(currentExpected));
    }
}
