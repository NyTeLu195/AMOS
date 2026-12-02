# LOCAL-FIRST ARCHITECTURE & SYNCHRONIZATION STRATEGY

Requirements: §41. Status: **Local Server operation implemented; Cloud synchronization designed, not implemented**
(see `docs/planning/progress.md`, remaining work).

## 1. Local Server (implemented)

Everything needed during a match runs on the Local Server over LAN, with no Internet dependency:

| Need (§41.1) | How |
|---|---|
| Login, authentication, authorization, device validation | Local SQL Server + local JWT signing key; no external identity provider |
| Match operations, draft, timers, confirmations, overrides, approvals, remake, incidents, penalties | Local database + local background workers (timers are server-side and resume after restart) |
| Realtime | SignalR on the Local Server; Nginx proxies WebSockets on the same origin |
| Hero list and images | Hero sync copies all images to the local volume (`/data/hero-assets`); served by `/api/hero-assets/{id}` |
| Translations | Bundled in the frontend build (6 languages) |
| Audit log | Local database |

Deployment: `deploy/docker-compose.local.yml` (SQL Server, Redis optional, backend, Nginx + SPA). Data volumes:
`sqldata`, `amosdata`. Restart behaviour: migrations at startup (configurable), interrupted hero syncs marked failed,
open timers re-evaluated by the 1 s scheduler.

Pre-event checklist: run hero synchronization while online; verify `/health`; register and approve venue devices;
create Team/OBS accounts; assign referees.

## 2. Cloud synchronization (design)

Goals (§41.2–§41.3): send unsynchronized data when Internet returns, retry, no duplicates, never overwrite newer
data with older, preserve order, detect conflicts, show status; Remote OBS reads Cloud data with a Stale Data warning.

### 2.1 Write ownership

| Data | Owner during an event | Notes |
|---|---|---|
| Matches, games, attempts, drafts, confirmations, overrides, incidents, penalties of the event | Local Server | Cloud is read-only for these (§41.2) |
| Master data (tournaments, teams, players, heroes, users) | Cloud before/after the event; frozen (read-only on Cloud) while a Local Server holds the event lease | |

A per-tournament **write lease** record (`OwnerNode`, `LeaseVersion`, `AcquiredAt`) is transferred explicitly by an
Admin: Cloud → Local before the event (with a full snapshot download), Local → Cloud after the event (after the
outbound queue is empty).

### 2.2 Mechanism

- **Outbox (already in place)**: every business change already writes an ordered outbox row in the same transaction.
  A second, durable `SyncOutbox` stream (entity snapshots keyed by `EntityType + EntityId + RowVersion`) is added.
- **Push** from Local to Cloud by a background worker when connectivity is available; batches are idempotent
  (`NodeId + Sequence` as idempotency key); retries with exponential backoff.
- **Inbox on Cloud**: records `(NodeId, Sequence)`; duplicates ignored; entity upserts apply only when the incoming
  `RowVersion`/`UpdatedAt` is newer and the sender holds the lease; otherwise the item is stored as a **conflict** for
  Admin review (no silent overwrite).
- **Status**: `SyncStatus` per node (last pushed sequence, pending count, last error) exposed in the Admin
  "Synchronization Management" page; Remote OBS shows `lastSyncedAt` and a Stale Data banner when it is older than
  a threshold.
- Session revocations and notification acknowledgements follow the same stream (Local is authoritative during the
  event).

### 2.3 Why not implemented now

Requires decisions not in the requirements baseline (Cloud hosting, node identity/credentials, lease hand-over UX,
conflict resolution UI) — recorded as open questions **OQ-SYNC-01..03** in `docs/requirements/open-questions.md`.
The data model already supports it: GUID keys everywhere (no identity collisions between nodes), `rowversion` and
`UpdatedAt` on aggregates, append-only audit/outbox.
