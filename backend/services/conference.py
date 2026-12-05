"""Conference mode: pick the best event videos from the channel RSS, parse them in the background, merge concepts."""
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from .. import config
from . import discovery, gemini_media
from .cloudflare_store import store

MEGA_S = 3 * 3600
PRE = {f.stem for f in (config.FIXTURES_DIR / "preparsed").glob("*.json")}
_lock = threading.Lock()
_jobs: dict[str, dict] = {}          # video_id -> status row
_order: list[str] = []
_pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="conf")
_scan_lock = threading.Lock()


def norm_key(label: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", (label or "").lower(), flags=re.U)).strip()


def _stored(vid: str) -> Optional[dict]:
    g = store.get_graph(vid)
    return g if g and g.get("concepts") else None


def _channel_id(channel: Optional[str]) -> Optional[str]:
    if not channel:
        return "UCd6MoB9NC6uYN2grvUNT-Zg"
    return discovery.resolve_channel_id(channel)


def _gather(channel: Optional[str], event: Optional[str]) -> tuple[list[dict], str]:
    """All candidate event videos with title, duration and parsed flag. No Gemini calls."""
    cid = _channel_id(channel or config.DEFAULT_CHANNEL_URL) or "UCd6MoB9NC6uYN2grvUNT-Zg"
    rss = discovery.fetch_rss(cid)
    topic = event or "AWS re:Invent 2026"
    cands: dict[str, dict] = {c["video_id"]: dict(c) for c in rss if c.get("video_id")}
    # already-parsed videos that match the event are free: always candidates
    try:
        for r in store.local.sql("SELECT session_id AS id, title, graph_json FROM sessions WHERE session_id NOT LIKE 'zz_%'"):
            t = r["title"] or ""
            if r["id"] not in cands and (r["id"] in PRE or re.search(r"re:?\s?invent|reinvent", t, re.I)):
                cands[r["id"]] = {"video_id": r["id"], "title": t, "published": ""}
    except Exception:
        pass

    def enrich(c: dict) -> dict:
        g = _stored(c["video_id"])
        c["parsed"] = bool(g)
        d = (g or {}).get("video", {}).get("duration_s") if g else None
        c["duration_s"] = d or discovery.video_duration(c["video_id"])
        if g and not c.get("title"):
            c["title"] = g["video"]["title"]
        return c

    with ThreadPoolExecutor(max_workers=8) as ex:
        rows = list(ex.map(enrich, list(cands.values())[:30]))
    return [r for r in rows if r["title"]], topic


def _score(r: dict, topic: str, prefer_short: bool) -> float:
    t = r["title"].lower()
    s = discovery.score_candidate({"title": r["title"], "published": r.get("published", "")}, topic)[0]
    if "keynote" in t:
        s += 3
    if r["parsed"]:
        s += 2.5
    d = r["duration_s"] or 0
    if prefer_short and 90 <= d <= 1500:
        s += 1.5
    if re.search(r"recap|まとめ|速報|summary", t):
        s += 1
    return s


def _choose(rows: list[dict], topic: str, limit: int, prefer_short: bool) -> list[dict]:
    ok = [r for r in rows if not r["duration_s"] or r["duration_s"] <= MEGA_S]
    if len(ok) < limit:
        ok += [r for r in rows if r not in ok]
    ok.sort(key=lambda r: -_score(r, topic, prefer_short))
    # mix: top keynotes, then shorter ones
    keys = [r for r in ok if "keynote" in r["title"].lower() and (r["duration_s"] or 0) <= MEGA_S]
    n_key = max(1, limit // 2) if prefer_short else limit
    chosen = keys[:n_key]
    rest = sorted(ok, key=lambda r: (not (prefer_short and 90 <= (r["duration_s"] or 0) <= 1500), -_score(r, topic, prefer_short))) if prefer_short else ok
    for r in rest:
        if len(chosen) >= limit:
            break
        if r not in chosen:
            chosen.append(r)
    return chosen[:limit]


def pick(channel: Optional[str], event: Optional[str], limit: int, prefer_short: bool) -> list[dict]:
    rows, topic = _gather(channel, event)
    return _choose(rows, topic, limit, prefer_short)


def candidates(channel: Optional[str] = None, event: Optional[str] = None, limit: int = 6) -> list[dict]:
    """Everything the user could scan, best first, each with why it is (not) recommended. Parses nothing."""
    rows, topic = _gather(channel, event)
    rec = {r["video_id"] for r in _choose(rows, topic, max(1, min(limit, 10)), True)}
    out = []
    for r in sorted(rows, key=lambda r: -_score(r, topic, True)):
        d = r["duration_s"] or 0
        title = r["title"].lower()
        why = []
        if r["parsed"]:
            why.append("already parsed: free and instant")
        if "keynote" in title:
            why.append("keynote")
        if not r["parsed"]:
            if d > MEGA_S:
                why.append("very long: skipped by default")
            elif d > 1800:
                why.append("long: about 2 min to parse")
            elif 90 <= d <= 1500:
                why.append("short: about 1 min to parse")
        out.append({"video_id": r["video_id"], "title": r["title"], "duration_s": r["duration_s"] or None, "published": r.get("published", ""),
                    "parsed": r["parsed"], "keynote": "keynote" in title, "recommended": r["video_id"] in rec,
                    "score": round(_score(r, topic, True), 1), "why": why,
                    "est_parse_s": 0 if r["parsed"] else (120 if d > 1800 else 55)})
    return out


def _run(vid: str) -> None:
    j = _jobs[vid]
    j.update(status="parsing", started=time.time())
    try:
        g = discovery.discover({"video_id": vid})
        if gemini_media.enabled() and g.get("source") == "fixture":
            raise RuntimeError("live parse fell back to fixture: " + "; ".join(map(str, g.get("notes", [])[-2:]))[:200])
        j.update(status="done", concepts=len(g.get("concepts", [])), duration_s=g["video"].get("duration_s") or j.get("duration_s"),
                 title=g["video"].get("title") or j["title"])
    except Exception as e:  # noqa: BLE001
        j.update(status="failed", error=str(e)[:300])
    finally:
        j["ended"] = time.time()


def scan(channel=None, event=None, limit: int = 6, prefer_short: bool = True, max_new: Optional[int] = None, video_ids: Optional[list] = None) -> list[dict]:
    with _scan_lock:
        if video_ids:   # the user chose exactly these talks: parse only them (never more than asked)
            rows, _ = _gather(channel, event)
            by = {r["video_id"]: r for r in rows}
            chosen = [by[v] for v in dict.fromkeys(video_ids) if v in by][:10]
        else:
            chosen = pick(channel, event, max(1, min(limit, 12)), prefer_short)
        new = 0
        out = []
        with _lock:
            _order.clear()
            for r in chosen:
                vid = r["video_id"]
                _order.append(vid)
                g = _stored(vid)
                prev = _jobs.get(vid)
                row = {"video_id": vid, "title": r["title"], "duration_s": r["duration_s"], "published": r.get("published", ""),
                       "status": "queued", "concepts": 0, "error": None, "started": None, "ended": None}
                if g:
                    row.update(status="done", concepts=len(g["concepts"]), started=time.time(), ended=time.time())
                elif prev and prev["status"] in ("queued", "parsing"):
                    row = prev
                elif max_new is not None and new >= max_new:
                    row.update(status="skipped", error="over max_new cap")
                else:
                    new += 1
                    _jobs[vid] = row
                    _pool.submit(_run, vid)
                _jobs[vid] = row
                out.append({"video_id": vid, "title": row["title"], "duration_s": row["duration_s"], "published": row["published"],
                            "status": "parsed" if row["status"] == "done" else "queued"})
        return out


def status() -> dict:
    now = time.time()
    vids = []
    with _lock:
        for vid in _order:
            j = _jobs[vid]
            el = (j["ended"] or now) - j["started"] if j.get("started") else 0
            vids.append({"video_id": vid, "title": j["title"], "duration_s": j["duration_s"], "status": j["status"],
                         "concepts": j["concepts"], "elapsed_s": round(el, 1), "error": j["error"]})
    return {"videos": vids, "done": sum(v["status"] == "done" for v in vids),
            "total": len(vids), "running": any(v["status"] in ("queued", "parsing") for v in vids)}


def _done_graphs() -> list[dict]:
    gs = []
    for vid in list(_order):
        if _jobs.get(vid, {}).get("status") == "done":
            g = _stored(vid)
            if g:
                gs.append(g)
    return gs


def concepts() -> dict:
    pool: dict[str, dict] = {}
    for g in _done_graphs():
        vid = g["video"]["video_id"]
        for c in g["concepts"]:
            k = norm_key(c["label"])
            if not k:
                continue
            e = pool.setdefault(k, {"key": k, "label": c["label"], "summary": c.get("summary", ""), "videos": [],
                                    "kind": c.get("kind", "CONCEPT"), "level": c.get("level", 2) or 2})
            if all(v["video_id"] != vid for v in e["videos"]):
                e["videos"].append({"video_id": vid, "concept_id": c["id"], "start_s": c.get("start_s", 0)})
            e["level"] = min(e["level"], c.get("level", 2) or 2)
            if len(c.get("summary", "")) > len(e["summary"]):
                e["summary"] = c["summary"]
    items = sorted(pool.values(), key=lambda e: (-len(e["videos"]), e["level"], e["label"].lower()))
    return {"concepts": items, "videos": [{"video_id": g["video"]["video_id"], "title": g["video"]["title"],
                                           "duration_s": g["video"].get("duration_s"), "concepts": len(g["concepts"])}
                                          for g in _done_graphs()]}


KEY = "conference:knowledge"


def get_knowledge() -> dict:
    return store.kv_get(KEY) or {}


def set_knowledge(items: list[dict]) -> dict:
    k = dict(get_knowledge())
    for it in items:
        if it["state"] == "neutral":
            k.pop(it["key"], None)
        else:
            k[it["key"]] = it["state"]
    store.kv_put(KEY, k)
    # fan out to each parsed video's session; ids per video from the merged pool
    pool = {e["key"]: e for e in concepts()["concepts"]}
    per: dict[str, list[dict]] = {}
    for it in items:
        e = pool.get(it["key"])
        for v in (e["videos"] if e else []):
            per.setdefault(v["video_id"], []).append({"concept_id": v["concept_id"], "state": it["state"]})
    for vid, its in per.items():
        store.set_knowledge(vid, its)
    return k
