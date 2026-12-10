"""Abuse guards: input validation, SSRF protection, per-IP rate limits and daily budgets for the costly Gemini paths.

There are no user accounts, so everything is keyed by client IP and by global daily counters.
Per-minute request limits live in this instance's memory (a burst limit; with N instances it is N x). Daily budgets, allowances and
strikes are shared counters in the store, so they are exact however many instances run."""
import hashlib
import ipaddress
import os
import re
import socket
import threading
import time
from collections import defaultdict, deque
from functools import lru_cache
from typing import Optional
from urllib.parse import urlparse

from fastapi import HTTPException

from . import limits
from .services import usage
from .services.store import store

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
SESSION_RE = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
YT_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}


# ---------- validation ----------
def check_video_id(v: Optional[str]) -> Optional[str]:
    """Pydantic validator: None or an 11-character YouTube video id."""
    if v is not None and not VIDEO_ID_RE.match(v):
        raise ValueError("video id must be 11 characters: letters, digits, '-' or '_'")
    return v


def check_session_id(v: Optional[str]) -> Optional[str]:
    """Pydantic validator: 1-64 letters, numbers, '.', '-' or '_'."""
    if not SESSION_RE.match(v or ""):
        raise ValueError("invalid session id")
    return v


@lru_cache(maxsize=512)
def _public_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:  # loopback, private, link-local (cloud metadata), reserved, multicast
            return False
    return bool(infos)


def safe_public_url(u: str) -> bool:
    """http(s) URL whose host resolves only to public addresses (blocks SSRF to internal services)."""
    try:
        p = urlparse(u)
    except ValueError:
        return False
    return p.scheme in ("http", "https") and bool(p.hostname) and p.username is None and _public_host(p.hostname)


def check_public_url(v: Optional[str]) -> Optional[str]:
    """Pydantic validator for user-supplied URLs the server will fetch (event pages)."""
    if v and not safe_public_url(v):
        raise ValueError("URL must be a public http(s) address")
    return v


def check_youtube_url(v: Optional[str]) -> Optional[str]:
    """Pydantic validator for channel URLs: only YouTube hosts."""
    if v:
        p = urlparse(v)
        if p.scheme not in ("http", "https") or (p.hostname or "").lower() not in YT_HOSTS:
            raise ValueError("must be a youtube.com or youtu.be URL")
    return v


# ---------- rate limiting ----------
_lock = threading.Lock()
_hits: dict = defaultdict(deque)


def client_ip(conn) -> str:
    """Cloud Run's front end appends the real client IP as the LAST X-Forwarded-For entry (earlier ones are client-supplied)."""
    xff = conn.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[-1].strip()
    return conn.client.host if conn.client else "unknown"


def hit(ip: str, bucket: str, limit: int, window: float = 60.0) -> float:
    """Record a request; returns 0 if allowed, else seconds until the window frees up."""
    now = time.monotonic()
    with _lock:
        if len(_hits) > 5000:
            for k in [k for k, d in _hits.items() if not d or now - d[-1] > window][:2500]:
                _hits.pop(k, None)
        d = _hits[(ip, bucket)]
        while d and now - d[0] > window:
            d.popleft()
        if len(d) >= limit:
            return max(1.0, window - (now - d[0]))
        d.append(now)
        return 0.0


# ---------- daily budgets for the expensive paths ----------
# The values come from settings (see limits.py), never from this file.
_LIMITS = {"parse": limits.number("LIMIT_PARSES_PER_DAY"), "youtube": limits.number("LIMIT_YOUTUBE_UNITS_PER_DAY"), "expand": limits.number("LIMIT_EXPANSIONS_PER_DAY"),
            "compare": limits.number("LIMIT_COMPARES_PER_DAY"), "pairs": limits.number("LIMIT_PAIR_SEARCHES_PER_DAY"),
            "suggest": limits.number("LIMIT_SUGGESTIONS_PER_DAY"), "analogy": limits.number("LIMIT_ANALOGIES_PER_DAY")}
_WHAT = {"parse": "new video parses", "youtube": "reading new playlists", "expand": "related-term lookups", "compare": "comparing talks", "pairs": "finding talks in another language", "suggest": "suggesting marks", "analogy": "analogies from your own words"}
NEW_PLAYLISTS_PER_DAY = limits.number("LIMIT_NEW_PLAYLISTS_PER_DAY")
PARSES_PER_VIEWER = limits.number("LIMIT_PARSES_PER_VIEWER_PER_DAY")
_CALL_LIMITS = limits.gemini_calls()                                    # Gemini calls per purpose per day, all visitors together
CALLS_PER_VISITOR = limits.number("LIMIT_GEMINI_CALLS_PER_VISITOR_PER_DAY")   # Gemini calls per visitor per day, all purposes together
STRIKES_BEFORE_BLOCK = limits.number("LIMIT_STRIKES")
DAY_S = 24 * 3600
_NO_LIMIT = 10 ** 9

