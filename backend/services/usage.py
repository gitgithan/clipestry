"""Usage records: one JSON line per Gemini call and per API request, written to stdout.

Cloud Run sends stdout to Cloud Logging, where each line becomes structured data (`jsonPayload`); a log sink can copy it into BigQuery
for a private dashboard. The app never reads these back and offers no way to write them from outside, so users cannot change them.

Privacy: no names, emails, IP addresses or user text. A viewer is only a short daily-changing hash (needs USAGE_SALT; without it
the viewer is just "anon"). Tokens are recorded, not dollars: prices change, so the price table is applied when the data is queried.
"""
import contextvars
import hashlib
import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Optional

feature: contextvars.ContextVar[str] = contextvars.ContextVar("usage_feature", default="")
viewer: contextvars.ContextVar[str] = contextvars.ContextVar("usage_viewer", default="")
actor: contextvars.ContextVar[str] = contextvars.ContextVar("usage_actor", default="")        # "developer" only with the secret token; everyone else is a visitor
purpose: contextvars.ContextVar[str] = contextvars.ContextVar("usage_purpose", default="")   # why a Gemini call is made (see guard.gate)
ip_hash: contextvars.ContextVar[str] = contextvars.ContextVar("usage_ip_hash", default="")    # salted hash of the address, used for allowances; never logged with text


def carry(fn):
    """Run `fn` later, in another thread, with the identity of the request that asked (who, which route, why). Call it in the thread that submits the work,
    once for each piece of work: a thread pool does not pass the context on by itself, and a Gemini call without it has no purpose and is refused."""
    ctx = contextvars.copy_context()
    return lambda *a, **k: ctx.run(fn, *a, **k)


def record_refused(purpose_: str, why: str) -> None:
    """A Gemini call the door did not allow (the purpose's daily ceiling, the visitor's own cap, or no purpose at all)."""
    _emit({"event": "gemini_refused", "purpose": purpose_, "why": why, "feature": feature.get(), "viewer": viewer.get()})


def origin() -> str:
    """`prod` when running as the deployed Cloud Run service, otherwise `dev` (local runs, the explorer, demo recording, tests)."""
    return "prod" if os.environ.get("K_SERVICE") else "dev"


def labels() -> dict:
    """Vertex request labels: they appear in the billing export, so cost can be split by origin (our own use against app users) and by feature."""
    import re
    f = re.sub(r"[^a-z0-9_-]", "_", (feature.get() or "none").lower().strip("/"))[:60] or "none"
    return {"app_origin": origin(), "feature": f, "actor": actor.get() or "visitor"}


def _emit(rec: dict) -> None:
    rec = {"severity": "INFO", "log": "clipestry.usage", "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"), "actor": actor.get() or "visitor", **rec}
    print(json.dumps(rec, ensure_ascii=False, separators=(",", ":")), flush=True)


def viewer_hash(ip: str, agent: str) -> str:
    """A short hash that changes every day, so a viewer can be counted within a day but not followed across days or traced to an address."""
    salt = os.environ.get("USAGE_SALT", "")
    if not salt:
        return "anon"
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return hashlib.sha256(f"{salt}|{day}|{ip}|{agent}".encode()).hexdigest()[:12]


_CLIENT_ID = __import__("re").compile(r"^[A-Za-z0-9-]{16,64}$")


def client_viewer(client_id: str) -> Optional[str]:
    """A stable pseudonym for a browser: a salted hash of the random id the browser made for itself (never derived from the address or the agent).
    The same browser keeps the same pseudonym across days, so analysis can follow one heavy user over time or count weekly visitors; clearing the
    browser's storage starts a new one. None when the header is missing or malformed, or no salt is configured."""
    salt = os.environ.get("USAGE_SALT", "")
    if not salt or not client_id or not _CLIENT_ID.match(client_id):
        return None
    return "c" + hashlib.sha256(f"{salt}|client|{client_id}".encode()).hexdigest()[:12]


def actor_of(headers) -> str:
    """"developer" when the request carries the secret developer token, else "visitor". The token is compared in constant time and never logged."""
    import hmac
    want = os.environ.get("DEV_TOKEN", "")
    got = headers.get("x-dev-token", "")
    return "developer" if want and got and hmac.compare_digest(want.encode(), got.encode()) else "visitor"


def record_visit() -> None:
    """The app was opened in a browser that identifies itself (one per page load): the basis of returning-visitor counts."""
    _emit({"event": "visit", "viewer": viewer.get()})


def _num(o: Any, name: str) -> int:
    v = getattr(o, name, None)
    return int(v) if isinstance(v, (int, float)) else 0


def talk_of(video_url: Optional[str]) -> str:
    """The YouTube video id inside a watch address (empty when there is none)."""
    import re
    m = re.search(r"[?&]v=([\w-]{6,20})|youtu\.be/([\w-]{6,20})", video_url or "")
    return (m.group(1) or m.group(2)) if m else ""


def record_call(kind: str, model: str, resp: Any = None, *, items: int = 0, chars: int = 0, talk: str = "") -> None:
    """One Gemini call. Reads the token counts the API returned (none for embeddings: those record items and characters)."""
    try:
        u = getattr(resp, "usage_metadata", None)
        rec: dict = {"event": "gemini_call", "kind": kind, "model": model, "feature": feature.get(), "viewer": viewer.get(), "origin": origin(), "talk": talk,
                     "in_tokens": _num(u, "prompt_token_count"), "out_tokens": _num(u, "candidates_token_count"),
                     "thought_tokens": _num(u, "thoughts_token_count"), "total_tokens": _num(u, "total_token_count")}
        by_mod: dict[str, int] = {}
        for side, name in (("in", "prompt_tokens_details"), ("out", "candidates_tokens_details")):
            for d in getattr(u, name, None) or []:
                m = str(getattr(getattr(d, "modality", None), "name", getattr(d, "modality", "")) or "").upper()
                if m:
                    by_mod[f"{side}_{m.lower()}"] = by_mod.get(f"{side}_{m.lower()}", 0) + _num(d, "token_count")
        if by_mod:
            rec["by_modality"] = by_mod
        if items or chars:
            rec.update(items=items, chars=chars)
        _emit(rec)
    except Exception:
        pass  # recording must never break a request


def record_request(path: str, method: str, status: int, started: float) -> None:
    _emit({"event": "request", "path": path, "method": method, "status": status, "ms": int((time.time() - started) * 1000),
           "feature": feature.get(), "viewer": viewer.get()})


def record_request_for_conference(url: str) -> None:
    """Someone asked for a conference to be added (only its normalised address; nothing about the viewer)."""
    _emit({"event": "conference_request", "url": url})


def record_feedback(kind: str, area, rating) -> None:
    """A visitor sent feedback (the kind, the area and the rating only; the text stays in the store)."""
    _emit({"event": "feedback", "kind": kind, "area": area, "rating": rating})


def record_page_view() -> None:
    """The app page was opened (one per page load; assets and API calls are not counted)."""
    _emit({"event": "page_view", "viewer": viewer.get()})
