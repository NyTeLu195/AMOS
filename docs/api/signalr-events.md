# SIGNALR EVENT SPECIFICATION

Hub: `/hubs/amos` (JWT via `access_token` query string for WebSockets). The server pushes a single client method,
`event`, carrying an envelope:

```json
{ "event": "draft.updated", "sequence": 1234, "occurredAt": "2026-12-02T01:02:03Z", "data": { ... } }
```

- `sequence` = outbox id (monotonic). Clients drop duplicates and resync on gaps (§40).
- Events are written to the Transactional Outbox in the same transaction as the business change and dispatched only
  after commit (ADR-004). Database is the source of truth: after (re)connect, clients reload `GET /api/matches/{id}/live`.
- Messages that need display text carry `messageKey` + parameters; the client translates (§43).

## Group membership (decided by the server only)

| Group | Members | Joined |
|---|---|---|
| `user:{userId}` | all connections of an account | on connect |
| `session:{sessionId}` | connections of one session | on connect |
| `role:{role}` | by role | on connect |
| `operations` | Referee / Referee Lead / Admin / OBS | on connect |
| `match:{id}:referees` | Referees assigned to the tournament, Referee Lead, Admin | `JoinMatch(matchId)` |
| `match:{id}:obs` | OBS accounts | `JoinMatch(matchId)` |
| `match:{id}:team:{teamId}` | Team account of a participating team, only while the match is active | `JoinMatch(matchId)` |

Hub methods: `JoinMatch(matchId)` → granted group kinds (`referee` / `obs` / `team`) or `AUTH_FORBIDDEN`;
`LeaveMatch(matchId)`; `Ping()` → server UTC time. A revoked session is disconnected immediately.

## Events

| Event | Targets | Payload (main fields) | Source |
|---|---|---|---|
| `session.forceLogout` | session | `sessionId`, `reasonKey` | Identity (manual force logout, End Match, device revoke, password reset, role change) |
| `notification.created` | recipients' user groups | `id, category, severity, messageKey, parameters, matchId, requiresAcknowledgement` | Notifications |
| `notification.acknowledged` | user, match referees | `notificationId, userId, acknowledgedAt` | Notifications |
| `heroSync.completed` | role:Admin | `runId, status` | Heroes |
| `match.scheduled` / `match.updated` | match room groups | `matchId` | Schedule |
| `match.prepared` | match room + Team account user groups (auto-join, §17.1) | `matchId, status` | Prepare Match |
| `match.started` | match room | `matchId, gameId, attemptId` | Start / Force Start |
| `game.started` | match room | `gameId, gameNumber, attemptId, isHiddenDraft, hiddenDraftExpiresAt` | Start / Next Game / Remake |
| `draft.updated` | match room (referees only while a hidden draft is unrevealed) | `attemptId, draftVersion, slot{actionOrder, heroId, playerId, status, teamId, actionType}, warnings` | Draft entry |
| `draft.saved` | idem | `attemptId, draft[]` | Save Draft / approved Draft edit |
| `draft.hiddenTimer` | match room | `attemptId, timer` | Hidden Draft timer controls / expiry |
| `draft.hiddenRevealed` | match room | `attemptId, draft[]` | Reveal (timer ended AND draft saved) |
| `game.ended` | match room | `gameId, gameNumber, winnerTeamId, teamAScore, teamBScore` | End Game |
| `confirmation.opened` | match room | `gameId, gameNumber, windowId, expiresAt, sideChooserTeamId` | After a game |
| `confirmation.selectionSaved` | own team only | `windowId, side, lineup` | Unconfirmed team selection (private, §25.2) |
| `confirmation.teamConfirmed` | match room | `windowId, teamId, side, lineup, blueTeamId, redTeamId, assisted` | Confirm / Referee Assist |
| `confirmation.timer` | match room | `windowId, timer, action` | Timer controls |
| `confirmation.closed` | match room | `windowId, reason (BothConfirmed / Timeout), timedOutTeams` | Close / timeout |
| `override.requested` / `override.resolved` | match room | override DTO | Referee Override Case 2 |
| `game.remade` | match room | `gameId, attemptId, type` | Remake |
| `match.resultChanged` | match room | scores, `penaltyId` / `voided` | Penalties, Change Requests |
| `match.pendingFinalization` | match room | `winnerTeamId` | Series decided |
| `match.completed` | match room | `winnerTeamId, teamAScore, teamBScore` | End Match (followed by `session.forceLogout` for both Team accounts) |
| `match.connectionChanged` | referees | `teamId, sessionId, joined` | Team joined the room |
| `match.snapshotInvalidated` | match room | `reason` | Any other change: reload the snapshot |
| `sync.applied` | match OBS + referees, `operations` | `matchId` | Cloud only: replicated changes of a match operated by a Local Server arrived (reload the snapshot; check `dataFreshness`) |

Competition module events are documented in `docs/architecture/competition-engine.md`.
