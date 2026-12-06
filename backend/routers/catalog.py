"""Shipped conference catalogs: list them, open one, and find the one a pasted address belongs to. Read-only; nothing is crawled."""
from typing import Optional

from fastapi import APIRouter, HTTPException

from ..services import catalog

router = APIRouter()


@router.get("/api/catalog")
def catalog_list():
    return {"conferences": catalog.listing()}


@router.get("/api/catalog/match")
def catalog_match(url: str):
    """The catalog a pasted address belongs to: {id|null}. Unmatched links are not crawled (the UI offers a request instead)."""
    return {"id": catalog.match(url)}


@router.get("/api/catalog/{cid}")
def catalog_get(cid: str):
    d = catalog.get(cid)
    if not d:
        raise HTTPException(404, "unknown conference")
    return d
