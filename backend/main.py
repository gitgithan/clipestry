"""Builds the Clipestry app: per-IP rate limits, the API routers, generated assets and the built frontend."""
import time

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config, guard, limits
from .routers import catalog, conference, feedback, graph, langcompare, proactive, profile, voice
from .routers.graph import seed_preparsed
from .services import usage

app = FastAPI(title="Clipestry")

# Per-IP limits (requests per minute) for the paths that cost money or time; everything else under /api shares a general cap.
_R = limits.rates()
_RULES = [("POST", "/api/discover", _R["discover"]), ("GET", "/api/graph/", _R["graph"]), ("POST", "/api/narrate", _R["narrate"]),
          ("POST", "/api/translate", _R["translate"]), ("POST", "/api/compare", _R["compare"]), ("POST", "/api/pairs/find", _R["pairs"]),
          ("POST", "/api/conference/scan", _R["scan"]), ("POST", "/api/conference/candidates", _R["candidates"]),
          ("POST", "/api/concept/diff", _R["diff"]), ("POST", "/api/analogies", _R["analogies"]), ("POST", "/api/profile/suggest", _R["suggest"]),
          ("POST", "/api/catalog/resolve", _R["resolve"]), ("POST", "/api/catalog/request", _R["request"]), ("POST", "/api/catalog/rank", _R["rank"]),
          ("POST", "/api/feedback", _R["feedback"])]


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/"):
        ip = guard.client_ip(request)
        wait = 0.0
        for method, prefix, limit in _RULES:
            if request.method == method and path.startswith(prefix):
                wait = guard.hit(ip, prefix, limit)
                break
        wait = wait or guard.hit(ip, "all", _R["all"])
        if wait:
            return JSONResponse({"detail": {"code": "rate", "message": f"Too many requests too quickly. Wait about {int(wait) + 1} seconds and try again.", "retry_after_s": int(wait) + 1}},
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
    usage.viewer.set(usage.viewer_hash(guard.client_ip(request), request.headers.get("user-agent", "")))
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
