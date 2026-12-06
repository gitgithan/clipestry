"""Talks and their idea graphs: discovery, the talk list, one talk's graph, and health."""
import json
import logging
import time

from fastapi import APIRouter

from .. import config
from ..agents import discovery_agent
from ..services import gemini_media
from ..services.store import store
from .deps import load_graph
from .models import DiscoverReq

router = APIRouter()
log = logging.getLogger("clipestry")
PREPARSED_DIR = config.FIXTURES_DIR / "preparsed"


def seed_preparsed() -> None:
    """Load shipped, pre-parsed graphs into the store when missing, so a cold deploy (empty store/cache) still has them."""
    for f in sorted(PREPARSED_DIR.glob("*.json")):
        try:
            g = json.loads(f.read_text())
            if not store.get_graph(g["video"]["video_id"]):
                store.put_graph(g["video"]["video_id"], g)
        except Exception as e:  # never block startup
            log.warning("seed %s failed: %s", f.name, e)


@router.post("/api/discover")
def discover(req: DiscoverReq):
    return discovery_agent.run(req.model_dump(exclude_none=True))


@router.get("/api/sessions")
def list_sessions():
    """Pre-parsed / previously parsed videos for the dropdown (shipped files + whatever is in the store)."""
    out = {}
    for f in sorted(PREPARSED_DIR.glob("*.json")):
        try:
            g = json.loads(f.read_text())
            out[g["video"]["video_id"]] = {"video_id": g["video"]["video_id"], "title": g["video"]["title"], "source": g.get("source"),
                                           "concepts": len(g["concepts"]), "preparsed": True}
        except Exception:
            continue
    for r in store.list_sessions():
        if r["id"] not in out:
            out[r["id"]] = {"video_id": r["id"], "title": r["title"], "source": r["source"], "concepts": r["concepts"], "preparsed": False}
    return {"sessions": list(out.values())}


@router.get("/api/graph/{session_id}")
def get_graph(session_id: str):
    return load_graph(session_id)


_health_cache: dict = {"t": 0, "v": None}


@router.get("/api/health")
def health():
    if time.time() - _health_cache["t"] > 60:
        _health_cache.update(t=time.time(), v=gemini_media.check_models())
    chk = _health_cache["v"]
    return {"ok": True, "gemini": gemini_media.enabled(), "cloudflare": store.backend == "cloudflare",
            "store": store.backend, "cloudflare_error": store.cf_error,
            "models": config.MODELS, "models_missing": chk["missing"],
            "models_check": {"listed": chk["available"], "error": chk["error"]}}
