# TEST SCENARIOS & COVERAGE (§52)

Test assets:

| Suite | Type | Command |
|---|---|---|
| `tests/Amos.Modules.Heroes.Tests` | unit + SQLite processor tests | `dotnet test tests/Amos.Modules.Heroes.Tests` |
| `tests/Amos.Modules.Matches.Tests` | unit (pure business rules) | `dotnet test tests/Amos.Modules.Matches.Tests` |
| `tests/Amos.Modules.Competition.Tests` | unit (standings, tie-breakers, pairing, brackets) | `dotnet test tests/Amos.Modules.Competition.Tests` |
| `tests/e2e/smoke_match_flow.py` | end-to-end HTTP against a running backend | `python -I tests/e2e/smoke_match_flow.py --admin-user admin --admin-password <pw>` |
| `tests/e2e/smoke_advanced.py` | end-to-end: remake, assist, override, hidden draft, penalty, approval, OBS ack | same arguments |
| `tests/e2e/smoke_concurrency.py` | end-to-end concurrency (parallel requests) | same arguments |
| `tests/e2e/smoke_competition.py` | end-to-end: round robin generation, walkover results, standings, manual rank + publish not overwritten | same arguments |
| `tests/e2e/smoke_timeouts.py` | end-to-end timers: confirmation timeout, override expiry, hidden draft expired-not-saved (~45 s) | same arguments |

The e2e scripts create their own uniquely named data; run them against a development/test database only.

## §52 priority scenarios

| Scenario | Covered by | Status |
|---|---|---|
| Two referees activate matches simultaneously | `smoke_concurrency.py` (parallel prepare → one 409 `MATCH_ANOTHER_ACTIVE`) + DB unique index | Pass |
| Team not in the match accesses Match Room | `MatchAccess.ResolveViewerAsync` / `MatchRealtimeAccess` (server-side); e2e: team sees only its match | Partially automated |
| Unregistered device login | `smoke_match_flow.py` (Team login without device → 403) | Pass |
| Two devices confirm for one team | `smoke_concurrency.py` (one 204, one 409, single state) | Pass |
| Confirm exactly at timer expiry | Server re-checks expiry inside the request; worker vs request race resolved by rowversion | Logic; not automated |
| Both teams confirm before deadline | `smoke_match_flow.py` (window closes immediately) | Pass |
| Timeout with one team confirmed | `smoke_timeouts.py` (unconfirmed discarded, confirmed kept, late confirm rejected) | Pass |
| Side change | `smoke_match_flow.py` (loser chooses Blue; winner cannot choose) | Pass |
| Substitution limit exceeded | unit `LineupRulesTests.Substitution_limits` | Pass (unit) |
| Returning player at another position | unit `LineupRulesTests` | Pass (unit) |
| Referee Override rejected | `smoke_advanced.py` | Pass |
| Override expired | `smoke_timeouts.py` (Expired, not force-applied) | Pass |
| Global Ban/Pick after side change | `smoke_match_flow.py` game 2 (sides swapped, team-based rule holds) | Pass |
| Global Ban/Pick after remake | Only official attempts count (query on `OfficialAttemptId`); remake e2e in `smoke_advanced.py` | Logic + partial |
| Hidden draft not saved when timer ends | `smoke_timeouts.py` (stays hidden until saved) | Pass |
| Hidden draft saved before timer ends | `smoke_advanced.py` (hidden until timer, then revealed) | Pass |
| Hidden draft access through API/SignalR | `smoke_advanced.py` (OBS and Team snapshots contain no hero ids); events routed to referees only | Pass (API) |
| Multiple remakes | Attempt numbering + cancelled attempts kept | Single remake automated |
| Game loss for an unplayed game | `MatchResultService.ApplyGameLossAsync` (no draft/lineup/stats invented) | Not automated |
| Match loss while leading | `smoke_concurrency.py` (forfeit: official 2–0, actual kept) | Pass |
| Penalty revocation | `MatchResultService.RevertPenaltyAsync` | Not automated |
| Manual ranking not overwritten by automatic | Competition unit tests + `smoke_competition.py` | Pass |
| Mini standings with several tied teams | Competition unit tests (3+ tied teams, recursive) | Pass (unit) |
| Manual match without Stage/Group | `smoke_match_flow.py` | Pass |
| Match operations without Tournament Engine | All e2e scripts (Manual mode) | Pass |
| OBS not acknowledged, referee starts next game | Acknowledgement never blocks; e2e starts games with pending acks | Pass |
| Several OBS accounts acknowledge | Per-account rows; single-account ack automated in `smoke_advanced.py` | Partial |
| Force logout of all devices | `smoke_match_flow.py` (End Match → team token rejected) | Pass |
| Force logout of an offline device | Session revoked in DB → rejected on next request/reconnect | Logic |
| Internet loss during a match | LAN operations continue, changes queued, Remote OBS shows Stale Data, no false data on Cloud | E2E `smoke_cloud_sync.py` |
| Reconnect after network loss | Client: resync on reconnect + snapshot endpoint (manual check). Server: queue drained in order, Cloud identical to Local, Stale cleared | E2E `smoke_cloud_sync.py` + manual |
| Local Server restart | Timers/state in DB; interrupted hero sync marked failed | Logic |
| Duplicate synchronization / out-of-order event / Cloud–Local write conflict | Replayed batch ignored (inbox position), older version never overwrites newer, forged origin / wrong key rejected; checked-out tournament read-only on Cloud, Local limited to its leases, write after lease revocation recorded as `LeaseNotHeld` conflict; concurrent master-data edit → conflict, Admin resolution propagated | E2E `smoke_cloud_sync.py` + unit `Amos.Modules.Sync.Tests` |
| Session revocation / notification acknowledgement between Local and Cloud (§41.3) | Force logout on Local (while offline) revokes the user's Cloud session after reconnect; Remote OBS acknowledgement on Cloud visible to the referee on Local | E2E `smoke_cloud_sync.py` |
| Local Server provisioning, check-out / check-in (§41.1, §41.2) | Snapshot from Cloud (accounts usable on LAN, 130 heroes + images), check-out, live match on Local, check-in only after full push | E2E `smoke_cloud_sync.py` |
