"""
Competition engine smoke test: Round Robin generation (preview/apply), official results via Walkover penalties,
standings recalculation, manual rank with reason, publish, and automatic recalculation not overwriting the
published manual ranking (§32–§34). Same arguments as smoke_match_flow.py.
"""
import importlib.util
import os
import secrets
import sys

spec = importlib.util.spec_from_file_location("base", os.path.join(os.path.dirname(os.path.abspath(__file__)), "smoke_match_flow.py"))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
login, check, FAILURES = base.login, base.check, base.FAILURES


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5080")
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3)
    admin, _ = login(a.base, a.admin_user, a.admin_password)
    t = admin.post("/api/tournaments", {"code": f"CO{sfx}", "name": "Comp", "shortName": None, "description": None, "status": "Active"})
    s = admin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "S1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Hybrid"})
    stage = admin.post(f"/api/seasons/{s['id']}/stages", {"name": "Group stage", "type": "RoundRobin", "order": 1})
    teams = []
    for i in range(4):
        tm = admin.post("/api/teams", {"code": f"C{i}{sfx}", "fullName": f"Comp {i}", "shortName": f"C{i}{sfx[:2]}", "countryRegion": None, "description": None, "status": "Active", "accountUserId": None})
        admin.post(f"/api/seasons/{s['id']}/teams", {"teamId": tm["id"], "seed": i + 1})
        teams.append(tm["id"])

    print("Round Robin")
    preview = admin.post(f"/api/competition/stages/{stage['id']}/round-robin/preview", {"groupId": None, "teamIds": teams, "legs": 1, "reason": None})
    check(preview is not None, "round robin preview")
    applied = admin.post(f"/api/competition/stages/{stage['id']}/round-robin/apply", {"groupId": None, "teamIds": teams, "legs": 1, "reason": "Generate schedule"})
    matches = admin.get(f"/api/matches?seasonId={s['id']}&pageSize=100")["items"]
    pairs = {frozenset((m["teamAId"], m["teamBId"])) for m in matches}
    check(len(matches) == 6 and len(pairs) == 6, f"6 unique pairings created ({len(matches)})")

    print("Results via Walkover (team 0 wins all, team 3 loses all)")
    strength = {tid: i for i, tid in enumerate(teams)}
    for m in matches:
        loser = m["teamAId"] if strength[m["teamAId"]] > strength[m["teamBId"]] else m["teamBId"]
        admin.post("/api/discipline/penalties", {"seasonId": s["id"], "violationId": None, "penaltyType": "Walkover", "targetType": "Team", "targetId": loser,
                   "scope": "Match", "parameters": {"matchId": m["id"]}, "reason": "Did not show up", "effectiveAt": None, "expiredAt": None})
    done = admin.get(f"/api/matches?seasonId={s['id']}&status=Completed&pageSize=100")["items"]
    check(len(done) == 6, "all matches completed with official walkover results")

    table = admin.post("/api/competition/standings/recalculate", {"seasonId": s["id"], "stageId": stage["id"], "groupId": None})
    entries = table.get("entries") or table.get("rows") or []
    order = [e["teamId"] for e in sorted(entries, key=lambda e: e["calculatedRank"])]
    check(order == teams, "calculated ranking follows match wins")
    top = next(e for e in entries if e["teamId"] == teams[0])
    check(top["matchesWon"] == 3 and top["matchesLost"] == 0, "team 0: 3 wins, 0 losses")

    print("Manual ranking")
    ranks = [{"teamId": teams[1], "manualRank": 1}, {"teamId": teams[0], "manualRank": 2}, {"teamId": teams[2], "manualRank": 3}, {"teamId": teams[3], "manualRank": 4}]
    r = admin.call("PUT", f"/api/competition/standings/{table['id']}/manual-ranks", {"ranks": ranks, "reason": "", "preview": False, "expectedVersion": None}, expect=400)
    check(r["code"].startswith("VALIDATION"), "manual rank requires a reason (§34)")
    admin.put(f"/api/competition/standings/{table['id']}/manual-ranks", {"ranks": ranks, "reason": "Committee decision", "preview": False, "expectedVersion": None})
    admin.post(f"/api/competition/standings/{table['id']}/publish", {"reason": "Official"})
    again = admin.post("/api/competition/standings/recalculate", {"seasonId": s["id"], "stageId": stage["id"], "groupId": None})
    e = {x["teamId"]: x for x in (again.get("entries") or again.get("rows") or [])}
    check(e[teams[1]]["officialRank"] == 1 and e[teams[0]]["officialRank"] == 2, "recalculation keeps the published manual OfficialRank (§34)")
    check(e[teams[0]]["calculatedRank"] == 1, "CalculatedRank still reflects results")

    print("\nRESULT:", "PASS" if not FAILURES else f"FAIL ({len(FAILURES)})")
    for f in FAILURES:
        print(" -", f)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
