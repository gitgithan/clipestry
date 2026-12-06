"""The store adapter: one interface over two backends.

- store_gcp.GcpBackend: Firestore (tables + kv cache) and Cloud Storage (assets); the main backend
- store_local.LocalBackend: SQLite + files in DATA_DIR (always present; every write lands here too, and it is the fallback)

Selection: Google when configured and working, else SQLite; an init failure falls back with a recorded reason.
Every public method swallows backend errors and falls back to local; it never raises."""
import json
import threading
import time
from typing import Any, Callable, Optional, TypeVar

from .. import config
from .store_local import LocalBackend


class Store:
    """Reads try the remote backend first, then SQLite; writes always land in SQLite and are mirrored remotely."""

    def __init__(self) -> None:
        self.local = LocalBackend()
        self.gcp = None
        self.gcp_error: Optional[str] = None
        self._mem: dict[str, list] = {}          # counters when Firestore is not in use (or fails): per instance
        self._mem_lock = threading.Lock()
        if config.GCP_REQUESTED:
            try:
                from .store_gcp import GcpBackend
                self.gcp = GcpBackend()
            except BaseException as e:  # never crash (missing deps, no ADC, API disabled, no bucket)
                if isinstance(e, (KeyboardInterrupt, SystemExit)):
                    raise
                self.gcp_error = f"{type(e).__name__}: {str(e)[:300]}"

    @property
    def store_error(self) -> Optional[str]:
        """Last Google backend problem (init or runtime); /api/health surfaces it."""
        return f"gcp: {self.gcp_error}" if self.gcp_error else None

    @property
    def backend(self) -> str:
        return "gcp" if self.gcp else "sqlite"

    def _gcp_do(self, fn: str, *a):
        """Run a Google backend call; record errors, never raise."""
        if not self.gcp:
            return None
        try:
            return getattr(self.gcp, fn)(*a)
        except Exception as e:
            self.gcp_error = f"{fn}: {type(e).__name__}: {str(e)[:200]}"
            return None

    def _both(self, fn: str, *a):
        """Write to local always (the Google mirror of each table is written by its own method)."""
        return getattr(self.local, fn)(*a)

    # ---- KV ----
    def kv_get(self, key: str) -> Optional[Any]:
        """JSON value for key from the first backend that has a non-empty one (expired Firestore entries read as missing)."""
        for b in ([self.gcp] if self.gcp else []) + [self.local]:
            try:
                v = b.kv_get(key)
                if v:
                    return json.loads(v)
            except Exception:
                continue
        return None

    def kv_put(self, key: str, val: Any, keep: bool = False) -> None:
        """Store val as JSON. Firestore entries expire after 7 days unless keep=True; SQLite never expires."""
        self._both("kv_put", key, json.dumps(val))
        self._gcp_do("kv_put", key, json.dumps(val), keep)

    def kv_put_many(self, items: dict[str, Any], keep: bool = False) -> None:
        """Store many keys at once (Firestore: batches of 500 written in parallel)."""
        for k, v in items.items():
            self.local.kv_put(k, json.dumps(v))
        if self.gcp:
            try:
                self.gcp.kv_put_many({k: json.dumps(v) for k, v in items.items()}, keep)
            except Exception as e:  # never crash
                self.gcp_error = f"kv_put_many: {type(e).__name__}: {str(e)[:200]}"

    # ---- shared counters: daily budgets, allowances, strikes (exact across instances on Firestore; else per instance) ----
    def counter_add(self, key: str, n: int, limit: int, ttl_s: int) -> tuple[bool, int]:
        """Add n to the counter unless that would pass limit; the count restarts ttl_s after its first add. Returns (added, used)."""
        if self.gcp:
            try:
                return self.gcp.counter_add(key, n, limit, ttl_s)
            except Exception as e:  # never crash: protection degrades to per-instance instead of switching off
                self.gcp_error = f"counter: {type(e).__name__}: {str(e)[:200]}"
        now = time.time()
        with self._mem_lock:
            used, exp = self._mem.get(key, [0, 0.0])
            if exp <= now:
                used, exp = 0, now + ttl_s
            if used + n > limit:
                return False, used
            self._mem[key] = [used + n, exp]
            return True, used + n

    def counter_peek(self, key: str) -> tuple[int, int]:
        """(used, seconds left in the window); (0, 0) when none."""
        if self.gcp:
            try:
                return self.gcp.counter_peek(key)
            except Exception as e:
                self.gcp_error = f"counter: {type(e).__name__}: {str(e)[:200]}"
        used, exp = self._mem.get(key, [0, 0.0])
        return (used, int(exp - time.time())) if exp > time.time() else (0, 0)

    # ---- sessions / graph ----
    def put_graph(self, session_id: str, graph: dict) -> None:
        """Save a talk's graph (and its concepts table rows); resets the list_sessions cache."""
        now = int(time.time() * 1000)
        self._both("sql", "INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?)",
                   [session_id, graph["video"]["title"], graph.get("source"), json.dumps(graph), now])
        for c in graph["concepts"]:
            self._both("sql", "INSERT OR REPLACE INTO concepts VALUES(?,?,?,?,?,?,?,?)",
                       [session_id, c["id"], c["label"], c["summary"], c["start_s"], c["end_s"], c["kind"], c["level"]])
        self._gcp_do("put_graph", session_id, graph, now)
        self._sessions_cache = (0.0, [])

    def get_graph(self, session_id: str) -> Optional[dict]:
        """A saved graph: Firestore first (shared by every instance), then SQLite."""
        g = self._gcp_do("get_graph", session_id)
        if g:
            return g
        try:
            r = self.local.sql("SELECT graph_json FROM sessions WHERE session_id=?", [session_id])
            if r:
                return json.loads(r[0]["graph_json"])
        except Exception:
            pass
        return None

    _sessions_cache: tuple[float, list] = (0.0, [])

    def list_sessions(self) -> list[dict]:
        """All stored talks with at least one concept, newest first: Firestore when available (shared by every
        instance), else this instance's SQLite. Cached for 60 s."""
        t, rows = self._sessions_cache
        if time.time() - t < 60 and rows:
            return rows
        rows = self._gcp_do("list_sessions")
        if rows is None:
            try:
                rows = self.local.sql("SELECT s.session_id AS id, s.title AS title, s.source AS source, s.created_at AS created_at, "
                                      "json_array_length(json_extract(s.graph_json, '$.concepts')) AS concepts FROM sessions s")
            except Exception:
                rows = []
        rows = sorted([r for r in rows if r.get("concepts") and not str(r["id"]).startswith("zz_")], key=lambda r: -(r.get("created_at") or 0))
        self._sessions_cache = (time.time(), rows)
        return rows

    # ---- diffs ----
    def get_diff(self, a: str, b: str) -> Optional[dict]:
        return self.kv_get(f"diff:{a}:{b}")

    def put_diff(self, session_id: str, a: str, b: str, diff: dict) -> None:
        self.kv_put(f"diff:{a}:{b}", diff)
        self._both("sql", "INSERT OR REPLACE INTO concept_diffs VALUES(?,?,?,?,?,?)",
                   [f"{a}:{b}", session_id, a, b, json.dumps(diff), int(time.time() * 1000)])
        self._gcp_do("put_diff", session_id, a, b, diff, int(time.time() * 1000))

    # ---- assets (Cloud Storage or local files) ----
    def put_asset(self, session_id: str, kind: str, data: bytes, ext: str = "png",
                  content_type: str = "image/png") -> dict:
        ts = int(time.time() * 1000)
        fname = f"{session_id}_{ts}_{kind}.{ext}"
        (config.ASSETS_DIR / fname).write_bytes(data)
        url = f"/generated_assets/{fname}"
        gcs_key = None
        if self.gcp:
            g = self._gcp_do("put_asset", session_id, kind, data, content_type, ts)
            if g:
                gcs_key = g["gs"]
                url = g["signed_url"] or url  # else the local copy served by the /generated_assets mount
                self._gcp_do("record_asset", gcs_key, session_id, kind, url, ts)
        self._both("sql", "INSERT OR REPLACE INTO generated_assets VALUES(?,?,?,?,?)",
                   [gcs_key or f"local/{session_id}/{ts}_{kind}", session_id, kind, url, ts])
        return {"url": url, "gcs_key": gcs_key}


store = Store()


T = TypeVar("T")


def cached(key: str, compute: Callable[[], T], *, valid: Callable[[Any], bool] = bool,
           store_if: Optional[Callable[[T], bool]] = None, keep: bool = False) -> T:
    """Read-through kv cache. Returns the stored value for `key` when valid(value); otherwise runs compute() and
    stores its result when store_if(result) holds (default: valid). keep=True stores without expiry (in Firestore),
    for facts that never change. Key strings are shared with production data: never change an existing one."""
    hit = store.kv_get(key)
    if hit is not None and valid(hit):
        return hit
    val = compute()
    if (store_if or valid)(val):
        store.kv_put(key, val, keep=keep)
    return val
