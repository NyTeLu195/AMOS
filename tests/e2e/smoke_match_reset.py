"""
Match reset (test support, ADR-040): a played match goes back to Scheduled with the same code and can be prepared again;
reset needs Matches.Reset, a reason and the typed match code; discipline records block it; it is audited.

Usage: python -I tests/e2e/smoke_match_reset.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
Requires Matches:ResetEnabled=true on the server (Development default).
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
    admin, _ = login(a.base, a.admin_user, a.admin_password)
    R = "Reset test"

    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": R, "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    print("Setup")
    ref_user = admin.post("/api/admin/users", {"userName": f"rref_{sfx}", "displayName": "Reset ref", "password": pw, "roles": ["Referee"], "preferredLanguage": "vi"})
    t = admin.post("/api/tournaments", {"code": f"RST{sfx}", "name": f"Reset {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams, players = [], {}
    for k in ("A", "B"):
        team = admin.post("/api/teams", {"code": f"R{k}{sfx}", "fullName": f"Reset {k} {sfx}", "shortName": f"R{k}{sfx[:3]}", "countryRegion": "VN",
                                         "description": None, "status": "Active", "accountUserId": None})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": team["id"], "seed": None})
        players[team["id"]] = []
        for i in range(5):
            p = admin.post("/api/players", {"fullName": f"P{i}{k}{sfx}", "inGameName": f"r{k}{i}{sfx}", "dateOfBirth": None, "nationality": "VN",
                                            "primaryPosition": POSITIONS[i], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": team["id"], "playerId": p["id"], "memberType": "Player"})
            players[team["id"]].append(p["id"])
        teams.append(team["id"])
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": ref_user["id"]})
    match = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams[0], "teamBId": teams[1], "bestOf": 3, "stageId": None, "groupId": None,
                                        "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None,
                                        "assignedRefereeId": ref_user["id"], "description": None, "kind": "Regular", "settings": {"globalBanPickEnabled": True}})
    mid, code = match["id"], match["code"]
    ref, _ = login(a.base, ref_user["userName"], pw)
    lineup = lambda tid: [{"position": POSITIONS[i], "playerId": players[tid][i]} for i in range(5)]

    pv = admin.get(f"/api/matches/{mid}/reset-preview")
    check(pv["enabled"] and pv["canReset"] and pv["counts"]["games"] == 0, "preview of an untouched match: enabled, nothing to remove")
    r = ref.call("GET", f"/api/matches/{mid}/reset-preview", expect=403)
    check(r is not None, "a Referee (no Matches.Reset) cannot reset")

    def play_one_game():
        ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lineup(teams[0]), "teamBLineup": lineup(teams[1])}, expect=204)
        ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
        ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": R}, expect=204)
        live = ref.get(f"/api/matches/{mid}/live")
        attempt_id = live["currentAttemptId"]
        attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
        heroes = [h["id"] for h in admin.get("/api/heroes")][:len(attempt["draft"])]
        for slot, hero in zip(attempt["draft"], heroes):
            ref.put(f"/api/attempts/{attempt_id}/draft/slots/{slot['actionOrder']}", {"heroId": hero, "playerId": None})
        ref.post(f"/api/attempts/{attempt_id}/draft/save", expect=204)
        ref.post(f"/api/games/{live['currentGameId']}/end", {"winnerTeamId": teams[0], "durationSeconds": 900, "teams": None, "players": None,
                 "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Play game 1, then reset")
    play_one_game()
    pv = admin.get(f"/api/matches/{mid}/reset-preview")
    c = pv["counts"]
    check(pv["canReset"] and c["games"] >= 1 and c["attempts"] >= 1 and c["draftSlots"] > 0 and c["confirmations"] == 1,
          f"preview lists what will be removed ({c})")
    check(admin.get("/api/matches/current")["matchId"] == mid, "match is the active match before reset")
    r = admin.call("POST", f"/api/matches/{mid}/reset", {"reason": R, "confirmationCode": "WRONG"}, expect=400)
    check(r["code"] == "MATCH_RESET_CONFIRMATION_MISMATCH", "wrong typed match code rejected")
    admin.post(f"/api/matches/{mid}/reset", {"reason": R, "confirmationCode": code.lower()}, expect=204)
    after = admin.get(f"/api/matches/{mid}")
    check(after["status"] == "Scheduled" and after["teamAScore"] == 0 and after["teamBScore"] == 0 and after["code"] == code,
          "match back to Scheduled, 0-0, same code")
    live = admin.get(f"/api/matches/{mid}/live")
    check(not live["games"] and live.get("settingsSource") == "Planned", "no games left; settings back to planned")
    check(admin.get("/api/matches/current")["matchId"] is None, "no active match after reset (operation lock released)")
    audit = admin.get(f"/api/audit?matchId={mid}&pageSize=50")
    items = audit["items"] if isinstance(audit, dict) else audit
    check(any(x.get("action") == "Match.Reset" and x.get("reason") == R for x in items), "reset audited with reason")

    print("The match can be operated again")
    play_one_game()
    check(admin.get(f"/api/matches/{mid}")["status"] in ("InProgress", "WaitingForTeams", "PendingFinalization"), "match prepared and played again after reset")

    print("Discipline records block the reset")
    admin.post("/api/discipline/incidents", {"seasonId": s["id"], "matchId": mid, "gameId": None, "attemptId": None, "relatedTeamId": None,
               "relatedPlayerId": None, "incidentType": "TechnicalIssue", "severity": "Low", "description": "Reset test incident", "startedAt": None, "evidence": None})
    pv = admin.get(f"/api/matches/{mid}/reset-preview")
    check(not pv["canReset"] and any(i["code"] == "MATCH_RESET_HAS_DISCIPLINE" and i["blocking"] for i in pv["issues"]), "preview reports discipline blocker")
    r = admin.call("POST", f"/api/matches/{mid}/reset", {"reason": R, "confirmationCode": code}, expect=422)
    check(r["code"] == "MATCH_RESET_BLOCKED", "reset refused while discipline records exist")

    # cleanup: finish the match through the normal business flow
    admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team", "targetId": teams[1],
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
