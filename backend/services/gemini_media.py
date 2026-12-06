"""Gemini access. Everything here degrades to None/False when no key or on failure."""
import json
import logging
import math
import re
import threading
import time
from typing import Any, Optional

from .. import config

log = logging.getLogger("clipestry.gemini")
_client = None
_lock = threading.Lock()  # concurrent requests must not race to create (and garbage-collect) the shared client


RETRYABLE = ("429", "503", "RESOURCE_EXHAUSTED", "UNAVAILABLE", "NOT_FOUND", "404")


def model_chain(model: str) -> list:
    """The requested model first, then the configured fallbacks (deduped, order kept)."""
    out = []
    for m in [model, *config.MODEL_FALLBACKS]:
        if m and m not in out:
            out.append(m)
    return out


def is_retryable(e: Exception) -> bool:
    return any(x in str(e) for x in RETRYABLE)


def enabled() -> bool:
    if config.GEMINI_BACKEND == "vertex":
        return bool(config.VERTEX_PROJECT)
    return bool(config.GEMINI_API_KEY)


def client():
    global _client
    if _client is None and enabled():
        with _lock:
            if _client is None:
                from google import genai
                if config.GEMINI_BACKEND == "vertex":
                    _client = genai.Client(vertexai=True, project=config.VERTEX_PROJECT, location=config.VERTEX_LOCATION)
                else:
                    _client = genai.Client(api_key=config.GEMINI_API_KEY)
    return _client


_key_client = None


def client_for(model: str):
    """Gemini 4 models are served on the AI Studio key route (Vertex says 'not found' / 429); everything else uses
    the configured default route (Vertex ADC when GEMINI_BACKEND=vertex)."""
    global _key_client
    if model.startswith("gemini-4") and config.GEMINI_API_KEY:
        if _key_client is None:
            with _lock:
                if _key_client is None:
                    from google import genai
                    _key_client = genai.Client(api_key=config.GEMINI_API_KEY, vertexai=False)
        return _key_client
    return client()


def check_models() -> dict:
    """Return {'available': bool, 'missing': [model names], 'error': str|None}."""
    if not enabled():
        return {"available": False, "missing": [], "error": "no GEMINI_API_KEY"}
    if config.GEMINI_BACKEND == "vertex":  # Vertex has no flat models.list for these; report which route is active
        return {"available": True, "missing": [], "error": None, "route": f"vertex:{config.VERTEX_PROJECT}/{config.VERTEX_LOCATION}"}
    try:
        # SDK models.list() returns a filtered subset (28 vs 67 via REST), so ask REST directly.
        import httpx
        names, token = set(), None
        for _ in range(10):
            params = {"pageSize": 200, **({"pageToken": token} if token else {})}
            r = httpx.get("https://generativelanguage.googleapis.com/v1beta/models", params=params,
                          headers={"x-goog-api-key": config.GEMINI_API_KEY}, timeout=10)
            r.raise_for_status()
            d = r.json()
            names |= {m["name"].split("/", 1)[-1] for m in d.get("models", [])}
            token = d.get("nextPageToken")
            if not token:
                break
        missing = [f"{k}={v}" for k, v in config.MODELS.items() if v not in names]
        return {"available": True, "missing": missing, "error": None}
    except Exception as e:
        return {"available": False, "missing": [], "error": f"{type(e).__name__}: {e}"[:300]}


def _cfg(json_out: bool = True, **extra):
    from google.genai import types
    kw = dict(thinking_config=types.ThinkingConfig(thinking_level="low"), **extra)
    if json_out:
        kw["response_mime_type"] = "application/json"
    return types.GenerateContentConfig(**kw)


def generate_json(model: str, prompt: str, video_url: Optional[str] = None) -> Optional[Any]:
    """Live JSON generation; returns parsed JSON or None on any failure (caller falls back to fixture)."""
    if not enabled():
        return None
    try:
        from google.genai import types
        parts = []
        if video_url:  # passed by reference; we never download video
            parts.append(types.Part(file_data=types.FileData(file_uri=video_url, mime_type="video/mp4"),
                                    video_metadata=types.VideoMetadata(start_offset="0s", end_offset="3600s")))
        parts.append(types.Part(text=prompt))
        last = None
        for m in model_chain(model):
            try:
                r = client_for(m).models.generate_content(model=m, contents=[types.Content(role="user", parts=parts)], config=_cfg(media_resolution="MEDIA_RESOLUTION_LOW"))
                if m != model:
                    log.warning("generate_json: %s unavailable, used fallback %s", model, m)
                return json.loads(r.text)
            except Exception as e:
                last = e
                if not is_retryable(e):
                    raise
        raise last
    except Exception as e:
        log.warning("generate_json failed: %s", e)
        return None


def extract_json(text: str) -> Any:
    try:
        return json.loads(text)
    except Exception:
        m = re.search(r"(\{.*\}|\[.*\])", text or "", re.S)
        return json.loads(m.group(1)) if m else None


