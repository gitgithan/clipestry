"""Voice: narration (server TTS) and text translation."""
from fastapi import APIRouter

from ..agents import graph_diff_agent
from ..services import gemini_media
from ..services.store import store
from .models import NarrateReq, TranslateReq

router = APIRouter()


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
