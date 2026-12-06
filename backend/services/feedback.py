"""Structured feedback from visitors: what they want (conferences, features, improvements) and what is wrong.

One stored entry per submission, key `feedback:<UTC time>-<random>`, kept without expiry. It holds only what the visitor typed into the form:
kind, area, a 1-5 rating, the text and an optional conference address. Nothing identifies the visitor (no address, no browser id, no contact).
The developer reads it with `python tools/feedback.py`. The usage log gets the kind, area and rating only, never the text.
"""
import re
import secrets
import time
from typing import Optional

from . import resolve, usage
from .store import store

KINDS = ("conference", "feature", "improvement", "problem", "other")
AREAS = ("conference-picker", "single-video", "lang-compare", "voice", "map", "other")
_CTRL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def clean(text: str, limit: int) -> str:
    return _CTRL.sub("", text or "").strip()[:limit]


def submit(kind: str, text: str, area: Optional[str] = None, rating: Optional[int] = None, url: Optional[str] = None) -> str:
    """Store one submission and return its id. Callers have already validated the shape."""
    now = time.gmtime()
    fid = f"{time.strftime('%Y%m%dT%H%M%SZ', now)}-{secrets.token_hex(3)}"
    entry = {"id": fid, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", now), "kind": kind, "area": area, "rating": rating,
             "text": clean(text, 600), "url": resolve.normalise(url) if url else None}
    store.kv_put("feedback:" + fid, entry, keep=True)
    if kind == "conference" and entry["url"]:
        resolve.request_conference(entry["url"], entry["text"][:300])          # counts together with the "Request this conference" button
    usage.record_feedback(kind, area, rating)
    return fid
