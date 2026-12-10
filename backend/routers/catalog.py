"""Shipped conference catalogs: list them, open one, and find the one a pasted address belongs to. Read-only; nothing is crawled."""
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

from .. import guard
from ..services import catalog, conference, profile, resolve, usage
from .models import ConfRequestReq, RankReq, ResolveReq

router = APIRouter()


def _checked(url: str, request: Request) -> tuple[str, str]:
    """(address, visitor ip). A paste that is not a public web address is refused with 422 and counts as a strike; enough strikes block pasting for a day."""
    ip = guard.client_ip(request)
    guard.check_not_blocked(ip)
    url = url.strip()
    if not guard.safe_public_url(url):
        guard.strike(ip)
        raise HTTPException(422, {"code": "not_a_web_address", "message": "That is not a public web address. It must start with http:// or https:// and point to a public site. Paste a conference website, a YouTube playlist or a video."})
    return url, ip


@router.get("/api/catalog")
def catalog_list():
    return {"conferences": catalog.listing()}


@router.post("/api/hello")
def hello():
    """Sent once when the app opens in a browser: logs a visit under that browser's pseudonym (see services/usage.py)."""
    usage.record_visit()
    return {"ok": True}


@router.get("/api/budget")
def budget():
    """Whether new parses are possible today, and when that resets. Never the amount left: only whether it is gone."""
    return {"parse": {"available": guard.remaining("parse") > 0, "resets_in_s": guard.reset_in_s()}}


@router.get("/api/catalog/match")
def catalog_match(url: str):
    """The catalog a pasted address belongs to: {id|null}. Unmatched links are not crawled (the UI offers a request instead)."""
    return {"id": catalog.match(url)}


@router.post("/api/catalog/resolve")
def catalog_resolve(req: ResolveReq, request: Request):
    """What a pasted address is: {kind: catalog|playlist|video|unknown, id?, catalog?, video_id?}. Only YouTube playlists are ever read; other pages are not crawled."""
    url, ip = _checked(req.url, request)
    return resolve.resolve(url, ip)


@router.post("/api/catalog/request")
def catalog_request(req: ConfRequestReq, request: Request):
    """Ask for a conference to be added. Stores the address, the note and a count only; there is no public list of requests."""
    url, _ = _checked(req.url, request)
    return {"ok": True, "count": resolve.request_conference(url, req.note)}


@router.post("/api/catalog/rank")
def catalog_rank(req: RankReq):
    """Which talks suit the viewer, from each title, the start of its description and (for a parsed talk) its main topics: {picks: {talk_id: reason}}.
    Empty when Gemini is off. A parsed talk never changes, so the topics are read from its stored graph and their talk ids go in the cache key."""
    topics = _parsed_topics([t.id for t in req.talks])
    return {"picks": profile.rank_talks(req.about, [{"video_id": t.id, "title": t.title, "abstract": t.abstract, "topics": topics.get(t.id, [])} for t in req.talks], limit=300)["picks"]}


def _parsed_topics(ids: list[str]) -> dict[str, list[str]]:
    """{talk id: its broadest concept labels} for the talks in a shipped catalog that are already parsed. Other ids (a pasted playlist) get none."""
    out: dict[str, list[str]] = {}
    for cid in dict.fromkeys(i.split(":", 1)[0] for i in ids if ":" in i):
        d = catalog.get(cid)
        if not d:
            continue
        wanted = set(ids)
        for t in d["talks"]:
            if t["id"] in wanted and t.get("parsed") and t.get("video_id"):
                g = conference._stored(t["video_id"])
                cs = sorted((g or {}).get("concepts", []), key=lambda c: (c.get("level", 2) or 2, c.get("start_s", 0)))
                labels = list(dict.fromkeys(str(c["label"]) for c in cs if c.get("label")))[:10]
                if labels:
                    out[t["id"]] = labels
    return out


@router.get("/api/catalog/{cid}")
def catalog_get(cid: str):
    d = catalog.get(cid)
    if not d:
        raise HTTPException(404, {"code": "unknown_conference", "message": "That conference is not in our list (it may have been renamed). Choose one from the list above, or paste its link."})
    return d
