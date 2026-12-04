"""
Team confirmation without password (ADR-043): with settings.teamConfirmationPassword = false the teams Confirm side /
lineup between games without re-entering their password; the default (true) keeps §25.1 – covered by smoke_match_flow.

Usage: python -I tests/e2e/smoke_team_confirmation_password.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
"""
import argparse
import os
import secrets
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_match_flow import Api, check, login, FAILURES  # noqa: E402

POSITIONS = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3)
    pw = "Test" + secrets.token_urlsafe(8) + "9"
    R = "Team confirmation password test"
    admin, _ = login(a.base, a.admin_user, a.admin_password)

    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": R, "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    print("Setup")
    users = {}
    for name, role in [("ref", "Referee"), ("teama", "Team"), ("teamb", "Team")]:
        users[name] = admin.post("/api/admin/users", {"userName": f"p{name}_{sfx}", "displayName": f"{name} {sfx}", "password": pw, "roles": [role], "preferredLanguage": "vi"})
    devices = []
    for i in (1, 2):
        d = admin.post("/api/admin/devices", {"code": f"PW{i}-{sfx}", "name": f"Room {i} {sfx}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"],
                                              "assignedRoom": None, "approveImmediately": True})
        devices.append((d["device"]["id"], d["deviceSecret"]))
    t = admin.post("/api/tournaments", {"code": f"PW{sfx}", "name": f"Pw {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    # Turned off at season level, like the UAT season configuration.
    admin.put(f"/api/seasons/{s['id']}/settings", {"settings": {"teamConfirmationPassword": False, "overridePasswordConfirmation": True}, "reason": R})
    eff = admin.get(f"/api/seasons/{s['id']}/effective-settings")
    check(eff["teamConfirmationPassword"] is False, "season effective settings: team confirmation password off")
    teams, players = {}, {}
    for key in ("teama", "teamb"):
        team = admin.post("/api/teams", {"code": f"P{key[-1].upper()}{sfx}", "fullName": f"Pw {key} {sfx}", "shortName": f"P{key[-1].upper()}{sfx[:3]}",
                                         "countryRegion": "VN", "description": None, "status": "Active", "accountUserId": users[key]["id"]})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": team["id"], "seed": None})
        players[key] = []
        for i in range(5):
            p = admin.post("/api/players", {"fullName": f"P{i}{key}{sfx}", "inGameName": f"p{key}{i}{sfx}", "dateOfBirth": None, "nationality": "VN",
                                            "primaryPosition": POSITIONS[i], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": team["id"], "playerId": p["id"], "memberType": "Player"})
            players[key].append(p["id"])
        teams[key] = team["id"]
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    match = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams["teama"], "teamBId": teams["teamb"], "bestOf": 3, "stageId": None,
                                        "groupId": None, "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None,
                                        "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": None})
    mid = match["id"]
    ref, _ = login(a.base, users["ref"]["userName"], pw)
    team_a, _ = login(a.base, users["teama"]["userName"], pw, devices[0])
    team_b, _ = login(a.base, users["teamb"]["userName"], pw, devices[1])
    lineup = lambda key: [{"position": POSITIONS[i], "playerId": players[key][i]} for i in range(5)]

    planned = admin.get(f"/api/matches/{mid}/live")["settings"]
    check(planned["teamConfirmationPassword"] is False and planned["overridePasswordConfirmation"] is True,
          "season setting inherited by the match (override password is a separate setting)")

    print("Play game 1")
    ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lineup("teama"), "teamBLineup": lineup("teamb")}, expect=204)
    ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": R}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    attempt_id = live["currentAttemptId"]
    attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
    heroes = [h["id"] for h in admin.get("/api/heroes")][:len(attempt["draft"])]
    for slot, hero in zip(attempt["draft"], heroes):
        ref.put(f"/api/attempts/{attempt_id}/draft/slots/{slot['actionOrder']}", {"heroId": hero, "playerId": None})
    ref.post(f"/api/attempts/{attempt_id}/draft/save", expect=204)
    ref.post(f"/api/games/{live['currentGameId']}/end", {"winnerTeamId": teams["teama"], "durationSeconds": 900, "teams": None, "players": None,
             "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Confirm without password")
    tl = team_b.get(f"/api/matches/{mid}/live")
    check(tl["settings"]["teamConfirmationPassword"] is False, "team sees teamConfirmationPassword = false in the snapshot")
    window = tl["confirmation"]
    team_b.post(f"/api/confirmations/{window['id']}/confirm", {"password": None, "side": "Blue", "lineup": lineup("teamb")}, expect=204)
    check(True, "team B confirmed with no password")
    team_a.post(f"/api/confirmations/{window['id']}/confirm", {"side": None, "lineup": lineup("teama")}, expect=204)
    check(True, "team A confirmed with the password omitted")
    live = ref.get(f"/api/matches/{mid}/live")
    check(live["confirmation"]["status"] == "Closed" and live["games"][-1]["blueTeamId"] == teams["teamb"],
          "window closed; team B on Blue for game 2")

    # cleanup: finish the match through the normal business flow
    admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team", "targetId": teams["teamb"],
               "scope": "Match", "parameters": {"matchId": mid}, "reason": R, "effectiveAt": None, "expiredAt": None})
    admin.post(f"/api/matches/{mid}/end", expect=None)

    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s)")
        for f in FAILURES:
            print("  -", f)
        sys.exit(1)
    print("RESULT: PASS")


if __name__ == "__main__":
    main()
