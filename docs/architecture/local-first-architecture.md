# LOCAL-FIRST ARCHITECTURE & SYNCHRONIZATION STRATEGY

Requirements: §41. Status: **Local Server operation and Cloud synchronization implemented** (module
`src/backend/Amos.Modules.Sync`). Decisions: ADR-030 … ADR-037 (`architecture-decisions.md`), OQ-SYNC-01..03
(`open-questions.md`) – all **pending owner review**.

## 1. Deployment roles

The same application runs everywhere; `Sync:Role` selects the behaviour:

| Role | Use | Replication |
|---|---|---|
| `Standalone` (default) | Development, or a venue without Cloud | Off: no capture, no lease checks |
| `Cloud` | Central server: master data, Remote OBS, history | Receives pushes, serves pulls/snapshots, holds the authoritative write leases |
| `Local` | Venue server on the LAN: source of truth during the event | Pushes its changes, pulls Cloud changes, provisions itself from a Cloud snapshot |

Everything needed during a match runs on the Local Server over LAN, with no Internet dependency (§41.1):

| Need | How |
|---|---|
| Login, authorization, device validation | Local SQL Server + local JWT key. Accounts (with password hashes), role permissions and devices come from the Cloud snapshot |
| Match operations, timers, approvals, discipline | Local database + local background workers |
| Realtime | SignalR on the Local Server (Nginx proxies WebSockets) |
| Hero list and images, logos, avatars | Replicated rows + files copied to the local volume |
| Translations | Bundled in the frontend build |
| Audit log | Local database (also pushed to Cloud) |

## 2. Cloud synchronization (implemented)

### 2.1 Write ownership (ADR-031)

| Data | Who writes |
|---|---|
| Everything belonging to a tournament (seasons, stages, matches, games, drafts, confirmations, overrides, incidents, penalties, standings, referee assignments…) | The server holding the tournament **write lease**: Cloud when the tournament is not checked out, otherwise only that Local Server. Cloud rejects writes with `SYNC_TOURNAMENT_READ_ONLY`; a Local Server rejects writes to tournaments it does not hold with `SYNC_LEASE_REQUIRED` |
| Shared master data (users, roles/permissions, devices, teams, players, heroes) | Both; concurrent edits are detected (versions) and become conflicts |
| Notification delivery/read/acknowledgement, session revocations, audit log | Both, independent of the lease |

The tournament of a row is found by following its parent references (Season → Tournament, Match → Tournament,
Attempt → Game → Match …) – `ScopeResolver`.

Lease life cycle:

1. **Check-out** (Local Admin, online, before the event) – `POST /api/sync/leases/{tournamentId}/checkout`: Cloud
   grants the lease if no other server holds it, then the Local Server pulls the latest data.
2. Event runs on the LAN; Internet may come and go.
3. **Check-in** (Local Admin, after the event) – `POST /api/sync/leases/{tournamentId}/checkin`: the Local Server
   pushes everything; Cloud releases the lease only if it has processed every change of that server.
4. **Revoke** (Cloud Admin, only if the venue server is lost) – `POST /api/sync/leases/{tournamentId}/revoke` with a
   reason. Changes that server sends later for the tournament are kept as `LeaseNotHeld` conflicts.

### 2.2 Change capture, ordering, versions (ADR-033)

- `SyncChangeCapture` (EF SaveChanges interceptor) records, **in the same transaction** as the business change, one
  `sync.Outbox` row per changed row: entity type, key, operation (Upsert/Delete), full row payload (JSON, owned
  types included), tournament/match scope, the new **version** `(origin server, sequence)` and the **base version**
  (the row version before the change).
- Sequence numbers come from `sync.Counters`, updated inside the transaction: the row lock is held until commit, so
  sequence order equals commit order (a reader never sees n+1 before n). Rows of one save are ordered parents first
  (deletes children first).
- `sync.EntityVersions` holds the current version of every replicated row.
- Rows of per-server operational tables are never replicated (`[NotSynchronized]`): sessions, room presence, the
  realtime outbox, hero sync run logs, competition work queue. Identity-keyed tables use a GUID `SyncId` key
  (ADR-037). Set-based updates on replicated tables were replaced by tracked updates so nothing bypasses capture.

### 2.3 Apply (Inbox) – idempotent, ordered, no overwrite of newer data

For each incoming change (`ApplyEngine`), in order:

| Situation | Result |
|---|---|
| Same version already applied | Ignored (duplicate) |
| Current version is from the same origin with a higher sequence | Ignored (older data never overwrites newer) |
| Current version = base version of the change | Applied, version updated |
| Sender (on Cloud) does not hold the lease of the row's tournament | `LeaseNotHeld` conflict |
| Otherwise (both sides changed the row) | Content identical → versions converge; notification status / activity timestamps → merged; else `ConcurrentChange` conflict |
| Constraint failure (e.g. parent missing) | Retried after the rest of the batch (per-row order kept); still failing → `ApplyFailed` conflict |

