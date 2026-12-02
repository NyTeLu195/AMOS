using Amos.BuildingBlocks.Errors;

namespace Amos.Modules.Competition.Domain.Engine;

public enum GroupDrawMethod
{
    /// <summary>Uniformly random assignment, group sizes differ by at most one.</summary>
    Random,
    /// <summary>Seeded "snake" distribution: seed order 1..N goes A,B,C,C,B,A,A,B,C...</summary>
    SeededSnake,
    /// <summary>Pots of size = number of groups taken in seed order; each pot is shuffled across the groups.</summary>
    SeededPots,
}

/// <summary>Automatic group assignment proposal (§8). Always previewed before being applied.</summary>
public static class GroupDrawGenerator
{
    /// <param name="teamsInSeedOrder">Teams ordered by seed (best first). Only used as order by seeded methods.</param>
    public static IReadOnlyList<IReadOnlyList<Guid>> Draw(IReadOnlyList<Guid> teamsInSeedOrder, int groupCount, GroupDrawMethod method, Random random)
    {
        if (groupCount < 1) throw new BusinessRuleException(CompetitionErrors.GroupsRequired);
        if (teamsInSeedOrder.Distinct().Count() != teamsInSeedOrder.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);
        if (teamsInSeedOrder.Count < groupCount) throw new BusinessRuleException(CompetitionErrors.NotEnoughTeams);

        var groups = Enumerable.Range(0, groupCount).Select(_ => new List<Guid>()).ToList();
        switch (method)
        {
            case GroupDrawMethod.Random:
                var shuffled = teamsInSeedOrder.OrderBy(_ => random.Next()).ToList();
                for (var i = 0; i < shuffled.Count; i++) groups[i % groupCount].Add(shuffled[i]);
                break;

            case GroupDrawMethod.SeededSnake:
                for (var i = 0; i < teamsInSeedOrder.Count; i++)
                {
                    var row = i / groupCount;
                    var col = i % groupCount;
                    groups[row % 2 == 0 ? col : groupCount - 1 - col].Add(teamsInSeedOrder[i]);
                }
                break;

            case GroupDrawMethod.SeededPots:
                for (var start = 0; start < teamsInSeedOrder.Count; start += groupCount)
                {
                    var pot = teamsInSeedOrder.Skip(start).Take(groupCount).ToList();
                    // Smallest groups first so that sizes stay balanced when the last pot is incomplete.
                    var targets = groups.Select((g, idx) => (g, idx)).OrderBy(x => x.g.Count).ThenBy(_ => random.Next()).Take(pot.Count).ToList();
                    var drawn = pot.OrderBy(_ => random.Next()).ToList();
                    for (var i = 0; i < drawn.Count; i++) targets[i].g.Add(drawn[i]);
                }
                break;

            default:
                throw new ValidationException(CompetitionErrors.DrawMethodInvalid);
        }
        return groups;
    }
}
