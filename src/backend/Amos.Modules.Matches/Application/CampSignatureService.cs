using Amos.BuildingBlocks.Auditing;
using Amos.BuildingBlocks.Errors;
using Amos.BuildingBlocks.Files;
using Amos.BuildingBlocks.Persistence;
using Amos.BuildingBlocks.Security;
using Amos.BuildingBlocks.Time;
using Amos.Modules.Matches.Domain;
using Microsoft.EntityFrameworkCore;

namespace Amos.Modules.Matches.Application;

/// <summary>A signature drawn on a canvas: PNG as a data URL ("data:image/png;base64,…") or bare base64.</summary>
public sealed record CampSignatureRequest(string Signature);

/// <summary>
/// Signatures on the camp (side) selection, one per game and team (ADR-049), shown in "Sign for Camp Selection" of
/// the Match Report. Game 2+: the team choosing the side signs with its confirmation; the team receiving the side signs
/// once it is chosen — with its confirmation if it confirms after, otherwise with "Ký nhận màu" (ADR-053). The Referee
/// records them on the desk (Game 1 after Prepare, or any game not played yet, e.g. after a referee assist). The PNG is stored in the private "signatures"
/// category and is only served to the Referees of the match and to the signing team.
/// </summary>
public sealed class CampSignatureService(
    AmosDbContext db,
    MatchAccess access,
    IFileStore files,
    IAuditLogger audit,
    ICurrentUser currentUser,
    IClock clock)
{
    public const string FileCategory = "signatures";
    /// <summary>A canvas signature is a few KB to a few tens of KB; this leaves ample room.</summary>
    private const long MaxBytes = 400 * 1024;

    /// <summary>Referee desk: record the signature of a team for a game that has not been played yet.</summary>
    public async Task RecordByRefereeAsync(Guid gameId, Guid teamId, CampSignatureRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        await access.EnsureCanOperateAsync(match, Permissions.MatchesOperate, ct);
        if (teamId != match.TeamAId && teamId != match.TeamBId) throw new BusinessRuleException(MatchErrors.TeamNotInMatch);
        if (!match.IsActive) throw new BusinessRuleException(MatchErrors.InvalidState);
        if (game.Status is not (GameStatus.Ready or GameStatus.AwaitingConfirmation))
            throw new BusinessRuleException(MatchErrors.GameInvalidState);
        // Game 1 selection confirmed on the desk (ADR-051): the signatures are final.
        if (game.GameNumber == 1 && match.SelectionConfirmedAt is not null) throw new BusinessRuleException(MatchErrors.SelectionConfirmed);
        await SaveAsync(match, game.Id, teamId, r.Signature, CampSignatureSource.Referee, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// "Ký nhận màu" (ADR-053): the team that does not choose the side signs it once the opponent has chosen, Game 2+,
    /// before the game starts. Separate from its confirmation, which only carries the lineup.
    /// </summary>
    public async Task SignReceivedSideAsync(Guid gameId, CampSignatureRequest r, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        var teamId = await access.RequireParticipatingTeamAsync(match, ct);
        if (game.Status is not (GameStatus.Ready or GameStatus.AwaitingConfirmation)) throw new BusinessRuleException(MatchErrors.GameInvalidState);
        // One confirmation window per game (Game 2+); no window yet → the side cannot have been chosen.
        var windowId = await db.Set<ConfirmationWindow>().Where(w => w.GameId == game.Id).Select(w => (Guid?)w.Id).FirstOrDefaultAsync(ct)
            ?? throw new BusinessRuleException(MatchErrors.CampSideNotChosen);
        await EnsureSideChosenAsync(windowId, teamId, ct);
        await SaveAsync(match, game.Id, teamId, r.Signature, CampSignatureSource.Team, ct);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>In this window the opponent chooses the side, so this team receives it (ADR-053).</summary>
    internal async Task<bool> IsSideReceiverAsync(Guid windowId, TeamConfirmation tc, CancellationToken ct) =>
        !tc.CanChooseSide && await db.Set<TeamConfirmation>().AnyAsync(t => t.WindowId == windowId && t.TeamId != tc.TeamId && t.CanChooseSide, ct);

    /// <summary>The team receiving the side signs only once the chooser has confirmed it (or the referee did for it).</summary>
    internal async Task EnsureSideChosenAsync(Guid windowId, Guid teamId, CancellationToken ct)
    {
        var chosen = await db.Set<TeamConfirmation>().AnyAsync(t => t.WindowId == windowId && t.TeamId != teamId && t.CanChooseSide
            && t.Status == TeamConfirmationStatus.Confirmed, ct);
        if (!chosen) throw new BusinessRuleException(MatchErrors.CampSideNotChosen);
    }

    /// <summary>Team confirmation (Game 2+): stores the signature sent with Confirm. Saved by the caller.</summary>
    internal Task SaveFromTeamAsync(Match match, Guid gameId, Guid teamId, string signature, CancellationToken ct) =>
        SaveAsync(match, gameId, teamId, signature, CampSignatureSource.Team, ct);

    /// <summary>The PNG of a signature, for the Referees of the match or the signing team.</summary>
    public async Task<(Stream Stream, string ContentType)> OpenAsync(Guid gameId, Guid teamId, CancellationToken ct)
    {
        var game = await access.GetGameAsync(gameId, ct);
        var match = await access.GetMatchAsync(game.MatchId, ct);
        var viewer = await access.ResolveViewerAsync(match, ct);
        if (viewer.IsTeam ? viewer.TeamId != teamId : viewer.Role != MatchViewerRole.Referee) throw new ForbiddenException();
        var sig = await db.Set<CampSignature>().AsNoTracking().FirstOrDefaultAsync(s => s.GameId == gameId && s.TeamId == teamId, ct)
            ?? throw new NotFoundException(MatchErrors.CampSignatureNotFound);
        return files.Open(sig.FilePath) ?? throw new NotFoundException(FileErrors.FileNotFound);
    }

    private async Task SaveAsync(Match match, Guid gameId, Guid teamId, string signature, CampSignatureSource source, CancellationToken ct)
    {
        var bytes = Decode(signature);
        using var stream = new MemoryStream(bytes);
        StoredFile stored;
        try
        {
            stored = await files.SaveAsync(FileCategory, stream, [FileKind.Png], MaxBytes, ct);
        }
        catch (AppException)
        {
            throw new ValidationException(MatchErrors.CampSignatureInvalid);
        }

        var now = clock.UtcNow;
        var sig = await db.Set<CampSignature>().FirstOrDefaultAsync(s => s.GameId == gameId && s.TeamId == teamId, ct);
        var replaced = sig is not null;
        if (sig is null)
        {
            sig = new CampSignature { MatchId = match.Id, GameId = gameId, TeamId = teamId };
            db.Set<CampSignature>().Add(sig);
        }
        sig.FilePath = stored.RelativePath;
        sig.Source = source;
        sig.SignedAt = now;
        sig.SignedByUserId = currentUser.UserId;

        audit.Log(AuditActions.CampSignature, nameof(CampSignature), sig.Id, null,
            new { gameId, teamId, source = source.ToString(), replaced, stored.Sha256 }, scope: new AuditScope(match.TournamentId, match.Id, gameId));
        access.PublishAll(match, MatchEvents.SnapshotInvalidated, new { matchId = match.Id, reason = "campSignature" });
    }

    private static byte[] Decode(string? signature)
    {
        if (string.IsNullOrWhiteSpace(signature)) throw new ValidationException(MatchErrors.CampSignatureInvalid);
        var s = signature.Trim();
        var comma = s.IndexOf(',');
        if (s.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
        {
            if (comma < 0 || !s[..comma].Contains("image/png", StringComparison.OrdinalIgnoreCase)) throw new ValidationException(MatchErrors.CampSignatureInvalid);
            s = s[(comma + 1)..];
        }
        if (s.Length > MaxBytes * 4 / 3 + 16) throw new ValidationException(MatchErrors.CampSignatureInvalid);
        try
        {
            return Convert.FromBase64String(s);
        }
        catch (FormatException)
        {
            throw new ValidationException(MatchErrors.CampSignatureInvalid);
        }
    }
}
