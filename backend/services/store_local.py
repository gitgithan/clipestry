"""Local backend for the store adapter: one SQLite file in DATA_DIR (tables + kv cache). Always present."""
import sqlite3
import threading
from typing import Optional

from .. import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions(session_id TEXT PRIMARY KEY, title TEXT, source TEXT, graph_json TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS concepts(session_id TEXT, id TEXT, label TEXT, summary TEXT, start_s REAL, end_s REAL, kind TEXT, level INTEGER, PRIMARY KEY(session_id,id));
CREATE TABLE IF NOT EXISTS user_knowledge(session_id TEXT, concept_id TEXT, state TEXT, updated_at INTEGER, PRIMARY KEY(session_id,concept_id));
CREATE TABLE IF NOT EXISTS concept_diffs(key TEXT PRIMARY KEY, session_id TEXT, a TEXT, b TEXT, json TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS generated_assets(r2_key TEXT PRIMARY KEY, session_id TEXT, kind TEXT, url TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
"""


class LocalBackend:
    name = "sqlite"

    def __init__(self):
        self.path = config.DATA_DIR / "clipestry.db"
        self.lock = threading.Lock()
        with self._conn() as c:
            c.executescript(SCHEMA)

    def _conn(self) -> sqlite3.Connection:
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
