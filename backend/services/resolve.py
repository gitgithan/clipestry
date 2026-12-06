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
MAX_TALKS = limits.number("LIMIT_PLAYLIST_TALKS")
REFRESH_AFTER = 7 * DAY      # a stored playlist is always served; one older than this is re-read in the background
YT_UNITS_PER_BUILD = MAX_TALKS // 50 + 1   # worst case: one call per 50 videos, plus the title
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


def _build(list_id: str) -> Optional[dict]:
    items = youtube_api.playlist_items(list_id) if youtube_api.enabled() else None
    full = items is not None
    if items is None:
        items = discovery.fetch_playlist(list_id)
    if not items:
        return None
    capped = len(items) > MAX_TALKS
    items = items[:MAX_TALKS]
    complete = full and not capped
    if complete:
        note = "Every video of this playlist."
    elif full:
        note = f"The first {MAX_TALKS} videos of this playlist."
    else:
        note = "Only the first videos of this playlist could be read (about 100), so the list may be incomplete."
    title = youtube_api.playlist_title(list_id) if full else None
    return {"id": f"playlist:{list_id}", "name": title or "YouTube playlist", "organizer": None, "year": None, "complete": complete, "note": note,
            "lane_field": None, "facets": [], "talks": [_talk(i["video_id"], i.get("title", "")) for i in items]}


_refreshing: set[str] = set()


def _record(list_id: str) -> Optional[dict]:
    r = store.kv_get(f"playlist:{list_id}")
    return r if isinstance(r, dict) and isinstance(r.get("catalog"), dict) else None


def _store(list_id: str, cat: dict) -> None:
    """One record per playlist: its talks as references (video id and title). Facts about a video itself (length, parsed graph) are stored once per video elsewhere."""
    store.kv_put(f"playlist:{list_id}", {"built": time.time(), "catalog": cat}, keep=True)


def _refresh_in_background(list_id: str) -> None:
    with _lock:
        if list_id in _refreshing:
            return
        _refreshing.add(list_id)

    def run():
        try:
            cat = _build(list_id) if _budget_ok() else None
            if cat:
                _store(list_id, cat)       # on failure the old record stays
        finally:
            with _lock:
                _refreshing.discard(list_id)
    threading.Thread(target=run, daemon=True).start()


def _budget_ok() -> bool:
    try:
        guard.spend("youtube", YT_UNITS_PER_BUILD if youtube_api.enabled() else 0)
        return True
    except Exception:
        return False


def _bad_key(list_id: str) -> str:
    return f"bad-link:{list_id}"


def playlist_catalog(list_id: str, ip: str = "") -> Optional[dict]:
    """The catalog-shaped object of a playlist. A stored record is always served (people come back after a month or a year); one older than a
    week is refreshed in the background. A new playlist costs the visitor one of their daily allowance and the service some YouTube quota.
    None when the playlist cannot be read; that is remembered for a day so pasting it again costs nothing."""
    rec = _record(list_id)
    if rec:
        if time.time() - rec.get("built", 0) > REFRESH_AFTER:
            _refresh_in_background(list_id)
        cat = rec["catalog"]
    else:
        bad = store.kv_get(_bad_key(list_id))
        if isinstance(bad, dict) and time.time() - bad.get("at", 0) < DAY:
            return None
        if ip:
            guard.new_playlist_allowed(ip)
        with _lock:
            rec = _record(list_id)
            if rec:
                cat = rec["catalog"]
            else:
                guard.spend("youtube", YT_UNITS_PER_BUILD if youtube_api.enabled() else 0)
                cat = _build(list_id)
                if not cat:
                    store.kv_put(_bad_key(list_id), {"at": time.time()})
                    return None
                _store(list_id, cat)
    done = catalog.parsed_set([t["video_id"] for t in cat["talks"]])
    return {**cat, "talks": [{**t, "parsed": t["video_id"] in done} for t in cat["talks"]]}


def playlist_video_title(vid: str, catalog_id: Optional[str] = None) -> Optional[str]:
    """The title of a talk in the named playlist catalog (read from that playlist's one record), or None when the video is not in it."""
    if catalog_id and catalog_id == f"video:{vid}" and _VID.fullmatch(vid):      # a single pasted video: the same video the Single video tab already accepts
        return f"YouTube video {vid}"
    if not catalog_id or not catalog_id.startswith("playlist:"):
        return None
    rec = _record(catalog_id.split(":", 1)[1])
    for t in (rec or {}).get("catalog", {}).get("talks", []):
        if t["video_id"] == vid:
            return t.get("title", "")
    return None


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
