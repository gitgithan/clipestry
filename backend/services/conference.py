"""Conference mode: pick the best event videos from the channel RSS, parse them in the background, merge concepts."""
import re
import threading
import contextvars
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from .. import config
from . import discovery, gemini_media
from .store import cached, store

MEGA_S = 3 * 3600
PRE = {f.stem for f in (config.FIXTURES_DIR / "preparsed").glob("*.json")}
_lock = threading.Lock()
_jobs: dict[str, dict] = {}          # video_id -> status row
_order: list[str] = []
_pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="conf")
_scan_lock = threading.Lock()


def norm_key(label: str) -> str:
    """Merge key for ideas across talks: lowercase, punctuation to spaces, spaces collapsed."""
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", (label or "").lower(), flags=re.U)).strip()


def _stored(vid: str) -> Optional[dict]:
    """The saved graph for a talk, only when it has at least one concept."""
    g = store.get_graph(vid)
    return g if g and g.get("concepts") else None


def real_duration(vid: str) -> Optional[int]:
    """The video's real length from YouTube, cached without expiry (lengths don't change)."""
    return cached(f"dur:{vid}", lambda: discovery.video_duration(vid), keep=True)


def _channel_id(channel: Optional[str]) -> Optional[str]:
    if not channel:
        return "UCd6MoB9NC6uYN2grvUNT-Zg"
    return discovery.resolve_channel_id(channel)


def _gather(channel: Optional[str], event: Optional[str]) -> tuple[list[dict], str, int]:
    """Candidate event videos with title, duration and parsed flag, and how many videos were searched. No Gemini calls."""
    cid = _channel_id(channel or config.DEFAULT_CHANNEL_URL) or "UCd6MoB9NC6uYN2grvUNT-Zg"
    listing = discovery.fetch_uploads(cid) or discovery.fetch_rss(cid)   # the uploads page has up to 100; the RSS feed only the latest 15
    topic = event or "AWS re:Invent 2026"
    cands: dict[str, dict] = {c["video_id"]: dict(c) for c in listing if c.get("video_id")}
    # already-parsed videos that match the event are free: always candidates
    try:
        for r in store.list_sessions():
            t = r["title"] or ""
            if r["id"] not in cands and (r["id"] in PRE or re.search(r"re:?\s?invent|reinvent", t, re.I)):
                cands[r["id"]] = {"video_id": r["id"], "title": t, "published": ""}
    except Exception:
        pass

    def enrich(c: dict) -> dict:
        g = _stored(c["video_id"])
        c["parsed"] = bool(g)
        d = (g or {}).get("video", {}).get("duration_s") if g else None
        real = real_duration(c["video_id"])
        c["duration_s"] = real or d
        # a parse can cover less than the whole video (long keynotes): say how far its ideas reach
        c["covered_s"] = d if (g and real and d and d < 0.9 * real) else None
        if g and not c.get("title"):
            c["title"] = g["video"]["title"]
        return c

    searched = len(cands)
    best = sorted(cands.values(), key=lambda c: -discovery.score_candidate({"title": c.get("title", ""), "published": c.get("published", "")}, topic)[0])
    with ThreadPoolExecutor(max_workers=8) as ex:
        rows = list(ex.map(enrich, best[:40]))   # lengths are looked up for the 40 best title matches only
    return [r for r in rows if r["title"]], topic, searched


def _score(r: dict, topic: str, prefer_short: bool) -> float:
    """Ranking score: title match, keynote, already parsed (free), short, recap."""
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
    """The recommended set: skip talks over MEGA_S when there are enough others, then the best keynote(s) and short talks."""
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
    rows, topic, _ = _gather(channel, event)
    return _choose(rows, topic, limit, prefer_short)


def candidates(channel: Optional[str] = None, event: Optional[str] = None, limit: int = 6) -> tuple[list[dict], int]:
    """The best-matching talks (with the number of videos searched), each with why it is (not) recommended. Parses nothing."""
    rows, topic, searched = _gather(channel, event)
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
                    "score": round(_score(r, topic, True), 1), "why": why, "covered_s": r.get("covered_s"),
                    "est_parse_s": 0 if r["parsed"] else (120 if d > 1800 else 55)})
    return out, searched


