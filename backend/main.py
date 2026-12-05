import json
import logging
import time
from typing import Optional

from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from . import config, guard
from .agents import discovery_agent, graph_diff_agent
from .services import conference, gemini_media, langcompare, live_session, profile
from .services.cloudflare_store import store

app = FastAPI(title="Clipestry")

# Per-IP limits (requests per minute) for the paths that cost money or time; everything else under /api shares a general cap.
_RULES = [("POST", "/api/discover", 6), ("GET", "/api/graph/", 40), ("POST", "/api/narrate", 20),
          ("POST", "/api/translate", 20), ("POST", "/api/compare", 6), ("POST", "/api/pairs/find", 12), ("POST", "/api/conference/scan", 3), ("POST", "/api/conference/candidates", 6),
          ("POST", "/api/concept/diff", 15), ("POST", "/api/analogies", 30), ("POST", "/api/profile/suggest", 10),
          ("POST", "/api/live/context", 60)]


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        ip = guard.client_ip(request)
        wait = 0.0
        for method, prefix, limit in _RULES:
            if request.method == method and path.startswith(prefix):
                wait = guard.hit(ip, prefix, limit)
                break
        wait = wait or guard.hit(ip, "all", 300)
        if wait:
            return JSONResponse({"detail": "Too many requests, slow down."}, status_code=429, headers={"Retry-After": str(int(wait) + 1)})
    return await call_next(request)


def _graph(session_id: str) -> dict:
    g = store.get_graph(session_id)
    if not g:
        # lazy: any video_id gets a graph
        if not guard.VIDEO_ID_RE.match(session_id):
            raise HTTPException(404, "unknown session")
        g = discovery_agent.run({"video_id": session_id})
    return g


# ---------------- P0 ----------------
class DiscoverReq(BaseModel):
    youtube_channel_url: Optional[str] = None
    event_url: Optional[str] = None
    video_id: Optional[str] = None
    topic: Optional[str] = Field(None, max_length=200)

    _v = field_validator("video_id")(lambda cls, v: guard.check_video_id(v))
    _c = field_validator("youtube_channel_url")(lambda cls, v: guard.check_youtube_url(v))
    _e = field_validator("event_url")(lambda cls, v: guard.check_public_url(v))


@app.post("/api/discover")
def discover(req: DiscoverReq):
    return discovery_agent.run(req.model_dump(exclude_none=True))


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


seed_preparsed()


@app.get("/api/sessions")
def list_sessions():
    """Pre-parsed / previously parsed videos for the dropdown (shipped files + whatever is in the local store)."""
    out = {}
    for f in sorted(PREPARSED_DIR.glob("*.json")):
        try:
            g = json.loads(f.read_text())
            out[g["video"]["video_id"]] = {"video_id": g["video"]["video_id"], "title": g["video"]["title"], "source": g.get("source"),
                                           "concepts": len(g["concepts"]), "preparsed": True}
        except Exception:
            continue
    try:
        rows = store.local.sql(
            "SELECT s.session_id AS id, s.title AS title, s.source AS source, "
            "json_array_length(json_extract(s.graph_json, '$.concepts')) AS concepts "
            "FROM sessions s WHERE s.session_id NOT LIKE 'zz_%' ORDER BY s.created_at DESC")
        for r in rows:
            if r["concepts"] and r["id"] not in out:
                out[r["id"]] = {"video_id": r["id"], "title": r["title"], "source": r["source"], "concepts": r["concepts"], "preparsed": False}
    except Exception as e:
        log.warning("sessions query failed: %s", e)
    return {"sessions": list(out.values())}


@app.get("/api/graph/{session_id}")
def get_graph(session_id: str):
    return _graph(session_id)


class KnowledgeItem(BaseModel):
    concept_id: str = Field(max_length=80)
    state: str = Field(max_length=16)


def _kn(v: Optional[dict]) -> dict:
    """A viewer's marks sent with a request: {concept_id: known|want}, bounded and cleaned."""
    if not v:
        return {}
    if len(v) > 300:
        raise HTTPException(422, "too many marks")
    return {str(k)[:80]: s for k, s in v.items() if s in ("known", "want")}


class AnalogyReq(BaseModel):
    session_id: str
    concept_ids: Optional[list[str]] = None
    knowledge: Optional[dict[str, str]] = None   # this viewer's marks
    about: Optional[str] = Field(None, max_length=600)   # the viewer's own words, used when nothing is marked known


