"""
Advanced end-to-end scenarios (run after smoke_match_flow.py, same arguments):
deciding game with Hidden Draft (BO3 1-1), Referee Assist, Override accept/reject, Remake (Same Draft),
penalty Game Loss with Referee side decision, Change Request approval, OBS acknowledgement, notifications.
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
    leftover = admin.get("/api/matches/current")["matchId"]
    if leftover:
        m = admin.get(f"/api/matches/{leftover}")
        if m["status"] != "PendingFinalization":
            admin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                       "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": "cleanup", "effectiveAt": None, "expiredAt": None})
        admin.post(f"/api/matches/{leftover}/end", expect=204)

    heroes = [h["id"] for h in admin.get("/api/heroes") if h.get("status", "Active") == "Active"]
    users = {n: admin.post("/api/admin/users", {"userName": f"{n}_{sfx}", "displayName": n, "password": pw, "roles": [r], "preferredLanguage": "en"})
             for n, r in [("ref", "Referee"), ("teama", "Team"), ("teamb", "Team"), ("obs", "OBS")]}
    devs = []
    for i in (1, 2):
        d = admin.post("/api/admin/devices", {"code": f"ADV{i}-{sfx}", "name": f"Room {i}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"], "assignedRoom": None, "approveImmediately": True})
        devs.append((d["device"]["id"], d["deviceSecret"]))
    t = admin.post("/api/tournaments", {"code": f"ADV{sfx}", "name": f"Adv {sfx}", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    pos = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
    teams, players = {}, {}
    for k in ("teama", "teamb"):
        teams[k] = admin.post("/api/teams", {"code": f"{k[-1].upper()}X{sfx}", "fullName": k, "shortName": f"{k[-1].upper()}X{sfx[:2]}", "countryRegion": None, "description": None, "status": "Active", "accountUserId": users[k]["id"]})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": teams[k]["id"], "seed": None})
        players[k] = []
        for i in range(6):
            p = admin.post("/api/players", {"fullName": f"{k}{i}", "inGameName": f"{k}{i}{sfx}", "dateOfBirth": None, "nationality": None, "primaryPosition": pos[i % 5], "secondaryPosition": None, "status": "Active"})
            admin.post(f"/api/seasons/{s['id']}/roster", {"teamId": teams[k]["id"], "playerId": p["id"], "memberType": None})
            players[k].append(p["id"])
    admin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    # BO3, short hidden draft for the deciding game, warning-only draft validation.
    settings = {"bestOf": 3, "draftValidationMode": "WarningOnly",
                "decidingGame": {"ignoreGlobalBanPick": True, "allowMirrorPick": True, "hiddenDraft": True, "hiddenDraftDurationSeconds": 5, "draftSequence": None, "availableHeroIds": None}}
    match = admin.post("/api/matches", {"seasonId": s["id"], "teamAId": teams["teama"]["id"], "teamBId": teams["teamb"]["id"], "bestOf": 3, "stageId": None, "groupId": None,
                                       "round": None, "scheduledStartTime": None, "matchOrder": None, "code": None, "bracketPosition": None, "assignedRefereeId": None,
                                       "description": None, "kind": "Regular", "settings": settings})
    mid = match["id"]
    ref, _ = login(a.base, users["ref"]["userName"], pw)
    obs, _ = login(a.base, users["obs"]["userName"], pw)
    ta, _ = login(a.base, users["teama"]["userName"], pw, devs[0])
    tb, _ = login(a.base, users["teamb"]["userName"], pw, devs[1])
    lu = lambda k, sub=None: [{"position": pos[i], "playerId": (players[k][5] if sub == i else players[k][i])} for i in range(5)]
    ref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lu("teama"), "teamBLineup": lu("teamb")}, expect=204)
    ref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    ref.post(f"/api/matches/{mid}/start", {"force": True, "reason": "test"}, expect=204)

    used = set()

    def fill_and_save(hidden_expected=False, duplicate_first_pick=False):
        live = ref.get(f"/api/matches/{mid}/live")
        att_id = live["currentAttemptId"]
        att = [x for g in live["games"] for x in g["attempts"] if x["id"] == att_id][0]
        check(att["isHiddenDraft"] == hidden_expected, f"attempt hidden draft = {hidden_expected}")
        pool = [h for h in heroes if h not in used]
        first_pick_hero = None
        for slot in att["draft"]:
            h = pool.pop(0)
            if duplicate_first_pick and slot["actionType"] == "Pick" and first_pick_hero is None:
                first_pick_hero = h
            used.add(h)
            r = ref.put(f"/api/attempts/{att_id}/draft/slots/{slot['actionOrder']}", {"heroId": h, "playerId": None})
        if duplicate_first_pick:
            # Warning Only: a rule violation is recorded instead of blocked (§20.4).
            pick2 = [x for x in att["draft"] if x["actionType"] == "Pick" and x["teamId"] != [y for y in att["draft"] if y["actionType"] == "Pick"][0]["teamId"]][0]
            r = ref.put(f"/api/attempts/{att_id}/draft/slots/{pick2['actionOrder']}", {"heroId": first_pick_hero, "playerId": None})
            check("DRAFT_HERO_PICKED_BY_OPPONENT" in r["warnings"], "Warning Only records mirror-pick violation instead of blocking")
            ref.put(f"/api/attempts/{att_id}/draft/slots/{pick2['actionOrder']}", {"heroId": pool.pop(0), "playerId": None})
        ref.post(f"/api/attempts/{att_id}/draft/save", expect=204)
        return live["currentGameId"], att_id

    def end_game(game_id, winner):
        ref.post(f"/api/games/{game_id}/end", {"winnerTeamId": teams[winner]["id"], "durationSeconds": None, "teams": None, "players": None,
                                              "mvpPlayerId": None, "screenshotPath": None, "refereeNotes": None}, expect=204)

    print("Game 1 + Remake (Same Draft)")
    g1, att1 = fill_and_save(duplicate_first_pick=True)
    new_att = ref.post(f"/api/games/{g1}/remake", {"type": "SameDraft", "reason": "Server crash", "teamASide": None, "teamALineup": None, "teamBLineup": None})["attemptId"]
    live = ref.get(f"/api/matches/{mid}/live")
    atts = [x for g in live["games"] for x in g["attempts"] if g["id"] == g1]
    check(len(atts) == 2 and atts[0]["status"] == "Cancelled" and atts[1]["draftStatus"] == "Saved", "remake keeps cancelled attempt and copies saved draft (§29)")
    team_view = ta.get(f"/api/matches/{mid}/live")
    check(all(len(g["attempts"]) == 1 for g in team_view["games"]), "team does not see cancelled attempts")
    end_game(g1, "teama")

    print("Game 2: Assist + Override")
    live = ref.get(f"/api/matches/{mid}/live")
    win = live["confirmation"]
    ref.post(f"/api/confirmations/{win['id']}/assist", {"teamId": teams["teamb"]["id"], "side": "Blue", "lineup": lu("teamb"), "reason": "Team device issue"}, expect=204)
    ta.post(f"/api/confirmations/{win['id']}/confirm", {"password": pw, "side": None, "lineup": lu("teama")}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    check(live["confirmation"]["status"] == "Closed", "window closed after assist + confirm (§27.1)")
    g2 = live["games"][-1]["id"]
    ov = ref.post(f"/api/matches/{mid}/overrides", {"gameId": g2, "targetTeamId": teams["teama"]["id"], "targetTeamSide": None, "lineup": lu("teama", sub=4), "reason": "Player illness"})
    r = ref.post(f"/api/matches/{mid}/next-game", expect=422)
    check(r["code"] == "OVERRIDE_ALREADY_PENDING", "next game blocked while override pending")
    r = tb.post(f"/api/overrides/{ov['id']}/accept", {"password": pw, "note": None}, expect=403)
    check(r["code"] == "OVERRIDE_NOT_TARGET_TEAM", "only the target team answers the override (ADR-052)")
    ta.post(f"/api/overrides/{ov['id']}/reject", {"password": pw, "note": "No"}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    planned = live["games"][-1]["plannedLineups"][teams["teama"]["id"]]
    check(all(p["playerId"] != players["teama"][5] for p in planned), "rejected override not applied (§27.2)")
    ov2 = ref.post(f"/api/matches/{mid}/overrides", {"gameId": g2, "targetTeamId": teams["teama"]["id"], "targetTeamSide": None, "lineup": lu("teama", sub=4), "reason": "Player illness"})
    ta.post(f"/api/overrides/{ov2['id']}/accept", {"password": pw, "note": None}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    planned = live["games"][-1]["plannedLineups"][teams["teama"]["id"]]
    check(any(p["playerId"] == players["teama"][5] for p in planned), "accepted override applied (§27.2)")
    notes = tb.get("/api/notifications?unreadOnly=true&pageSize=100")["items"]
    check(any(n["matchId"] == mid and n["requiresAcknowledgement"] and n["messageKey"] == "notifications.lineup.substituted" for n in notes),
          "the other team acknowledges the applied override (ADR-052)")
    # Applied at once by the referee (no acceptance): the other team must still acknowledge the substitution.
    ov3 = admin.post(f"/api/matches/{mid}/overrides", {"gameId": g2, "targetTeamId": teams["teamb"]["id"], "targetTeamSide": None,
                                                         "lineup": lu("teamb", sub=4), "reason": "Player illness", "applyImmediately": True})
    check(ov3["status"] == "Applied", "override applied at once")
    notes = ta.get("/api/notifications?unreadOnly=true&pageSize=100")["items"]
    check(any(n["matchId"] == mid and n["requiresAcknowledgement"] and n["messageKey"] == "notifications.lineup.substituted"
              and n["parameters"].get("teamId") == teams["teamb"]["id"] for n in notes),
          "the other team acknowledges an override applied at once (ADR-052)")
    ref.post(f"/api/matches/{mid}/next-game", expect=200)
    g2, _ = fill_and_save()
    end_game(g2, "teamb")

    print("Game 3: deciding game, Hidden Draft")
    live = ref.get(f"/api/matches/{mid}/live")
    win = live["confirmation"]
    ref.post(f"/api/confirmations/{win['id']}/timer", {"action": "EndEarly", "seconds": None, "reason": "Both ready"}, expect=204)
    live = ref.get(f"/api/matches/{mid}/live")
    check(live["confirmation"]["status"] == "Closed" and live["games"][-1]["isDecidingGame"], "confirmation ended early; game 3 is deciding")
    ref.post(f"/api/matches/{mid}/next-game", expect=200)
    g3, att3 = fill_and_save(hidden_expected=True)
    obs_view = obs.get(f"/api/matches/{mid}/live")
    hidden = [x for g in obs_view["games"] for x in g["attempts"] if x["id"] == att3][0]
    check(all(sl["heroId"] is None for sl in hidden["draft"]), "OBS gets no hero data before reveal (§22.1)")
    team_view = tb.get(f"/api/matches/{mid}/live")
    hidden_t = [x for g in team_view["games"] for x in g["attempts"] if x["id"] == att3][0]
    check(all(sl["heroId"] is None for sl in hidden_t["draft"]), "teams get no hero data before reveal (§22.1)")
    time.sleep(7)
    obs_view = obs.get(f"/api/matches/{mid}/live")
    revealed = [x for g in obs_view["games"] for x in g["attempts"] if x["id"] == att3][0]
    check(revealed["hiddenDraftRevealed"] and all(sl["heroId"] for sl in revealed["draft"] if sl["actionType"] == "Pick"), "revealed after timer end + saved draft (§22.1)")

    print("Penalty Game Loss on game 3 + Change Request")
    admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "GameLoss", "targetType": "Team", "targetId": teams["teama"]["id"],
               "scope": "Game", "parameters": {"matchId": mid, "gameId": g3, "countGlobalBanPick": True, "countStatistics": False}, "reason": "Rule violation", "effectiveAt": None, "expiredAt": None})
    summary = admin.get(f"/api/matches/{mid}")
    check(summary["status"] == "PendingFinalization" and summary["teamBScore"] == 2 and summary["teamAScore"] == 1, "game loss gives B 2-1 official")
    check(summary["actualTeamAScore"] == 1 and summary["actualTeamBScore"] == 1, "actual result preserved (§15)")
    cr = ref.post("/api/change-requests", {"requestType": "GameResultEdit", "relatedEntityId": g2, "proposedData": {"winnerTeamId": teams["teama"]["id"]}, "reason": "Wrong winner entered", "evidencePath": None})
    check(cr["status"] == "Pending", "referee creates change request (§28)")
    ref.post(f"/api/change-requests/{cr['id']}/approve", {"notes": "x"}, expect=403)
    done = admin.post(f"/api/change-requests/{cr['id']}/approve", {"notes": "Verified with replay"})
    check(done["status"] == "Applied", "admin approval applies change request")
    summary = admin.get(f"/api/matches/{mid}")
    check(summary["teamAScore"] == 2 and summary["teamBScore"] == 1, "official score recomputed after correction (A 2-1)")

    print("OBS acknowledgement")
    notes = obs.get("/api/notifications?unreadOnly=true&pageSize=100")["items"]
    ack = [n for n in notes if n["requiresAcknowledgement"] and n["matchId"] == mid]
    check(len(ack) >= 3, f"OBS received acknowledgement-required notifications ({len(ack)})")
    obs.post(f"/api/notifications/{ack[0]['id']}/acknowledge", expect=204)
    status = ref.get(f"/api/notifications/acknowledgements?matchId={mid}")
    st = [x for x in status if x["notificationId"] == ack[0]["id"]][0]
    check(any(r["state"] == "Acknowledged" for r in st["recipients"]), "referee sees OBS acknowledgement per account (§37)")
    ref.post(f"/api/matches/{mid}/end", expect=204)
    check(admin.get(f"/api/matches/{mid}")["status"] == "Completed", "match completed")

    print("\nRESULT:", "PASS" if not FAILURES else f"FAIL ({len(FAILURES)})")
    for f in FAILURES:
        print(" -", f)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
