# SECURITY & CORRECTNESS REVIEW – 2026-12-02

Independent read-only review of the backend (authorization, data leaks, sessions, files, concurrency). No critical
issue; no leak of hidden drafts or unconfirmed team selections. All findings below were fixed the same day and the
full test suite (unit + e2e) re-run afterwards.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Revoking a result penalty / game loss on an earlier game did not reconcile the series state (match could be completed 1–1 without winner, or stay InProgress after being decided) | `MatchResultFlow.ReconcileSeriesStateAsync` now runs after penalty game loss (non-latest game) and penalty revocation; revoked walkover of an unplayed match returns it to Scheduled |
| 2 | Medium-High | Accepting an override could restore stale sides and overwrite a valid confirmation | Data-version check at accept (`OVERRIDE_DATA_CHANGED`), confirmation record updated |
| 3 | Medium | `side-decision` could change sides after confirmation without opponent acceptance | Allowed only after a penalized game and before any confirmation (`SIDE_DECISION_REQUIRES_OVERRIDE`) |
| 4 | Medium | Concurrent approvals could mark an applied change request as Apply Failed | Failure recorded only if still Pending/Approved, otherwise 409 |
| 5 | Medium | Realtime group membership never re-checked (logout, referee unassignment, team account change, token expiry) | Logout disconnects the session; `realtime.matchAccessRevoked` removes match groups; `CloseOnAuthenticationExpiration`; `Ping` re-validates the session |
| 6 | Medium-Low | Hidden draft never revealed if the game ended before the timer | Revealed at End Game; worker reveals any finished hidden attempt |
| 7 | Low-Medium | Session revocation not atomic with user/device change and could fail on rowversion | Set-based revocation (`ExecuteUpdate`) inside the same transaction |
| 8 | Low | Public file route could reach private evidence on Windows via encoded backslash | Strict content-addressed path pattern; no `..`, `\`, `:` |
| 9 | Low | Evidence download not limited to the referee's tournaments | Access derived from the owning incident/violation/game result; unreferenced files Lead/Admin only |
| 9b | Low | OBS acknowledgement status not scoped by tournament for referees | **Open** (metadata only; Notifications cannot depend on Tournaments without a new contract) |
| 10 | Low | User lookup exposed the user directory to OBS/Referees | Requires Referees.Assign / Teams.Manage / Users.Manage; returns id, name, roles only |
| 11 | Low | Penalty could link a violation from another tournament | Season/tournament check |
| 12 | Low | Self password change kept other sessions alive | Other sessions revoked and disconnected |

## Cloud synchronization (added 2026-12-02)

| # | Severity | Topic | Status |
|---|---|---|---|
| 13 | Design | A Local Server key is a full replication credential: the node can push any replicated row, including shared master data such as users and role assignments. This is the same trust level as a database replica. | **Accepted risk, pending owner review.** Mitigations: one key per Local Server, 256-bit random, only its SHA-256 stored, shown once; rotation and deactivation by Cloud Admin; a node can only push changes under its own origin; tournament data is accepted only from the lease holder; every node action on leases is audited. Optional hardening later: restrict nodes to tournament-scoped data + notification/session rows (master data edited only on Cloud), mTLS. |
| 14 | Low | File transfer between servers | Only content-addressed paths (fixed patterns, no `..`/`\`), SHA-256 of the content must equal the file name, size limit 60 MB, node authentication required. |
| 15 | Low | Node API exposure | `/api/sync/node/*` returns 404 unless the server runs with `Sync:Role=Cloud`; wrong key → 401; requests of a deactivated node rejected. |
