namespace Amos.Modules.Heroes.Application.Sync;

public enum HeroMatchKind
{
    /// <summary>(SourceId, ExternalId) already linked (BR-HERO-002).</summary>
    Existing,
    /// <summary>The hero's old external id vanished and a new one with the same unique normalized name appeared (BR-HERO-016).</summary>
    Relink,
    /// <summary>First link of an existing hero without reference from this source (BR-HERO-003).</summary>
    FirstLink,
    Create,
    Failed,
}

public sealed record HeroMatchDecision(SourceHeroItem Item, HeroMatchKind Kind, Guid? HeroId = null, string? OldExternalId = null, string? ErrorCode = null);

/// <summary>An existing link of this source.</summary>
public sealed record ExistingReference(string ExternalId, Guid HeroId, string? LastSourceName);

/// <summary>A hero that has no reference from this source yet.</summary>
public sealed record UnlinkedHero(Guid HeroId, string DefaultName);

public sealed record HeroMatchPlan(IReadOnlyList<HeroMatchDecision> Decisions, IReadOnlyList<ExistingReference> Missing);

/// <summary>
/// Pure identity resolution for one run. Matching is by (SourceId, ExternalId) only; name comparison is used
/// exclusively for the unique-match first-link (BR-HERO-003) and re-link (BR-HERO-016) rules. Never fuzzy.
/// </summary>
public static class HeroMatchPlanner
{
    public static HeroMatchPlan Plan(
        IReadOnlyList<SourceHeroItem> items,
        IReadOnlyCollection<ExistingReference> references,
        IReadOnlyCollection<UnlinkedHero> unlinkedHeroes)
    {
        var decisions = new Dictionary<int, HeroMatchDecision>();

        // Every external id present on the page (valid or not) counts as "seen": an invalid element is not "missing".
        var presentIds = items.Where(i => !string.IsNullOrWhiteSpace(i.ExternalId)).Select(i => i.ExternalId!).ToHashSet(StringComparer.Ordinal);

        foreach (var item in items.Where(i => !i.IsValid))
            decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Failed, ErrorCode: HeroErrors.SyncItemInvalid);

        var valid = items.Where(i => i.IsValid).ToList();
        // BR-HERO-015: duplicated external ids in one payload → all duplicates fail, nothing is created.
        var duplicateIds = valid.GroupBy(i => i.ExternalId!, StringComparer.Ordinal).Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet(StringComparer.Ordinal);
        foreach (var item in valid.Where(i => duplicateIds.Contains(i.ExternalId!)))
            decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Failed, ErrorCode: HeroErrors.SyncDuplicateExternalId);

        var byExternalId = references.ToDictionary(r => r.ExternalId, StringComparer.Ordinal);
        var unmatched = new List<SourceHeroItem>();
        foreach (var item in valid.Where(i => !duplicateIds.Contains(i.ExternalId!)))
        {
            if (byExternalId.TryGetValue(item.ExternalId!, out var reference))
                decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Existing, reference.HeroId);
            else
                unmatched.Add(item);
        }

        // BR-HERO-016: vanished references re-linked when the normalized name matches uniquely in both directions.
        var vanished = references.Where(r => !presentIds.Contains(r.ExternalId)).ToList();
        var vanishedByName = vanished
            .Where(r => !string.IsNullOrWhiteSpace(r.LastSourceName))
            .ToLookup(r => HeroNameNormalizer.Normalize(r.LastSourceName));
        var unmatchedByName = unmatched.ToLookup(i => HeroNameNormalizer.Normalize(i.Name));
        var relinked = new HashSet<string>(StringComparer.Ordinal);
        var stillUnmatched = new List<SourceHeroItem>();
        foreach (var item in unmatched)
        {
            var key = HeroNameNormalizer.Normalize(item.Name);
            var candidates = vanishedByName[key].ToList();
            if (candidates.Count == 1 && unmatchedByName[key].Count() == 1)
            {
                var old = candidates[0];
                relinked.Add(old.ExternalId);
                decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Relink, old.HeroId, old.ExternalId);
            }
            else
            {
                stillUnmatched.Add(item);
            }
        }

        // BR-HERO-003: first link to an unlinked hero only on a unique normalized-name match; otherwise ambiguous or new.
        var unlinkedByName = unlinkedHeroes.ToLookup(h => HeroNameNormalizer.Normalize(h.DefaultName));
        var stillUnmatchedByName = stillUnmatched.ToLookup(i => HeroNameNormalizer.Normalize(i.Name));
        foreach (var item in stillUnmatched)
        {
            var key = HeroNameNormalizer.Normalize(item.Name);
            var candidates = unlinkedByName[key].ToList();
            if (candidates.Count == 0)
                decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Create);
            else if (candidates.Count == 1 && stillUnmatchedByName[key].Count() == 1)
                decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.FirstLink, candidates[0].HeroId);
            else
                decisions[item.Index] = new HeroMatchDecision(item, HeroMatchKind.Failed, ErrorCode: HeroErrors.SyncAmbiguousMatch);
        }

        var missing = vanished.Where(r => !relinked.Contains(r.ExternalId)).ToList();
        return new HeroMatchPlan(items.Select(i => decisions[i.Index]).ToList(), missing);
    }
}
