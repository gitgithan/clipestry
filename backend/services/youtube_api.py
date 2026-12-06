"""YouTube Data API v3 (official, public data only): every video of a playlist or channel, and a channel's playlists.

Uses an API key from YOUTUBE_API_KEY (restricted to the YouTube Data API). Service accounts cannot call this API (it answers
`youtubeSignupRequired`), so a key is the supported way. Without a key every function returns None and callers fall back to the
public playlist page (discovery.fetch_playlist, first page only). The key is never logged or returned.
Quota: 10,000 units a day; one page of 50 items costs 1 unit.
"""
import os
from typing import Optional

import httpx

BASE = "https://youtube.googleapis.com/youtube/v3"


def enabled() -> bool:
    return bool(os.environ.get("YOUTUBE_API_KEY"))


def _get(path: str, params: dict) -> Optional[dict]:
    key = os.environ.get("YOUTUBE_API_KEY")
    if not key:
        return None
    try:
        r = httpx.get(f"{BASE}/{path}", params={**params, "key": key}, timeout=20)
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


def playlist_items(list_id: str, limit: Optional[int] = None) -> Optional[list[dict]]:
    """[{video_id, title, published, channel}] for every video of a public playlist (a channel's uploads are the playlist `UU…`), in list order.
    None when no key is set or the first request fails; a later failed page returns what was read so far."""
    out: list[dict] = []
    token = None
    while True:
        d = _get("playlistItems", {"part": "snippet", "playlistId": list_id, "maxResults": 50, **({"pageToken": token} if token else {})})
        if d is None:
            return out or None
        for it in d.get("items", []):
            s = it.get("snippet", {})
            vid = (s.get("resourceId") or {}).get("videoId")
            if vid and s.get("title") not in ("Private video", "Deleted video"):
                out.append({"video_id": vid, "title": s.get("title", ""), "published": (s.get("publishedAt") or "")[:10], "description": (s.get("description") or "")[:1000],
                            "channel": s.get("videoOwnerChannelTitle") or s.get("channelTitle", "")})
        token = d.get("nextPageToken")
        if not token or (limit and len(out) >= limit):
            return out[:limit] if limit else out


def playlist_title(list_id: str) -> Optional[str]:
    """The playlist's title (1 quota unit), or None."""
    d = _get("playlists", {"part": "snippet", "id": list_id})
    items = (d or {}).get("items") or []
    return items[0]["snippet"].get("title") if items else None


def playlist_info(list_id: str) -> Optional[dict]:
    """{title, count} for a public playlist (1 quota unit): lets a caller know the size before it starts reading. None when unreadable or no key."""
    d = _get("playlists", {"part": "snippet,contentDetails", "id": list_id})
    items = (d or {}).get("items") or []
    return {"title": items[0]["snippet"].get("title"), "count": items[0]["contentDetails"].get("itemCount", 0)} if items else None


def channel_playlists(channel_id: str) -> Optional[list[dict]]:
    """[{list_id, title, count, published}] for the public playlists of a channel (finds 'Sessions ... 2026' style playlists)."""
    out: list[dict] = []
    token = None
    while True:
        d = _get("playlists", {"part": "snippet,contentDetails", "channelId": channel_id, "maxResults": 50, **({"pageToken": token} if token else {})})
        if d is None:
            return out or None
        for it in d.get("items", []):
            out.append({"list_id": it["id"], "title": it["snippet"]["title"], "count": it["contentDetails"]["itemCount"], "published": it["snippet"]["publishedAt"][:10]})
        token = d.get("nextPageToken")
        if not token:
            return out


def video_details(video_ids: list[str]) -> dict[str, dict]:
    """{video_id: {description, duration_s}} (50 ids per call, 1 unit each call, calls run together). Videos YouTube does not return are left out."""
    import re
    from concurrent.futures import ThreadPoolExecutor
    chunks = [video_ids[i:i + 50] for i in range(0, len(video_ids), 50)]
    with ThreadPoolExecutor(max_workers=6) as ex:
        results = list(ex.map(lambda c: _get("videos", {"part": "snippet,contentDetails", "id": ",".join(c)}), chunks))
    out: dict[str, dict] = {}
    for d in results:
        for it in (d or {}).get("items", []):
            m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", it["contentDetails"]["duration"])
            h, mi, sec = (int(x or 0) for x in m.groups()) if m else (0, 0, 0)
            out[it["id"]] = {"description": (it["snippet"].get("description") or "").strip(), "duration_s": h * 3600 + mi * 60 + sec or None}
    return out


def video_durations(video_ids: list[str]) -> dict[str, int]:
    """{video_id: seconds} (50 ids per call)."""
    import re
    from concurrent.futures import ThreadPoolExecutor
    out: dict[str, int] = {}
    chunks = [video_ids[i:i + 50] for i in range(0, len(video_ids), 50)]
    with ThreadPoolExecutor(max_workers=6) as ex:             # independent calls, so they run together
        results = list(ex.map(lambda c: _get("videos", {"part": "contentDetails", "id": ",".join(c)}), chunks))
    for d in results:
        for it in (d or {}).get("items", []):
            m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", it["contentDetails"]["duration"])
            if m:
                h, mi, s = (int(x or 0) for x in m.groups())
                out[it["id"]] = h * 3600 + mi * 60 + s
    return out