Cloud keeps, per Local Server, the highest sequence processed (`sync.Nodes.LastAppliedSequence`) – a replayed or
out-of-order batch is ignored. Changes applied on Cloud are re-published in the Cloud outbox with their original
version, so other servers receive them; a server never pulls back its own changes.

### 2.4 Conflicts (ADR-032)

Conflicts (`sync.Conflicts`) keep the incoming row and the current row. Admin (Synchronization Management) chooses:

- **Keep current** – the current row is recorded as a new change based on the incoming version; the other server
  fast-forwards to it.
- **Accept incoming** – the incoming row is written with its version (the sender is already up to date).

A reason is mandatory and the decision is audited. Pending conflicts of a row are marked *Superseded* when a newer
change of that row is applied or another conflict of the row is resolved.

### 2.5 Transport

Local Server → Cloud only (no inbound connection to the venue is needed):

| Call | Purpose |
|---|---|
| `POST /api/sync/node/push` | Ordered batch of own changes (or empty = heartbeat every 5 s). Returns the processed position |
| `GET /api/sync/node/pull?after=` | Cloud change feed after the cursor (other origins only) + leases of the node |
| `GET /api/sync/node/snapshot/watermark`, `GET /api/sync/node/snapshot?type=&skip=&take=` | Provisioning: full copy per table, then the change feed from the watermark |
| `POST /api/sync/node/leases/{id}/acquire|release` | Check-out / check-in |
| `POST /api/sync/node/files/missing`, `PUT|GET /api/sync/node/files?path=` | Content-addressed files referenced by rows (SHA-256 verified) |

Authentication: headers `X-Sync-Node` (node id) and `X-Sync-Key` (secret). The background agent retries with
exponential backoff (max `Sync:MaxBackoffSeconds`) while Cloud/Internet is unavailable; LAN operation never waits for it.
Pushed outbox rows are deleted locally after Cloud acknowledges them.

### 2.6 Remote OBS and Stale Data (ADR-035)

On Cloud, the live match snapshot of a checked-out tournament contains
`dataFreshness = { source: "Cloud", nodeName, lastSyncedAt, stale, staleAfterSeconds }`. `stale` becomes true when
the venue server has not pushed/heartbeated for `Sync:StaleAfterSeconds` (default 20). The UI shows a Stale Data
warning and never presents the data as realtime. When changes of a match arrive, Cloud publishes `sync.applied`.

### 2.7 Session revocation and notification acknowledgement (ADR-036)

- Revoking all sessions of a user (force logout, deactivation, password change, end of match for team accounts) writes
  a replicated `SessionRevocationNotice`; the other server revokes its sessions of that user that started before.
- Notification recipients (delivered/read/acknowledged) are writable on both servers; concurrent updates merge.

## 3. Configuration

```
Sync__Role=Local                      # Standalone | Cloud | Local
Sync__NodeId=<guid>                   # Cloud: any fixed GUID; Local: id issued by Cloud Admin
Sync__CloudUrl=https://cloud.example  # Local only
Sync__NodeKey=<secret>                # Local only – environment / secret store, never in source
Sync__StaleAfterSeconds=20            # Cloud
Sync__IntervalSeconds=2  Sync__HeartbeatSeconds=5  Sync__MaxBackoffSeconds=60  Sync__BatchSize=200
```

## 4. Operations

Before the event (venue Internet available):

1. Cloud Admin → Synchronization Management → *Register Local Server* → copy node id + key (shown once).
2. Configure the Local Server (`.env`: `SYNC_ROLE=Local`, `SYNC_NODE_ID`, `SYNC_NODE_KEY`, `SYNC_CLOUD_URL`), start it
   on an **empty** database. It downloads the snapshot (accounts, permissions, devices, heroes and images, tournaments).
3. Log in on the Local Server with a Cloud Admin account → *Check out* the tournament.
4. Register/approve venue devices, verify `/health`, check that Synchronization Management shows *Connected* and
   0 pending changes.

During the event: nothing to do. If Internet drops, the status shows *Disconnected* and pending changes; Remote OBS
shows Stale Data; everything resumes automatically.

After the event: wait for 0 pending changes → *Check in*. Review conflicts on both servers.

Limits (documented, not implemented – §41.4): no secondary Local Server / failover; a Local Server must be
provisioned on an empty database (rows deleted on Cloud are not removed by a re-snapshot); both servers must run the
same application version; the Cloud outbox is not pruned yet.

## 5. Tests

- Unit: `tests/Amos.Modules.Sync.Tests` (replication model, payload round-trip incl. owned timers, keys, content
  comparison, merges, file transfer validation, node keys).
- End-to-end with two real servers: `tests/e2e/smoke_cloud_sync.py` – provisioning, check-out/lease enforcement on
  both sides, live match on Local seen by Remote OBS on Cloud, Internet loss (LAN keeps working, pending queue, Stale
  Data), reconnect (ordered catch-up, identical data, no duplicates), duplicate/forged/unauthenticated pushes,
  concurrent edit conflict + resolution propagation, notification acknowledgement and session revocation across
  servers, check-in, lease revoked while offline (`LeaseNotHeld`).
