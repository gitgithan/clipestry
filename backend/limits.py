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


def rates() -> dict[str, int]:
    """Requests per minute per address, from LIMIT_RATES like `discover=6,graph=40,...` (every name in RATE_NAMES is required)."""
    raw = os.environ.get("LIMIT_RATES", "")
    got = {k.strip(): int(v) for k, v in (p.split("=", 1) for p in raw.split(",") if "=" in p) if v.strip().isdigit()}
    missing = [n for n in RATE_NAMES if n not in got]
    if missing:
        raise RuntimeError(f"LIMIT_RATES is missing {', '.join(missing)}. Put it in .env (see .env.example) or in the service settings.")
    return got
