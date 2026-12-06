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


def origin() -> str:
    """`prod` when running as the deployed Cloud Run service, otherwise `dev` (local runs, the explorer, demo recording, tests)."""
    return "prod" if os.environ.get("K_SERVICE") else "dev"


def labels() -> dict:
    """Vertex request labels: they appear in the billing export, so cost can be split by origin (our own use against app users) and by feature."""
    import re
    f = re.sub(r"[^a-z0-9_-]", "_", (feature.get() or "none").lower().strip("/"))[:60] or "none"
    return {"app_origin": origin(), "feature": f}


def _emit(rec: dict) -> None:
    rec = {"severity": "INFO", "log": "clipestry.usage", "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"), **rec}
    print(json.dumps(rec, ensure_ascii=False, separators=(",", ":")), flush=True)


def viewer_hash(ip: str, agent: str) -> str:
    """A short hash that changes every day, so a viewer can be counted within a day but not followed across days or traced to an address."""
    salt = os.environ.get("USAGE_SALT", "")
    if not salt:
        return "anon"
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return hashlib.sha256(f"{salt}|{day}|{ip}|{agent}".encode()).hexdigest()[:12]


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
