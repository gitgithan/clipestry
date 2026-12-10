"""Per-viewer help while watching: analogies, proactive alerts on the timeline, and concept-vs-concept diffs."""
from fastapi import APIRouter

from ..agents import graph_diff_agent
from ..services import signing
from .deps import clean_marks, load_graph
from .models import AnalogyReq, DiffReq, TickReq

router = APIRouter()


@router.post("/api/analogies")
def analogies(req: AnalogyReq):
    return {"analogies": graph_diff_agent.analogies(req.session_id, load_graph(req.session_id), req.concept_ids,
                                                    clean_marks(req.knowledge), req.about or "")}


@router.post("/api/proactive/tick")
def tick(req: TickReq):
    r = graph_diff_agent.tick(req.session_id, load_graph(req.session_id), req.t, req.simulate, req.trigger, clean_marks(req.knowledge), req.viewer)
    ev = r.get("event")
    if ev:   # the page sends these back to speak or translate the alert (services/signing.py)
        ev = {**ev, "headline_sig": signing.sign(ev.get("headline", "")), "body_sig": signing.sign(ev.get("body", ""))}
        r = {**r, "event": ev}
    return r


@router.post("/api/concept/diff")
def concept_diff(req: DiffReq):
    return graph_diff_agent.diff(req.session_id, load_graph(req.session_id), req.a, req.b)
