"""What a pasted address is: a shipped conference edition, a YouTube playlist (listed through the official API or the public page), a single
video, or unknown. Nothing else is ever fetched: unknown addresses are not crawled. Also the visitor-requested conference list (addresses only)."""
import hashlib
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Optional
from urllib.parse import parse_qs, urlparse

from . import catalog, discovery, usage, youtube_api
from .store import store

DAY = 24 * 3600
MAX_TALKS = 1000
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


def playlist_catalog(list_id: str) -> Optional[dict]:
    """The catalog-shaped object of a playlist, built once a day (never fetched again within it). None when the playlist cannot be read."""
    key = f"playlist-catalog:{list_id}"
    hit = store.kv_get(key)
    cat = hit.get("catalog") if isinstance(hit, dict) and time.time() - hit.get("built", 0) < DAY else None
    if not cat:
        with _lock:
            hit = store.kv_get(key)
            cat = hit.get("catalog") if isinstance(hit, dict) and time.time() - hit.get("built", 0) < DAY else None
            if not cat:
                cat = _build(list_id)
                if not cat:
                    return None
                store.kv_put(key, {"built": time.time(), "catalog": cat})
                with ThreadPoolExecutor(max_workers=8) as ex:   # lets scan accept these talks
                    list(ex.map(lambda t: store.kv_put(f"playlist-video:{t['video_id']}", {"list_id": list_id, "title": t["title"]}, keep=True), cat["talks"]))
    done = catalog.parsed_set([t["video_id"] for t in cat["talks"]])
    return {**cat, "talks": [{**t, "parsed": t["video_id"] in done} for t in cat["talks"]]}


def playlist_video_title(vid: str) -> Optional[str]:
    """The title of a talk in a playlist catalog built by resolve, or None."""
    v = store.kv_get(f"playlist-video:{vid}")
    return v.get("title", "") if isinstance(v, dict) else None


def resolve(url: str) -> dict:
    cid = catalog.match(url)
    if cid:
        return {"kind": "catalog", "id": cid}
    lst, vid = youtube_ref(url)
    if lst:
        cat = playlist_catalog(lst)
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
