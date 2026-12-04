"""
Supplement / correct game statistics after the game ended (ADR-042): PUT /api/games/{id}/statistics replaces the
statistics of a completed game (K/D/A, MVP, duration, team statistics, notes) without changing its result; it needs
Matches.Operate + tournament assignment, a reason, players of the attempt lineup, and it is audited.

Usage: python -I tests/e2e/smoke_game_statistics.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
"""
import argparse
import os
import secrets
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_match_flow import check, login, FAILURES  # noqa: E402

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
    R = "Statistics test"

    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": R, "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    print("Setup")
    ref_user = admin.post("/api/admin/users", {"userName": f"sref_{sfx}", "displayName": "Stats ref", "password": pw, "roles": ["Referee"], "preferredLanguage": "vi"})
    other_user = admin.post("/api/admin/users", {"userName": f"sref2_{sfx}", "displayName": "Other ref", "password": pw, "roles": ["Referee"], "preferredLanguage": "vi"})
    t = admin.post("/api/tournaments", {"code": f"STA{sfx}", "name": f"Stats {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams, players = [], {}
    for k in ("A", "B"):
        team = admin.post("/api/teams", {"code": f"S{k}{sfx}", "fullName": f"Stats {k} {sfx}", "shortName": f"S{k}{sfx[:3]}", "countryRegion": "VN",
                                         "description": None, "status": "Active", "accountUserId": None})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": team["id"], "seed": None})
        players[team["id"]] = []
        for i in range(5):
            p = admin.post("/api/players", {"fullName": f"P{i}{k}{sfx}", "inGameName": f"s{k}{i}{sfx}", "dateOfBirth": None, "nationality": "VN",
                                            "primaryPosition": POSITIONS[i], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": team["id"], "playerId": p["id"], "memberType": "Player"})
            players[team["id"]].append(p["id"])
        teams.append(team["id"])
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": ref_user["id"]})
    match = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams[0], "teamBId": teams[1], "bestOf": 1, "stageId": None, "groupId": None,
                                        "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None,
                                        "assignedRefereeId": ref_user["id"], "description": None, "kind": "Regular", "settings": None})
    mid = match["id"]
    ref, _ = login(a.base, ref_user["userName"], pw)
    other, _ = login(a.base, other_user["userName"], pw)
    lineup = lambda tid: [{"position": POSITIONS[i], "playerId": players[tid][i]} for i in range(5)]
    all_players = players[teams[0]] + players[teams[1]]

    print("Play the only game (BO1) without K/D/A, then end the match")
    ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lineup(teams[0]), "teamBLineup": lineup(teams[1])}, expect=204)
    ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": R}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    game_id, attempt_id = live["currentGameId"], live["currentAttemptId"]
    attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
    heroes = [h["id"] for h in admin.get("/api/heroes")][:len(attempt["draft"])]
    for slot, hero in zip(attempt["draft"], heroes):
        ref.put(f"/api/attempts/{attempt_id}/draft/slots/{slot['actionOrder']}", {"heroId": hero, "playerId": None})
    ref.post(f"/api/attempts/{attempt_id}/draft/save", expect=204)
    ref.post(f"/api/games/{game_id}/end", {"winnerTeamId": teams[0], "durationSeconds": 900, "teams": None, "players": None,
             "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)
    ref.post(f"/api/matches/{mid}/end", expect=204)
    m = admin.get(f"/api/matches/{mid}")
    check(m["status"] == "Completed" and m["teamAScore"] == 1 and m["winnerTeamId"] == teams[0], "match completed 1-0 without K/D/A")

    def stats():
        lv = admin.get(f"/api/matches/{mid}/live")
        g = [x for x in lv["games"] if x["id"] == game_id][0]
        return g, [x for x in g["attempts"] if x["id"] == g["officialAttemptId"]][0]["statistics"]

    full = [{"playerId": p, "kills": i, "deaths": 1, "assists": 2 * i} for i, p in enumerate(all_players)]
    body = {"durationSeconds": 1085, "teams": [{"teamId": teams[0], "towersDestroyed": 9, "kills": 20, "gold": None, "objectives": None},
                                               {"teamId": teams[1], "towersDestroyed": 2, "kills": 8, "gold": None, "objectives": None}],
            "players": full, "mvpPlayerId": all_players[2], "screenshotPath": None, "refereeNotes": "KDA nhập bổ sung", "reason": R}

    print("Validation and authorization")
    r = ref.call("PUT", f"/api/games/{game_id}/statistics", {**body, "reason": " "}, expect=400)
    check(r is not None, "reason is required")
    r = ref.call("PUT", f"/api/games/{game_id}/statistics", {**body, "players": full + [{"playerId": admin.post("/api/players", {
        "fullName": f"X{sfx}", "inGameName": f"x{sfx}", "dateOfBirth": None, "nationality": "VN", "primaryPosition": "Jungle",
        "secondaryPosition": None, "status": "Active"})["id"], "kills": 1, "deaths": 1, "assists": 1}]}, expect=422)
    check(r and r.get("code") == "GAME_STATISTIC_INVALID", "player outside the game lineup rejected")
    r = ref.call("PUT", f"/api/games/{game_id}/statistics", {**body, "players": [{**full[0], "kills": -1}] + full[1:]}, expect=422)
    check(r and r.get("code") == "GAME_STATISTIC_INVALID", "negative K/D/A rejected")
    r = other.call("PUT", f"/api/games/{game_id}/statistics", body, expect=403)
    check(r is not None, "a referee not assigned to the tournament cannot edit")

    print("Supplement the statistics")
    ref.put(f"/api/games/{game_id}/statistics", body, expect=204)
    g, st = stats()
    check(len(st["players"]) == 10 and st["mvpPlayerId"] == all_players[2] and st["durationSeconds"] == 1085, "K/D/A of 10 players, MVP and duration saved")
    p3 = [x for x in st["players"] if x["playerId"] == all_players[3]][0]
    check((p3["kills"], p3["deaths"], p3["assists"]) == (3, 1, 6), "player values stored as entered")
    check(any(x["teamId"] == teams[0] and x["towersDestroyed"] == 9 for x in st["teams"]), "team statistics saved")
    m = admin.get(f"/api/matches/{mid}")
    check(g["officialWinnerTeamId"] == teams[0] and m["teamAScore"] == 1 and m["teamBScore"] == 0 and m["status"] == "Completed",
          "result unchanged (winner, score, status)")

    print("Correct again: partial K/D/A, no MVP")
    ref.put(f"/api/games/{game_id}/statistics", {**body, "players": full[:5], "mvpPlayerId": None, "teams": None}, expect=204)
    _, st = stats()
    check(len(st["players"]) == 5 and st["mvpPlayerId"] is None and st["teams"] == [], "removed values are cleared (not kept, not 0)")

    audit = admin.get(f"/api/audit?matchId={mid}&pageSize=50")
    items = audit["items"] if isinstance(audit, dict) else audit
    edits = [x for x in items if x.get("action") == "Game.StatisticsEdit"]
    check(len(edits) == 2 and all(x.get("reason") == R for x in edits), "each correction audited with the reason")

    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s)")
        for f in FAILURES:
            print("  -", f)
        sys.exit(1)
    print("RESULT: PASS")


if __name__ == "__main__":
    main()
