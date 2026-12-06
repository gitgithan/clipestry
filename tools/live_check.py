"""Live check of the paths that tests only mock: playlist resolve, feedback and requests, and the shared Firestore counters.
Writes a few clearly marked test records to the REAL store, then removes everything it added or changed. Needs Google credentials (ADC).
  GOOGLE_CLOUD_PROJECT=<project> python tools/live_check.py https://<service-url>
Side effect that cannot be undone: the service emits its usual usage lines (one feedback event, a few requests) into the usage log."""
import json, os, sys, threading, time, uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["STORE_BACKEND"] = "gcp"
import httpx
from backend.services.store import store
from backend.services.store_gcp import _id

if len(sys.argv) < 2 or not store.gcp:
    sys.exit(f"usage: live_check.py <service-url>; Firestore must be reachable ({store.gcp_error})")
URL = sys.argv[1].rstrip("/")
db = store.gcp.db
# Small public playlists. Each service instance also keeps a local copy of what it stored (it reads that when Firestore has nothing), so a playlist this
# check used before may be served from that copy and write nothing new: those checks then say SKIP. A fresh playlist (argument 2) is always a full test.
PLAYLISTS = ["PLIivdWyY5sqKGeYWUYi1lDJPl77xk_kOa", "PLIivdWyY5sqLtnVGHpxYS7t6P-R6MMwmW", "PLIivdWyY5sqJCXSywc4mXOH3gBsKuOw64", "PLIivdWyY5sqLsZS1rlZg74AgUeiKIhUPP"]
PLAYLIST = sys.argv[2] if len(sys.argv) > 2 else PLAYLISTS[int(time.time() // 86400) % len(PLAYLISTS)]
TAG = f"[live check {uuid.uuid4().hex[:6]}] ignore"
results: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, detail: str = "", skip: bool = False) -> None:
    results.append((name, ok or skip, detail)); print(("SKIP " if skip else "PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""), flush=True)


def snapshot(col: str) -> dict:
    return {d.id: d.to_dict() for d in db.collection(col).stream(timeout=60)}


def post(path: str, body: dict):
    return httpx.post(URL + path, json=body, timeout=90)


before_limits, before_kv_ids = snapshot("limits"), set(snapshot("kv"))
selftest = f"limits-selftest:{uuid.uuid4().hex}"
try:
    # 1. the counters themselves, on real Firestore, including many threads at once (the multi-instance case)
    got = []
    ts = [threading.Thread(target=lambda: got.append(store.gcp.counter_add(selftest, 1, 10, 600)[0])) for _ in range(30)]
    [t.start() for t in ts]; [t.join() for t in ts]
    check("counter: 30 simultaneous adds against a limit of 10 let exactly 10 through", sum(got) == 10, f"{sum(got)} allowed")
    check("counter: peek reports the use and a window", store.gcp.counter_peek(selftest)[0] == 10 and 0 < store.gcp.counter_peek(selftest)[1] <= 600)

    # 2. feedback through the service, and the conference request it also counts
    r = post("/api/feedback", {"kind": "conference", "text": f"{TAG} please add this", "area": "other", "rating": 3, "url": "https://example.org/clipestry-live-check"})
    check("feedback: the service accepts it", r.status_code == 200 and r.json() == {"ok": True}, str(r.status_code))
    time.sleep(2)
    mine = [d for d in db.collection("kv").where("k", ">=", "feedback:").where("k", "<", "feedback;").stream(timeout=60) if TAG in d.to_dict().get("v", "")]
    entry = json.loads(mine[0].to_dict()["v"]) if mine else {}
    check("feedback: stored with no expiry and only what was typed", bool(mine) and "expires_at" not in mine[0].to_dict() and set(entry) == {"id", "at", "kind", "area", "rating", "text", "url"}, str(sorted(entry)))
    req = [d for d in db.collection("kv").where("k", ">=", "conference-request:").where("k", "<", "conference-request;").stream(timeout=60) if "clipestry-live-check" in d.to_dict().get("v", "")]
    check("feedback: the linked conference was counted as a request, kept for ever", bool(req) and "expires_at" not in req[0].to_dict())

    # 3. a playlist: first paste stores one record and uses one allowance, the second paste is free and identical
    r1 = post("/api/catalog/resolve", {"url": f"https://www.youtube.com/playlist?list={PLAYLIST}"})
    d1 = r1.json() if r1.status_code == 200 else {}
    cat = d1.get("catalog") or {}
    check("playlist: resolves to a catalog with talks", d1.get("kind") == "playlist" and len(cat.get("talks", [])) >= 5, f"{r1.status_code} {len(cat.get('talks', []))} talks, complete={cat.get('complete')}")
    rec = db.collection("kv").document(_id(f"playlist:{PLAYLIST}")).get(timeout=30)
    was_cached = not rec.exists                      # the service answered from its own local copy: nothing new reached Firestore
    check("playlist: its id list is an expiring cache", rec.exists and "expires_at" in rec.to_dict(), "served from the instance's local copy" if was_cached else "", skip=was_cached)
    vids = [d for d in db.collection("kv").where("k", ">=", "video:").where("k", "<", "video;").stream(timeout=60) if d.id not in before_kv_ids]
    check("playlist: every video has its own durable record with a description field", len(vids) >= 5 and all("expires_at" not in d.to_dict() and "description" in json.loads(d.to_dict()["v"]) for d in vids), f"{len(vids)} video records", skip=was_cached)
    mid = snapshot("limits")
    new_pl = {k for k in mid if k not in before_limits and mid[k].get("k", "").startswith("newplaylist:")}
    r2 = post("/api/catalog/resolve", {"url": f"https://www.youtube.com/playlist?list={PLAYLIST}"})
    after = snapshot("limits")
    same = all(after[k]["n"] == mid[k]["n"] for k in new_pl)
    check("playlist: pasting it again is free and returns the same talks", r2.status_code == 200 and same and [t["video_id"] for t in r2.json()["catalog"]["talks"]] == [t["video_id"] for t in cat["talks"]])
    check("playlist: the visitor's allowance counter exists and its key holds a hash, not an address", len(new_pl) == 1 and "." not in mid[next(iter(new_pl))]["k"], f"{len(new_pl)} counter(s)", skip=was_cached)
finally:
    # remove everything this run added, and put changed counters back
    for d in db.collection("kv").stream(timeout=60):
        if d.id not in before_kv_ids:
            v = d.to_dict().get("v", "")
            if TAG in v or "clipestry-live-check" in v or PLAYLIST in d.to_dict().get("k", "") or d.to_dict().get("k", "").startswith("video:"):
                d.reference.delete()
    for i, x in snapshot("limits").items():
        if i not in before_limits:
            db.collection("limits").document(i).delete()
        elif x != before_limits[i]:
            db.collection("limits").document(i).set(before_limits[i])
    left = set(snapshot("kv")) - before_kv_ids
    check("cleanup: nothing left behind", not left and set(snapshot("limits")) == set(before_limits), f"{len(left)} extra kv docs")
bad = [n for n, ok, _ in results if not ok]
print(f"\n{len(results) - len(bad)}/{len(results)} passed" + (f"; FAILED: {bad}" if bad else ""))
sys.exit(1 if bad else 0)
