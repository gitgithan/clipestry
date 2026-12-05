"""Diagram cards from gemini-omni-1.2-flash via the Interactions API (generateContent is unsupported for it).

generate() returns PNG bytes or None on ANY failure (429, 400, timeout, no image) so callers fall back to Pillow.
Image-capable alternatives from the models list (gemini-3.x-flash-image, generateContent) are tried next.
"""
import base64
import io
import logging
import os
from typing import Optional

from .. import config
from . import gemini_media

log = logging.getLogger("clipestry.omni_card")
TIMEOUT = float(os.environ.get("OMNI_TIMEOUT", "90"))
IMAGE_FALLBACKS = [m.strip() for m in os.environ.get("MODEL_IMAGE_FALLBACKS", "gemini-3.1-flash-image").split(",") if m.strip()]
_ic = None


def build_prompt(title: str, subtitle: str, rows: list) -> str:
    pts = "; ".join(f"{k}: {v[:90]}" for k, v in rows[:3])
    return (f"A clean, simple dark-theme explainer diagram card, 16:9, minimal text, no logos, no watermark. "
            f"Kind: {subtitle}. Title/concept labels: {title}. Show the two concept labels as boxes joined to a shared "
            f"foundation, with 2-3 short key differences. Content: {pts}. Flat vector style, slate background, cyan accent.")


def _interactions_client():
    """Interactions API for omni models; key route needs v1beta."""
    global _ic
    if _ic is None:
        from google import genai
        if config.GEMINI_BACKEND == "vertex":
            _ic = genai.Client(vertexai=True, project=config.VERTEX_PROJECT, location=config.VERTEX_LOCATION)
        else:
            _ic = genai.Client(api_key=config.GEMINI_API_KEY, http_options={"api_version": "v1beta"})
    return _ic


def _find_image(obj, depth=0) -> Optional[bytes]:
    """Walk an Interaction response for inline image data (field names differ across SDK versions)."""
    if depth > 6 or obj is None:
        return None
    if isinstance(obj, (list, tuple)):
        for x in obj:
            b = _find_image(x, depth + 1)
            if b:
                return b
        return None
    if isinstance(obj, dict):
        items = obj.items()
    elif hasattr(obj, "__dict__") or hasattr(obj, "model_fields"):
        items = [(k, getattr(obj, k, None)) for k in (getattr(obj, "model_fields", None) or vars(obj))]
    else:
        return None
    for k, v in items:
        if k in ("data", "inline_data") and isinstance(v, (str, bytes)) and len(v) > 1000:
            raw = v if isinstance(v, bytes) else base64.b64decode(v)
            if raw[:4] in (b"\x89PNG", b"\xff\xd8\xff\xe0", b"\xff\xd8\xff\xdb") or raw[:4] == b"RIFF":
                return raw
            if raw[4:8] == b"ftyp":  # omni answers with a short mp4; the settled last frame is the card
                return _last_frame(raw)
        b = _find_image(v, depth + 1)
        if b:
            return b
    return None


def _last_frame(mp4: bytes) -> Optional[bytes]:
    import shutil
    import subprocess
    import tempfile
    if not shutil.which("ffmpeg"):
        return None
    with tempfile.TemporaryDirectory() as d:
        src, out = os.path.join(d, "in.mp4"), os.path.join(d, "f.png")
        open(src, "wb").write(mp4)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-sseof", "-0.2", "-i", src, "-frames:v", "1", "-update", "1", out],
                       check=True, timeout=30, stdin=subprocess.DEVNULL)
        return open(out, "rb").read()


def _to_png(raw: bytes) -> bytes:
    from PIL import Image
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def _omni(prompt: str) -> Optional[bytes]:
    r = _interactions_client().interactions.create(model=config.MODELS["image"], input=prompt,
                                                   timeout=TIMEOUT)
    return _find_image(r)


def _flash_image(model: str, prompt: str) -> Optional[bytes]:
    from google.genai import types
    r = gemini_media.client().models.generate_content(
        model=model, contents=prompt,
        config=types.GenerateContentConfig(response_modalities=["IMAGE"], http_options=types.HttpOptions(timeout=int(TIMEOUT * 1000))))
    for c in (r.candidates or []):
        for p in (c.content.parts or []):
            if getattr(p, "inline_data", None) and p.inline_data.data:
                return p.inline_data.data
    return None


def generate(title: str, subtitle: str, rows: list) -> Optional[bytes]:
    if not gemini_media.enabled():
        return None
    prompt = build_prompt(title, subtitle, rows)
    attempts = [(config.MODELS["image"], _omni)] + [(m, lambda p, m=m: _flash_image(m, p)) for m in IMAGE_FALLBACKS]
    for name, fn in attempts:
        try:
            raw = fn(prompt)
            if raw:
                return _to_png(raw)
            log.warning("%s returned no image", name)
        except Exception as e:
            log.warning("%s failed: %s", name, str(e)[:200])
    return None
