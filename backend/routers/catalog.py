"""Shipped conference catalogs: list them, open one, and find the one a pasted address belongs to. Read-only; nothing is crawled."""
from typing import Optional

from fastapi import APIRouter, HTTPException

from ..services import catalog, profile, resolve
from .models import ConfRequestReq, RankReq, ResolveReq

router = APIRouter()


@router.get("/api/catalog")
def catalog_list():
    return {"conferences": catalog.listing()}


@router.get("/api/catalog/match")
def catalog_match(url: str):
    """The catalog a pasted address belongs to: {id|null}. Unmatched links are not crawled (the UI offers a request instead)."""
    return {"id": catalog.match(url)}


@router.post("/api/catalog/resolve")
def catalog_resolve(req: ResolveReq):
    """What a pasted address is: {kind: catalog|playlist|video|unknown, id?, catalog?, video_id?}. Only YouTube playlists are ever read; other pages are not crawled."""
    return resolve.resolve(req.url)


@router.post("/api/catalog/request")
def catalog_request(req: ConfRequestReq):
    """Ask for a conference to be added. Stores the address, the note and a count only; there is no public list of requests."""
    return {"ok": True, "count": resolve.request_conference(req.url, req.note)}


@router.post("/api/catalog/rank")
def catalog_rank(req: RankReq):
    """Which talks suit the viewer, from titles only: {picks: {talk_id: reason}}. Empty when Gemini is off."""
    return {"picks": profile.rank_talks(req.about, [{"video_id": t.id, "title": t.title} for t in req.talks], limit=300)["picks"]}


@router.get("/api/catalog/{cid}")
def catalog_get(cid: str):
    d = catalog.get(cid)
    if not d:
        raise HTTPException(404, "unknown conference")
    return d
