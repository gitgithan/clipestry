"""Gemini Live (bidi/WebSocket) voice + translate, one live session per Clipestry session_id.

Route discovery: tries each (model, location) pair on the configured backend and caches the first that connects.
Vertex Live models are regional (us-central1 works; 'global' does not), so locations are probed in order.
"""
import asyncio
import base64
import time
from contextlib import AsyncExitStack
from typing import AsyncIterator, Optional

from google import genai
from google.genai import types

from .. import config

VOICE_MODELS = [m for m in dict.fromkeys([config.MODELS["live"], "gemini-3.8-live"]) if m]
TRANSLATE_MODELS = [m for m in dict.fromkeys([config.env("MODEL_LIVE_TRANSLATE", "gemini-4-live-translate"), "gemini-3.8-live"]) if m]
LOCATIONS = [l for l in dict.fromkeys([config.env("GEMINI_LIVE_LOCATION", "us-central1"), "global"]) if l]
SYSTEM = ("You are Clipestry's proactive copilot, speaking short, warm commentary about a video the user is watching. "
          "When given text to say, speak it naturally and concisely, adding at most one short helpful remark. "
          "Knowledge context updates describe what the user already Knows or Wants to learn; use them to adapt later commentary.")

_clients: dict = {}
_route: dict = {}  # kind -> (model, location)


class LiveUnavailable(Exception):
    pass


def available() -> bool:
    return bool(config.GEMINI_API_KEY or config.VERTEX_PROJECT)


def _routes() -> list:
    """Gemini 4 Live is served on the AI Studio key route ("key"), not on Vertex; Vertex locations are the fallback."""
    return (["key"] if config.GEMINI_API_KEY else []) + (LOCATIONS if config.VERTEX_PROJECT else [])


def _client(location: str):
    if location == "key":
        if "key" not in _clients:
            _clients["key"] = genai.Client(api_key=config.GEMINI_API_KEY, vertexai=False, http_options={"api_version": "v1beta"})
        return _clients["key"]
    if location not in _clients:
        _clients[location] = genai.Client(vertexai=True, project=config.VERTEX_PROJECT, location=location)
    return _clients[location]


def _cfg(instruction: str) -> types.LiveConnectConfig:
    return types.LiveConnectConfig(
        response_modalities=[types.Modality.AUDIO],
        system_instruction=instruction,
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )


async def _open(stack: AsyncExitStack, kind: str, instruction: str):
    """Connect on the cached route, else probe model x location. Returns (session, model, location)."""
    models = VOICE_MODELS if kind == "voice" else TRANSLATE_MODELS
    pairs = [_route[kind]] if kind in _route else [(m, l) for m in models for l in _routes()]
    err: Optional[Exception] = None
    for model, loc in pairs:
        try:
            s = await asyncio.wait_for(stack.enter_async_context(_client(loc).aio.live.connect(model=model, config=_cfg(instruction))), 20)
            _route[kind] = (model, loc)
            return s, model, loc
        except Exception as e:  # noqa: BLE001
            err = e
            _route.pop(kind, None)
    raise LiveUnavailable(f"live connect failed: {str(err)[:160]}")


async def _drain(session) -> AsyncIterator[dict]:
    async for m in session.receive():
        if m.data:
            yield {"type": "audio", "pcm_b64": base64.b64encode(m.data).decode(), "sample_rate": 24000}
        sc = m.server_content
        if sc and sc.output_transcription and sc.output_transcription.text:
            yield {"type": "text", "text": sc.output_transcription.text}
        if sc and (sc.turn_complete or sc.generation_complete):
            if sc.turn_complete:
                break


class LiveSession:
    def __init__(self, session_id: str):
        self.session_id = session_id
        self.stack = AsyncExitStack()
        self.session = None
        self.model = self.location = ""
        self.lock = asyncio.Lock()
        self.first_audio_ms: Optional[int] = None

    async def start(self):
        self.session, self.model, self.location = await _open(self.stack, "voice", SYSTEM)

    async def send_text(self, text: str, lang: str = "en") -> AsyncIterator[dict]:
        async with self.lock:
            t0 = time.time()
            await self.session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=f"Say this to the user{'' if lang == 'en' else f' in language code {lang}'}: {text}")]), turn_complete=True)
            async for f in _drain(self.session):
                if f["type"] == "audio" and self.first_audio_ms is None:
                    self.first_audio_ms = int((time.time() - t0) * 1000)
                yield f

    async def send_context_update(self, items: list[dict]):
        """Inject Know/Want knowledge as a non-completing user turn so later commentary adapts (no reconnect)."""
        def names(*states):
            return [str(i.get("concept_id")) for i in items if str(i.get("state", "")).lower() in states]
        txt = f"[context update] User already knows: {', '.join(names('know', 'known')) or 'n/a'}. User wants to learn: {', '.join(names('want')) or 'n/a'}."
        async with self.lock:
            await self.session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=txt)]), turn_complete=False)

    async def close(self):
        try:
            await self.stack.aclose()
        except Exception:  # noqa: BLE001
            pass


_sessions: dict[str, LiveSession] = {}


async def get_session(session_id: str) -> LiveSession:
    s = _sessions.get(session_id)
    if s is None:
        s = LiveSession(session_id)
        await s.start()
        _sessions[session_id] = s
    return s


async def drop_session(session_id: str):
    s = _sessions.pop(session_id, None)
    if s:
        await s.close()


def active(session_id: str) -> Optional[LiveSession]:
    return _sessions.get(session_id)


async def translate(text: str, lang: str) -> str:
    """Translate with the live translate model (transcription of its spoken output); raises LiveUnavailable."""
    instr = f"You are a translator. Translate everything the user sends into the language with code '{lang}'. Output only the translation."
    async with AsyncExitStack() as stack:
        s, _, _ = await _open(stack, "translate", instr)
        await s.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=text)]), turn_complete=True)
        out = ""
        async def run():
            nonlocal out
            async for f in _drain(s):
                if f["type"] == "text":
                    out += f["text"]
        await asyncio.wait_for(run(), 30)
    if not out.strip():
        raise LiveUnavailable("empty translation")
    return out.strip()
