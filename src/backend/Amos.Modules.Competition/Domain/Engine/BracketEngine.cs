namespace Amos.Modules.Competition.Domain.Engine;

public sealed record BracketWarning(string NodeCode, string Code);

public sealed record BracketPropagationResult(
    IReadOnlyList<BracketNode> BecameReady,
    IReadOnlyList<BracketNode> TeamsChangedWithMatch,
    IReadOnlyList<BracketWarning> Warnings,
    bool Changed);

/// <summary>
/// Pure bracket progression: resolves byes, moves winners / losers to their next slots and reports nodes
/// that became ready. A slot whose match already started or completed is never changed – a warning is
/// returned instead so the Referee Lead can decide (§7.4, §34 "check impact on Bracket").
/// </summary>
public static class BracketEngine
{
    private enum SlotStatus { Filled, Waiting, Dead }

    /// <param name="isMatchLocked">True when the given match already started or completed.</param>
    public static BracketPropagationResult Propagate(IReadOnlyList<BracketNode> nodes, Func<Guid, bool> isMatchLocked) =>
        new Run(nodes, isMatchLocked).Execute();

    /// <summary>Records the official winner of a node's match and propagates. Re-recording a different winner moves the teams downstream when still allowed.</summary>
    public static BracketPropagationResult RecordResult(IReadOnlyList<BracketNode> nodes, BracketNode node, Guid winnerTeamId, Func<Guid, bool> isMatchLocked)
    {
        SetResult(node, winnerTeamId);
        return Propagate(nodes, isMatchLocked);
    }

    /// <summary>Marks the node completed with the given winner without propagating (call <see cref="Propagate"/> afterwards).</summary>
    public static void SetResult(BracketNode node, Guid winnerTeamId)
    {
        if (winnerTeamId != node.TeamAId && winnerTeamId != node.TeamBId)
            throw new ArgumentException("Winner must be one of the node teams.", nameof(winnerTeamId));
        node.WinnerTeamId = winnerTeamId;
        node.LoserTeamId = winnerTeamId == node.TeamAId ? node.TeamBId : node.TeamAId;
        node.State = BracketNodeState.Completed;
        node.Warning = null;
    }

    private sealed class Run(IReadOnlyList<BracketNode> nodes, Func<Guid, bool> isMatchLocked)
    {
        private readonly Dictionary<string, BracketNode> _byCode = nodes.ToDictionary(n => n.Code);
        private readonly Dictionary<(string Code, BracketSlot Slot), (BracketNode Feeder, bool IsWinner)> _feeders = BuildFeeders(nodes);
        private readonly List<BracketNode> _ready = [];
        private readonly List<BracketNode> _teamsChanged = [];
        private readonly List<BracketWarning> _warnings = [];
        private bool _anyChange;

        public BracketPropagationResult Execute()
        {
            var ordered = nodes.OrderBy(n => n.Section).ThenBy(n => n.Round).ThenBy(n => n.Position).ToList();
            for (var iteration = 0; iteration < nodes.Count * 4 + 4; iteration++)
            {
                var changed = false;
                foreach (var node in ordered)
                {
                    if (node.State is BracketNodeState.Pending or BracketNodeState.Ready or BracketNodeState.Void)
                        changed |= Evaluate(node);
                    if (node.State is BracketNodeState.Completed or BracketNodeState.Bye)
                    {
                        if (node.WinnerTeamId is { } w && node.WinnerToCode is { } wc) changed |= Place(w, wc, node.WinnerToSlot!.Value);
                        if (node.LoserTeamId is { } l && node.LoserToCode is { } lc) changed |= Place(l, lc, node.LoserToSlot!.Value);
                    }
                }
                _anyChange |= changed;
                if (!changed) break;
            }
            return new BracketPropagationResult(_ready.Distinct().ToList(), _teamsChanged.Distinct().ToList(), _warnings.Distinct().ToList(), _anyChange);
        }

        private bool Evaluate(BracketNode node)
        {
            var a = Status(node, BracketSlot.A);
            var b = Status(node, BracketSlot.B);
            var before = (node.State, node.WinnerTeamId);
            if (a == SlotStatus.Dead && b == SlotStatus.Dead)
            {
                node.State = BracketNodeState.Void;
            }
            else if (a == SlotStatus.Filled && b == SlotStatus.Dead || a == SlotStatus.Dead && b == SlotStatus.Filled)
            {
                // Bye: the only team advances without a match; nobody drops to the lower bracket.
                node.State = BracketNodeState.Bye;
                node.WinnerTeamId = a == SlotStatus.Filled ? node.TeamAId : node.TeamBId;
                node.LoserTeamId = null;
            }
            else if (a == SlotStatus.Filled && b == SlotStatus.Filled)
            {
                if (node.State != BracketNodeState.Ready && node.MatchId is null) _ready.Add(node);
                node.State = node.MatchId is null ? BracketNodeState.Ready : BracketNodeState.Scheduled;
            }
            else
            {
                node.State = BracketNodeState.Pending;
            }
            return before != (node.State, node.WinnerTeamId);
        }

        private bool Place(Guid teamId, string targetCode, BracketSlot slot)
        {
            if (!_byCode.TryGetValue(targetCode, out var target)) return false;
            var current = target.Team(slot);
            if (current == teamId) return false;

            var locked = target.State == BracketNodeState.Completed || target.MatchId is { } mid && isMatchLocked(mid);
            if (locked)
            {
                if (current is not null)
                {
                    target.Warning = CompetitionWarnings.BracketResultChangedDownstreamLocked;
                    _warnings.Add(new BracketWarning(target.Code, CompetitionWarnings.BracketResultChangedDownstreamLocked));
                }
                return false;
            }

            target.SetTeam(slot, teamId);
            if (target.MatchId is not null) _teamsChanged.Add(target);
            if (target.State == BracketNodeState.Bye)
            {
                // The bye winner changes with the team: re-evaluated in the next iteration.
                target.State = BracketNodeState.Pending;
                target.WinnerTeamId = null;
            }
            return true;
        }

        private SlotStatus Status(BracketNode node, BracketSlot slot)
        {
            if (node.Team(slot) is not null) return SlotStatus.Filled;
            if (!_feeders.TryGetValue((node.Code, slot), out var feeder)) return SlotStatus.Dead;
            var (f, isWinner) = feeder;
            return f.State switch
            {
                BracketNodeState.Void => SlotStatus.Dead,
                BracketNodeState.Bye => isWinner ? SlotStatus.Waiting : SlotStatus.Dead,
                BracketNodeState.Completed => isWinner || f.LoserTeamId is not null ? SlotStatus.Waiting : SlotStatus.Dead,
                _ => SlotStatus.Waiting,
            };
        }

        private static Dictionary<(string, BracketSlot), (BracketNode, bool)> BuildFeeders(IReadOnlyList<BracketNode> nodes)
        {
            var map = new Dictionary<(string, BracketSlot), (BracketNode, bool)>();
            foreach (var n in nodes)
            {
                if (n.WinnerToCode is { } wc && n.WinnerToSlot is { } ws) map[(wc, ws)] = (n, true);
                if (n.LoserToCode is { } lc && n.LoserToSlot is { } ls) map[(lc, ls)] = (n, false);
            }
            return map;
        }
    }
}
