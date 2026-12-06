"""Builds the Clipestry app: per-IP rate limits, the API routers, generated assets and the built frontend."""
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import config, guard
from .routers import conference, graph, langcompare, live, proactive, profile
from .routers.graph import seed_preparsed

app = FastAPI(title="Clipestry")

# Per-IP limits (requests per minute) for the paths that cost money or time; everything else under /api shares a general cap.
_RULES = [("POST", "/api/discover", 6), ("GET", "/api/graph/", 40), ("POST", "/api/narrate", 20),
          ("POST", "/api/translate", 20), ("POST", "/api/compare", 6), ("POST", "/api/pairs/find", 12), ("POST", "/api/conference/scan", 3), ("POST", "/api/conference/candidates", 6),
          ("POST", "/api/concept/diff", 15), ("POST", "/api/analogies", 30), ("POST", "/api/profile/suggest", 10),
          ("POST", "/api/live/context", 60)]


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
        wait = wait or guard.hit(ip, "all", 300)
        if wait:
            return JSONResponse({"detail": "Too many requests, slow down."}, status_code=429, headers={"Retry-After": str(int(wait) + 1)})
    return await call_next(request)


seed_preparsed()

for _r in (graph, proactive, live, langcompare, conference, profile):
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
