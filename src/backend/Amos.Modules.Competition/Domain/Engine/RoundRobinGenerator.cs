using Amos.BuildingBlocks.Errors;

namespace Amos.Modules.Competition.Domain.Engine;

public sealed record Pairing(Guid TeamAId, Guid TeamBId);

public sealed record PairingRound(int Round, IReadOnlyList<Pairing> Pairings, Guid? ByeTeamId);

/// <summary>
/// Round Robin / Double Round Robin pairing with the circle method (§8). Every pair meets exactly once per
/// leg; with an odd number of teams one team has a bye in each round. The second leg mirrors the first with
/// sides swapped. Dates and order of play stay manual.
/// </summary>
public static class RoundRobinGenerator
{
    public static IReadOnlyList<PairingRound> Generate(IReadOnlyList<Guid> teams, int legs)
    {
        if (legs is not (1 or 2)) throw new ValidationException(CompetitionErrors.LegsInvalid);
        if (teams.Count < 2) throw new BusinessRuleException(CompetitionErrors.NotEnoughTeams);
        if (teams.Distinct().Count() != teams.Count) throw new BusinessRuleException(CompetitionErrors.TeamsDuplicate);

        var slots = teams.Select(t => (Guid?)t).ToList();
        if (slots.Count % 2 == 1) slots.Add(null); // bye marker
        var n = slots.Count;
        var firstLeg = new List<PairingRound>();

        for (var r = 0; r < n - 1; r++)
        {
            var pairings = new List<Pairing>();
            Guid? bye = null;
            for (var i = 0; i < n / 2; i++)
            {
                var a = slots[i];
                var b = slots[n - 1 - i];
                if (a is null || b is null)
                {
                    bye = a ?? b;
                    continue;
                }
                // Alternate sides so that the fixed team and the others are balanced between Team A and Team B.
                var swap = i == 0 ? r % 2 == 1 : i % 2 == 1;
                pairings.Add(swap ? new Pairing(b.Value, a.Value) : new Pairing(a.Value, b.Value));
            }
            firstLeg.Add(new PairingRound(r + 1, pairings, bye));

            // Rotate every slot except the first one.
            var last = slots[n - 1];
            slots.RemoveAt(n - 1);
            slots.Insert(1, last);
        }

        if (legs == 1) return firstLeg;
        var secondLeg = firstLeg.Select(round => new PairingRound(
            round.Round + firstLeg.Count,
            round.Pairings.Select(p => new Pairing(p.TeamBId, p.TeamAId)).ToList(),
            round.ByeTeamId));
        return firstLeg.Concat(secondLeg).ToList();
    }
}
