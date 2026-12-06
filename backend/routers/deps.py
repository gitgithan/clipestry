"""Helpers shared by several routers: loading a talk's graph and cleaning a viewer's marks."""
from typing import Optional

from fastapi import HTTPException

from .. import guard
from ..agents import discovery_agent
from ..services.store import store


def load_graph(session_id: str) -> dict:
    """The stored graph for a talk; any valid YouTube video id that is not stored yet is parsed on the spot."""
    g = store.get_graph(session_id)
    if not g:
        if not guard.VIDEO_ID_RE.match(session_id):
            raise HTTPException(404, "unknown session")
        g = discovery_agent.run({"video_id": session_id})
    return g


def clean_marks(v: Optional[dict]) -> dict:
    """A viewer's marks sent with a request: {concept_id: known|want}, bounded and cleaned."""
    if not v:
        return {}
    if len(v) > 300:
        raise HTTPException(422, "too many marks")
    return {str(k)[:80]: s for k, s in v.items() if s in ("known", "want")}
