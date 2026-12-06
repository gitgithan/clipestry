"""Abuse guards: input validation, SSRF protection, per-IP rate limits and daily budgets for the costly Gemini paths.

There are no user accounts, so everything is keyed by client IP and by global daily counters.
Counters live in this instance's memory: with N Cloud Run instances the effective cap is N x the setting
(deploy.sh pins --max-instances to keep that bounded)."""
import ipaddress
import os
import re
import socket
import threading
import time
from collections import defaultdict, deque
from datetime import date
from functools import lru_cache
from typing import Optional
from urllib.parse import urlparse

from fastapi import HTTPException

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
# Settings are environment variables so the values can change without a deploy. They are not secret; the limits hold even when read.
_LIMITS = {"parse": int(os.getenv("MAX_NEW_PARSES_PER_DAY", "60")),
           "youtube": int(os.getenv("YOUTUBE_UNITS_PER_DAY", "3000"))}      # the project's own quota is 10,000 a day; this keeps most of it free
_spent = {"day": date.today(), "parse": 0, "youtube": 0}
_WHAT = {"parse": "new video parses", "youtube": "reading new playlists"}
NEW_PLAYLISTS_PER_DAY = int(os.getenv("NEW_PLAYLISTS_PER_VIEWER_PER_DAY", "3"))
STRIKES_BEFORE_BLOCK = int(os.getenv("STRIKES_BEFORE_BLOCK", "3"))
BLOCK_SECONDS = 24 * 3600
_strikes: dict = defaultdict(list)       # ip -> times of invalid or internal-address pastes (memory only, never stored)
_blocked: dict = {}                      # ip -> time the block ends


def spend(kind: str, n: int = 1) -> None:
    """Count n units of an expensive path; 429 once today's budget is gone (cached results never reach this)."""
    with _lock:
        if _spent["day"] != date.today():
            _spent.update(day=date.today(), **{k: 0 for k in _LIMITS})
        if _spent[kind] + n > _LIMITS[kind]:
            raise HTTPException(429, f"Today's budget for {_WHAT[kind]} is used up. Conferences already listed still work; try again tomorrow.")
        _spent[kind] += n


def new_playlist_allowed(ip: str) -> None:
    """429 when this visitor has already added their allowance of new playlists today (a playlist someone already added does not count)."""
    wait = hit(ip, "new-playlist", NEW_PLAYLISTS_PER_DAY, window=86400.0)
    if wait:
        raise HTTPException(429, f"You can add {NEW_PLAYLISTS_PER_DAY} new playlists a day to keep this free for everyone. Conferences already listed, and playlists others have added, still work. Try again tomorrow.")


def strike(ip: str) -> None:
    """Record a paste that was not a real public web address (malformed, or pointing at an internal host). Enough of them blocks the visitor for a day."""
    now = time.time()
    with _lock:
        recent = [t for t in _strikes[ip] if now - t < BLOCK_SECONDS] + [now]
        _strikes[ip] = recent
        if len(recent) >= STRIKES_BEFORE_BLOCK:
            _blocked[ip] = now + BLOCK_SECONDS
        if len(_strikes) > 5000:
            for k in [k for k, v in _strikes.items() if not v or now - v[-1] > BLOCK_SECONDS][:2500]:
                _strikes.pop(k, None)


def check_not_blocked(ip: str) -> None:
    with _lock:
        until = _blocked.get(ip, 0)
        if until and until > time.time():
            raise HTTPException(429, "Too many addresses that could not be used. Pasting links is paused for today; shipped conferences still work.", headers={"Retry-After": str(int(until - time.time()))})
        _blocked.pop(ip, None)
