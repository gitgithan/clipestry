"""Builds the Clipestry app: per-IP rate limits, the API routers, generated assets and the built frontend."""
import time

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config, guard, limits
from .routers import catalog, conference, feedback, graph, langcompare, proactive, profile, voice
from .routers.graph import seed_preparsed
from .services import usage

app = FastAPI(title="Clipestry")

# Per-IP limits (requests per minute) for the paths that cost money or time; everything else under /api shares a general cap.
_R, _W = limits.rates(), limits.windows()
_RULES = [("POST", "/api/discover", "discover"), ("GET", "/api/graph/", "graph"), ("POST", "/api/narrate", "narrate"),
          ("POST", "/api/translate", "translate"), ("POST", "/api/compare", "compare"), ("POST", "/api/pairs/find", "pairs"),
          ("POST", "/api/conference/scan", "scan"), ("POST", "/api/conference/candidates", "candidates"),
          ("POST", "/api/concept/diff", "diff"), ("POST", "/api/analogies", "analogies"), ("POST", "/api/profile/suggest", "suggest"),
          ("POST", "/api/catalog/resolve", "resolve"), ("POST", "/api/catalog/request", "request"), ("POST", "/api/catalog/rank", "rank"),
          ("POST", "/api/feedback", "feedback")]


# ---- every error body is {detail: {code, message}}: `message` is plain words for the visitor, `code` names the kind ----
_log = logging.getLogger("clipestry")
_STATUS_TEXT = {400: "The request was not understood.", 401: "You need to be signed in for that.", 403: "That is not allowed.",
                404: "We could not find that.", 405: "That action is not available here.", 413: "That was too large to accept.", 502: "A service we depend on did not answer.", 503: "This feature is not available right now."}


@app.exception_handler(RequestValidationError)
async def _invalid(request: Request, exc: RequestValidationError):
    parts = []
    for e in exc.errors()[:3]:
        where = ".".join(str(x) for x in e.get("loc", ()) if x not in ("body", "query", "path")) or "the request"
        parts.append(f"{where}: {str(e.get('msg', 'not valid')).removeprefix('Value error, ')}")
    return JSONResponse({"detail": {"code": "invalid_request", "message": "The request was refused as not valid, so nothing was used. " + "; ".join(parts) + "."}}, status_code=422)


@app.exception_handler(StarletteHTTPException)
async def _http(request: Request, exc: StarletteHTTPException):
    d = exc.detail
    if not isinstance(d, dict):
        d = {"code": f"http_{exc.status_code}", "message": f"{d} " if isinstance(d, str) and d and d != _STATUS_TEXT.get(exc.status_code) else ""}
        d["message"] = (d["message"] + _STATUS_TEXT.get(exc.status_code, "Something went wrong with that request.")).strip()
    return JSONResponse({"detail": d}, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.exception_handler(Exception)
async def _crash(request: Request, exc: Exception):
    _log.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse({"detail": {"code": "server_error", "message": "Something went wrong on our side, not with your request. Please try again in a moment; if it keeps happening, tell us with the Feedback button and say what you were doing."}}, status_code=500)


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        ip = guard.client_ip(request)
        wait = 0.0
        for method, prefix, name in _RULES:
            if request.method == method and path.startswith(prefix):
                wait = guard.hit(ip, prefix, _R[name], _W[name])
                break
        wait = wait or guard.hit(ip, "all", _R["all"], _W["all"])
        if wait:
            how_long = f"{int(wait) + 1} seconds" if wait < 90 else f"{round(wait / 60)} minutes"
            return JSONResponse({"detail": {"code": "rate", "message": f"Too many requests too quickly. Wait about {how_long} and try again.", "retry_after_s": int(wait) + 1}},
                                status_code=429, headers={"Retry-After": str(int(wait) + 1)})
    return await call_next(request)


@app.middleware("http")
async def usage_log(request: Request, call_next):
    """One usage line per API request (see services/usage.py). Gemini calls made while serving it are tagged with the same feature and viewer."""
    path = request.url.path
    if request.method == "GET" and not path.startswith(("/api/", "/assets/", "/generated_assets/")) and "." not in path.rsplit("/", 1)[-1]:
        usage.viewer.set(usage.viewer_hash(guard.client_ip(request), request.headers.get("user-agent", "")))
        usage.record_page_view()   # opening the app (the page itself), the basis of "visits"
        return await call_next(request)
    if not path.startswith("/api/") or path == "/api/health":
        return await call_next(request)
    usage.feature.set("/".join(path.split("/")[:3]))   # /api/graph/abc -> /api/graph
    usage.purpose.set(guard.purpose_for(path))         # why this request may call Gemini (guard.gate)
    ip = guard.client_ip(request)
    usage.viewer.set(usage.client_viewer(request.headers.get("x-client-id", "")) or usage.viewer_hash(ip, request.headers.get("user-agent", "")))
    usage.actor.set(usage.actor_of(request.headers))
    usage.ip_hash.set(guard._who(ip))
    started = time.time()
    status = 500
    try:
        resp = await call_next(request)
        status = resp.status_code
        return resp
    finally:
        usage.record_request(path if path.count("/") < 3 else "/".join(path.split("/")[:3]), request.method, status, started)


seed_preparsed()

for _r in (graph, proactive, voice, langcompare, conference, profile, catalog, feedback):
    app.include_router(_r.router)

# ---------------- static ----------------
app.mount("/generated_assets", StaticFiles(directory=config.ASSETS_DIR), name="assets")
if config.FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="fe_assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = (config.FRONTEND_DIST / path).resolve()
        if path and f.is_file() and config.FRONTEND_DIST in f.parents:
            return FileResponse(f)
        return FileResponse(config.FRONTEND_DIST / "index.html")
