"""
Format end-to-end test (AIC-style): Swiss "first to 3 wins / 3 losses" with BO3 and decisive BO5, top 8 to a double
elimination playoff where Upper Round 1 and Lower Round 1 are BO5 and every other round BO7; Global Ban/Pick for the
whole tournament with the deciding-game reset only for BO7 (game 7); one hero disabled for the tournament.

Creates its own 16 test teams; results are entered as official Walkover results (fast, no draft).
Usage: python -I tests/e2e/smoke_format_swiss_playoffs.py --admin-user admin --admin-password <pw> [--base http://localhost:5080]
"""
import argparse
import os
import secrets
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_match_flow import Api, check, login, FAILURES  # noqa: E402

POSITIONS = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3).upper()
    admin, _ = login(a.base, a.admin_user, a.admin_password)
    R = "Format test"

    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                   "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": R, "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    print("Setup")
    heroes = admin.get("/api/heroes")
    banned = heroes[0]
    t = admin.post("/api/tournaments", {"code": f"FMT{sfx}", "name": f"Format {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    admin.put(f"/api/seasons/{s['id']}/settings", {"settings": {"bestOf": 3, "globalBanPickEnabled": True, "decidingGame": {
        "ignoreGlobalBanPick": True, "allowMirrorPick": False, "hiddenDraft": False, "hiddenDraftDurationSeconds": 60, "draftSequence": None,
        "availableHeroIds": None, "minimumBestOf": 7}}, "reason": R})
    admin.put(f"/api/tournaments/{t['id']}/heroes", {"heroIds": [banned["id"]], "enabled": False, "reason": R})
    teams = []
    for i in range(16):
        team = admin.post("/api/teams", {"code": f"F{sfx}{i:02}", "fullName": f"Format Team {i:02} {sfx}", "shortName": f"T{i:02}", "countryRegion": "VN",
                                         "description": None, "status": "Active", "accountUserId": None})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": team["id"], "seed": i + 1})
        teams.append(team["id"])
    strength = {tid: i for i, tid in enumerate(teams)}  # lower index wins
    swiss = admin.post(f"/api/seasons/{s['id']}/stages", {"name": "Swiss", "type": "Swiss", "order": 1})
    playoffs = admin.post(f"/api/seasons/{s['id']}/stages", {"name": "Playoffs", "type": "DoubleElimination", "order": 2})
    admin.put(f"/api/stages/{playoffs['id']}/settings", {"settings": {"bestOf": 7}, "reason": R})
    cfg = admin.put(f"/api/competition/stages/{swiss['id']}/settings", {"autoProgression": False, "qualifiedCount": 8, "reason": R,
                                                                         "swissWinsToAdvance": 3, "swissLossesToEliminate": 3, "swissDecisiveBestOf": 5})
    check(cfg["swissWinsToAdvance"] == 3 and cfg["swissDecisiveBestOf"] == 5, "Swiss first-to-3 settings saved")
    cfg = admin.put(f"/api/competition/stages/{playoffs['id']}/settings", {"autoProgression": True, "qualifiedCount": None, "reason": R,
                                                                            "bracketBestOf": {"UB-R1": 5, "LB-R1": 5}})
    check(cfg["bracketBestOf"] == {"UB-R1": 5, "LB-R1": 5}, "bracket Best Of per round saved")
    r = admin.call("PUT", f"/api/competition/stages/{playoffs['id']}/settings", {"autoProgression": True, "qualifiedCount": None, "reason": R,
                                                                                   "bracketBestOf": {"Final": 4}}, expect=400)
    check(r["code"] == "BRACKET_BEST_OF_INVALID", "invalid bracket Best Of rejected")

    def walkover(match):
        loser = match["teamAId"] if strength[match["teamAId"]] > strength[match["teamBId"]] else match["teamBId"]
        admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Walkover", "targetType": "Team",
                   "targetId": loser, "scope": "Match", "parameters": {"matchId": match["id"]}, "reason": R, "effectiveAt": None, "expiredAt": None})

    print("Settings shown before preparation")
    probe = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams[0], "teamBId": teams[1], "bestOf": None, "stageId": swiss["id"], "groupId": None,
                                        "round": 99, "scheduledStartTime": None, "matchOrder": 99, "code": None, "bracketPosition": None, "assignedRefereeId": None,
                                        "description": "probe", "kind": "Friendly", "settings": None})
    live = admin.get(f"/api/matches/{probe['id']}/live")
    g = live["globalBanPick"]
    check(live.get("settingsSource") == "Planned" and g["enabled"] and banned["id"] in g["disabledHeroIds"],
          "unprepared match shows the configured Global Ban/Pick (on) and the tournament-disabled hero")
    admin.post(f"/api/matches/{probe['id']}/cancel", {"reason": R}, expect=None)

    print("Swiss stage")
    expected_decisive = {1: 0, 2: 0, 3: 4, 4: 6, 5: 3}  # decisive pairings per round for 16 teams, first to 3
    for rnd in range(1, 6):
        pv = admin.post(f"/api/competition/stages/{swiss['id']}/swiss/preview", {"groupId": None, "round": rnd})
        active = [x for x in pv["standings"] if x["status"] == "Active"]
        decisive = [p for p in pv["pairs"] if p["bestOf"] == 5]
        check(len(pv["pairs"]) * 2 == len(active), f"round {rnd}: {len(pv['pairs'])} pairs for {len(active)} active teams")
        check(len(decisive) == expected_decisive[rnd] and all(p["bestOf"] in (None, 5) for p in pv["pairs"]),
              f"round {rnd}: {len(decisive)} decisive BO5 pairings (expected {expected_decisive[rnd]})")
        res = admin.post(f"/api/competition/stages/{swiss['id']}/swiss/apply", {"groupId": None, "round": rnd, "byeTeamId": None, "allowRematches": False,
                         "reason": R, "pairings": [{"teamAId": p["teamA"]["teamId"], "teamBId": p["teamB"]["teamId"], "bestOf": p["bestOf"]} for p in pv["pairs"]]})
        created = [admin.get(f"/api/matches/{mid}") for mid in res["matchIds"]]
        check(sorted(m["bestOf"] for m in created) == sorted(p["bestOf"] or 3 for p in pv["pairs"]), f"round {rnd}: matches created with BO3 / BO5")
        for m in created:
            walkover(m)
    pv = admin.post(f"/api/competition/stages/{swiss['id']}/swiss/preview", {"groupId": None, "round": 6})
    advanced = [x["team"]["teamId"] for x in pv["standings"] if x["status"] == "Advanced"]
    eliminated = [x for x in pv["standings"] if x["status"] == "Eliminated"]
    check(len(advanced) == 8 and len(eliminated) == 8 and not pv["pairs"], "after 5 rounds: 8 advanced, 8 eliminated, nobody left to pair")
    r = admin.call("POST", f"/api/competition/stages/{swiss['id']}/swiss/apply", {"groupId": None, "round": 6, "byeTeamId": None, "allowRematches": True,
                   "reason": R, "pairings": [{"teamAId": advanced[0], "teamBId": advanced[1], "bestOf": None}]}, expect=422)
    check(r["code"] == "SWISS_TEAM_FINISHED", "pairing a finished team is rejected")
    # Pairings decide who meets whom, so "advanced" is not simply the 8 highest seeds; the strongest team goes 3-0.
    top = next(x for x in pv["standings"] if x["team"]["teamId"] == teams[0])
    check(top["status"] == "Advanced" and top["matchWins"] == 3 and top["matchLosses"] == 0, "strongest team advanced 3-0")

    table = admin.post("/api/competition/standings/recalculate", {"seasonId": s["id"], "stageId": swiss["id"], "groupId": None})
    entries = table.get("entries") or table.get("rows") or []
    qualified = [e["teamId"] for e in entries if e.get("qualificationStatus") == "Qualified"]
    check(set(qualified) == set(advanced), f"top 8 qualified automatically ({len(qualified)})")

    print("Playoffs (double elimination)")
    seeds = [e["teamId"] for e in sorted(entries, key=lambda e: e["calculatedRank"])][:8]
    bracket = admin.post(f"/api/competition/stages/{playoffs['id']}/bracket/apply", {"format": "DoubleElimination", "seedTeamIds": seeds, "createMatches": True, "reason": R})

    def bracket_matches():
        b = admin.get(f"/api/competition/stages/{playoffs['id']}/bracket")
        out = {}
        for n in b["nodes"]:
            mid = n.get("matchId")
            if mid:
                out[n["code"]] = admin.get(f"/api/matches/{mid}")
        return out

    played = set()
    deadline = time.time() + 180
    while time.time() < deadline:
        ms = bracket_matches()
        pending = [m for code, m in ms.items() if code not in played and m["status"] != "Completed"]
        if not pending and "GF" in ms and ms["GF"]["status"] == "Completed":
            break
        for code, m in ms.items():
            if code in played:
                continue
            want = 5 if code.startswith(("UB-R1-", "LB-R1-")) else 7
            check(m["bestOf"] == want, f"{code}: BO{m['bestOf']} (expected BO{want})")
            walkover(m)
            after = admin.get(f"/api/matches/{m['id']}")
            check(max(after["teamAScore"], after["teamBScore"]) == want // 2 + 1, f"{code}: walkover score {after['teamAScore']}-{after['teamBScore']} fits BO{want}")
            played.add(code)
        time.sleep(3)  # automatic progression creates the next matches
    ms = bracket_matches()
    check("GF" in ms and ms["GF"]["status"] == "Completed", f"bracket played to the Grand Final ({len(ms)} matches)")
    check(ms.get("GF", {}).get("winnerTeamId") == teams[0], "strongest team wins the Grand Final")

    pv = admin.get(f"/api/matches/{ms['UB-R1-M1']['id']}/reset-preview")
    if pv["enabled"]:
        check(any(i["code"] == "MATCH_RESET_BRACKET_PROGRESSED" and i["blocking"] for i in pv["issues"]),
              "reset of a bracket match whose result created a later match is refused")

    print("Global Ban/Pick and disabled hero settings")
    sw_match = admin.get(f"/api/matches?seasonId={s['id']}&stageId={swiss['id']}&pageSize=100")["items"]
    check(all(m["bestOf"] in (3, 5) for m in sw_match), "Swiss matches are BO3 or BO5 only")
    hero_view = admin.get(f"/api/tournaments/{t['id']}/heroes")
    check(any(h["heroId"] == banned["id"] and not h["isEnabled"] for h in hero_view), f"{banned['defaultName']} disabled for the tournament")
    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s)")
        for f in FAILURES:
            print("  -", f)
        sys.exit(1)
    print("RESULT: PASS")


if __name__ == "__main__":
    main()
