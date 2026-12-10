"""Voice: narration (server TTS) and text translation."""
from fastapi import APIRouter, HTTPException

from ..agents import graph_diff_agent
from ..services import gemini_media, signing
from ..services.store import store
from .models import NarrateReq, TranslateReq

router = APIRouter()

_NOT_OURS = {"code": "text_not_ours", "message": "That text was not written by Clipestry, so it cannot be spoken or translated here."}


def _ours(text: str, sig: str) -> None:
    """These routes work only on text the server wrote (alerts, translations, Lang Compare takeaways), never on text a caller made up."""
    if not signing.ok(text, sig):
        raise HTTPException(422, _NOT_OURS)


@router.post("/api/narrate")
def narrate(req: NarrateReq):
    _ours(req.text, req.sig)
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
    _ours(req.text, req.sig)
    r = graph_diff_agent.translate(req.text, req.lang)
    return {"text": r["text"], "lang": r["lang"], "source": r["source"], "sig": signing.sign(r["text"])}
