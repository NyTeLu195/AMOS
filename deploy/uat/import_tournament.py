"""
Creates a whole tournament from a JSON spec through the public HTTP API (no direct database access).

Spec (see docs/testing/uat-guide.md, section AIC 2026): tournament, season, season settings override (Best Of, Global
Ban/Pick, deciding-game rules), tournament-disabled heroes (matched by name), teams with players (substitutes marked,
team tag removed from in-game names, optional logo file) and staff (Coach / AssistantCoach / TeamManager roster members),
stages with settings override and competition settings (Swiss first-to-N + decisive Best Of, bracket Best Of per
round, qualification), and optionally the first Swiss round with kick-off times.

Optional: one Team account per team (--team-accounts, random passwords written only to --accounts-out) and referee
assignment by user name (--referees).

Usage:
  python -I deploy/uat/import_tournament.py --base http://localhost:55555 --admin-user admin --admin-password <pw> \
         --spec .local/aic2026.json --accounts-out .local/uat-accounts.md --team-accounts --referees ref1xxxx,ref2xxxx
Run once per environment: tournament, team and player codes must be unique.
"""
import argparse
import json
import os
import secrets
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

REASON = "Tournament import"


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
            raise SystemExit(f"{method} {path} -> {e.code}: {e.read()[:400]!r}")
        return json.loads(raw) if raw else None

    def get(self, p): return self.call("GET", p)
    def post(self, p, b=None): return self.call("POST", p, {} if b is None else b)
    def put(self, p, b): return self.call("PUT", p, b)


def norm(text):
    text = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()
    return "".join(c for c in text if c.isalnum())


def find_hero(heroes, name):
    wanted = norm(name)
    names = lambda h: [h.get("defaultName")] + [n.get("name") for n in h.get("localizedNames") or []]
    exact = [h for h in heroes if any(norm(n) == wanted for n in names(h))]
    if len(exact) == 1:
        return exact[0]
    # Spelling variants (e.g. Volkart / Volkath): same first 5 letters.
    close = [h for h in heroes if any(norm(n)[:5] == wanted[:5] for n in names(h) if n)]
    if len(close) == 1:
        return close[0]
    raise SystemExit(f"Hero '{name}' not found unambiguously; candidates: {[h['defaultName'] for h in close or exact]}")


def upload_logo(api, team_id, path):
    data = open(path, "rb").read()
    boundary = "----amos" + secrets.token_hex(8)
    head = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{os.path.basename(path)}\"\r\n"
            "Content-Type: application/octet-stream\r\n\r\n")
    body = head.encode() + data + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"{api.base}/api/teams/{team_id}/logo", data=body, method="POST")
    req.add_header("Authorization", "Bearer " + api.token)
    req.add_header("Content-Type", f"multipart/form-data; boundary={boundary}")
    with urllib.request.urlopen(req, timeout=60) as r:
        r.read()


def strip_tag(name, tag):
    """In-game names are stored without the team tag ("SGP Nolan" -> "Nolan")."""
    return name[len(tag) + 1:] if name.upper().startswith(tag.upper() + " ") else name


def password():
    return "Aic" + secrets.token_urlsafe(8).replace("-", "x").replace("_", "y") + "9"


