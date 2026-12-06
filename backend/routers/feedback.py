"""Structured visitor feedback. Write-only: there is no route that lists it (the developer reads the store with tools/feedback.py)."""
from fastapi import APIRouter

from ..services import feedback
from .models import FeedbackReq

router = APIRouter()


@router.post("/api/feedback")
def post_feedback(req: FeedbackReq):
    feedback.submit(req.kind, req.text, req.area, req.rating, req.url)
    return {"ok": True}
