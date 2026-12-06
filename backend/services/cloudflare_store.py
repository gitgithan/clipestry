"""One interface, three backends: Cloudflare (D1/KV/R2), Google (Firestore + GCS) or local SQLite + files.
Selection: Cloudflare > Google > SQLite; init failures fall through with a recorded reason.
Every public method swallows backend errors and falls back to local; it never raises."""
import json
import sqlite3
import threading
import time
from typing import Any, Optional

import httpx

from .. import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions(session_id TEXT PRIMARY KEY, title TEXT, source TEXT, graph_json TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS concepts(session_id TEXT, id TEXT, label TEXT, summary TEXT, start_s REAL, end_s REAL, kind TEXT, level INTEGER, PRIMARY KEY(session_id,id));
CREATE TABLE IF NOT EXISTS user_knowledge(session_id TEXT, concept_id TEXT, state TEXT, updated_at INTEGER, PRIMARY KEY(session_id,concept_id));
CREATE TABLE IF NOT EXISTS concept_diffs(key TEXT PRIMARY KEY, session_id TEXT, a TEXT, b TEXT, json TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS generated_assets(r2_key TEXT PRIMARY KEY, session_id TEXT, kind TEXT, url TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
"""


class _Local:
    name = "sqlite"

    def __init__(self):
        self.path = config.DATA_DIR / "clipestry.db"
        self.lock = threading.Lock()
        with self._conn() as c:
            c.executescript(SCHEMA)

    def _conn(self):
        return sqlite3.connect(self.path, timeout=10)

    def sql(self, sql: str, params: list = ()) -> list[dict]:
        with self.lock, self._conn() as c:
            c.row_factory = sqlite3.Row
            cur = c.execute(sql, list(params))
            rows = [dict(r) for r in cur.fetchall()] if cur.description else []
            c.commit()
            return rows

    def kv_get(self, key: str) -> Optional[str]:
        r = self.sql("SELECT v FROM kv WHERE k=?", [key])
        return r[0]["v"] if r else None

    def kv_put(self, key: str, val: str) -> None:
        self.sql("INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)", [key, val])


class _Cloudflare:
    name = "cloudflare"

    def __init__(self):
        self.base = f"https://api.cloudflare.com/client/v4/accounts/{config.CF_ACCOUNT}"
        self.h = {"Authorization": f"Bearer {config.CF_TOKEN}"}
        self.sql("SELECT 1")  # raises if unusable
        for stmt in SCHEMA.split(";"):
            if stmt.strip() and "kv(" not in stmt:
                self.sql(stmt)

    def sql(self, sql: str, params: list = ()) -> list[dict]:
        r = httpx.post(f"{self.base}/d1/database/{config.CF_D1}/query", headers=self.h,
                       json={"sql": sql, "params": list(params)}, timeout=10)
        r.raise_for_status()
        j = r.json()
        return (j.get("result") or [{}])[0].get("results", [])

    def kv_get(self, key: str) -> Optional[str]:
        r = httpx.get(f"{self.base}/storage/kv/namespaces/{config.CF_KV}/values/{key}", headers=self.h, timeout=8)
        return r.text if r.status_code == 200 else None

    def kv_put(self, key: str, val: str) -> None:
        httpx.put(f"{self.base}/storage/kv/namespaces/{config.CF_KV}/values/{key}", headers=self.h,
                  content=val.encode(), timeout=8).raise_for_status()

    def r2_put(self, key: str, data: bytes, content_type: str) -> None:
        httpx.put(f"{self.base}/r2/buckets/{config.R2_BUCKET}/objects/{key}",
                  headers={**self.h, "Content-Type": content_type}, content=data, timeout=20).raise_for_status()


class Store:
    def __init__(self):
        self.local = _Local()
        self.cf: Optional[_Cloudflare] = None
        self.gcp = None
        self._cf_error: Optional[str] = None
        self.gcp_error: Optional[str] = None
        if config.CLOUDFLARE_ENABLED:
            try:
                self.cf = _Cloudflare()
            except Exception as e:  # never crash
                self._cf_error = f"{type(e).__name__}: {e}"
        if not self.cf and config.GCP_REQUESTED:
            try:
                from .gcp_store import _Gcp
                self.gcp = _Gcp()
            except BaseException as e:  # never crash (missing deps, no ADC, API disabled, no bucket)
                if isinstance(e, (KeyboardInterrupt, SystemExit)):
                    raise
                self.gcp_error = f"{type(e).__name__}: {str(e)[:300]}"

    @property
    def cf_error(self) -> Optional[str]:
        """Last remote-backend problem; /api/health surfaces this (Cloudflare, else Google init/runtime error)."""
        return self._cf_error or (f"gcp: {self.gcp_error}" if self.gcp_error else None)

    @cf_error.setter
    def cf_error(self, v: Optional[str]) -> None:
        self._cf_error = v

    @property
    def backend(self) -> str:
        return "cloudflare" if self.cf else "gcp" if self.gcp else "sqlite"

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
        """Write to local always; mirror to Cloudflare if available."""
        res = getattr(self.local, fn)(*a)
        if self.cf:
            try:
                getattr(self.cf, fn)(*a)
            except Exception as e:
                self.cf_error = f"{fn}: {e}"
        return res

    # ---- KV ----
    def kv_get(self, key: str) -> Optional[Any]:
        for b in ([self.cf] if self.cf else []) + ([self.gcp] if self.gcp else []) + [self.local]:
            try:
                v = b.kv_get(key)
                if v:
                    return json.loads(v)
            except Exception:
                continue
        return None

    def kv_put(self, key: str, val: Any, keep: bool = False) -> None:
        self._both("kv_put", key, json.dumps(val))
        self._gcp_do("kv_put", key, json.dumps(val), keep)

    # ---- sessions / graph ----
    def put_graph(self, session_id: str, graph: dict) -> None:
        now = int(time.time() * 1000)
        self._both("sql", "INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?)",
                   [session_id, graph["video"]["title"], graph.get("source"), json.dumps(graph), now])
        for c in graph["concepts"]:
            self._both("sql", "INSERT OR REPLACE INTO concepts VALUES(?,?,?,?,?,?,?,?)",
                       [session_id, c["id"], c["label"], c["summary"], c["start_s"], c["end_s"], c["kind"], c["level"]])
        self._gcp_do("put_graph", session_id, graph, now)
        self._sessions_cache = (0.0, [])

    def get_graph(self, session_id: str) -> Optional[dict]:
        g = self._gcp_do("get_graph", session_id)
        if g:
            return g
        for b in ([self.cf] if self.cf else []) + [self.local]:
            try:
                r = b.sql("SELECT graph_json FROM sessions WHERE session_id=?", [session_id])
                if r:
                    return json.loads(r[0]["graph_json"])
            except Exception:
                continue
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

    # ---- knowledge ----
    def set_knowledge(self, session_id: str, items: list[dict]) -> None:
        now = int(time.time() * 1000)
        for it in items:
            self._both("sql", "INSERT OR REPLACE INTO user_knowledge VALUES(?,?,?,?)",
                       [session_id, it["concept_id"], it["state"], now])
        self._gcp_do("set_knowledge", session_id, items, now)

    def get_knowledge(self, session_id: str) -> list[dict]:
        r = self._gcp_do("get_knowledge", session_id)
        if r:
            return r
        rows = self.local.sql("SELECT concept_id, state FROM user_knowledge WHERE session_id=?", [session_id])
        return [{"concept_id": r["concept_id"], "state": r["state"]} for r in rows]

    # ---- diffs ----
    def get_diff(self, a: str, b: str) -> Optional[dict]:
        return self.kv_get(f"diff:{a}:{b}")

    def put_diff(self, session_id: str, a: str, b: str, diff: dict) -> None:
        self.kv_put(f"diff:{a}:{b}", diff)
        self._both("sql", "INSERT OR REPLACE INTO concept_diffs VALUES(?,?,?,?,?,?)",
                   [f"{a}:{b}", session_id, a, b, json.dumps(diff), int(time.time() * 1000)])
        self._gcp_do("put_diff", session_id, a, b, diff, int(time.time() * 1000))

    # ---- assets (R2 or local files) ----
    def put_asset(self, session_id: str, kind: str, data: bytes, ext: str = "png",
                  content_type: str = "image/png") -> dict:
        ts = int(time.time() * 1000)
        r2_key = f"clipestry/{session_id}/{ts}_{kind}"
        fname = f"{session_id}_{ts}_{kind}.{ext}"
        (config.ASSETS_DIR / fname).write_bytes(data)
        url = f"/generated_assets/{fname}"
        stored_r2 = None
        if self.cf:
            try:
                self.cf.r2_put(r2_key, data, content_type)
                stored_r2 = r2_key
            except Exception as e:
                self.cf_error = f"r2: {e}"
        gcs_key = None
        if self.gcp:
            g = self._gcp_do("put_asset", session_id, kind, data, content_type, ts)
            if g:
                gcs_key = g["gs"]
                url = g["signed_url"] or url  # else the local copy served by the /generated_assets mount
                self._gcp_do("record_asset", gcs_key, session_id, kind, url, ts)
        self._both("sql", "INSERT OR REPLACE INTO generated_assets VALUES(?,?,?,?,?)",
                   [gcs_key or r2_key, session_id, kind, url, ts])
        return {"url": url, "r2_key": stored_r2, "gcs_key": gcs_key}


store = Store()
