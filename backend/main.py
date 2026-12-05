import json
import time
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import config
from .agents import discovery_agent, graph_diff_agent
from .services import gemini_media
from .services.cloudflare_store import store

app = FastAPI(title="Clipestry")


def _graph(session_id: str) -> dict:
    g = store.get_graph(session_id)
    if not g:
        # lazy: any video_id gets a graph
        g = discovery_agent.run({"video_id": session_id})
    return g


# ---------------- P0 ----------------
class DiscoverReq(BaseModel):
    youtube_channel_url: Optional[str] = None
    event_url: Optional[str] = None
    video_id: Optional[str] = None
    topic: Optional[str] = None


@app.post("/api/discover")
def discover(req: DiscoverReq):
    return discovery_agent.run(req.model_dump(exclude_none=True))


@app.get("/api/graph/{session_id}")
def get_graph(session_id: str):
    return _graph(session_id)


class KnowledgeItem(BaseModel):
    concept_id: str
    state: str


class KnowledgeReq(BaseModel):
    session_id: str
    items: list[KnowledgeItem]


@app.post("/api/profile/knowledge")
def set_knowledge(req: KnowledgeReq):
    store.set_knowledge(req.session_id, [i.model_dump() for i in req.items])
    items = store.get_knowledge(req.session_id)
    return {"ok": True, "known": [i["concept_id"] for i in items if i["state"] == "known"],
            "want": [i["concept_id"] for i in items if i["state"] == "want"]}


@app.get("/api/profile/knowledge")
def get_knowledge(session_id: str):
    return {"items": store.get_knowledge(session_id)}


class AnalogyReq(BaseModel):
    session_id: str
    concept_ids: Optional[list[str]] = None


@app.post("/api/analogies")
def analogies(req: AnalogyReq):
    return {"analogies": graph_diff_agent.analogies(req.session_id, _graph(req.session_id), req.concept_ids)}


_health_cache: dict = {"t": 0, "v": None}


@app.get("/api/health")
def health():
    if time.time() - _health_cache["t"] > 60:
        _health_cache.update(t=time.time(), v=gemini_media.check_models())
    chk = _health_cache["v"]
    return {"ok": True, "gemini": gemini_media.enabled(), "cloudflare": store.backend == "cloudflare",
            "store": store.backend, "cloudflare_error": store.cf_error,
            "models": config.MODELS, "models_missing": chk["missing"],
            "models_check": {"listed": chk["available"], "error": chk["error"]}}


class PlaytestNote(BaseModel):
    text: str
    state: Any = None
    t: Optional[float] = None


@app.post("/api/playtest/note")
def playtest_note(n: PlaytestNote):
    with open(config.DATA_DIR / "playtest.jsonl", "a") as f:
        f.write(json.dumps({"ts": time.time(), **n.model_dump()}) + "\n")
    return {"ok": True}


# ---------------- P1 ----------------
class TickReq(BaseModel):
    session_id: str
    t: float
    simulate: bool = False


@app.post("/api/proactive/tick")
def tick(req: TickReq):
    return graph_diff_agent.tick(req.session_id, _graph(req.session_id), req.t, req.simulate)


class DiffReq(BaseModel):
    session_id: str
    a: str
    b: str


@app.post("/api/concept/diff")
def concept_diff(req: DiffReq):
    return graph_diff_agent.diff(req.session_id, _graph(req.session_id), req.a, req.b)


# ---------------- static ----------------
app.mount("/generated_assets", StaticFiles(directory=config.ASSETS_DIR), name="assets")
if config.FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="fe_assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = (config.FRONTEND_DIST / path).resolve()
        if path and f.is_file() and config.FRONTEND_DIST in f.parents:
            return FileResponse(f)
        return FileResponse(config.FRONTEND_DIST / "index.html")
