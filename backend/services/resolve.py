"""What a pasted address is: a shipped conference edition, a YouTube playlist (listed through the official API or the public page), a single
video, or unknown. Nothing else is ever fetched: unknown addresses are not crawled. Also the visitor-requested conference list (addresses only)."""
import hashlib
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from urllib.parse import parse_qs, urlparse

from .. import guard, limits
from . import catalog, discovery, usage, youtube_api
from .store import store

DAY = 24 * 3600
MAX_TALKS = limits.number("LIMIT_PLAYLIST_TALKS")      # the ceiling a single playlist may have; a larger one is refused up front
LIST_FRESH_S = 7 * DAY       # a playlist's list of ids is only a cache: after this it is read again. Videos themselves are kept for ever
ABSTRACT_CHARS = 200         # in the list; the full description lives in the video record
_YT = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}
_LIST = re.compile(r"[A-Za-z0-9_-]{10,50}")
_VID = re.compile(r"[A-Za-z0-9_-]{11}")
_lock = threading.Lock()


def youtube_ref(url: str) -> tuple[Optional[str], Optional[str]]:
    """(playlist id, video id) found in a YouTube address; None for the parts it does not have."""
    p = urlparse(url.strip())
    host = (p.hostname or "").lower()
    q = parse_qs(p.query)
    lst = (q.get("list") or [None])[0]
    lst = lst if lst and _LIST.fullmatch(lst) else None
    vid = None
    if host == "youtu.be":
        vid = p.path.strip("/").split("/")[0]
    elif host in _YT:
        m = re.match(r"/(?:shorts|embed|live)/([^/?#]+)", p.path)
        vid = m.group(1) if m else (q.get("v") or [None])[0] if p.path.rstrip("/") == "/watch" else None
    return lst, (vid if vid and _VID.fullmatch(vid) else None)


def _talk(vid: str, title: str) -> dict:
    return {"id": vid, "title": title, "track": None, "level": None, "speakers": [], "abstract": "",
            "url": f"https://www.youtube.com/watch?v={vid}", "video_id": vid, "provenance": "playlist", "attrs": {}}


def _plain_talk(vid: str, title: str, abstract: str = "") -> dict:
    return {**_talk(vid, title), "abstract": abstract}


def _plan(list_id: str) -> Optional[dict]:
    """With the YouTube key: read the playlist's size (1 unit) and refuse, before anything is loaded or any allowance is used, when it cannot be
    loaded whole today. Returns {title, count, pages}, or None when there is no key (the first page is read from the public page instead)."""
    if not youtube_api.enabled():
        return None
    guard.spend("youtube", 1)           # the size lookup
    info = youtube_api.playlist_info(list_id)
    if info is None:
        return None
    count = int(info.get("count") or 0)
    if count > MAX_TALKS:
        raise guard.LimitHit("playlist_too_large", f"This playlist has {count:,} videos, more than we load from one playlist. Paste a smaller playlist, such as one conference's sessions.", 0)
    pages = count // 50 + 1
    if pages > guard.remaining("youtube"):
        r = guard.reset_in_s()
        raise guard.LimitHit("loading_budget_too_small", f"This playlist has {count:,} videos. Loading it needs more of today's shared loading capacity than is left, so we did not start. Try again {guard._when(r)} (00:00 UTC), or paste a smaller playlist.", r)
    return {"title": info.get("title"), "count": count, "pages": pages}


def _build(list_id: str, plan: Optional[dict]) -> Optional[dict]:
    """Read a playlist and keep what we learn. Videos are saved one by one (title, description) so every input shares them; the playlist itself
    is only an id list."""
    info = plan
    full = False
    items = None
    if plan is not None:
        guard.spend("youtube", plan["pages"])
        items = youtube_api.playlist_items(list_id, limit=MAX_TALKS)
        full = items is not None
    if items is None:
        items = discovery.fetch_playlist(list_id)
    if not items:
        return None
    complete = full
    note = "Every video of this playlist." if complete else "Only the first videos of this playlist could be read (about 100), so the list may be incomplete."
    store.kv_put_many({f"video:{i['video_id']}": {"title": i.get("title", ""), "description": i.get("description", ""), "published": i.get("published", ""),
                                                   "channel": i.get("channel", "")} for i in items}, keep=True)
    return {"id": f"playlist:{list_id}", "name": (info or {}).get("title") or "YouTube playlist", "organizer": None, "year": None, "complete": complete, "note": note,
            "lane_field": None, "facets": [], "talks": [_plain_talk(i["video_id"], i.get("title", ""), (i.get("description") or "")[:ABSTRACT_CHARS]) for i in items]}


