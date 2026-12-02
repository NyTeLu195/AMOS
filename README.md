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

See `docs/architecture/local-first-architecture.md` for the offline (LAN) operation model and the Cloud
synchronization design.
