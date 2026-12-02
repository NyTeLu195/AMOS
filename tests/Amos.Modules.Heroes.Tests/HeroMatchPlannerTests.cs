using Amos.Modules.Heroes.Application;
using Amos.Modules.Heroes.Application.Sync;

namespace Amos.Modules.Heroes.Tests;

public sealed class HeroMatchPlannerTests
{
    private static SourceHeroItem Item(int index, string id, string? name = null) => PayloadGuardTests.Item(index, id, name);

    [Fact]
    public void Linked_external_ids_match_existing_heroes_only_by_id()
    {
        var hero = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan(
            [Item(0, "valhein", "Valhein Renamed")],
            [new ExistingReference("valhein", hero, "Valhein")],
            []);
        var decision = Assert.Single(plan.Decisions);
        Assert.Equal(HeroMatchKind.Existing, decision.Kind);
        Assert.Equal(hero, decision.HeroId);
        Assert.Empty(plan.Missing);
    }

    [Fact]
    public void New_external_id_without_candidates_creates_a_hero()
    {
        var plan = HeroMatchPlanner.Plan([Item(0, "evita", "Evita")], [], []);
        Assert.Equal(HeroMatchKind.Create, Assert.Single(plan.Decisions).Kind);
    }

    [Fact]
    public void Two_flowborn_entries_create_two_heroes_on_first_sync()
    {
        var plan = HeroMatchPlanner.Plan([Item(0, "flowborn", "Flowborn"), Item(1, "flowborn-2", "Flowborn")], [], []);
        Assert.All(plan.Decisions, d => Assert.Equal(HeroMatchKind.Create, d.Kind));
    }

    [Fact]
    public void Changed_external_id_relinks_on_unique_normalized_name()
    {
        var hero = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan(
            [Item(0, "11596", "Eland’orr")],
            [new ExistingReference("elandorr", hero, "ELAND'ORR")],
            []);
        var decision = Assert.Single(plan.Decisions);
        Assert.Equal(HeroMatchKind.Relink, decision.Kind);
        Assert.Equal(hero, decision.HeroId);
        Assert.Equal("elandorr", decision.OldExternalId);
        Assert.Empty(plan.Missing);
    }

    [Fact]
    public void Relink_is_not_applied_when_name_is_not_unique_then_new_hero_and_old_missing()
    {
        var hero = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan(
            [Item(0, "flowborn-a", "Flowborn"), Item(1, "flowborn-b", "Flowborn")],
            [new ExistingReference("flowborn", hero, "Flowborn")],
            []);
        Assert.All(plan.Decisions, d => Assert.Equal(HeroMatchKind.Create, d.Kind));
        Assert.Equal(hero, Assert.Single(plan.Missing).HeroId);
    }

    [Fact]
    public void Relink_requires_the_old_id_to_have_vanished()
    {
        var a = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan(
            [Item(0, "valhein", "Valhein"), Item(1, "valhein-2", "Valhein")],
            [new ExistingReference("valhein", a, "Valhein")],
            []);
        Assert.Equal(HeroMatchKind.Existing, plan.Decisions[0].Kind);
        Assert.Equal(HeroMatchKind.Create, plan.Decisions[1].Kind);
        Assert.Empty(plan.Missing);
    }

    [Fact]
    public void First_link_requires_a_unique_unlinked_hero()
    {
        var single = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan([Item(0, "ngo-khong", "Ngộ Không")], [], [new UnlinkedHero(single, "ngo khong")]);
        var decision = Assert.Single(plan.Decisions);
        Assert.Equal(HeroMatchKind.FirstLink, decision.Kind);
        Assert.Equal(single, decision.HeroId);
    }

    [Fact]
    public void Several_unlinked_candidates_are_ambiguous_and_nothing_is_created()
    {
        var plan = HeroMatchPlanner.Plan([Item(0, "flowborn", "Flowborn")], [],
            [new UnlinkedHero(Guid.NewGuid(), "Flowborn"), new UnlinkedHero(Guid.NewGuid(), "FLOWBORN")]);
        var decision = Assert.Single(plan.Decisions);
        Assert.Equal(HeroMatchKind.Failed, decision.Kind);
        Assert.Equal(HeroErrors.SyncAmbiguousMatch, decision.ErrorCode);
    }

    [Fact]
    public void Two_items_claiming_one_unlinked_hero_are_ambiguous()
    {
        var plan = HeroMatchPlanner.Plan([Item(0, "flowborn", "Flowborn"), Item(1, "flowborn-2", "Flowborn")], [],
            [new UnlinkedHero(Guid.NewGuid(), "Flowborn")]);
        Assert.All(plan.Decisions, d => Assert.Equal(HeroErrors.SyncAmbiguousMatch, d.ErrorCode));
    }

    [Fact]
    public void Duplicate_external_ids_in_payload_all_fail()
    {
        var plan = HeroMatchPlanner.Plan([Item(0, "valhein"), Item(1, "valhein"), Item(2, "lindis")], [], []);
        Assert.Equal(HeroErrors.SyncDuplicateExternalId, plan.Decisions[0].ErrorCode);
        Assert.Equal(HeroErrors.SyncDuplicateExternalId, plan.Decisions[1].ErrorCode);
        Assert.Equal(HeroMatchKind.Create, plan.Decisions[2].Kind);
    }

    [Fact]
    public void Invalid_items_fail_but_their_ids_are_not_reported_missing()
    {
        var hero = Guid.NewGuid();
        var invalid = new SourceHeroItem(0, "valhein", "valhein", null, [], null, "https://h/d/valhein/");
        var plan = HeroMatchPlanner.Plan([invalid], [new ExistingReference("valhein", hero, "Valhein")], []);
        Assert.Equal(HeroErrors.SyncItemInvalid, Assert.Single(plan.Decisions).ErrorCode);
        Assert.Empty(plan.Missing);
    }

    [Fact]
    public void Heroes_absent_from_source_are_reported_missing()
    {
        var gone = Guid.NewGuid();
        var plan = HeroMatchPlanner.Plan([Item(0, "valhein", "Valhein")],
            [new ExistingReference("valhein", Guid.NewGuid(), "Valhein"), new ExistingReference("old-hero", gone, "Old Hero")], []);
        Assert.Equal(gone, Assert.Single(plan.Missing).HeroId);
    }
}