def utc(iso):
    return datetime.fromisoformat(iso).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    ap.add_argument("--spec", required=True)
    ap.add_argument("--accounts-out", required=True)
    ap.add_argument("--team-accounts", action="store_true")
    ap.add_argument("--referees", default="")
    a = ap.parse_args()
    spec = json.load(open(a.spec, encoding="utf-8"))
    res = Api(a.base).post("/api/auth/login", {"userName": a.admin_user, "password": a.admin_password})
    api = Api(a.base, res["accessToken"])

    heroes = api.get("/api/heroes")
    if len(heroes) < 30:
        raise SystemExit("Hero catalog is empty: run Hero Synchronization first")

    t = spec["tournament"]
    print(f"Tournament {t['name']}")
    tournament = api.post("/api/tournaments", {"code": t["code"], "name": t["name"], "shortName": t.get("shortName"),
                                               "description": t.get("description"), "status": "Active"})
    tid = tournament["id"]
    s = spec["season"]
    season = api.post(f"/api/tournaments/{tid}/seasons", {"code": s["code"], "name": s["name"], "startDate": None, "endDate": None,
                                                          "status": "Active", "managementMode": "Manual"})
    sid = season["id"]
    if spec.get("seasonSettings"):
        api.put(f"/api/seasons/{sid}/settings", {"settings": spec["seasonSettings"], "reason": REASON})
        print("  season settings:", json.dumps(spec["seasonSettings"], ensure_ascii=False))

    disabled = [find_hero(heroes, n) for n in spec.get("disabledHeroes", [])]
    if disabled:
        api.put(f"/api/tournaments/{tid}/heroes", {"heroIds": [h["id"] for h in disabled], "enabled": False, "reason": REASON})
        print("  disabled heroes:", ", ".join(h["defaultName"] for h in disabled))

    accounts, teams = [], {}
    for team in spec["teams"]:
        account_id = None
        if a.team_accounts:
            pw = password()
            user = api.post("/api/admin/users", {"userName": f"{t['code'].lower()}_{team['code'].lower()}", "displayName": team["fullName"],
                                                 "password": pw, "roles": ["Team"], "preferredLanguage": "vi"})
            account_id = user["id"]
            accounts.append(("Team", user["userName"], pw, team["fullName"]))
        created = api.post("/api/teams", {"code": f"{t['code']}-{team['code']}", "fullName": team["fullName"], "shortName": team["shortName"],
                                          "countryRegion": team.get("countryRegion"), "description": None, "status": "Active",
                                          "accountUserId": account_id})
        teams[team["code"]] = created
        if team.get("logoFile"):
            # Relative to the spec file. The server validates the image (magic bytes, size).
            upload_logo(api, created["id"], os.path.join(os.path.dirname(os.path.abspath(a.spec)), team["logoFile"]))
        api.post(f"/api/seasons/{sid}/teams", {"teamId": created["id"], "seed": team.get("seed")})
        members = [(p, "Substitute" if p.get("substitute") else "Player") for p in team["players"]]
        members += [(m, m["memberType"]) for m in team.get("staff", [])]  # Coach / AssistantCoach / TeamManager
        for p, member_type in members:
            name = strip_tag(p["inGameName"], team["code"])
            player = api.post("/api/players", {"fullName": p.get("fullName") or name, "inGameName": name, "dateOfBirth": None,
                                               "nationality": p.get("nationality"), "primaryPosition": p.get("position"), "secondaryPosition": None,
                                               "status": "Active"})
            # Registering a team-less player in the roster also records the "Join" transfer (current team).
            api.post(f"/api/seasons/{sid}/roster", {"teamId": created["id"], "playerId": player["id"], "memberType": member_type})
        print(f"  team {team['code']:4} {team['fullName']} ({len(team['players'])} players, {len(team.get('staff', []))} staff)")

    for name in filter(None, (x.strip() for x in a.referees.split(","))):
        found = [u for u in api.get(f"/api/admin/users?search={urllib.parse.quote(name)}&pageSize=50")["items"] if u["userName"] == name]
        if not found:
            raise SystemExit(f"Referee account {name} not found")
        api.post(f"/api/tournaments/{tid}/referees", {"userId": found[0]["id"]})
        print("  referee", name)

    stages = {}
    for st in spec.get("stages", []):
        stage = api.post(f"/api/seasons/{sid}/stages", {"name": st["name"], "type": st["type"], "order": st["order"]})
        stages[st["key"]] = stage
        if st.get("settings"):
            api.put(f"/api/stages/{stage['id']}/settings", {"settings": st["settings"], "reason": REASON})
        if st.get("competition"):
            c = dict(st["competition"])
            c["reason"] = REASON
            api.put(f"/api/competition/stages/{stage['id']}/settings", c)
        print(f"  stage {st['name']} ({st['type']}): {json.dumps(st.get('settings'))} {json.dumps(st.get('competition'))}")

    r1 = spec.get("swissRound1")
    matches = []
    if r1:
        stage = stages[r1["stage"]]
        pairings = [{"teamAId": teams[x[0]]["id"], "teamBId": teams[x[1]]["id"], "bestOf": None} for x in r1["pairings"]]
        result = api.post(f"/api/competition/stages/{stage['id']}/swiss/apply",
                          {"groupId": None, "round": r1["round"], "pairings": pairings, "byeTeamId": None, "allowRematches": False, "reason": REASON})
        for match_id, pairing in zip(result["matchIds"], r1["pairings"]):
            m = api.get(f"/api/matches/{match_id}")
            if len(pairing) > 2 and pairing[2]:
                body = {"seasonId": m["seasonId"], "teamAId": m["teamAId"], "teamBId": m["teamBId"], "bestOf": None, "stageId": m["stageId"],
                        "groupId": m["groupId"], "round": m["round"], "scheduledStartTime": utc(pairing[2]), "matchOrder": m["matchOrder"],
                        "code": m["code"], "bracketPosition": m["bracketPosition"], "assignedRefereeId": m["assignedRefereeId"],
                        "description": m["description"], "kind": m["kind"], "settings": m["settingsOverride"]}
                m = api.put(f"/api/matches/{match_id}", {"match": body, "reason": REASON})
            matches.append(m)
            print(f"  R{r1['round']} {m['code']} {m['teamAName']} vs {m['teamBName']} BO{m['bestOf']} {m['scheduledStartTime']}")

    if accounts:
        lines = [f"", f"# {t['name']} – team accounts ({a.base})", "", "| Role | User | Password | Team |", "|---|---|---|---|"]
        lines += [f"| {r} | `{u}` | `{p}` | {d} |" for r, u, p, d in accounts]
        with open(a.accounts_out, "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        print(f"{len(accounts)} team accounts written to {a.accounts_out}")
    print("Done:", tid)


if __name__ == "__main__":
    sys.exit(main())
