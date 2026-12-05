import json
import logging
import time
from typing import Any, Optional

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import config
from .agents import discovery_agent, graph_diff_agent, orchestrator
from .services import conference, gemini_media, langcompare, live_session, visual_card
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


# ---------------- P2 ----------------
class NarrateReq(BaseModel):
    session_id: str
    text: str
    lang: Optional[str] = "en"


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
    items: list[KnowledgeItem]


_live_ctx: dict = {}


@app.post("/api/live/context")
async def live_context(req: LiveCtxReq):
    # send_context_update: persist knowledge and remember it for the live session
    items = [i.model_dump() for i in req.items]
    store.set_knowledge(req.session_id, items)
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
                if t == "say":
                    async for f in live.send_text(str(msg.get("text", "")), str(msg.get("lang", "en"))):
                        await ws.send_json(f)
                    await ws.send_json({"type": "done", "first_audio_ms": live.first_audio_ms})
                elif t == "context":
                    await live.send_context_update(msg.get("items") or [])
                    await ws.send_json({"type": "done"})
                elif t == "translate":
                    out = await live_session.translate(str(msg.get("text", "")), str(msg.get("lang", "en")))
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
    text: str
    lang: str


@app.post("/api/translate")
def translate(req: TranslateReq):
    r = graph_diff_agent.translate(req.text, req.lang)
    return {"text": r["text"], "lang": r["lang"], "source": r["source"]}


@app.get("/a2a/{agent}/.well-known/agent.json")
def agent_card(agent: str):
    if agent not in orchestrator.CARDS:
        raise HTTPException(404, "unknown agent")
    return orchestrator.CARDS[agent]


@app.post("/a2a/{agent}")
def a2a(agent: str, body: dict):
    if agent not in orchestrator.CARDS:
        raise HTTPException(404, "unknown agent")
    return orchestrator.handle(agent, body)


# ---------------- P3 ----------------
class CardReq(BaseModel):
    session_id: str
    kind: str
    ref: str


@app.post("/api/visual-card")
def visual_card_ep(req: CardReq):
    g = _graph(req.session_id)
    cmap = {c["id"]: c for c in g["concepts"]}
    footer = f"Clipestry | {g['video']['title']}"[:90]
    if req.kind == "diff":
        a, _, b = req.ref.partition(":")
        d = graph_diff_agent.diff(req.session_id, g, a, b)
        la = cmap[a]["label"] if a in cmap else a
        lb = cmap[b]["label"] if b in cmap else b
        rows = [("Shared", d["shared_foundation"])] + [(x["aspect"], f"{x['a'][:60]}  vs  {x['b'][:60]}") for x in d["differences"][:2]]
        png = visual_card.render(f"{la} vs {lb}", "Concept diff", rows, footer)
    else:
        ev = next((e for e in (graph_diff_agent.tick(req.session_id, g, 0, True),) if e["event"]), {"event": None})["event"]
        c = cmap.get(req.ref)
        title = c["label"] if c else (ev["headline"] if ev else req.ref)
        body = c["summary"] if c else (ev["body"] if ev else "")
        png = visual_card.render(title, "Alert", [("Why it matters", body)], footer)
    asset = store.put_asset(req.session_id, f"card_{req.kind}", png)
    return {"url": asset["url"], "r2_key": asset["r2_key"], "source": "fixture"}


# ---------------- P4 ----------------
class PairsReq(BaseModel):
    video_id: str
    languages: Optional[list[str]] = None


@app.post("/api/pairs/find")
def pairs_find(req: PairsReq):
    return langcompare.find_pairs(req.video_id, req.languages)


class CompareReq(BaseModel):
    a_video_id: str
    b_video_id: str
    a_lang: Optional[str] = "en"
    b_lang: Optional[str] = None
    window_s: Optional[int] = 900


@app.post("/api/compare")
def compare(req: CompareReq):
    return langcompare.compare(req.a_video_id, req.b_video_id, req.a_lang or "en", req.b_lang, req.window_s or 900)


# ---------------- Conference mode ----------------
class ConfScanReq(BaseModel):
    channel: Optional[str] = None
    event: Optional[str] = None
    limit: int = 6
    prefer_short: bool = True
    max_new: Optional[int] = None


@app.post("/api/conference/scan")
def conference_scan(req: ConfScanReq):
    vids = conference.scan(req.channel, req.event, req.limit, req.prefer_short, req.max_new)
    return {"videos": vids}


@app.get("/api/conference/status")
def conference_status():
    return conference.status()


@app.get("/api/conference/concepts")
def conference_concepts():
    return conference.concepts()


class ConfKItem(BaseModel):
    key: str
    state: str


class ConfKReq(BaseModel):
    items: list[ConfKItem]


@app.post("/api/conference/knowledge")
def conference_set_knowledge(req: ConfKReq):
    return {"ok": True, "states": conference.set_knowledge([i.model_dump() for i in req.items])}


@app.get("/api/conference/knowledge")
def conference_get_knowledge():
    return {"states": conference.get_knowledge()}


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
