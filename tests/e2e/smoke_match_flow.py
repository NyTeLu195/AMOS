"""
End-to-end smoke test of the AMOS backend against a running instance (default http://localhost:5080).

Creates its own uniquely-suffixed users/tournament/teams, then runs a full BO3 match:
prepare -> start -> draft -> save -> end game -> team confirmations (password, side, substitution)
-> global ban/pick check -> next game -> end game -> end match -> forced logout of team sessions.

Usage: python -I tests/e2e/smoke_match_flow.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
Only uses the public HTTP API. Intended for development/test databases.
"""
import argparse
import json
import secrets
import sys
import urllib.error
import urllib.request

FAILURES = []


class Api:
    def __init__(self, base, token=None, device=None):
        self.base, self.token, self.device = base.rstrip("/"), token, device

    def call(self, method, path, body=None, expect=None):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if self.token:
            req.add_header("Authorization", "Bearer " + self.token)
        if self.device:
            req.add_header("X-Device-Id", self.device[0])
            req.add_header("X-Device-Secret", self.device[1])
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                status, raw = r.status, r.read()
        except urllib.error.HTTPError as e:
            status, raw = e.code, e.read()
        payload = json.loads(raw) if raw else None
        if expect is not None and status != expect:
            raise AssertionError(f"{method} {path} -> {status} (expected {expect}): {payload}")
        if expect is None and status >= 400:
            raise AssertionError(f"{method} {path} -> {status}: {payload}")
        return payload

    def get(self, p, **kw): return self.call("GET", p, **kw)
    def post(self, p, b=None, **kw): return self.call("POST", p, {} if b is None else b, **kw)
    def put(self, p, b, **kw): return self.call("PUT", p, b, **kw)


def check(cond, label):
    print(("  OK   " if cond else "  FAIL ") + label)
    if not cond:
        FAILURES.append(label)