@app.post("/api/analogies")
def analogies(req: AnalogyReq):
    return {"analogies": graph_diff_agent.analogies(req.session_id, _graph(req.session_id), req.concept_ids, _kn(req.knowledge), req.about or "")}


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


# ---------------- P1 ----------------
class TickReq(BaseModel):
    session_id: str
    t: float
    simulate: bool = False
    trigger: Optional[str] = Field(None, max_length=60)   # fire this exact trigger (a clicked timeline dot)
    knowledge: Optional[dict[str, str]] = None              # this viewer's marks
    viewer: Optional[str] = Field(None, max_length=40)      # random per-browser id, keeps "already fired" separate per viewer

    _v = field_validator("viewer")(lambda cls, v: guard.check_session_id(v) if v else v)


@app.post("/api/proactive/tick")
def tick(req: TickReq):
    return graph_diff_agent.tick(req.session_id, _graph(req.session_id), req.t, req.simulate, req.trigger, _kn(req.knowledge), req.viewer)


class DiffReq(BaseModel):
    session_id: str
    a: str = Field(max_length=200)
    b: str = Field(max_length=200)


@app.post("/api/concept/diff")
def concept_diff(req: DiffReq):
    return graph_diff_agent.diff(req.session_id, _graph(req.session_id), req.a, req.b)


# ---------------- P2 ----------------
class NarrateReq(BaseModel):
    session_id: str
    text: str = Field(max_length=800)
    lang: Optional[str] = Field("en", max_length=8)


@app.post("/api/narrate")
def narrate(req: NarrateReq):
    lang = req.lang or "en"
    text = req.text
    if lang != "en":
        text = graph_diff_agent.translate(text, lang)["text"]
    audio_url = None
    wav = gemini_media.tts(text) if gemini_media.enabled() else None
    if wav:
        audio_url = store.put_asset(req.session_id, "narration", wav, "wav", "audio/wav")["url"]
    return {"audio_url": audio_url, "text": text, "lang": lang}


class LiveCtxReq(BaseModel):
    session_id: str
    items: list[KnowledgeItem] = Field(max_length=300)


_live_ctx: dict = {}


@app.post("/api/live/context")
async def live_context(req: LiveCtxReq):
    # send_context_update: remember this viewer's marks for their own live session (not stored)
    items = [i.model_dump() for i in req.items]
    _live_ctx[req.session_id] = items
    live = live_session.active(req.session_id)
    pushed = False
    if live:
        try:
            await live.send_context_update(items)
            pushed = True
        except Exception:  # noqa: BLE001
            await live_session.drop_session(req.session_id)
    return {"ok": True, "live": pushed}


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket, session_id: str = "default"):
    ip = guard.client_ip(ws)
    origin, host = ws.headers.get("origin"), ws.headers.get("host")
    if (origin and urlparse(origin).netloc != host) or not guard.SESSION_RE.match(session_id) or not guard.ws_acquire(ip):
        await ws.close(code=1008)  # foreign origin, bad id, or too many open voice sessions from this IP
        return
    try:
        await _ws_live_body(ws, session_id)
    finally:
        guard.ws_release(ip)


async def _ws_live_body(ws: WebSocket, session_id: str):
    await ws.accept()

    async def err(msg: str):
        await ws.send_json({"type": "error", "message": msg, "fallback": True})

    if not live_session.available():
        await err("live unavailable: no Gemini credentials")
        await ws.close()
        return
    try:
        live = await live_session.get_session(session_id)
        await ws.send_json({"type": "ready", "model": live.model, "location": live.location})
        if _live_ctx.get(session_id):
            await live.send_context_update(_live_ctx[session_id])
    except Exception as e:  # noqa: BLE001
        await err(str(e)[:200])
        await ws.close()
        return
    try:
        while True:
            msg = await ws.receive_json()
            t = msg.get("type")
            try:
                if t in ("say", "translate") and guard.hit(guard.client_ip(ws), "ws_say", 25):
                    await err("slow down: too many voice requests")
                elif t == "say":
                    async for f in live.send_text(str(msg.get("text", ""))[:800], str(msg.get("lang", "en"))[:8]):
                        await ws.send_json(f)
                    await ws.send_json({"type": "done", "first_audio_ms": live.first_audio_ms})
                elif t == "context":
                    await live.send_context_update(msg.get("items") or [])
                    await ws.send_json({"type": "done"})
                elif t == "translate":
                    out = await live_session.translate(str(msg.get("text", ""))[:2000], str(msg.get("lang", "en"))[:8])
                    await ws.send_json({"type": "text", "text": out, "translated": True})
                    await ws.send_json({"type": "done"})
                else:
                    await err(f"unknown type {t}")
            except WebSocketDisconnect:
                raise
            except Exception as e:  # noqa: BLE001
                await live_session.drop_session(session_id)
                await err(str(e)[:200])
                await ws.close()
                return
    except WebSocketDisconnect:
        pass


