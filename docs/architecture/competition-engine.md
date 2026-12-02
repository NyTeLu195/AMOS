# Competition Engine, Standings & Manual Ranking

Module `Amos.Modules.Competition` (SQL schema `comp`). Requirements: §6–§8, §31.6–§31.8, §32–§34, §42, §46, §52.
Status of all decisions below: **Chờ review**.

## Principles

- Automation is optional (§7.4). Nothing in this module is required to schedule or operate a match.
- Match Operations are never blocked: `IMatchResultObserver` only inserts a `comp.Signals` row inside the End Match /
  result-change transaction. `CompetitionSignalWork` (periodic, every 2 s, max 5 attempts, errors logged) then
  recalculates standings and progresses brackets in its own transaction.
- Pure rules live in `Domain/` (`StandingsCalculator`, `TieBreakResolver`, `StandingsRanking`, `RoundRobinGenerator`,
  `SwissPairingGenerator`, `GroupDrawGenerator`, `BracketGenerator`, `BracketEngine`) and are unit-tested.
- Ranking configuration (points mode, score rules, tie-breaker order) is **not duplicated**: it is the `Ranking`
  part of the Season/Stage settings hierarchy (`IMatchSettingsResolver`). Per-stage engine options that are not
  match settings (`AutoProgression`, `QualifiedCount`) are in `comp.StageSettings`.

## Tables

| Table | Purpose |
|---|---|
| `StandingsTables` | One persisted standings snapshot per scope (Season / Stage / Group, unique, unfiltered index). `Version` increments on every change; publication state. |
| `StandingEntries` | Metrics, `CalculatedRank`, `ManualRank` (+reason/by/at), `OfficialRank` (+`OfficialRankIsManual`), `RankWarning`, pending tie-break group, Ranking Explanation (JSON), qualification status + source (Automatic/Manual). |
| `StandingsPublications` | Immutable snapshot of every official publication (version history). |
| `RankingPointAdjustments` | Manual point adjustments, separate from results and from Discipline deductions; revoked, never deleted. |
| `StageSettings` | `AutoProgression`, `QualifiedCount`. |
| `SwissByes` | Byes given per Swiss round. |
| `BracketNodes` | Elimination bracket slots with winner/loser routing by code, state, linked `MatchId` (unique). |
| `Signals` | Queue of match result notifications for background automation. |

## Standings rules

- Only `Completed` matches; `Voided` and `Friendly` excluded; `TieBreak` matches only feed the TieBreakMatch criterion.
  Official score is used (forfeits 0–2 / 0–3 / 0–4 count, §31.6).
- Points: `PerMatchWin`, `PerGameWin`, `PerScore` (rule looked up by the match Best Of: snapshot → override → stage config).
  A missing score rule gives 0 points **and** a `SCORE_RULE_MISSING` warning (nothing invented).
- `RankingPoints = BasePoints − Deductions (IRankingPenaltySource, absolute value) + Adjustments`, each stored separately.
- Towers: only games with `CountsForStatistics` and an official attempt. If any value is missing the team totals are
  `null` with `TowerDataComplete = false`; tower criteria are then **skipped**, never computed with 0.
- Disqualified teams (`IRankingPenaltySource`) are ranked after all others and auto-eliminated.

## Tie-breakers & Mini Standings (§33)

- Configured order; empty list falls back to the default order. Each criterion only splits the group it receives.
- `HeadToHead` = Mini Standings among the tied teams only: H2H match wins → H2H points → H2H game difference; every
  smaller tied sub-group restarts the Mini Standings restricted to its own members (recursive). Skipped (with
  explanation) when not every pair of the tied group has played.
- `HeadToHeadTowersDestroyed` / `HeadToHeadTowerDifference`: same restriction, skipped when data incomplete.
- `TieBreakMatch`: completed TieBreak-kind matches among the tied teams (recursive). Tie-break matches are **never
  created automatically**; `POST standings/{id}/tie-break-matches` (`Matches.CreateTieBreak`) creates one manually.
- Unresolved → teams share the rank, `IsPendingTieBreak`, realtime `standings.pendingTieBreak` to `role:RefereeLead`
  and `role:Admin` (only for newly pending groups).
- Ranking Explanation per team: deciding criterion (+ H2H sub-criterion) and every evaluated step with its outcome.

## Manual Ranking, publication, qualification (§34, §46)

- `EffectiveRank` = `ManualRank` when set, other teams fill free positions in calculated order.
- Recalculation never modifies `ManualRank`, `OfficialRank` or manual qualification. `RankWarning` when the calculated
  rank differs from the manual or official rank; `standings.calculatedRankChanged` to leads/admins.
- `OfficialRank` changes only on Publish. In **Automatic** mode the system publishes automatically only when no team
  has a manual rank, no official rank is manual and no tie is pending — so a manually published ranking is never
  overwritten.
- Publish with pending ties requires `allowPendingTieBreak = true`.
- Every change requires a reason (publish: optional) and writes Audit `Ranking.Manual` / `Qualification.Override` /
  `Ranking.PointAdjustment` / `Ranking.Configuration` with before/after. Optional `expectedVersion` → 409 on conflict.
- Manual rank supports `preview = true`: returns impact (rank and qualification changes, warning when a bracket
  already exists in a later stage) without saving.
