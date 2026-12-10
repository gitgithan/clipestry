"""Abuse limits. The values are settings, not code: they come from the environment (a local `.env`, which git ignores, and the service's own
settings on Cloud Run), so they are not in the repository and can change without a deploy. `.env.example` lists the names.

There are deliberately no defaults here. A missing value stops the app at start with a message naming it, instead of quietly running unprotected.
"""
import os

from . import config  # noqa: F401  (loads .env)

RATE_NAMES = ("discover", "graph", "narrate", "translate", "compare", "pairs", "scan", "candidates", "diff", "analogies", "suggest",
              "resolve", "request", "rank", "feedback", "all")


def number(name: str) -> int:
    v = os.environ.get(name, "").strip()
    if not v.isdigit() and os.environ.get("CLIPESTRY_TOOL") == "1":
        return 0            # a developer tool importing app code (it serves no visitors): 0 means "nothing allowed", never "unlimited"
    if not v.isdigit():
        raise RuntimeError(f"{name} is not set. Put it in .env (see .env.example) or in the service settings; the limits are never defaulted in code.")
    return int(v)


def _rate_table() -> dict[str, tuple[int, int]]:
    """{name: (requests, window in seconds)} from LIMIT_RATES like `discover=6,rank=50/5,...`: a plain number is per minute, `50/5` is 50 per 5 minutes."""
    got: dict[str, tuple[int, int]] = {}
    for p in os.environ.get("LIMIT_RATES", "").split(","):
        if "=" not in p:
            continue
        k, v = p.split("=", 1)
        n, _, m = v.strip().partition("/")
        if n.isdigit() and (not m or (m.isdigit() and int(m) > 0)):
            got[k.strip()] = (int(n), int(m) * 60 if m else 60)
    missing = [n for n in RATE_NAMES if n not in got]
    if missing:
        raise RuntimeError(f"LIMIT_RATES is missing {', '.join(missing)}. Put it in .env (see .env.example) or in the service settings.")
    return got


def rates() -> dict[str, int]:
    """Requests allowed per address in each window, by name (every name in RATE_NAMES is required)."""
    return {k: v[0] for k, v in _rate_table().items()}


def windows() -> dict[str, float]:
    """The window in seconds for each name: 60 unless the setting says `count/minutes`."""
    return {k: float(v[1]) for k, v in _rate_table().items()}
