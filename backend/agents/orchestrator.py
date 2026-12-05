"""Orchestrator: A2A JSON-RPC handlers, agent cards, and a guarded ADK root agent."""
import json
from typing import Any

from .. import config
from ..services import gemini_media
from ..services.cloudflare_store import store
from . import discovery_agent, graph_diff_agent

CARDS = {
    "discovery": {"name": "clipestry-discovery", "description": "Finds the re:Invent session video and extracts a concept graph.",
                  "url": "/a2a/discovery", "version": "0.1.0", "capabilities": {"streaming": False},
                  "skills": [{"id": "discover", "name": "Discover session graph", "description": "Input: {youtube_channel_url?, event_url?, video_id?, topic?}"}]},
    "graph": {"name": "clipestry-graph", "description": "Serves graphs, proactive ticks and concept diffs.",
              "url": "/a2a/graph", "version": "0.1.0", "capabilities": {"streaming": False},
              "skills": [{"id": "graph", "name": "Get graph", "description": "Input: {session_id}"},
                         {"id": "diff", "name": "Concept diff", "description": "Input: {session_id,a,b}"},
                         {"id": "tick", "name": "Proactive tick", "description": "Input: {session_id,t,simulate?}"}]},
}


def _payload(params: dict) -> dict:
    """Accept {message:{parts:[{data|text}]}} or a bare dict."""
    msg = (params or {}).get("message")
    if not msg:
        return params or {}
    for p in msg.get("parts", []):
        if "data" in p:
            return p["data"]
        if "text" in p:
            try:
                return json.loads(p["text"])
            except Exception:
                return {"topic": p["text"]}
    return {}


def _get_graph(sid: str) -> dict:
    return store.get_graph(sid) or discovery_agent.run({"video_id": sid})


def handle(agent: str, body: dict) -> dict:
    rid = body.get("id")
    try:
        p = _payload(body.get("params", {}))
        if agent == "discovery":
            result = discovery_agent.run(p)
        else:
            skill = p.get("skill") or body.get("method", "graph").split("/")[-1]
            g = _get_graph(p["session_id"])
            if skill == "diff":
                result = graph_diff_agent.diff(p["session_id"], g, p["a"], p["b"])
            elif skill == "tick":
                result = graph_diff_agent.tick(p["session_id"], g, p.get("t", 0), bool(p.get("simulate")))
            else:
                result = g
        return {"jsonrpc": "2.0", "id": rid, "result": {"kind": "message", "role": "agent",
                "parts": [{"kind": "data", "data": result}]}}
    except Exception as e:
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32000, "message": f"{type(e).__name__}: {e}"}}


# ---- ADK root agent (optional) ----
root_agent = None
try:
    from google.adk.agents import Agent

    def discover_session(video_id: str = "") -> dict:
        """Discover the re:Invent session and return its concept graph."""
        return discovery_agent.run({"video_id": video_id} if video_id else {})

    def concept_diff(session_id: str, a: str, b: str) -> dict:
        """Compare two concepts of a session."""
        return graph_diff_agent.diff(session_id, _get_graph(session_id), a, b)

    if gemini_media.enabled():
        root_agent = Agent(name="clipestry_root", model=config.MODELS["discovery"],
                           description="Clipestry orchestrator", instruction="Use the tools to discover sessions and compare concepts.",
                           tools=[discover_session, concept_diff])
except Exception:  # ADK missing or incompatible: A2A handlers still work
    root_agent = None
