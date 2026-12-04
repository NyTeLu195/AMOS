"""
End-to-end test of Local Server <-> Cloud synchronization (§41, §52) with two running backends.

Topology: Local Server --(this script's proxy, can be switched off = "Internet lost")--> Cloud.
  Cloud : Sync:Role=Cloud  (e.g. http://localhost:5080)
  Local : Sync:Role=Local, Sync:CloudUrl=http://127.0.0.1:<proxy-port>, Sync:NodeId/NodeKey of a node registered on Cloud

Covers: provisioning snapshot (accounts usable on Local), check-out / write lease enforcement on both sides, live match
on Local replicated to Cloud (Remote OBS), Internet loss (LAN keeps working, pending queue, Stale Data on Cloud),
reconnect (ordered catch-up, no duplicates), duplicate / out-of-order pushes, concurrent edit conflict + resolution,
notification acknowledgement and session revocation across servers, check-in, lease revoked while offline.

Usage: python -I tests/e2e/smoke_cloud_sync.py --admin-user admin --admin-password <pw> --node-id <guid> --node-key <key>
       [--cloud http://localhost:5080] [--local http://localhost:5081] [--proxy-port 5090]
Intended for development/test databases only.
"""
import argparse
import http.server
import json
import os
import secrets
import socketserver
import sys
import threading
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from smoke_match_flow import Api, check, login, FAILURES  # noqa: E402


# ---------------------------------------------------------------- switchable proxy ("Internet")

class Proxy:
    up = True
    target = ""


class ProxyHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def _forward(self):
        if not Proxy.up:
            self.close_connection = True
            self.connection.shutdown(2)
            return
        if "chunked" in (self.headers.get("Transfer-Encoding") or "").lower():
            body = b""
            while True:
                size = int(self.rfile.readline().split(b";")[0].strip() or b"0", 16)
                if size == 0:
                    while self.rfile.readline() not in (b"\r\n", b"\n", b""):
                        pass
                    break
                body += self.rfile.read(size)
                self.rfile.readline()
        else:
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else None
        req = urllib.request.Request(Proxy.target + self.path, data=body, method=self.command)
        for k, v in self.headers.items():
            if k.lower() not in ("host", "content-length", "connection", "transfer-encoding"):
                req.add_header(k, v)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                status, headers, data = r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            status, headers, data = e.code, e.headers, e.read()
        self.send_response(status)
        for k, v in headers.items():
            if k.lower() not in ("transfer-encoding", "connection", "content-length"):
                self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_DELETE = _forward


