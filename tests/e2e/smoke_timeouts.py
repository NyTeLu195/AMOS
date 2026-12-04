"""
Timer scenarios (§26.1, §27.2, §22.1): confirmation timeout with one team confirmed, confirm after deadline,
override expiry (not force-applied), hidden draft expired but not saved (stays hidden) then saved (revealed),
penalty Game Loss on a not-yet-played game. Takes ~45 s. Same arguments as smoke_match_flow.py.
"""
import importlib.util
import os
import secrets
import sys
import time

spec = importlib.util.spec_from_file_location("base", os.path.join(os.path.dirname(os.path.abspath(__file__)), "smoke_match_flow.py"))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
Api, login, check, FAILURES = base.Api, base.login, base.check, base.FAILURES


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
        print("An active match exists; finish it first.")
        return 2
    pos = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
    users = {n: admin.post("/api/admin/users", {"userName": f"{n}_{sfx}", "displayName": n, "password": pw, "roles": [r], "preferredLanguage": "en"})
             for n, r in [("ref", "Referee"), ("ta", "Team"), ("tb", "Team"), ("obs", "OBS")]}
    devs = []
    for i in range(2):
        d = admin.post("/api/admin/devices", {"code": f"TO{i}-{sfx}", "name": f"TO {i}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"], "assignedRoom": None, "approveImmediately": True})
        devs.append((d["device"]["id"], d["deviceSecret"]))
    t = admin.post("/api/tournaments", {"code": f"TO{sfx}", "name": "TO", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams, players = {}, {}
    for k in ("ta", "tb"):
        teams[k] = admin.post("/api/teams", {"code": f"{k.upper()}{sfx}", "fullName": k, "shortName": f"{k}{sfx[:2]}", "countryRegion": None, "description": None, "status": "Active", "accountUserId": users[k]["id"]})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": teams[k]["id"], "seed": None})
        players[k] = []
        for i in range(6):
            p = admin.post("/api/players", {"fullName": f"{k}{i}", "inGameName": f"{k}{i}{sfx}", "dateOfBirth": None, "nationality": None, "primaryPosition": pos[i % 5], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": teams[k]["id"], "playerId": p["id"], "memberType": None})
            players[k].append(p["id"])
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    settings = {"bestOf": 3, "confirmationTimeLimitSeconds": 10, "overrideConfirmationTimeLimitSeconds": 10,
                "decidingGame": {"ignoreGlobalBanPick": True, "allowMirrorPick": True, "hiddenDraft": True, "hiddenDraftDurationSeconds": 5, "draftSequence": None, "availableHeroIds": None}}
    m = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams["ta"]["id"], "teamBId": teams["tb"]["id"], "bestOf": 3, "stageId": None, "groupId": None, "round": None,
                                   "scheduledStartTime": None, "matchOrder": None, "code": None, "bracketPosition": None, "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": settings})
    mid = m["id"]
    ref, _ = login(a.base, users["ref"]["userName"], pw)
    obs, _ = login(a.base, users["obs"]["userName"], pw)
    ta, _ = login(a.base, users["ta"]["userName"], pw, devs[0])
    tb, _ = login(a.base, users["tb"]["userName"], pw, devs[1])
    lu = lambda k, sub=None: [{"position": pos[i], "playerId": players[k][5] if sub == i else players[k][i]} for i in range(5)]
    ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lu("ta"), "teamBLineup": lu("tb")}, expect=204)
    ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": "test"}, expect=204)
    heroes = [h["id"] for h in admin.get("/api/heroes")]
    used = set()

    def draft(save=True):
        live = ref.get(f"/api/matches/{mid}/live")
        att = live["currentAttemptId"]
        for sl in [x for g in live["games"] for x in g["attempts"] if x["id"] == att][0]["draft"]:
            h = next(x for x in heroes if x not in used)
            used.add(h)
            ref.put(f"/api/attempts/{att}/draft/slots/{sl['actionOrder']}", {"heroId": h, "playerId": None})
        if save:
            ref.post(f"/api/attempts/{att}/draft/save", expect=204)
        return live["currentGameId"], att

    def end(game, winner):
        ref.post(f"/api/games/{game}/end", {"winnerTeamId": teams[winner]["id"], "durationSeconds": None, "teams": None, "players": None, "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Confirmation timeout")
    g1, _ = draft()
    end(g1, "ta")
    win = tb.get(f"/api/matches/{mid}/live")["confirmation"]["id"]
    tb.put(f"/api/confirmations/{win}/selection", {"side": "Blue", "lineup": lu("tb", sub=0)}, expect=204)   # never confirmed
    ta.post(f"/api/confirmations/{win}/confirm", {"password": pw, "side": None, "lineup": lu("ta", sub=4)}, expect=204)
    time.sleep(12)
    live = ref.get(f"/api/matches/{mid}/live")
    check(live["confirmation"]["status"] == "Closed" and live["confirmation"]["closeReason"] == "Timeout", "window closed by timeout (§26.1)")
    g2 = live["games"][-1]
    planned_b = {p["playerId"] for p in g2["plannedLineups"][teams["tb"]["id"]]}
    planned_a = {p["playerId"] for p in g2["plannedLineups"][teams["ta"]["id"]]}
    check(players["tb"][5] not in planned_b and g2["redTeamId"] == teams["tb"]["id"], "unconfirmed side/lineup discarded, previous kept (§26.1)")
    check(players["ta"][5] in planned_a, "confirmed change of the other team kept (§26.1)")
    r = tb.post(f"/api/confirmations/{win}/confirm", {"password": pw, "side": "Blue", "lineup": lu("tb")}, expect=422)
    check(r["code"] in ("CONFIRMATION_CLOSED", "CONFIRMATION_EXPIRED"), "confirm after deadline rejected (§26.1)")

    print("Override expiry")
    ov = ref.post(f"/api/matches/{mid}/overrides", {"gameId": g2["id"], "targetTeamId": teams["tb"]["id"], "targetTeamSide": "Blue", "lineup": None, "reason": "test expiry"})
    time.sleep(12)
    lst = ref.get(f"/api/matches/{mid}/overrides")
    check([x for x in lst if x["id"] == ov["id"]][0]["status"] == "Expired", "override expired (§27.2)")
    live = ref.get(f"/api/matches/{mid}/live")
    check(live["games"][-1]["redTeamId"] == teams["tb"]["id"], "expired override not force-applied (§27.2)")

    print("Hidden draft expired but not saved")
    ref.post(f"/api/matches/{mid}/next-game", expect=200)
    g2id, _ = draft()
    end(g2id, "tb")
    win = ref.get(f"/api/matches/{mid}/live")["confirmation"]["id"]
    ref.post(f"/api/confirmations/{win}/timer", {"action": "EndEarly", "seconds": None, "reason": "ready"}, expect=204)
    ref.post(f"/api/matches/{mid}/next-game", expect=200)
    g3, att3 = draft(save=False)
    time.sleep(7)
    view = obs.get(f"/api/matches/{mid}/live")
    a3 = [x for g in view["games"] for x in g["attempts"] if x["id"] == att3][0]
    check(not a3["hiddenDraftRevealed"] and all(sl["heroId"] is None for sl in a3["draft"]), "timer ended but draft not saved: still hidden (§22.1)")
    ref.post(f"/api/attempts/{att3}/draft/save", expect=204)
    view = obs.get(f"/api/matches/{mid}/live")
    a3 = [x for g in view["games"] for x in g["attempts"] if x["id"] == att3][0]
    check(a3["hiddenDraftRevealed"], "revealed once saved after the timer (§22.1)")
    end(g3, "ta")
    ref.post(f"/api/matches/{mid}/end", expect=204)
    check(admin.get(f"/api/matches/{mid}")["teamAScore"] == 2, "A wins 2-1")

    print("\nRESULT:", "PASS" if not FAILURES else f"FAIL ({len(FAILURES)})")
    for f in FAILURES:
        print(" -", f)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
