"""
Seeds a fresh AMOS UAT environment through the public HTTP API (no direct database access).

Creates: role accounts (Referee Lead, 2 Referees, 2 OBS, 4 Team accounts) with random passwords, a tournament with one
season, 4 teams x 6 players on the season roster, referee assignments, two scheduled matches (BO3 and BO1), and runs
Hero Synchronization (needs Internet once). Device registration is NOT seeded: it must be done in each Strategy Room
browser (see docs/testing/uat-guide.md).

Usage (from the repository root, after `docker compose ... up`):
  python -I deploy/uat/seed_uat.py --base http://localhost --admin-user admin --admin-password <pw> \
         --accounts-out .local/uat-accounts.md
The generated passwords are written ONLY to --accounts-out (keep it outside source control). Idempotency: run once on
an empty UAT database; a second run creates a second, separately-coded tournament.
"""
import argparse
import json
import secrets
import sys
import time
import urllib.error
import urllib.request


class Api:
    def __init__(self, base, token=None):
        self.base, self.token = base.rstrip("/"), token

    def call(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if self.token:
            req.add_header("Authorization", "Bearer " + self.token)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            raise SystemExit(f"{method} {path} -> {e.code}: {e.read()[:300]!r}")
        return json.loads(raw) if raw else None

    def get(self, p): return self.call("GET", p)
    def post(self, p, b=None): return self.call("POST", p, {} if b is None else b)


def password():
    return "Uat" + secrets.token_urlsafe(7).replace("-", "x").replace("_", "y") + "9"


TEAMS = [("PHX", "UAT Phoenix"), ("TGR", "UAT Tiger"), ("DRG", "UAT Dragon"), ("FLC", "UAT Falcon")]
POSITIONS = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    ap.add_argument("--accounts-out", required=True)
    ap.add_argument("--skip-hero-sync", action="store_true")
    a = ap.parse_args()

    res = Api(a.base).post("/api/auth/login", {"userName": a.admin_user, "password": a.admin_password})
    admin = Api(a.base, res["accessToken"])
    tag = secrets.token_hex(2).upper()

    if not a.skip_hero_sync:
        print("Hero synchronization ...")
        heroes = admin.get("/api/heroes")
        if len(heroes) < 30:
            run = admin.post("/api/admin/hero-sync/runs", {})
            while (r := admin.get(f"/api/admin/hero-sync/runs/{run['runId']}"))["status"] in ("Running", "Pending", "Queued"):
                time.sleep(5)
            print(f"  {r['status']}: created {r.get('created')}, failed {r.get('failed')}")
        else:
            print(f"  already {len(heroes)} heroes")

    accounts = []

    def user(name, display, role):
        pw = password()
        u = admin.post("/api/admin/users", {"userName": name, "displayName": display, "password": pw, "roles": [role], "preferredLanguage": "vi"})
        accounts.append((role, name, pw, display))
        return u

    print("Accounts ...")
    user(f"lead{tag.lower()}", "Trưởng trọng tài UAT", "RefereeLead")
    ref1 = user(f"ref1{tag.lower()}", "Trọng tài 1 UAT", "Referee")
    ref2 = user(f"ref2{tag.lower()}", "Trọng tài 2 UAT", "Referee")
    user(f"obs1{tag.lower()}", "OBS 1 UAT", "OBS")
    user(f"obs2{tag.lower()}", "OBS 2 UAT", "OBS")
    team_users = {code: user(f"team{code.lower()}{tag.lower()}", f"Tài khoản {name}", "Team") for code, name in TEAMS}

    print("Tournament ...")
    t = admin.post("/api/tournaments", {"code": f"UAT{tag}", "name": f"UAT Championship {tag}", "shortName": f"UAT{tag}",
                                        "description": "Giải thử nghiệm nghiệm thu (UAT)", "status": "Active"})
    season = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "Mùa 1", "startDate": None, "endDate": None,
                                                                 "status": "Active", "managementMode": "Manual"})
    teams = {}
    for code, name in TEAMS:
        team = admin.post("/api/teams", {"code": f"{code}{tag}", "fullName": name, "shortName": code, "countryRegion": "VN",
                                         "description": None, "status": "Active", "accountUserId": team_users[code]["id"]})
        teams[code] = team
        admin.post(f"/api/seasons/{season['id']}/teams", {"teamId": team["id"], "seed": None})
        for i in range(6):
            p = admin.post("/api/players", {"fullName": f"{name} Player {i + 1}", "inGameName": f"{code}{tag}P{i + 1}", "dateOfBirth": None,
                                            "nationality": "VN", "primaryPosition": POSITIONS[i % 5], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{season['id']}/roster", {"teamId": team["id"], "playerId": p["id"], "memberType": "Player" if i < 5 else "Substitute"})
    for r in (ref1, ref2):
        admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": r["id"]})

    print("Matches ...")
    matches = []
    for order, (ta, tb, bo) in enumerate([("PHX", "TGR", 3), ("DRG", "FLC", 1)], start=1):
        m = admin.post("/api/matches", {"seasonId": season["id"], "teamAId": teams[ta]["id"], "teamBId": teams[tb]["id"], "bestOf": bo,
                                        "stageId": None, "groupId": None, "round": 1, "scheduledStartTime": None, "matchOrder": order,
                                        "code": None, "bracketPosition": None, "assignedRefereeId": ref1["id"], "description": f"Trận UAT {order}",
                                        "kind": "Regular", "settings": None})
        matches.append((m, ta, tb, bo))

    lines = [f"# UAT accounts – tournament {t['name']} ({a.base})", "",
             "Generated by deploy/uat/seed_uat.py. Keep this file private.", "",
             "| Role | User | Password | Display name |", "|---|---|---|---|"]
    lines += [f"| {r} | `{u}` | `{p}` | {d} |" for r, u, p, d in accounts]
    lines += ["", "| Match | Teams | Best of |", "|---|---|---|"]
    lines += [f"| {m.get('code') or m['id']} | {ta} vs {tb} | BO{bo} |" for m, ta, tb, bo in matches]
    with open(a.accounts_out, "a", encoding="utf-8") as f:
        f.write("\n" + "\n".join(lines) + "\n")
    print(f"Done: tournament {t['name']}, {len(accounts)} accounts written to {a.accounts_out}")


if __name__ == "__main__":
    sys.exit(main())
