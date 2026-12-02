using System.Security.Cryptography;
using System.Text;
using Amos.Modules.Heroes.Domain;

namespace Amos.Modules.Heroes.Application.Sync;

/// <summary>BR-HERO-014 / §6.7: decides whether a fetched listing may be applied at all.</summary>
public static class PayloadGuard
{
    /// <returns>Null when the listing may be processed, otherwise the run failure code (no data is written).</returns>
    public static string? Evaluate(SourceListing listing, int linkedHeroCount, double minHeroRatio)
    {
        if (!listing.ListContainerFound) return HeroErrors.SourceStructureChanged;
        if (listing.Items.Count == 0) return HeroErrors.SourceEmpty;
        var valid = listing.Items.Count(i => i.IsValid);
        if (valid == 0) return HeroErrors.SourceStructureChanged;
        if (linkedHeroCount > 0 && valid < linkedHeroCount * minHeroRatio) return HeroErrors.SourceStructureChanged;
        return null;
    }
}

/// <summary>SHA-256 of the canonical source record, used to skip unchanged heroes (BR-HERO-011).</summary>
public static class HeroPayloadHasher
{
    public static string Compute(SourceHeroRecord record)
    {
        var canonical = string.Join('\n',
            "v1",
            record.ExternalId,
            record.ExternalSlug ?? string.Empty,
            record.Name,
            string.Join(',', record.ClassTypeIds.OrderBy(c => c, StringComparer.Ordinal)),
            record.AvatarUrl ?? string.Empty,
            record.SplashArtUrl ?? string.Empty);
        return Sha256Hex(Encoding.UTF8.GetBytes(canonical));
    }

    public static string Sha256Hex(ReadOnlySpan<byte> data) => Convert.ToHexStringLower(SHA256.HashData(data));
}

/// <summary>Generates the stable internal hero code once, at creation (BR-HERO-001).</summary>
public static class HeroCodeGenerator
{
    /// <summary>"Eland’orr" → "ELANDORR", "Ngộ Không" → "NGO-KHONG"; a numeric suffix keeps codes unique ("FLOWBORN-2").</summary>
    public static string Generate(string name, ISet<string> existingCodes)
    {
        var normalized = HeroNameNormalizer.Normalize(name);
        var sb = new StringBuilder();
        var pendingDash = false;
        foreach (var c in normalized)
        {
            if (c is >= 'a' and <= 'z' or >= '0' and <= '9')
            {
                if (pendingDash && sb.Length > 0) sb.Append('-');
                pendingDash = false;
                sb.Append(char.ToUpperInvariant(c));
            }
            else if (c != '\'')
            {
                pendingDash = true;
            }
        }
        var baseCode = sb.Length == 0 ? "HERO" : sb.ToString();
        if (baseCode.Length > 48) baseCode = baseCode[..48].TrimEnd('-');

        var code = baseCode;
        for (var n = 2; existingCodes.Contains(code); n++) code = $"{baseCode}-{n}";
        existingCodes.Add(code);
        return code;
    }
}

public sealed record FieldChange(string Field, object? Old, object? New);

/// <summary>Current hero state relevant to synchronization.</summary>
public sealed record HeroSyncSnapshot(
    string DefaultName,
    ValueSource DefaultNameSource,
    IReadOnlyCollection<string> ClassTypeIds,
    string? ExternalSlug);

/// <summary>Field-level diff between the stored hero and a source record (BR-HERO-005/006).</summary>
public static class HeroChangeDetector
{
    public static IReadOnlyList<FieldChange> Compare(HeroSyncSnapshot current, SourceHeroRecord incoming, IReadOnlySet<string> knownClassTypeIds)
    {
        var changes = new List<FieldChange>();

        // Manual default name is never overwritten; an empty source value keeps the current one.
        if (current.DefaultNameSource == ValueSource.Synced && !string.IsNullOrWhiteSpace(incoming.Name) &&
            !string.Equals(current.DefaultName, incoming.Name, StringComparison.Ordinal))
            changes.Add(new FieldChange("defaultName", current.DefaultName, incoming.Name));

        var newClasses = incoming.ClassTypeIds.Where(knownClassTypeIds.Contains).Distinct().OrderBy(c => c, StringComparer.Ordinal).ToList();
        var oldClasses = current.ClassTypeIds.Distinct().OrderBy(c => c, StringComparer.Ordinal).ToList();
        if (newClasses.Count > 0 && !newClasses.SequenceEqual(oldClasses))
            changes.Add(new FieldChange("classes", oldClasses, newClasses));

        if (!string.IsNullOrWhiteSpace(incoming.ExternalSlug) && !string.Equals(current.ExternalSlug, incoming.ExternalSlug, StringComparison.Ordinal))
            changes.Add(new FieldChange("externalSlug", current.ExternalSlug, incoming.ExternalSlug));

        return changes;
    }
}