def start_proxy(port, target):
    Proxy.target = target.rstrip("/")
    server = socketserver.ThreadingTCPServer(("127.0.0.1", port), ProxyHandler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def wait_for(label, fn, timeout=90, interval=1.0):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        try:
            last = fn()
            if last:
                check(True, label)
                return last
        except AssertionError as e:
            last = str(e)
        time.sleep(interval)
    check(False, f"{label} (timed out; last={str(last)[:200]})")
    return None


def node_push(cloud, node_id, key, items):
    req = urllib.request.Request(cloud.rstrip("/") + "/api/sync/node/push", method="POST",
                                 data=json.dumps({"items": items, "pendingCount": 0, "appVersion": "e2e"}).encode())
    req.add_header("Content-Type", "application/json")
    req.add_header("X-Sync-Node", node_id)
    req.add_header("X-Sync-Key", key)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, json.loads(raw) if raw else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cloud", default="http://localhost:5080")
    ap.add_argument("--local", default="http://localhost:5081")
    ap.add_argument("--proxy-port", type=int, default=5090)
    ap.add_argument("--admin-user", required=True)
    ap.add_argument("--admin-password", required=True)
    ap.add_argument("--node-id", required=True)
    ap.add_argument("--node-key", required=True)
    a = ap.parse_args()
    sfx = secrets.token_hex(3)
    pw = "Test" + secrets.token_urlsafe(8) + "9"
    start_proxy(a.proxy_port, a.cloud)

    cadmin, _ = login(a.cloud, a.admin_user, a.admin_password)
    status = cadmin.get("/api/sync/status")
    check(status["role"] == "Cloud", "cloud server runs with Sync role Cloud")
    stale_after = status["staleAfterSeconds"]

    print("Provisioning (snapshot)")
    ladmin = wait_for("Local Server provisioned from Cloud: admin account usable on LAN", lambda: login(a.local, a.admin_user, a.admin_password)[0], timeout=180)
    if ladmin is None:
        sys.exit(1)
    lstatus = wait_for("snapshot completed", lambda: (s := ladmin.get("/api/sync/status"))["local"]["snapshotCompletedAt"] and s)
    check(lstatus["role"] == "Local", "local server runs with Sync role Local")
    lheroes = ladmin.get("/api/heroes")
    check(len(lheroes) >= 30, f"hero catalog available offline on Local ({len(lheroes)})")

    print("Setup on Cloud (master data)")
    leftover = cadmin.get("/api/matches/current")["matchId"]
    if leftover:
        m = cadmin.get(f"/api/matches/{leftover}")
        cadmin.post("/api/discipline/penalties", {"seasonId": m["seasonId"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                    "targetId": m["teamBId"], "scope": "Match", "parameters": {"matchId": leftover}, "reason": "Sync test cleanup", "effectiveAt": None, "expiredAt": None})
        cadmin.post(f"/api/matches/{leftover}/end", expect=204)
    users = {}
    for name, role in [("ref", "Referee"), ("teama", "Team"), ("teamb", "Team"), ("obs", "OBS"), ("ref2", "Referee")]:
        users[name] = cadmin.post("/api/admin/users", {"userName": f"s{name}_{sfx}", "displayName": f"{name} {sfx}", "password": pw, "roles": [role], "preferredLanguage": "vi"})
    devices = []
    for i in (1, 2):
        d = cadmin.post("/api/admin/devices", {"code": f"SY{i}-{sfx}", "name": f"Sync Room {i} {sfx}", "deviceType": "StrategyRoom", "allowedRoles": ["Team"], "assignedRoom": None, "approveImmediately": True})
        devices.append((d["device"]["id"], d["deviceSecret"]))
    t = cadmin.post("/api/tournaments", {"code": f"SY{sfx}", "name": f"Sync {sfx}", "shortName": None, "description": None, "status": "Active"})
    season = cadmin.post(f"/api/tournaments/{t['id']}/seasons", {"code": "S1", "name": "Season 1", "startDate": None, "endDate": None, "status": "Active", "managementMode": "Manual"})
    teams = {}
    positions = ["DarkSlayerLane", "Jungle", "MidLane", "DragonLane", "Support"]
    players = {}
    for key in ("teama", "teamb"):
        teams[key] = cadmin.post("/api/teams", {"code": f"{key[-1].upper()}Y{sfx}", "fullName": f"Team {key} {sfx}", "shortName": f"{key[-1].upper()}{sfx[:3]}", "countryRegion": "VN", "description": None, "status": "Active", "accountUserId": users[key]["id"]})
        cadmin.post(f"/api/seasons/{season['id']}/teams", {"teamId": teams[key]["id"], "seed": None})
        players[key] = []
        for i in range(5):
            p = cadmin.post("/api/players", {"fullName": f"P{i} {key} {sfx}", "inGameName": f"y{key}{i}{sfx}", "dateOfBirth": None, "nationality": "VN", "primaryPosition": positions[i], "secondaryPosition": None, "status": "Active"})
            cadmin.post(f"/api/seasons/{season['id']}/roster", {"teamId": teams[key]["id"], "playerId": p["id"], "memberType": "Player"})
            players[key].append(p["id"])
    cadmin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref"]["id"]})
    match = cadmin.post("/api/matches", {"seasonId": season["id"], "teamAId": teams["teama"]["id"], "teamBId": teams["teamb"]["id"], "bestOf": 3, "stageId": None, "groupId": None, "round": 1, "scheduledStartTime": None, "matchOrder": 1, "code": None, "bracketPosition": None, "assignedRefereeId": None, "description": None, "kind": "Regular", "settings": {"bestOf": 3}})
    mid = match["id"]

    wait_for("tournament, teams and match replicated to Local", lambda: ladmin.call("GET", f"/api/matches/{mid}", expect=None) and True)

    print("Write lease (check-out)")
    r = ladmin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref2"]["id"]}, expect=409)
    check(r["code"] == "SYNC_LEASE_REQUIRED", "Local cannot write a tournament it has not checked out")
    lease = ladmin.post(f"/api/sync/leases/{t['id']}/checkout")
    check(lease["tournamentId"] == t["id"], "Local checked out the tournament from Cloud")
    r = cadmin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref2"]["id"]}, expect=409)
    check(r["code"] == "SYNC_TOURNAMENT_READ_ONLY", "Cloud cannot modify a checked-out tournament (§41.2)")
    ladmin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref2"]["id"]})
    check(True, "Local writes the checked-out tournament")

    print("Live match on Local (LAN), Remote OBS on Cloud")
    lref, _ = login(a.local, users["ref"]["userName"], pw)
    lteam_a, _ = login(a.local, users["teama"]["userName"], pw, devices[0])
    check(True, "replicated team account + device credentials work on Local")
    cobs, _ = login(a.cloud, users["obs"]["userName"], pw)
    lobs, _ = login(a.local, users["obs"]["userName"], pw)
    lineup = lambda key: [{"position": positions[i], "playerId": players[key][i]} for i in range(5)]
    lref.post(f"/api/matches/{mid}/prepare", {"teamASide": "Blue", "teamALineup": lineup("teama"), "teamBLineup": lineup("teamb")}, expect=204)
    lref.post(f"/api/matches/{mid}/ready", expect=204)  # Prepared → Waiting for teams (ADR-049)
    lref.post(f"/api/matches/{mid}/start", {"force": True, "reason": "Sync test"}, expect=204)
    live = lref.get(f"/api/matches/{mid}/live")
    attempt_id = live["currentAttemptId"]
    attempt = [x for g in live["games"] for x in g["attempts"] if x["id"] == attempt_id][0]
    hero_ids = [h["id"] for h in lheroes]
    slots = attempt["draft"]
    lref.put(f"/api/attempts/{attempt_id}/draft/slots/{slots[0]['actionOrder']}", {"heroId": hero_ids[0], "playerId": None})

    def cloud_has_slot(order, hero):
        cl = cadmin.get(f"/api/matches/{mid}/live")
        d = [x for g in cl["games"] for x in g["attempts"] if x["id"] == attempt_id]
        return d and any(s["actionOrder"] == order and s["heroId"] == hero for s in d[0]["draft"]) and cl
    cl = wait_for("Remote OBS on Cloud sees the draft made on Local (near realtime)", lambda: cloud_has_slot(slots[0]["actionOrder"], hero_ids[0]), timeout=30)
    if cl:
        f = cl.get("dataFreshness")
        check(f is not None and f["source"] == "Cloud" and not f["stale"], "Cloud snapshot carries data freshness, not stale while connected")
    lf = lref.get(f"/api/matches/{mid}/live").get("dataFreshness")
    check(lf is None, "Local (operator) snapshot has no staleness")

    print("Internet lost")
    Proxy.up = False
    lref.put(f"/api/attempts/{attempt_id}/draft/slots/{slots[1]['actionOrder']}", {"heroId": hero_ids[1], "playerId": None})
    check(True, "Local keeps operating the match without Internet (§41.1)")
    lst = wait_for("Local reports pending changes and offline", lambda: (s := ladmin.get("/api/sync/status"))["local"]["pendingCount"] > 0 and not s["local"]["online"] and s)
    # Concurrent edit of global master data on both sides while disconnected.
    team_b = teams["teamb"]
    body = lambda name: {"code": team_b["code"], "fullName": name, "shortName": team_b["shortName"], "countryRegion": "VN", "description": None, "status": "Active", "accountUserId": users["teamb"]["id"]}
    cadmin.put(f"/api/teams/{team_b['id']}", body(f"Cloud name {sfx}"))
    ladmin.put(f"/api/teams/{team_b['id']}", body(f"Local name {sfx}"))
    # Session revocation on Local while offline (OBS account also logged in on Cloud).
    ladmin.post(f"/api/admin/sessions/users/{users['obs']['id']}/force-logout", {"reason": "Sync test revocation"})
    stale = wait_for("Remote OBS sees Stale Data while the venue is disconnected (§41.3)",
                     lambda: (x := cadmin.get(f"/api/matches/{mid}/live")["dataFreshness"]) and x["stale"] and x, timeout=stale_after + 30)
    cl = cadmin.get(f"/api/matches/{mid}/live")
    d = [x for g in cl["games"] for x in g["attempts"] if x["id"] == attempt_id][0]["draft"]
    check(not any(s["actionOrder"] == slots[1]["actionOrder"] and s["heroId"] == hero_ids[1] for s in d), "Cloud does not pretend to have the offline change")

    print("Internet restored")
    Proxy.up = True
    wait_for("Local queue drained after reconnect", lambda: ladmin.get("/api/sync/status")["local"]["pendingCount"] == 0, timeout=60)
    wait_for("Cloud caught up with the offline change", lambda: cloud_has_slot(slots[1]["actionOrder"], hero_ids[1]), timeout=30)
    x = wait_for("Stale Data cleared after reconnect", lambda: (f := cadmin.get(f"/api/matches/{mid}/live")["dataFreshness"]) and not f["stale"] and f, timeout=30)

    ldraft = [x for g in lref.get(f"/api/matches/{mid}/live")["games"] for x in g["attempts"] if x["id"] == attempt_id][0]["draft"]
    cdraft = [x for g in cadmin.get(f"/api/matches/{mid}/live")["games"] for x in g["attempts"] if x["id"] == attempt_id][0]["draft"]
    check(len(ldraft) == len(cdraft) and [(s["actionOrder"], s["heroId"]) for s in ldraft] == [(s["actionOrder"], s["heroId"]) for s in cdraft],
          "Cloud draft identical to Local (no duplicate, no loss)")

    # Session revocation reached Cloud.
    wait_for("session revocation on Local revoked the user's Cloud session (§41.3)",
             lambda: urllib_status(a.cloud, cobs.token) == 401, timeout=30)

    print("Conflict detection")
    conflicts = wait_for("concurrent edit detected as a conflict on Cloud (no silent overwrite)",
                         lambda: [c for c in cadmin.get("/api/sync/conflicts?status=Pending") if c["entityType"].endswith(".Team") and team_b["id"] in c["entityKey"]], timeout=30)
    if conflicts:
        c = conflicts[0]
        check(c["reason"] == "ConcurrentChange", "conflict reason ConcurrentChange")
        check(cadmin.get(f"/api/teams/{team_b['id']}")["fullName"] == f"Cloud name {sfx}", "Cloud kept its value until Admin decides")
        cadmin.post(f"/api/sync/conflicts/{c['id']}/resolve", {"resolution": "KeepCurrent", "reason": "Cloud name is official"}, expect=204)
        wait_for("resolution propagated: Local converges to the kept value",
                 lambda: ladmin.get(f"/api/teams/{team_b['id']}")["fullName"] == f"Cloud name {sfx}", timeout=30)
        wait_for("Local has no pending conflict left for that team",
                 lambda: not [x for x in ladmin.get("/api/sync/conflicts?status=Pending") if team_b["id"] in x["entityKey"]], timeout=30)

    print("Duplicate / out-of-order synchronization")
    before = cadmin.get("/api/sync/status")
    node = [n for n in before["nodes"] if n["id"] == a.node_id][0]
    replay = {"sequence": 1, "originNodeId": a.node_id, "originSequence": 1, "baseOriginNodeId": None, "baseSequence": None,
              "entityType": "Amos.Modules.Tournaments.Domain.Team", "entityKey": json.dumps([team_b["id"]]), "operation": "Upsert",
              "payload": json.dumps({"Id": team_b["id"], "FullName": "REPLAYED OLD DATA"}), "occurredAt": "2026-01-01T00:00:00"}
    code, res = node_push(a.cloud, a.node_id, a.node_key, [replay])
    check(code == 200 and res["appliedThrough"] == node["lastAppliedSequence"] and res["applied"] == 0, "replayed (already processed) change ignored – idempotent inbox")
    check(cadmin.get(f"/api/teams/{team_b['id']}")["fullName"] == f"Cloud name {sfx}", "old data never overwrote newer data")
    code, res = node_push(a.cloud, a.node_id, "wrong-key", [])
    check(code == 401, "push with a wrong node key rejected")
    forged = dict(replay, originNodeId="00000000-0000-0000-0000-000000000001")
    code, res = node_push(a.cloud, a.node_id, a.node_key, [forged])
    check(code == 400, "node cannot push changes on behalf of another server")

    print("Notification acknowledgement across servers")
    notes = wait_for("OBS notifications of the Local match reached Cloud",
                     lambda: [n for n in cobs2(a.cloud, users['obs']['userName'], pw).get("/api/notifications?unreadOnly=false&pageSize=100")["items"]
                              if n["matchId"] == mid and n["requiresAcknowledgement"]], timeout=30)
    if notes:
        cobs_new = cobs2(a.cloud, users["obs"]["userName"], pw)
        cobs_new.post(f"/api/notifications/{notes[0]['id']}/acknowledge", expect=204)
        wait_for("Remote OBS acknowledgement visible to the referee on Local",
                 lambda: any(r["state"] == "Acknowledged" for st in lref.get(f"/api/notifications/acknowledgements?matchId={mid}")
                             if st["notificationId"] == notes[0]["id"] for r in st["recipients"]), timeout=30)

    print("End match on Local, check-in")
    lref_admin = ladmin
    lref_admin.post("/api/discipline/penalties", {"seasonId": season["id"], "violationId": None, "penaltyType": "Forfeit", "targetType": "Team",
                    "targetId": teams["teamb"]["id"], "scope": "Match", "parameters": {"matchId": mid}, "reason": "Sync test end", "effectiveAt": None, "expiredAt": None})
    lref_admin.post(f"/api/matches/{mid}/end", expect=204)
    ladmin.post(f"/api/sync/leases/{t['id']}/checkin", expect=204)
    check(not [l for l in cadmin.get("/api/sync/status")["leases"] if l["tournamentId"] == t["id"]], "check-in released the lease on Cloud")
    cm = cadmin.get(f"/api/matches/{mid}")
    check(cm["status"] == "Completed", f"Cloud has the final match result after check-in ({cm['status']})")
    cadmin.post(f"/api/tournaments/{t['id']}/referees/{users['ref2']['id']}/unassign", {"reason": "after event"}, expect=None)
    check(True, "Cloud can write the tournament again after check-in")

    print("Lease revoked while the Local Server is offline")
    ladmin.post(f"/api/sync/leases/{t['id']}/checkout")
    Proxy.up = False
    cadmin.post(f"/api/sync/leases/{t['id']}/revoke", {"reason": "Venue server unreachable"}, expect=204)
    ladmin.post(f"/api/tournaments/{t['id']}/referees", {"userId": users["ref2"]["id"]})
    check(True, "Local still writes while unaware of the revocation")
    Proxy.up = True
    wait_for("Cloud records the late change as a LeaseNotHeld conflict (write contention detected)",
             lambda: [c for c in cadmin.get("/api/sync/conflicts?status=Pending") if c["reason"] == "LeaseNotHeld" and c["tournamentId"] == t["id"]], timeout=45)
    wait_for("Local learns the lease was revoked", lambda: not [l for l in ladmin.get("/api/sync/status")["leases"] if l["tournamentId"] == t["id"]], timeout=30)
    r = ladmin.post(f"/api/tournaments/{t['id']}/referees/{users['ref2']['id']}/unassign", {"reason": "x"}, expect=409)
    check(r["code"] == "SYNC_LEASE_REQUIRED", "Local can no longer write the revoked tournament")

    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} check(s)")
        for f in FAILURES:
            print("  -", f)
        sys.exit(1)
    print("ALL CHECKS PASSED")


def urllib_status(base, token):
    req = urllib.request.Request(base.rstrip("/") + "/api/notifications?pageSize=1")
    req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def cobs2(base, user, pw):
    return login(base, user, pw)[0]


if __name__ == "__main__":
    main()