_list_locks: dict[str, threading.Lock] = {}


def _fresh_list(list_id: str) -> Optional[dict]:
    r = store.kv_get(f"playlist:{list_id}")
    return r["catalog"] if isinstance(r, dict) and isinstance(r.get("catalog"), dict) and time.time() - r.get("built", 0) < LIST_FRESH_S else None


def playlist_catalog(list_id: str, ip: str = "") -> Optional[dict]:
    """The catalog-shaped object of a playlist: an id list kept for a week, rebuilt when it lapses. A new playlist costs the visitor one of their
    daily allowance (after the size check, so a refused one costs nothing) and the service some YouTube quota. None when it cannot be read; that
    is remembered for a day."""
    cat = _fresh_list(list_id)
    if not cat:
        bad = store.kv_get(_bad_key(list_id))
        if isinstance(bad, dict) and time.time() - bad.get("at", 0) < DAY:
            return None
        with _lock:
            lock = _list_locks.setdefault(list_id, threading.Lock())
        with lock:                                   # one build per playlist at a time; other playlists are not held up
            cat = _fresh_list(list_id)
            if not cat:
                plan = _plan(list_id)
                if ip:
                    guard.new_playlist_allowed(ip)
                cat = _build(list_id, plan)
                if not cat:
                    store.kv_put(_bad_key(list_id), {"at": time.time()})
                    return None
                store.kv_put(f"playlist:{list_id}", {"built": time.time(), "catalog": cat})
    done = catalog.parsed_set([t["video_id"] for t in cat["talks"]])
    return {**cat, "talks": [{**t, "parsed": t["video_id"] in done} for t in cat["talks"]]}


def _bad_key(list_id: str) -> str:
    return f"bad-link:{list_id}"


def playlist_video_title(vid: str, catalog_id: Optional[str] = None) -> Optional[str]:
    """The title of a talk that was loaded from some playlist (its video record), or of the single video pasted as its own catalog; else None."""
    if catalog_id and catalog_id == f"video:{vid}" and _VID.fullmatch(vid):
        return f"YouTube video {vid}"
    rec = store.kv_get(f"video:{vid}")
    return rec.get("title", "") if isinstance(rec, dict) else None


def resolve(url: str, ip: str = "") -> dict:
    cid = catalog.match(url)
    if cid:
        return {"kind": "catalog", "id": cid}
    lst, vid = youtube_ref(url)
    if lst:
        cat = playlist_catalog(lst, ip)
        if cat:
            return {"kind": "playlist", "id": cat["id"], "catalog": cat}
    if vid:
        return {"kind": "video", "video_id": vid}
    return {"kind": "unknown"}


def normalise(url: str) -> str:
    p = urlparse(url.strip())
    return f"{p.scheme.lower()}://{(p.hostname or '').lower()}{f':{p.port}' if p.port else ''}{p.path.rstrip('/')}{'?' + p.query if p.query else ''}"


def request_conference(url: str, note: Optional[str]) -> int:
    """Remember that someone wants this conference: normalised address, note, first-seen time and a count. Nothing about the viewer."""
    n = normalise(url)
    key = "conference-request:" + hashlib.sha1(n.encode()).hexdigest()
    with _lock:
        cur = store.kv_get(key)
        if not isinstance(cur, dict):
            cur = {"url": n, "note": "", "first_seen": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "count": 0}
        cur["count"] += 1
        cur["note"] = cur.get("note") or (note or "").strip()
        store.kv_put(key, cur, keep=True)
    usage.record_request_for_conference(n)
    return cur["count"]
