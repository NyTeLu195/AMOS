"""
Concurrency scenarios (§52): two referees activating two matches at the same time, and two devices of the
same team confirming at the same time (First Valid Confirmation Wins). Same arguments as smoke_match_flow.py.
"""
import importlib.util
import os
import secrets
import sys
import threading

spec = importlib.util.spec_from_file_location("base", os.path.join(os.path.dirname(os.path.abspath(__file__)), "smoke_match_flow.py"))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
Api, login, check, FAILURES = base.Api, base.login, base.check, base.FAILURES


def parallel(*calls):
    results = [None] * len(calls)
    barrier = threading.Barrier(len(calls))

    def run(i, fn):
        barrier.wait()
        try:
            results[i] = fn()
        except AssertionError as e:
            results[i] = e

    threads = [threading.Thread(target=run, args=(i, f)) for i, f in enumerate(calls)]
    for t in threads: t.start()
    for t in threads: t.join()
    return results


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx, pw = secrets.token_hex(3), "Test" + secrets.token_urlsafe(8) + "9"
    admin, _ = login(a.base, a.admin_user, a.admin_password)
    if admin.get("/api/matches/current")["matchId"]:
        print("An active match exists; run smoke_advanced.py / smoke_match_flow.py cleanup first.")
        return 2
    pos = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
    users = {n: admin.post("/api/admin/users", {"userName": f"{n}_{sfx}", "displayName": n, "password": pw, "roles": [r], "preferredLanguage": "en"})
             for n, r in [("ref1", "Referee"), ("ref2", "Referee"), ("t1", "Team"), ("t2", "Team"), ("t3", "Team"), ("t4", "Team")]}
    devs = []
    for i in range(3):
        d = admin.post("/api/admin/devices", {"code": f"CC{i}-{sfx}", "name": f"CC {i}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"], "assignedRoom": None, "approveImmediately": True})
        devs.append((d["device"]["id"], d["deviceSecret"]))
    t = admin.post("/api/tournaments", {"code": f"CC{sfx}", "name": "CC", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams, lineups = {}, {}
    for k in ("t1", "t2", "t3", "t4"):
        teams[k] = admin.post("/api/teams", {"code": f"{k.upper()}{sfx}", "fullName": k, "shortName": f"{k}{sfx[:2]}", "countryRegion": None, "description": None, "status": "Active", "accountUserId": users[k]["id"]})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": teams[k]["id"], "seed": None})
        lineups[k] = []
        for i in range(5):
            p = admin.post("/api/players", {"fullName": f"{k}{i}", "inGameName": f"{k}{i}{sfx}", "dateOfBirth": None, "nationality": None, "primaryPosition": pos[i], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": teams[k]["id"], "playerId": p["id"], "memberType": None})
            lineups[k].append({"position": pos[i], "playerId": p["id"]})
    for r in ("ref1", "ref2"):
        admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users[r]["id"]})

    def sched(x, y):
        return admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams[x]["id"], "teamBId": teams[y]["id"], "bestOf": 3, "stageId": None, "groupId": None,
                                           "round": None, "scheduledStartTime": None, "matchOrder": None, "code": None, "bracketPosition": None, "assignedRefereeId": None,
                                           "description": None, "kind": "Regular", "settings": None})
    m1, m2 = sched("t1", "t2"), sched("t3", "t4")
    r1, _ = login(a.base, users["ref1"]["userName"], pw)
    r2, _ = login(a.base, users["ref2"]["userName"], pw)

    print("Two referees prepare two matches, then make them ready simultaneously")
    # Since ADR-049 Prepare does not take the single-active lock: both matches can be prepared, only one can be made
    # ready to start (Waiting for teams).
    r1.post(f"/api/matches/{m1['id']}/prepare", {"teamASide": "Blue", "teamALineup": lineups["t1"], "teamBLineup": lineups["t2"]}, expect=204)
    r2.post(f"/api/matches/{m2['id']}/prepare", {"teamASide": "Blue", "teamALineup": lineups["t3"], "teamBLineup": lineups["t4"]}, expect=204)
    check(True, "a second match can be prepared while another is open (ADR-049)")
    res = parallel(
        lambda: r1.call("POST", f"/api/matches/{m1['id']}/ready"),
        lambda: r2.call("POST", f"/api/matches/{m2['id']}/ready"))
    ok = [x for x in res if not isinstance(x, AssertionError)]
    err = [x for x in res if isinstance(x, AssertionError)]
    check(len(ok) == 1 and len(err) == 1 and "MATCH_ANOTHER_ACTIVE" in str(err[0]), "exactly one match made ready to start (§15, §52)")
    active = admin.get("/api/matches/current")["liveMatchId"]
    winner_ref = r1 if active == m1["id"] else r2
    ta, tb = ("t1", "t2") if active == m1["id"] else ("t3", "t4")
    winner_ref.post(f"/api/matches/{active}/start", {"force": True, "reason": "test"}, expect=204)

    heroes = [h["id"] for h in admin.get("/api/heroes")]
    live = winner_ref.get(f"/api/matches/{active}/live")
    att = live["currentAttemptId"]
    slots = [x for g in live["games"] for x in g["attempts"] if x["id"] == att][0]["draft"]
    for i, slot in enumerate(slots):
        winner_ref.put(f"/api/attempts/{att}/draft/slots/{slot['actionOrder']}", {"heroId": heroes[i], "playerId": None})
    winner_ref.post(f"/api/attempts/{att}/draft/save", expect=204)
    winner_ref.post(f"/api/games/{live['currentGameId']}/end", {"winnerTeamId": teams[ta]["id"], "durationSeconds": None, "teams": None, "players": None, "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Two devices of the losing team confirm simultaneously")
    dev_a, _ = login(a.base, users[tb]["userName"], pw, devs[0])
    dev_b, _ = login(a.base, users[tb]["userName"], pw, devs[1])
    window = dev_a.get(f"/api/matches/{active}/live")["confirmation"]["id"]
    res = parallel(
        lambda: dev_a.call("POST", f"/api/confirmations/{window}/confirm", {"password": pw, "side": "Blue", "lineup": lineups[tb]}),
        lambda: dev_b.call("POST", f"/api/confirmations/{window}/confirm", {"password": pw, "side": "Red", "lineup": lineups[tb]}))
    ok = [x for x in res if not isinstance(x, AssertionError)]
    err = [x for x in res if isinstance(x, AssertionError)]
    check(len(ok) == 1 and len(err) == 1 and "CONFIRMATION_ALREADY_CONFIRMED" in str(err[0]), "first valid confirmation wins, the other gets 409 (§25.3)")
    view = dev_b.get(f"/api/matches/{active}/live")
    mine = [x for x in view["confirmation"]["teams"] if x["teamId"] == teams[tb]["id"]][0]
    check(mine["status"] == "Confirmed" and mine["confirmedSide"] in ("Blue", "Red"), "both devices see the single confirmed state")

    # Cleanup: forfeit + end so the next run can start.
    admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team", "targetId": teams[tb]["id"],
               "scope": "Match", "parameters": {"matchId": active}, "reason": "cleanup", "effectiveAt": None, "expiredAt": None})
    winner_ref.post(f"/api/matches/{active}/end", expect=204)
    m = admin.get(f"/api/matches/{active}")
    check(m["status"] == "Completed" and m["resultType"] == "Forfeit" and m["actualTeamAScore"] == 1, "forfeit: official 2-0, actual 1-0 kept (§31.6)")

    print("\nRESULT:", "PASS" if not FAILURES else f"FAIL ({len(FAILURES)})")
    for f in FAILURES:
        print(" -", f)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
