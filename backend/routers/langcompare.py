"""Lang Compare: find the same event in another language, then compare two videos."""
from fastapi import APIRouter

from ..services import langcompare
from .models import CompareReq, PairsReq

router = APIRouter()


@router.post("/api/pairs/find")
def pairs_find(req: PairsReq):
    return langcompare.find_pairs(req.video_id, req.languages)


@router.post("/api/compare")
def compare(req: CompareReq):
    return langcompare.compare(req.a_video_id, req.b_video_id, req.a_lang or "en", req.b_lang, req.window_s or 900)