# Budgets, allowances and strikes are shared counters in the store (Firestore when configured), so they are exact however many instances run.
# A visitor is only ever a salted hash of their address, kept for at most a day.


def _day() -> str:
    return time.strftime("%Y%m%d", time.gmtime())


def _who(ip: str) -> str:
    return hashlib.sha256((os.environ.get("USAGE_SALT", "") + "|" + ip).encode()).hexdigest()[:20]


def reset_in_s() -> int:
    """Seconds until the daily counters start again (00:00 UTC)."""
    now = time.gmtime()
    return 86400 - (now.tm_hour * 3600 + now.tm_min * 60 + now.tm_sec)


def _when(seconds: int) -> str:
    h = max(1, round(seconds / 3600)) if seconds >= 5400 else None
    return f"in about {h} hours" if h else f"in about {max(1, round(seconds / 60))} minutes"


class LimitHit(HTTPException):
    """429 whose body says which kind of limit was hit: {code, message, retry_after_s}. The UI shows `message`; `code` names the limit type."""

    def __init__(self, code: str, message: str, retry_after_s: int):
        super().__init__(429, {"code": code, "message": message, "retry_after_s": retry_after_s}, headers={"Retry-After": str(retry_after_s)})


def remaining(kind: str) -> int:
    """Units left in today's service-wide budget."""
    used, _ = store.counter_peek(f"budget:{kind}:{_day()}")
    return max(0, _LIMITS[kind] - used)


def _viewer_keys() -> list[str]:
    """Who a parse is charged to: the browser's pseudonym and the address hash, so clearing browser storage does not reset the allowance."""
    return [f"viewerparse:{w}:{_day()}" for w in {usage.viewer.get(), usage.ip_hash.get()} if w]