def generate(model: str, parts_text: str, video_url: Optional[str] = None, window: Optional[tuple] = None,
         grounding: bool = False, json_mime: bool = True) -> Optional[Any]:
    """Generate with a video window (by URL, never downloaded), Google Search grounding or JSON output.
    Tries the model chain with one short retry on 503. Returns parsed JSON or None; the last error is in generate.err."""
    if not enabled():
        return None
    try:
        from google.genai import types
        parts = []
        if video_url:
            kw = {}
            if window:
                kw["video_metadata"] = types.VideoMetadata(start_offset=f"{window[0]}s", end_offset=f"{window[1]}s")
            parts.append(types.Part(file_data=types.FileData(file_uri=video_url, mime_type="video/mp4"), **kw))
        parts.append(types.Part(text=parts_text))
        extra = {}
        if grounding:
            extra["tools"] = [types.Tool(google_search=types.GoogleSearch())]
        elif json_mime:
            extra["response_mime_type"] = "application/json"
        if video_url:
            extra["media_resolution"] = "MEDIA_RESOLUTION_LOW"
        cfg = types.GenerateContentConfig(thinking_config=types.ThinkingConfig(thinking_level="low"), **extra)
        last = None
        for m in model_chain(model):
            for attempt in range(2):  # brief retry on the same model, then move to the next model
                try:
                    r = client_for(m).models.generate_content(model=m, contents=[types.Content(role="user", parts=parts)], config=cfg)
                    return extract_json(r.text)
                except Exception as e:
                    last = e
                    if not is_retryable(e):
                        raise
                    if attempt == 0 and any(x in str(e) for x in ("503", "UNAVAILABLE")):
                        time.sleep(4)
                        continue
                    break
        raise last
    except Exception as e:
        generate.err = f"{type(e).__name__}: {e}"[:240]
        return None


generate.err = None


def generate_text(model: str, prompt: str) -> Optional[str]:
    if not enabled():
        return None
    try:
        last = None
        for m in model_chain(model):
            try:
                r = client_for(m).models.generate_content(model=m, contents=prompt, config=_cfg(json_out=False))
                if m != model:
                    log.warning("generate_text: %s unavailable, used fallback %s", model, m)
                return r.text
            except Exception as e:
                last = e
                if not is_retryable(e):
                    raise
        raise last
    except Exception as e:
        log.warning("generate_text failed: %s", e)
        return None


def embed(texts: list[str]) -> Optional[list[list[float]]]:
    if not enabled():
        return None
    try:
        r = client().models.embed_content(model=config.MODELS["embed"], contents=texts)
        vecs = [e.values for e in r.embeddings]
        if len(vecs) != len(texts):  # Vertex aggregates a multi-item list into ONE embedding: embed items one by one
            vecs = [client().models.embed_content(model=config.MODELS["embed"], contents=[t]).embeddings[0].values for t in texts]
        return vecs
    except Exception as e:
        log.warning("embed failed: %s", e)
        return None


def cosine(a: list[float], b: list[float]) -> float:
    """Cosine similarity of two embedding vectors; 0.0 when either is all zeros."""
    na, nb = math.sqrt(sum(x * x for x in a)), math.sqrt(sum(x * x for x in b))
    return sum(x * y for x, y in zip(a, b)) / (na * nb) if na and nb else 0.0


def _trim_tts_tail(pcm: bytes, rate: int = 24000) -> bytes:
    """gemini-3.8-flash-tts appends a fixed ~150 ms loud noise burst (audible as a buzz) after a stretch of EXACT digital
    silence, which natural speech never contains. Cut at that silence and fade out the last 30 ms."""
    import array
    a = array.array("h")
    a.frombytes(pcm[: len(pcm) // 2 * 2])
    win = int(rate * 0.02)
    if len(a) < win * 20:
        return pcm
    rms = [math.sqrt(sum(x * x for x in a[i:i + win]) / win) / 32768 for i in range(0, len(a) - win + 1, win)]
    tail_from = max(0, len(rms) - int(0.8 / 0.02))  # the burst always sits in the last 0.8 s
    cut = len(a)
    for i in range(tail_from, len(rms)):
        if rms[i] < 0.0005 and any(r > 0.3 for r in rms[i + 1:]):
            cut = (i + 1) * win  # keep that one silent window, drop everything after it
            break
    a = a[:cut]
    fade = min(len(a), int(rate * 0.03))
    for k in range(fade):
        a[len(a) - fade + k] = int(a[len(a) - fade + k] * (1 - (k + 1) / fade))
    return a.tobytes()


def tts(text: str) -> Optional[bytes]:
    """Return WAV bytes or None."""
    if not enabled():
        return None
    try:
        import io
        import wave
        from google.genai import types
        r = client().models.generate_content(
            model=config.MODEL_TTS, contents=text,
            config=types.GenerateContentConfig(response_modalities=["AUDIO"]))
        pcm = _trim_tts_tail(r.candidates[0].content.parts[0].inline_data.data)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(pcm)
        return buf.getvalue()
    except Exception as e:
        log.warning("tts failed: %s", e)
        return None