class TranslateReq(BaseModel):
    text: str = Field(max_length=2000)
    lang: str = Field(max_length=8)


@app.post("/api/translate")
def translate(req: TranslateReq):
    r = graph_diff_agent.translate(req.text, req.lang)
    return {"text": r["text"], "lang": r["lang"], "source": r["source"]}


# ---------------- P4 ----------------
class PairsReq(BaseModel):
    video_id: str
    languages: Optional[list[str]] = Field(None, max_length=4)

    _v = field_validator("video_id")(lambda cls, v: guard.check_video_id(v))


@app.post("/api/pairs/find")
def pairs_find(req: PairsReq):
    return langcompare.find_pairs(req.video_id, req.languages)


class CompareReq(BaseModel):
    a_video_id: str
    b_video_id: str
    a_lang: Optional[str] = "en"
    b_lang: Optional[str] = Field(None, max_length=8)
    window_s: Optional[int] = Field(900, ge=60, le=1800)

    _a = field_validator("a_video_id", "b_video_id")(lambda cls, v: guard.check_video_id(v))


@app.post("/api/compare")
def compare(req: CompareReq):
    return langcompare.compare(req.a_video_id, req.b_video_id, req.a_lang or "en", req.b_lang, req.window_s or 900)


# ---------------- Conference mode ----------------
class ConfScanReq(BaseModel):
    channel: Optional[str] = None
    event: Optional[str] = None
    limit: int = Field(6, ge=1, le=10)
    prefer_short: bool = True
    max_new: Optional[int] = Field(None, ge=0, le=6)
    about: Optional[str] = Field(None, max_length=600)   # the viewer's own words, to rank talks for them
    video_ids: Optional[list[str]] = Field(None, max_length=10)   # exact talks to scan (from /api/conference/candidates)

    @field_validator("video_ids")
    @classmethod
    def _ids(cls, v):
        return [guard.check_video_id(x) for x in v] if v else v

    _c = field_validator("channel")(lambda cls, v: guard.check_youtube_url(v))
    _e = field_validator("event")(lambda cls, v: guard.check_public_url(v))


@app.post("/api/conference/scan")
def conference_scan(req: ConfScanReq):
    vids = conference.scan(req.channel, req.event, req.limit, req.prefer_short, req.max_new if req.max_new is not None else (6 if req.video_ids else None), req.video_ids)
    return {"videos": vids}


@app.post("/api/conference/candidates")
def conference_candidates(req: ConfScanReq):
    """Free step before scanning: the talks the user can choose from, with why each is or is not recommended."""
    vids = conference.candidates(req.channel, req.event, req.limit)
    if req.about and req.about.strip():   # rank by what the viewer said, from titles only (nothing is parsed)
        picks = profile.rank_talks(req.about, [{"video_id": v["video_id"], "title": v["title"]} for v in vids])["picks"]
        if picks:
            order = list(picks)
            for v in vids:
                v["recommended"] = v["video_id"] in picks
                if v["video_id"] in picks:
                    v["why"] = [f"for you: {picks[v['video_id']]}"] + v["why"]
            vids.sort(key=lambda v: (order.index(v["video_id"]) if v["video_id"] in picks else 99))
    return {"videos": vids}


@app.get("/api/conference/status")
def conference_status():
    return conference.status()


@app.get("/api/conference/concepts")
def conference_concepts():
    return conference.concepts()


class SuggestTopic(BaseModel):
    key: str = Field(max_length=120)
    label: str = Field(max_length=160)
    summary: Optional[str] = Field("", max_length=400)


class SuggestReq(BaseModel):
    about: str = Field(max_length=600)
    topics: list[SuggestTopic] = Field(max_length=150)


@app.post("/api/profile/suggest")
def profile_suggest(req: SuggestReq):
    """From the viewer's own words, suggest topics they know or want to learn; they confirm on screen."""
    return profile.suggest(req.about, [t.model_dump() for t in req.topics])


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
