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
_ws: dict = defaultdict(int)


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


def ws_acquire(ip: str, cap: int = 3) -> bool:
    """Reserve one of this IP's concurrent voice WebSockets; False when it already has `cap` open."""
    with _lock:
        if _ws[ip] >= cap:
            return False
        _ws[ip] += 1
        return True


def ws_release(ip: str) -> None:
    with _lock:
        _ws[ip] = max(0, _ws[ip] - 1)
        if _ws[ip] == 0:
            _ws.pop(ip, None)


# ---------- daily budgets for the expensive generations ----------
_LIMITS = {"parse": int(os.getenv("MAX_NEW_PARSES_PER_DAY", "60"))}
_spent = {"day": date.today(), "parse": 0}
_WHAT = {"parse": "new video parses"}


def spend(kind: str) -> None:
    """Count one expensive generation; 429 once today's budget is gone (cached results never reach this)."""
    with _lock:
        if _spent["day"] != date.today():
            _spent.update(day=date.today(), parse=0)
        if _spent[kind] >= _LIMITS[kind]:
            raise HTTPException(429, f"Today's budget for {_WHAT[kind]} is used up. Pre-parsed videos still work; try again tomorrow.")
        _spent[kind] += 1