def login(base, user, password, device=None):
    api = Api(base, device=device)
    res = api.post("/api/auth/login", {"userName": user, "password": password})
    return Api(base, res["accessToken"], device), res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3)
    pw = "Test" + secrets.token_urlsafe(8) + "9"

    admin, _ = login(a.base, a.admin_user, a.admin_password)
    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        # A previous run left an active match: finish it through the normal business flow (Forfeit penalty + End Match).
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": "Smoke test cleanup", "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)
        print("cleaned up leftover active match", leftover)
    print("Setup")
    heroes = [h for h in admin.get("/api/heroes") if h.get("status", "Active") == "Active"]
    check(len(heroes) >= 30, f"heroes available ({len(heroes)})")
    users = {}
    for name, role in [("ref", "Referee"), ("teama", "Team"), ("teamb", "Team"), ("obs", "OBS")]:
        users[name] = admin.post("/api/admin/users", {"userName": f"{name}_{sfx}", "displayName": f"{name} {sfx}", "password": pw, "roles": [role], "preferredLanguage": "vi"})
    devices = []
    for i in (1, 2):
        d = admin.post("/api/admin/devices", {"code": f"SR{i}-{sfx}", "name": f"Strategy Room {i} {sfx}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"], "assignedRoom": None, "approveImmediately": True})
        devices.append((d["device"]["id"], d["deviceSecret"]))

    t = admin.post("/api/tournaments", {"code": f"T{sfx}", "name": f"Smoke {sfx}", "shortName": None, "description": None, "status": "Active"})
    season = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "Season 1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    # This flow checks the §25.1 passwords: pin them on the test season whatever the System Default is.
    admin.put(f"/api/seasons/{season['id']}/settings", {"settings": {"teamConfirmationPassword": True, "overridePasswordConfirmation": True}, "reason": "e2e"})
    teams = {}
    for key in ("teama", "teamb"):
        teams[key] = admin.post("/api/teams", {"code": f"{key[-1].upper()}{sfx}", "fullName": f"Team {key} {sfx}", "shortName": f"{key[-1].upper()}{sfx[:3]}", "countryRegion": "VN", "description": None, "status": "Active", "accountUserId": users[key]["id"]})
        admin.post(f"/api/seasons/{season['id']}/teams", {"teamId": teams[key]["id"], "seed": None})
    positions = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
    players = {k: [] for k in teams}
    for key in teams:
        for i in range(6):
            p = admin.post("/api/players", {"fullName": f"P{i} {key} {sfx}", "inGameName": f"{key}{i}{sfx}", "dateOfBirth": None, "nationality": "VN", "primaryPosition": positions[i % 5], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{season['id']}/roster", {"teamId": teams[key]["id"], "playerId": p["id"], "memberType": "Player" if i < 5 else "Substitute"})
            players[key].append(p["id"])
    first = admin.get(f"/api/players/{players['teama'][0]}")
    check(first["currentTeamId"] == teams["teama"]["id"], "player registered in the roster joined the team (current team, Join transfer)")
    coach = admin.post("/api/players", {"fullName": f"Coach {sfx}", "inGameName": f"coach{sfx}", "dateOfBirth": None, "nationality": "VN", "primaryPosition": None, "secondaryPosition": None, "status": "Active"})
    admin.post(f"/api/seasons/{season['id']}/roster", {"teamId": teams["teama"]["id"], "playerId": coach["id"], "memberType": "Coach"})
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    settings = {"bestOf": 3, "globalBanPickEnabled": True}
    match = admin.post("/api/matches", {"seasonId": season["id"], "teamAId": teams["teama"]["id"], "teamBId": teams["teamb"]["id"], "bestOf": 3, "stageId": None, "groupId": None, "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None, "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": settings})
    check(match["bestOf"] == 3, "match scheduled BO3 without stage/group (§9)")

    ref, _ = login(a.base, users["ref"]["userName"], pw)
    obs, _ = login(a.base, users["obs"]["userName"], pw)
    print("Device policy")
    Api(a.base).post("/api/auth/login", {"userName": users["teama"]["userName"], "password": pw}, expect=403)
    check(True, "team login without registered device rejected (§18.3)")
    team_a, _ = login(a.base, users["teama"]["userName"], pw, devices[0])
    team_b, _ = login(a.base, users["teamb"]["userName"], pw, devices[1])

    lineup = lambda key: [{"position": positions[i], "playerId": players[key][i]} for i in range(5)]
    rosters = admin.get(f"/api/matches/{match['id']}/rosters")
    coach_row = [p for r in rosters for p in r["players"] if p["playerId"] == coach["id"]]
    check(coach_row and not coach_row[0]["isEligible"], "coach in the roster is not eligible for a starting lineup (§12.1)")
    bad = [{"position": positions[i], "playerId": players["teama"][i]} for i in range(4)] + [{"position": positions[4], "playerId": coach["id"]}]
    r = admin.call("POST", f"/api/matches/{match['id']}/prepare", {"teamASide": "Blue", "teamALineup": bad, "teamBLineup": lineup("teamb")}, expect=422)
    check(r is not None and r.get("code", "").startswith(("LINEUP", "MATCH_LINEUP", "PLAYER")), f"lineup with a coach rejected ({r and r.get('code')})")
    print("Prepare / start")
    ref.post(f"/api/matches/{match['id']}/prepare", {"teamASide": "Blue", "teamALineup": lineup("teama"), "teamBLineup": lineup("teamb")}, expect=204)
    ref.post(f"/api/matches/{match['id']}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    check(team_a.get("/api/matches/current")["matchId"] == match["id"], "team A sees its active match (§17.1)")
    other = admin.post("/api/matches", {"seasonId": season["id"], "teamAId": teams["teamb"]["id"], "teamBId": teams["teama"]["id"], "bestOf": 1, "stageId": None, "groupId": None, "round": 2, "scheduledStartTime": None, "matchOrder": 2, "code": None, "bracketPosition": None, "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": None})
    # A match can be prepared while another is open (ADR-049), but a team never sits in two open matches.
    r = ref.post(f"/api/matches/{other['id']}/prepare", {"teamASide": "Blue", "teamALineup": lineup("teamb"), "teamBLineup": lineup("teama")}, expect=422)
    check(r["code"] == "MATCH_TEAM_IN_ANOTHER_MATCH", "team already in an open match cannot be prepared again (ADR-049)")
    r = ref.post(f"/api/matches/{match['id']}/start", {"force": False, "reason": None}, expect=422)
    check(r["code"] == "MATCH_TEAMS_NOT_JOINED", "start requires both teams joined")
    ref.post(f"/api/matches/{match['id']}/start", {"force": True, "reason": "Smoke test: no SignalR clients"}, expect=204)

    hero_ids = [h["id"] for h in heroes]

    used_all = set()

    def play_game(winner_key, forbidden_for_a=None):
        live = ref.get(f"/api/matches/{match['id']}/live")
        attempt_id = live["currentAttemptId"]
        attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
        pool = [h for h in hero_ids if h not in used_all]
        picks_a = []
        for slot in attempt["draft"]:
            if slot["status"] == "Forfeited":
                continue
            hero = pool.pop(0)
            used_all.add(hero)
            ref.put(f"/api/attempts/{attempt_id}/draft/slots/{slot['actionOrder']}", {"heroId": hero, "playerId": None})
            if slot["actionType"] == "Pick" and slot["teamId"] == teams["teama"]["id"]:
                picks_a.append(hero)
        if forbidden_for_a:
            pick_a = next(s for s in attempt["draft"] if s["actionType"] == "Pick" and s["teamId"] == teams["teama"]["id"])
            r = ref.call("PUT", f"/api/attempts/{attempt_id}/draft/slots/{pick_a['actionOrder']}", {"heroId": forbidden_for_a[0], "playerId": None}, expect=422)
            check(r["code"] == "DRAFT_HERO_GLOBAL_BAN_PICK_USED", "Global Ban/Pick blocks team A re-picking its hero (§21)")
            pick_b = next(s for s in attempt["draft"] if s["actionType"] == "Pick" and s["teamId"] == teams["teamb"]["id"])
            current_b = [x for x in ref.get(f"/api/matches/{match['id']}/live")["games"][-1]["attempts"][-1]["draft"] if x["actionOrder"] == pick_b["actionOrder"]][0]["heroId"]
            ref.put(f"/api/attempts/{attempt_id}/draft/slots/{pick_b['actionOrder']}", {"heroId": forbidden_for_a[0], "playerId": None})
            check(True, "opponent may pick that hero (§21)")
            ref.put(f"/api/attempts/{attempt_id}/draft/slots/{pick_b['actionOrder']}", {"heroId": current_b, "playerId": None})
        ref.post(f"/api/attempts/{attempt_id}/draft/save", expect=204)
        obs_live = obs.get(f"/api/matches/{match['id']}/live")
        obs_draft = [x for g in obs_live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]["draft"]
        check(all(s["heroId"] for s in obs_draft if s["actionType"] == "Pick"), "OBS sees saved (non-hidden) draft")
        game_id = live["currentGameId"]
        ref.post(f"/api/games/{game_id}/end", {"winnerTeamId": teams[winner_key]["id"], "durationSeconds": 900, "teams": None, "players": None, "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)
        return picks_a

    print("Game 1")
    picks_a = play_game("teama")
    live = team_b.get(f"/api/matches/{match['id']}/live")
    window = live["confirmation"]
    check(window is not None and window["status"] == "Open", "confirmation window opened after game 1 (§23.2)")
    tb = [x for x in window["teams"] if x["teamId"] == teams["teamb"]["id"]][0]
    check(tb["canChooseSide"], "loser (team B) may choose side (§24)")
    r = team_b.post(f"/api/confirmations/{window['id']}/confirm", {"password": "wrong-password1", "side": "Blue", "lineup": lineup("teamb")}, expect=422)
    check(r["code"] == "AUTH_PASSWORD_INCORRECT", "confirm requires correct password (§25.1)")
    team_b.put(f"/api/confirmations/{window['id']}/selection", {"side": "Blue", "lineup": lineup("teamb")}, expect=204)
    a_view = team_a.get(f"/api/matches/{match['id']}/live")["confirmation"]
    check(all(x["pendingSide"] is None for x in a_view["teams"] if x["teamId"] == teams["teamb"]["id"]), "team A cannot see team B's unconfirmed selection (§25.2)")
    r = team_a.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": "Red", "lineup": lineup("teama")}, expect=422)
    check(r["code"] == "CONFIRMATION_SIDE_NOT_ALLOWED", "winner cannot choose side (§24)")
    team_b.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": "Blue", "lineup": lineup("teamb")}, expect=204)
    r = team_b.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": "Blue", "lineup": lineup("teamb")}, expect=409)
    check(r["code"] == "CONFIRMATION_ALREADY_CONFIRMED", "second confirm does not overwrite (§25.3)")
    subbed = lineup("teama")
    subbed[4] = {"position": "Support", "playerId": players["teama"][5]}
    team_a.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": None, "lineup": subbed}, expect=204)
    live = ref.get(f"/api/matches/{match['id']}/live")
    check(live["confirmation"]["status"] == "Closed", "window closes when both confirmed (§26)")
    g2 = live["games"][-1]
    check(g2["blueTeamId"] == teams["teamb"]["id"], "team B on Blue side for game 2")

    print("Opponent acknowledges side / lineup changes")
    def pending_ack(api, key):
        items = api.get("/api/notifications?page=1&pageSize=50")["items"]
        return [n for n in items if n["matchId"] == match["id"] and n["messageKey"] == key and n["requiresAcknowledgement"] and not n["acknowledgedAt"]]
    side_a = pending_ack(team_a, "notifications.sides.changed")
    check(len(side_a) == 1 and side_a[0]["parameters"]["teamId"] == teams["teamb"]["id"] and side_a[0]["parameters"]["side"] == "Blue"
          and side_a[0]["parameters"]["blueTeamName"] and side_a[0]["parameters"]["redTeamName"],
          "team A must acknowledge team B's side change")
    check(not pending_ack(team_b, "notifications.sides.changed"), "the team that changed side gets no acknowledgement request")
    sub_b = pending_ack(team_b, "notifications.lineup.substituted")
    check(len(sub_b) == 1 and sub_b[0]["parameters"]["changes"][0]["position"] == "Support" and sub_b[0]["parameters"]["changes"][0]["playerIn"],
          "team B must acknowledge team A's substitution (with the player change)")
    team_a.post(f"/api/notifications/{side_a[0]['id']}/acknowledge", expect=204)
    team_b.post(f"/api/notifications/{sub_b[0]['id']}/acknowledge", expect=204)
    check(not pending_ack(team_a, "notifications.sides.changed"), "team A acknowledgement recorded")
    acks = ref.get(f"/api/notifications/acknowledgements?matchId={match['id']}")
    side_status = [x for x in acks if x["notificationId"] == side_a[0]["id"]][0]
    team_a_user = users["teama"]["id"]
    check(any(r["userId"] == team_a_user and r["state"] == "Acknowledged" for r in side_status["recipients"]),
          "referee sees the opposing team's acknowledgement")
    ref.post(f"/api/matches/{match['id']}/next-game", expect=200)
    live = ref.get(f"/api/matches/{match['id']}/live")
    check(live["substitutions"].get(teams["teama"]["id"]) == 1, "one substitution counted when game 2 starts (§24.1)")

    print("Game 2")
    play_game("teama", forbidden_for_a=picks_a)
    live = ref.get(f"/api/matches/{match['id']}/live")
    check(live["match"]["status"] == "PendingFinalization", "match pending finalization at 2-0 (§23.2)")
    check(live["confirmation"]["status"] == "Closed" or live["confirmation"]["gameId"] != live["games"][-1]["id"], "no new confirmation window after the deciding win")
    ref.post(f"/api/matches/{match['id']}/end", expect=204)
    r = team_a.get("/api/auth/me", expect=401)
    check(r is not None and r["code"] in ("AUTH_SESSION_REVOKED", "AUTH_UNAUTHORIZED"), "team sessions force-logged-out at End Match (§35)")
    summary = admin.get(f"/api/matches/{match['id']}")
    check(summary["status"] == "Completed" and summary["teamAScore"] == 2 and summary["teamBScore"] == 0, "official result 2-0 completed")
    audit = admin.get(f"/api/audit?matchId={match['id']}&pageSize=500")
    actions = {x["action"] for x in audit["items"]}
    for act in ["Match.Preparation", "Match.ForceStart", "Draft.Save", "Team.Confirmation", "Game.Result", "Match.Completion"]:
        check(act in actions, f"audit contains {act}")

    print("\nRESULT:", "PASS" if not FAILURES else f"FAIL ({len(FAILURES)})")
    for f in FAILURES:
        print(" -", f)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