def check_parse(n: int) -> None:
    """Refuse a scan that would start n new parses when today's shared capacity or this viewer's own allowance cannot cover it. Developers are exempt."""
    if usage.actor.get() == "developer":
        return
    r = reset_in_s()
    left = remaining("parse")
    if left < n:
        if left == 0:
            raise LimitHit("parse_budget", f"You picked {n} new talk{'s' if n != 1 else ''} to parse, but today's shared parsing capacity is used up, so none can be parsed until it resets, {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)
        raise LimitHit("parse_budget", f"You picked {n} new talks to parse, but today's shared parsing capacity has room for only {left} more. Untick {n - left} to parse the rest now, or try again {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)
    for k in _viewer_keys():
        used = store.counter_peek(k)[0]
        if used + n > PARSES_PER_VIEWER:
            allowed = max(0, PARSES_PER_VIEWER - used)
            if allowed == 0:
                raise LimitHit("your_parse_allowance", f"You picked {n} new talk{'s' if n != 1 else ''} to parse, but your own parsing allowance for today is used up. It keeps the shared capacity fair for everyone and resets {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)
            raise LimitHit("your_parse_allowance", f"You picked {n} new talks to parse, but your own parsing allowance for today has room for only {allowed} more. Untick {n - allowed} to parse the rest now, or try again {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)


def spend(kind: str, n: int = 1) -> None:
    """Count n units of an expensive path against today's service-wide budget; 429 once it is gone (cached results never reach this).
    Parses by the developer are not counted against the visitors' budget or allowance (they are still logged, tagged developer)."""
    if kind == "parse":
        if usage.actor.get() == "developer":
            return
        check_parse(n)   # refuse before counting anything, so a refused parse uses none of the visitor's allowance
        for k in _viewer_keys():
            ok, _ = store.counter_add(k, n, PARSES_PER_VIEWER, DAY_S + 3600)
            if not ok:
                r = reset_in_s()
                raise LimitHit("your_parse_allowance", f"You have reached your own parsing allowance for today, which keeps the shared capacity fair for everyone. It resets {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)
    if kind in ("compare", "pairs", "suggest") and usage.actor.get() == "developer":
        return   # the developer's own use is logged (tagged developer) but does not use the visitors' capacity
    ok, _ = store.counter_add(f"budget:{kind}:{_day()}", n, _LIMITS[kind], DAY_S + 3600)
    if not ok:
        r = reset_in_s()
        if kind in ("compare", "pairs", "suggest"):
            raise LimitHit(f"{kind}_budget", f"Today's shared capacity for {_WHAT[kind]} is used up. It resets {_when(r)} (00:00 UTC). "
                           "Results that were already made still open, and everything else in the app works as usual.", r)
        if kind == "parse":
            raise LimitHit("parse_budget", f"Today's shared parsing capacity is used up, so no new talks can be parsed until it resets, {_when(r)} (00:00 UTC). Talks already parsed still open and cost nothing.", r)
        raise LimitHit("loading_budget", f"Today's shared capacity for loading new playlists is used up. It resets {_when(r)} (00:00 UTC). Conferences already listed, and playlists others have loaded, still open.", r)


def try_spend(kind: str, n: int = 1) -> bool:
    """Count n units against today's service-wide budget and say whether there was room. Never raises: for a feature that can quietly do without
    (the related terms in talk search), where a refusal message would be worse than a plainer result."""
    ok, _ = store.counter_add(f"budget:{kind}:{_day()}", n, _LIMITS[kind], DAY_S + 3600)
    return ok


def new_playlist_allowed(ip: str) -> None:
    """429 when this visitor has already added their allowance of new playlists today (a playlist someone already added does not count)."""
    ok, _ = store.counter_add(f"newplaylist:{_who(ip)}:{_day()}", 1, NEW_PLAYLISTS_PER_DAY, DAY_S + 3600)
    if not ok:
        r = reset_in_s()
        raise LimitHit("new_playlists_per_day", f"Your daily allowance of new playlists is used. It resets {_when(r)} (00:00 UTC). Conferences already listed, and playlists others have loaded, still open.", r)


def strike(ip: str) -> None:
    """Record a paste that was not a real public web address (malformed, or pointing at an internal host). Enough of them block the visitor for a day."""
    _, used = store.counter_add(f"strikes:{_who(ip)}", 1, _NO_LIMIT, DAY_S)
    if used >= STRIKES_BEFORE_BLOCK:
        store.counter_add(f"blocked:{_who(ip)}", 1, _NO_LIMIT, DAY_S)


def check_not_blocked(ip: str) -> None:
    used, left = store.counter_peek(f"blocked:{_who(ip)}")
    if used and left > 0:
        raise LimitHit("pasting_paused", f"Pasting links is paused for you for today because several of your links were not public web addresses. It resumes {_when(left)}. Conferences already listed still open.", left)


# ---------- the one door for Gemini ----------
# The longest matching prefix names why a request may make Gemini calls. A route that is not here cannot make any: its calls are refused.
_PURPOSE_BY_PATH = (
    ("/api/discover", "parse"), ("/api/conference/scan", "parse"), ("/api/conference/candidates", "terms"), ("/api/catalog/rank", "terms"),
    ("/api/profile/suggest", "suggest"), ("/api/analogies", "analogy"), ("/api/proactive/tick", "wording"), ("/api/concept/diff", "diff"),
    ("/api/compare", "compare"), ("/api/pairs", "pairs"), ("/api/translate", "translate"), ("/api/narrate", "narrate"),
)


def purpose_for(path: str) -> str:
    best = max((p for p, _ in _PURPOSE_BY_PATH if path.startswith(p)), key=len, default="")
    return dict(_PURPOSE_BY_PATH).get(best, "")


def gate() -> bool:
    """Every Gemini call asks this first. It says no, and the call is treated as if Gemini were unavailable (the app's own fallback text shows), when
    - the request has no purpose (a new route, or a thread that lost the request's identity),
    - today's ceiling for that purpose is used up, or
    - this visitor has made their own daily allowance of calls.
    The feature budgets above give the visitor a clear message first; this is the backstop under all of them. Developer requests and developer
    tools are exempt (they are still logged and tagged)."""
    if os.environ.get("CLIPESTRY_TOOL") == "1" or usage.actor.get() == "developer":
        return True
    p = usage.purpose.get()
    if p not in _CALL_LIMITS:
        usage.record_refused(p, "no purpose")
        return False
    for who in {usage.viewer.get(), usage.ip_hash.get()} - {""}:
        if not store.counter_add(f"visitorcalls:{who}:{_day()}", 1, CALLS_PER_VISITOR, DAY_S + 3600)[0]:
            usage.record_refused(p, "visitor allowance")
            return False
    if not store.counter_add(f"calls:{p}:{_day()}", 1, _CALL_LIMITS[p], DAY_S + 3600)[0]:
        usage.record_refused(p, "daily ceiling")
        return False
    return True
