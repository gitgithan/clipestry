"""Voice: narration (TTS), text translation, and the Gemini Live WebSocket with its knowledge-context updates."""
from urllib.parse import urlparse

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .. import guard
from ..agents import graph_diff_agent
from ..services import gemini_media, live_session
from ..services.store import store
from .models import LiveCtxReq, NarrateReq, TranslateReq

router = APIRouter()

# The latest marks per live session id, pushed into the voice session when it opens (memory only, never stored).
_live_ctx: dict[str, list[dict]] = {}


@router.post("/api/narrate")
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


@router.post("/api/translate")
def translate(req: TranslateReq):
    r = graph_diff_agent.translate(req.text, req.lang)
    return {"text": r["text"], "lang": r["lang"], "source": r["source"]}


@router.post("/api/live/context")
async def live_context(req: LiveCtxReq):
    """send_context_update: remember this viewer's marks for their own live session (not stored)."""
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


@router.websocket("/ws/live")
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


async def _ws_live_body(ws: WebSocket, session_id: str) -> None:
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
