"""
OBS notifications (ADR-044): OBS accounts only get match start / end, side selection and substitutions, with the
detail they need (which team is Blue / Red, who replaced whom at which position). Game start / end, team
confirmations, timers… are not sent to OBS.

Usage: python -I tests/e2e/smoke_obs_notifications.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
"""
import argparse
import os
import secrets
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_match_flow import Api, check, login, FAILURES  # noqa: E402,F401

POSITIONS = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
OBS_CATEGORIES = {"MatchStart", "MatchCompletion", "SideSelection", "Substitution"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3)
    pw = "Test" + secrets.token_urlsafe(8) + "9"
    R = "OBS notification test"
    admin, _ = login(a.base, a.admin_user, a.admin_password)

    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": R, "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    print("Setup")
    users = {}
    for name, role in [("ref", "Referee"), ("obs", "OBS"), ("teama", "Team"), ("teamb", "Team")]:
        users[name] = admin.post("/api/admin/users", {"userName": f"o{name}_{sfx}", "displayName": f"{name} {sfx}", "password": pw, "roles": [role], "preferredLanguage": "vi"})
    devices = []
    for i in (1, 2):
        d = admin.post("/api/admin/devices", {"code": f"ON{i}-{sfx}", "name": f"Room {i} {sfx}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"],
                                              "assignedRoom": None, "approveImmediately": True})
        devices.append((d["device"]["id"], d["deviceSecret"]))
    t = admin.post("/api/tournaments", {"code": f"ON{sfx}", "name": f"Obs {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams, players, short = {}, {}, {}
    for key in ("teama", "teamb"):
        short[key] = f"O{key[-1].upper()}{sfx[:3]}"
        team = admin.post("/api/teams", {"code": f"O{key[-1].upper()}{sfx}", "fullName": f"Obs {key} {sfx}", "shortName": short[key],
                                         "countryRegion": "VN", "description": None, "status": "Active", "accountUserId": users[key]["id"]})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": team["id"], "seed": None})
        players[key] = []
        for i in range(6):
            p = admin.post("/api/players", {"fullName": f"O{i}{key}{sfx}", "inGameName": f"o{key}{i}{sfx}", "dateOfBirth": None, "nationality": "VN",
                                            "primaryPosition": POSITIONS[i % 5], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": team["id"], "playerId": p["id"], "memberType": "Player"})
            players[key].append(p["id"])
        teams[key] = team["id"]
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    match = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams["teama"], "teamBId": teams["teamb"], "bestOf": 3, "stageId": None,
                                        "groupId": None, "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None,
                                        "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": None})
    mid = match["id"]
    ref, _ = login(a.base, users["ref"]["userName"], pw)
    obs, _ = login(a.base, users["obs"]["userName"], pw)
    team_a, _ = login(a.base, users["teama"]["userName"], pw, devices[0])
    team_b, _ = login(a.base, users["teamb"]["userName"], pw, devices[1])
    lineup = lambda key: [{"position": POSITIONS[i], "playerId": players[key][i]} for i in range(5)]

    def obs_items():
        return [n for n in obs.get("/api/notifications?page=1&pageSize=100")["items"] if n["matchId"] == mid]

    print("Start: game 1 sides in the start notification")
    ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lineup("teama"), "teamBLineup": lineup("teamb")}, expect=204)
    ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": R}, expect=204)
    started = [n for n in obs_items() if n["messageKey"] == "notifications.match.started"]
    check(len(started) == 1 and started[0]["parameters"]["blueTeamName"] == short["teama"] and started[0]["parameters"]["redTeamName"] == short["teamb"],
          "OBS: match started with Blue / Red teams")
    live = ref.get(f"/api/matches/{mid}/live")
    attempt_id = live["currentAttemptId"]
    attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
    heroes = [h["id"] for h in admin.get("/api/heroes")][:len(attempt["draft"])]
    for slot, hero in zip(attempt["draft"], heroes):
        ref.put(f"/api/attempts/{attempt_id}/draft/slots/{slot['actionOrder']}", {"heroId": hero, "playerId": None})
    ref.post(f"/api/attempts/{attempt_id}/draft/save", expect=204)
    ref.post(f"/api/games/{live['currentGameId']}/end", {"winnerTeamId": teams["teama"], "durationSeconds": 900, "teams": None, "players": None,
             "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Confirm: team B keeps Red, team A substitutes")
    window = team_b.get(f"/api/matches/{mid}/live")["confirmation"]
    team_b.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": "Red", "lineup": lineup("teamb")}, expect=204)
    subbed = lineup("teama")
    subbed[1] = {"position": "Jungle", "playerId": players["teama"][5]}
    team_a.post(f"/api/confirmations/{window['id']}/confirm", {"password": pw, "side": None, "lineup": subbed}, expect=204)

    items = obs_items()
    chosen = [n for n in items if n["messageKey"] == "notifications.sides.chosen"]
    check(len(chosen) == 1 and chosen[0]["parameters"]["teamId"] == teams["teamb"] and chosen[0]["parameters"]["side"] == "Red"
          and chosen[0]["parameters"]["blueTeamName"] == short["teama"] and chosen[0]["parameters"]["redTeamName"] == short["teamb"],
          "OBS: side choice kept (team B Red) with Blue / Red teams")
    check(len(chosen) == 1 and chosen[0]["requiresAcknowledgement"], "OBS must acknowledge a kept side too")
    opp = [n for n in team_a.get("/api/notifications?page=1&pageSize=50")["items"] if n["matchId"] == mid and n["messageKey"] == "notifications.sides.chosen"]
    check(len(opp) == 1 and opp[0]["requiresAcknowledgement"] and opp[0]["parameters"]["side"] == "Red",
          "opponent (team A) is notified of the kept side and must acknowledge it")
    check(not [n for n in team_b.get("/api/notifications?page=1&pageSize=50")["items"] if n["matchId"] == mid and n["messageKey"].startswith("notifications.sides.")],
          "the choosing team gets no side notification")
    sub = [n for n in items if n["messageKey"] == "notifications.lineup.substituted"]
    ch = sub[0]["parameters"]["changes"] if sub else []
    check(len(sub) == 1 and sub[0]["requiresAcknowledgement"] and sub[0]["parameters"]["teamName"] == short["teama"]
          and len(ch) == 1 and ch[0]["position"] == "Jungle" and ch[0]["playerIn"] == f"oteama5{sfx}" and ch[0]["playerOut"] == f"oteama1{sfx}",
          "OBS: substitution with position, player in and player out (acknowledgement required)")

    check(any(n["messageKey"] == "notifications.match.started" for n in team_a.get("/api/notifications?page=1&pageSize=100")["items"] if n["matchId"] == mid),
          "teams still get the start notification")

    print("Finish the match")
    admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team", "targetId": teams["teamb"],
               "scope": "Match", "parameters": {"matchId": mid}, "reason": R, "effectiveAt": None, "expiredAt": None})
    admin.post(f"/api/matches/{mid}/end", expect=None)
    items = obs_items()
    done = [n for n in items if n["messageKey"] == "notifications.match.completed"]
    check(len(done) == 1 and done[0]["parameters"]["teamAName"] == short["teama"] and done[0]["parameters"]["teamBName"] == short["teamb"],
          "OBS: match completed with team names and score")
    other = sorted({n["category"] for n in items} - OBS_CATEGORIES)
    check(not other, f"OBS gets no other categories (got {other})")

    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s)")
        for f in FAILURES:
            print("  -", f)
        sys.exit(1)
    print("RESULT: PASS")


if __name__ == "__main__":
    main()
