# SYSTEM ARCHITECTURE

Status: implemented (Phases 01–05), Phase 06 partially (see `docs/planning/progress.md`). Decisions: `architecture-decisions.md`.

## 1. Solution layout

```
Amos.sln
src/backend/
  Amos.BuildingBlocks        shared kernel: AmosDbContext, audit, outbox/realtime, errors, permissions, file store, module contracts
  Amos.Modules.Identity      users, roles→permissions, sessions, JWT/refresh, devices, device policy
  Amos.Modules.Heroes        hero catalog, localized names, classes, assets, hero synchronization (lienquan.garena.vn)
  Amos.Modules.Notifications notification center, per-account delivery/read/acknowledgement
  Amos.Modules.Tournaments   tournament/season/stage/group, configuration hierarchy, teams, players, rosters, transfers,
                             referee assignment, per-tournament hero availability
  Amos.Modules.Matches       scheduling, match/game/attempt lifecycle, draft, global ban/pick, hidden draft,
                             confirmation window & timers, overrides, remakes, statistics, change requests (approval)
  Amos.Modules.Discipline    incidents, violations, penalties and their effects, evidence
  Amos.Modules.Competition   standings, tie-breakers, mini standings, manual ranking, qualification, pairing, brackets
  Amos.Host                  composition root: auth pipeline, SignalR hub, outbox dispatcher, periodic scheduler,
                             migrations, Swagger, audit API
src/frontend/                React 18 + TypeScript + Vite SPA (all workspaces, 6 languages)
tests/                       module test projects (xUnit) + tests/e2e (HTTP end-to-end scenarios)
deploy/                      Docker Compose (Local Server), Nginx
```

## 2. Module dependencies (compile-time, acyclic)

```mermaid
graph LR
  BB[BuildingBlocks]
  ID[Identity] --> BB
  HE[Heroes] --> BB
  NO[Notifications] --> ID
  TO[Tournaments] --> ID
  TO --> HE
  MA[Matches] --> TO
  MA --> NO
  MA --> HE
  DI[Discipline] --> MA
  CO[Competition] --> MA
  CO --> DI
  HO[Host] --> CO
  HO --> DI
```

Inversion where a lower module needs data from a higher one (no cycles):

| Interface (owner) | Implemented by | Purpose |
|---|---|---|
| `IParticipantSuspensionChecker` (Tournaments) | Discipline | suspended players/teams in roster & lineup validation |
| `IMatchPenaltyEffects` (Matches) | Discipline | ban slot deduction, side selection loss, substitution restriction |
| `IChangeRequestHandler` (Matches) | Matches, Discipline | approval workflow apply handlers |
| `IMatchResultObserver` (Matches) | Competition | standings/bracket reaction to official results |
| `IMatchResultService` (Matches) | Matches | used by Discipline for game/match loss, voiding, revert |
| `IRankingPenaltySource` (Discipline) | Discipline | ranking point deductions for Competition |
| `IMatchRealtimeAccess` (BuildingBlocks) | Matches | hub group authorization |

## 3. Persistence

One SQL Server database, one `AmosDbContext`, one schema per module (`iam`, `hero`, `tour`, `match`, `disc`, `comp`,
`notif`, `infra`). Optimistic concurrency with `rowversion` on aggregates; database-enforced invariants:

- one active match: filtered unique index `UX_Matches_SingleActive` (`OperationLock = 1`);
- one running attempt per game: `UX_GameAttempts_OneRunning`;
- one running hero sync per source; one active roster membership per player and season;
- one Team account per team; first-valid confirmation via `rowversion` on `TeamConfirmations`.

Multi-step operations run in one explicit transaction (`UnitOfWork.InTransactionAsync`). History is never deleted:
removed roster entries, cancelled attempts, revoked penalties and superseded hero assets are kept.

## 4. Realtime

`docs/api/signalr-events.md`. Transactional outbox → background dispatcher → SignalR groups. Clients rely on the
live snapshot endpoint after every reconnect, never on receiving every event.

## 5. Security

- JWT (15 min) + rotating refresh token (hash stored), session id in token, session validity checked on every request
  and hub call (5 s cache, invalidated locally on revocation). Force logout revokes sessions + refresh tokens and
  aborts SignalR connections; offline devices fail on reconnect.
- Permissions are resolved server-side from the role→permission table (editable by Admin), plus resource checks:
  referee ↔ tournament assignment, team ↔ match participation, opponent-only override responses.
- Device credential: random 256-bit secret per registered device (hash stored), required for roles configured in the
  device policy (Team by default). Limitation documented in ADR-006.
- Rate limiting on login, refresh, password re-authentication. Password hashing: PBKDF2 (ASP.NET Core Identity hasher).
- Data minimisation per viewer: hidden drafts and unconfirmed team selections never leave the server for
  unauthorized viewers (verified by `tests/e2e/smoke_advanced.py`).
- Uploads: magic-byte type detection, size limits, content-addressed storage, path traversal impossible (ids/relative
  paths validated against the storage root). Evidence is private (staff only); logos/avatars/hero art are public.
- Audit Log is insert-only, written in the same transaction, never contains passwords/tokens/secrets.

## 6. Local-first & Cloud synchronization

See `local-first-architecture.md`.
