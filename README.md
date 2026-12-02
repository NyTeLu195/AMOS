# AMOS – Arena of Valor Tournament Management & Operations System

Modular monolith (ASP.NET Core .NET 10 + EF Core 10 + SQL Server + SignalR) with a React 18 + TypeScript frontend.
Requirements baseline: `docs/requirements/master-requirements.md`. Implementation status: `docs/planning/progress.md`.

## Repository

| Path | Content |
|---|---|
| `src/backend` | Backend solution projects (`Amos.Host` is the entry point) |
| `src/frontend` | SPA (Vite) |
| `tests` | xUnit module tests, `tests/e2e` HTTP end-to-end scenarios |
| `deploy` | Docker Compose for a Local Tournament Server, Nginx config |
| `docs` | Requirements, open questions, architecture, API (error codes, SignalR events), testing, planning |

## Development

Prerequisites: .NET SDK 10, Node 22, SQL Server (local instance, Windows authentication by default).

```powershell
# Backend (creates/migrates database AMOS_Dev on the local SQL Server, http://localhost:5080, Swagger at /swagger)
dotnet user-secrets set "Bootstrap:AdminUserName" "admin" --project src/backend/Amos.Host
dotnet user-secrets set "Bootstrap:AdminPassword" "<strong password>" --project src/backend/Amos.Host
$env:ASPNETCORE_ENVIRONMENT = "Development"
dotnet run --project src/backend/Amos.Host --no-launch-profile --urls http://localhost:5080
```

```powershell
# Frontend (http://localhost:5173, proxies /api and /hubs to :5080)
npm install --prefix src/frontend
npm run dev --prefix src/frontend
```

The bootstrap Admin is created only when the database has no user. In Development a JWT signing key is generated
under `src/backend/Amos.Host/.local/` (outside source control); outside Development `Jwt:SigningKey` is mandatory.

First steps after login as Admin: Hero Sync (needs Internet once; images are stored locally), create users
(Referee, Team, OBS), register and approve the Strategy Room devices, tournament → season → teams → players → roster,
assign referees, schedule matches.

## Tests

```powershell
dotnet test tests/Amos.Modules.Heroes.Tests
dotnet test tests/Amos.Modules.Matches.Tests
dotnet test tests/Amos.Modules.Competition.Tests
dotnet test tests/Amos.Modules.Sync.Tests
python -I tests/e2e/smoke_match_flow.py --admin-user admin --admin-password <pw>
python -I tests/e2e/smoke_advanced.py --admin-user admin --admin-password <pw>
python -I tests/e2e/smoke_concurrency.py --admin-user admin --admin-password <pw>
npm run build --prefix src/frontend
```

The e2e scripts need a running backend and create their own test data — use a development database only.

## Local Tournament Server (Docker)

```powershell
Copy-Item deploy/.env.example deploy/.env   # fill in the secrets
docker compose -f deploy/docker-compose.local.yml --env-file deploy/.env up -d --build
```

Serves the SPA, API and SignalR on `http://<server>:${HTTP_PORT}` through Nginx. After the first start: log in as the
bootstrap Admin and run Hero Sync (needs Internet once). Run the e2e scripts against it with `--base http://localhost:<port>`
(raise `RATE_LIMIT_LOGIN_PER_MINUTE` for test runs: every test login comes from one IP).

See `docs/architecture/local-first-architecture.md` for the offline (LAN) operation model and Cloud
synchronization (roles, check-out / check-in, conflicts, operations checklist).

## UAT environment

Separate Docker project on the LAN (port from `HTTP_PORT` in `deploy/.env.uat`, not committed):

```powershell
docker compose -p amos-uat -f deploy/docker-compose.local.yml --env-file deploy/.env.uat up -d --build
python -I deploy/uat/seed_uat.py --base http://localhost --admin-user admin --admin-password <pw> --accounts-out .local/uat-accounts.md
```

Test scenarios for business testers: `docs/testing/uat-guide.md`.

## Cloud synchronization (development)

`Sync:Role` selects `Standalone` (default), `Cloud` or `Local`. To try it on one machine:

1. Start the Cloud: launch configuration `backend-cloud` in `.claude/launch.json` (database `AMOS_Dev`, port 5080).
2. As Admin on Cloud: Synchronization Management → Register Local Server → keep the node id and key (shown once).
3. Start a Local Server on an empty database (e.g. `AMOS_Local`, port 5081) with environment variables
   `Sync__Role=Local`, `Sync__NodeId`, `Sync__NodeKey`, `Sync__CloudUrl` and its own `Storage__Root`.
   It downloads the Cloud snapshot; log in with a Cloud account and check out a tournament.

End-to-end test (Local must point `Sync__CloudUrl` at the test's switchable proxy, default `http://127.0.0.1:5090`):

```powershell
python -I tests/e2e/smoke_cloud_sync.py --admin-user admin --admin-password <pw> --node-id <id> --node-key <key>
```