- Automatic qualification (opt-in by `QualifiedCount`): only when every non-cancelled regular match of the scope is
  completed; ranks 1..N qualify (official rank if published, else effective); a tie across the line stays Pending.

## Competition Engine (§8)

Every operation has a `preview` (no write) and an `apply` (reason, audit, permission `Competition.Manage`).
Generated matches follow the manual scheduling rules (`{SeasonCode}-M###`, teams in season), **no date**.

- Group draw: `Random`, `SeededSnake`, `SeededPots` (seed = `SeasonTeam.Seed`), reproducible with `randomSeed`;
  apply goes through `StructureService.SetGroupTeamsAsync`; refused when a group already has matches.
- Round Robin / Double Round Robin: circle method, one bye per round for odd counts, second leg mirrored with sides
  swapped; per group when the stage has groups; refused if the scope already has regular matches.
- Swiss: manual pairing preferred; preview suggests pairs by record (wins, game difference, seed) with backtracking to
  avoid rematches; bye to the lowest-ranked team without a bye. Apply accepts any manual pairing; rematches require
  `allowRematches`.
- Brackets: Single / Double Elimination from manual seeds (season seed order by default), next power of two, byes to
  top seeds, standard 1-vN seeding; double elimination = UB + LB (mirrored drop-in) + one Grand Final (UB winner
  slot A). A bracket reset is created manually if the rules require it.
- Progression: automatic only when the season is `Automatic` or `StageSettings.AutoProgression`; otherwise
  `POST stages/{id}/bracket/progress`. A slot whose match already started/completed is never changed —
  `BRACKET_RESULT_CHANGED_DOWNSTREAM_LOCKED` warning + `bracket.warning` event. Not-yet-started matches get their teams
  updated (audited).

## Format rules (added for AIC-style formats)

Stage competition settings (`PUT /api/competition/stages/{id}/settings`):

| Setting | Effect |
|---|---|
| `swissWinsToAdvance` / `swissLossesToEliminate` | Swiss "first to N": teams reaching N wins (Advanced) or N losses (Eliminated) are excluded from pairing; apply rejects them (`SWISS_TEAM_FINISHED`). Preview shows W-L and status |
| `swissDecisiveBestOf` | Suggested Best Of of a pairing where a team is one win from advancing or one loss from elimination (e.g. BO5); others keep the stage Best Of. Apply accepts `bestOf` per pairing |
| `bracketBestOf` | Best Of per bracket round key – `UB-R{n}`, `LB-R{n}` (double elimination), `R{n}` (single), `GF` – applied when bracket matches are created (`BRACKET_BEST_OF_INVALID` for unknown keys/values) |

Match settings: `decidingGame.minimumBestOf` (3/5/7/null) – deciding-game rules (ignore Global Ban/Pick, mirror pick,
hidden draft, own sequence/hero pool) apply only to series of at least that Best Of. AIC 2026: `7` → only game 7 of
a BO7 resets Global Ban/Pick; deciding games of BO3/BO5 keep Global Ban/Pick.

End-to-end: `tests/e2e/smoke_format_swiss_playoffs.py` (16 teams, 5 Swiss rounds with 0/0/4/6/3 decisive BO5 pairings,
8 qualified, double elimination UB-R1/LB-R1 BO5, all other rounds BO7, to the Grand Final). Unit: `FormatRulesTests`.

## API (`/api/competition`)

| Method | Route | Permission |
|---|---|---|
| GET | `standings?seasonId&stageId&groupId` (persisted or live calculation) | Standings.View |
| GET | `standings/{tableId}`, `standings/{tableId}/publications[/{version}]` | Standings.View |
| POST | `standings/recalculate` | Competition.Manage |
| PUT | `standings/{tableId}/manual-ranks` | Standings.ManualRank |
| POST | `standings/{tableId}/restore-automatic-rank` | Standings.RestoreAutomaticRank |
| POST | `standings/{tableId}/publish` | Standings.Publish |
| PUT | `standings/{tableId}/qualification`, POST `.../qualification/restore-automatic` | Standings.ManageQualification |
| POST | `standings/{tableId}/tie-break-matches` | Matches.CreateTieBreak |
| GET/POST | `seasons/{seasonId}/point-adjustments`, POST `point-adjustments/{id}/revoke` | Standings.View / Standings.AdjustPoints |
| GET/PUT | `stages/{stageId}/settings` | Standings.View / Competition.Manage |
| POST | `stages/{stageId}/group-draw/{preview,apply}`, `round-robin/{preview,apply}`, `swiss/{preview,apply}` | Competition.Manage |
| GET | `stages/{stageId}/bracket` | Standings.View |
| POST | `stages/{stageId}/bracket/{preview,apply,progress}` | Competition.Manage |
| PUT / POST | `bracket-nodes/{nodeId}/teams`, `bracket-nodes/{nodeId}/match` | Competition.Manage |

## Assumptions to review

1. TieBreak-kind matches do not count in regular metrics (only in the TieBreakMatch criterion).
2. Head-to-Head is skipped when the tied teams have not all met (prevents ranking by "played more").
3. Swiss byes give no points (no rule in the requirements); configurable later if needed.
4. Deduction `Points` from Discipline is treated as an absolute amount to subtract.
5. Grand Final is a single match; bracket reset is manual.
6. Completed / bye bracket nodes cannot be edited through slot edits; corrections go through match results.
