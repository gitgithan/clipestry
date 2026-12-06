"""The viewer's own words turned into suggested marks (they confirm on screen; nothing is stored per person)."""
from fastapi import APIRouter

from ..services import profile
from .models import SuggestReq

router = APIRouter()


@router.post("/api/profile/suggest")
def profile_suggest(req: SuggestReq):
    """From the viewer's own words, suggest topics they know or want to learn; they confirm on screen."""
    return profile.suggest(req.about, [t.model_dump() for t in req.topics])
