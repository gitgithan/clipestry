"""Shipped conference catalogs: list them, open one, and find the one a pasted address belongs to. Read-only; nothing is crawled."""
from typing import Optional

from fastapi import APIRouter, HTTPException, Request

from .. import guard
from ..services import catalog, profile, resolve, usage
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
    """Which talks suit the viewer, from titles only: {picks: {talk_id: reason}}. Empty when Gemini is off."""
    return {"picks": profile.rank_talks(req.about, [{"video_id": t.id, "title": t.title, "abstract": t.abstract} for t in req.talks], limit=300)["picks"]}


@router.get("/api/catalog/{cid}")
def catalog_get(cid: str):
    d = catalog.get(cid)
    if not d:
        raise HTTPException(404, {"code": "unknown_conference", "message": "That conference is not in our list (it may have been renamed). Choose one from the list above, or paste its link."})
    return d
