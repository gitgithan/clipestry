"""Conference mode: choose talks, scan them in the background, and read the merged idea list."""
from fastapi import APIRouter

from ..services import conference, profile
from .models import ConfScanReq

router = APIRouter()


@router.post("/api/conference/scan")
def conference_scan(req: ConfScanReq):
    max_new = req.max_new if req.max_new is not None else (6 if req.video_ids else None)
    vids = conference.scan(req.channel, req.event, req.limit, req.prefer_short, max_new, req.video_ids, req.catalog)
    return {"videos": vids}


@router.post("/api/conference/candidates")
def conference_candidates(req: ConfScanReq):
    """Free step before scanning: the talks the user can choose from, with why each is or is not recommended."""
    vids, searched = conference.candidates(req.channel, req.event, req.limit)
    if req.about and req.about.strip():   # rank by what the viewer said, from titles only (nothing is parsed)
        picks = profile.rank_talks(req.about, [{"video_id": v["video_id"], "title": v["title"]} for v in vids])["picks"]
        if picks:
            order = list(picks)
            for v in vids:
                v["recommended"] = v["video_id"] in picks
                if v["video_id"] in picks:
                    v["why"] = [f"for you: {picks[v['video_id']]}"] + v["why"]
            vids.sort(key=lambda v: (order.index(v["video_id"]) if v["video_id"] in picks else 99))
    return {"videos": vids, "searched": searched}


@router.get("/api/conference/status")
def conference_status():
    return conference.status()


@router.get("/api/conference/concepts")
def conference_concepts():
    return conference.concepts()