def _run(vid: str) -> None:
    """Background parse of one talk; updates its row in _jobs."""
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
        try:      # real parse times, to calibrate the estimate shown in the picker
            from . import usage
            usage._emit({"event": "parse_done", "talk": vid, "video_s": j.get("duration_s") or 0, "secs": round(j["ended"] - (j.get("started") or j["ended"]), 1), "status": j["status"], "viewer": usage.viewer.get()})
        except Exception:  # noqa: BLE001
            pass


def _catalog_title(vid: str, catalog_id: Optional[str] = None) -> Optional[str]:
    """The title of a talk that belongs to a shipped catalog or a playlist catalog built by resolve; None for any other video."""
    from . import catalog, resolve
    t = catalog.video_title(vid)
    return t if t is not None else resolve.playlist_video_title(vid, catalog_id)


def _catalog_row(vid: str, title: str) -> dict:
    g = _stored(vid)
    dur = (g or {}).get("video", {}).get("duration_s") if g else None
    try:
        dur = real_duration(vid) or dur
    except Exception:
        pass
    return {"video_id": vid, "title": (g or {}).get("video", {}).get("title") or title or vid, "duration_s": dur, "published": "", "parsed": bool(g)}


def scan(channel: Optional[str] = None, event: Optional[str] = None, limit: int = 6, prefer_short: bool = True,
         max_new: Optional[int] = None, video_ids: Optional[list[str]] = None, catalog_id: Optional[str] = None) -> list[dict]:
    """Queue the chosen talks for parsing (already-parsed ones are done at once). max_new caps new parses."""
    with _scan_lock:
        if video_ids:   # the user chose exactly these talks: parse only them (never more than asked)
            ids = list(dict.fromkeys(video_ids))
            known = {v: _catalog_title(v, catalog_id) for v in ids}      # talks of shipped or playlist catalogs
            by = {}
            if any(t is None for t in known.values()):
                rows, _, _ = _gather(channel, event)
                by = {r["video_id"]: r for r in rows}
            for v, t in known.items():
                if t is not None and v not in by:
                    by[v] = _catalog_row(v, t)
            chosen = [by[v] for v in dict.fromkeys(video_ids) if v in by][:10]
        else:
            chosen = pick(channel, event, max(1, min(limit, 12)), prefer_short)
        from .. import guard
        need = sum(1 for r in chosen if not _stored(r["video_id"]) and (_jobs.get(r["video_id"]) or {}).get("status") not in ("queued", "parsing"))
        if need:
            guard.check_parse(min(need, max_new) if max_new is not None else need)      # refuse here, in the request, with a message the visitor sees; nothing is queued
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
                    _pool.submit(contextvars.copy_context().run, _run, vid)      # the job keeps who asked (visitor or developer) for its cost record
                _jobs[vid] = row
                out.append({"video_id": vid, "title": row["title"], "duration_s": row["duration_s"], "published": row["published"],
                            "status": "parsed" if row["status"] == "done" else "queued"})
        return out


def status() -> dict:
    """Progress of the current scan, one row per chosen talk."""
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


def _video_row(g: dict) -> dict:
    vid, d = g["video"]["video_id"], g["video"].get("duration_s")
    real = real_duration(vid)
    return {"video_id": vid, "title": g["video"]["title"], "duration_s": real or d, "concepts": len(g["concepts"]),
            "covered_s": d if (real and d and d < 0.9 * real) else None}


def _done_graphs() -> list[dict]:
    gs = []
    for vid in list(_order):
        if _jobs.get(vid, {}).get("status") == "done":
            g = _stored(vid)
            if g:
                gs.append(g)
    return gs


def concepts() -> dict:
    """Ideas from every finished talk in the current scan, merged by norm_key, shared-by-most first."""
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
    return {"concepts": items, "videos": [_video_row(g)
                                          for g in _done_graphs()]}


