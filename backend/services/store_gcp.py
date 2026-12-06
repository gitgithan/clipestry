"""Google Cloud backend for the store adapter: Firestore (tables + kv cache) and Cloud Storage (assets).
Constructor raises if unusable (no ADC, API disabled, missing bucket); Store catches that and falls back."""
import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote

from .. import config

KV_TTL_S = 7 * 24 * 3600
_T = 10  # seconds, per remote call


def _id(*parts: str) -> str:
    """Firestore-safe document id: no '/', <=1500 bytes."""
    s = ":".join(quote(str(p), safe=":") for p in parts)
    return s if len(s.encode()) <= 500 else hashlib.sha256(s.encode()).hexdigest()


class GcpBackend:
    name = "gcp"

    def __init__(self):
        from google.cloud import firestore, storage
        project = config.GCP_PROJECT or None
        self.db = firestore.Client(project=project)
        self.gcs = storage.Client(project=project)
        self.project = self.db.project
        self.bucket_name = config.GCS_BUCKET or f"{self.project}-clipestry"
        # Fail fast: probe both services.
        self.db.collection("kv").document("_ping").get(timeout=_T, retry=None)
        if not self.gcs.bucket(self.bucket_name).exists(timeout=_T):
            raise RuntimeError(f"bucket {self.bucket_name} not found")
        self.bucket = self.gcs.bucket(self.bucket_name)

    def _col(self, name):
        return self.db.collection(name)

    # ---- kv cache (collection 'kv', field expires_at) ----
    def kv_get(self, key: str) -> Optional[str]:
        d = self._col("kv").document(_id(key)).get(timeout=_T)
        if not d.exists:
            return None
        x = d.to_dict()
        exp = x.get("expires_at")
        if exp and exp < datetime.now(timezone.utc):
            return None
        return x.get("v")

    def kv_put(self, key: str, val: str, keep: bool = False) -> None:
        """keep=True: facts that never change (a video's length) are stored without an expiry."""
        doc = {"k": key, "v": val}
        if not keep:
            doc["expires_at"] = datetime.now(timezone.utc) + timedelta(seconds=KV_TTL_S)
        self._col("kv").document(_id(key)).set(doc, timeout=_T)

    def kv_put_many(self, items: dict[str, str], keep: bool = False) -> None:
        from concurrent.futures import ThreadPoolExecutor
        exp = None if keep else datetime.now(timezone.utc) + timedelta(seconds=KV_TTL_S)
        pairs = list(items.items())

        def write(chunk):
            b = self.db.batch()
            for k, v in chunk:
                b.set(self._col("kv").document(_id(k)), {"k": k, "v": v, **({"expires_at": exp} if exp else {})})
            b.commit(timeout=60)
        with ThreadPoolExecutor(max_workers=6) as ex:
            list(ex.map(write, [pairs[i:i + 400] for i in range(0, len(pairs), 400)]))

    # ---- shared counters (collection 'limits'): daily budgets, per-visitor allowances, strikes ----
    def counter_add(self, key: str, n: int, limit: int, ttl_s: int) -> tuple[bool, int]:
        """Atomically add n unless that would pass limit. Exact across every instance (a Firestore transaction). The count starts again once the
        window (ttl_s from the first add) has passed. Returns (added, used)."""
        from google.cloud import firestore
        ref = self._col("limits").document(_id(key))

        @firestore.transactional
        def txn(t):
            snap = ref.get(transaction=t)
            d = snap.to_dict() if snap.exists else {}
            now = datetime.now(timezone.utc)
            live = d.get("expires_at") and d["expires_at"] > now
            used = d.get("n", 0) if live else 0
            if used + n > limit:
                return False, used
            t.set(ref, {"k": key, "n": used + n, "expires_at": d["expires_at"] if live else now + timedelta(seconds=ttl_s)})
            return True, used + n
        import random
        import time as _time
        for attempt in range(8):             # many requests at once on one counter make Firestore abort some transactions: try again, not give up
            try:
                return txn(self.db.transaction(max_attempts=10))
            except Exception as e:  # noqa: BLE001
                if attempt == 7 or not ("Aborted" in type(e).__name__ or "Failed to commit transaction" in str(e)):
                    raise
                _time.sleep(random.uniform(0.05, 0.25) * (attempt + 1))

    def counter_peek(self, key: str) -> tuple[int, int]:
        """(used, seconds left in the window); (0, 0) when none."""
        d = self._col("limits").document(_id(key)).get(timeout=_T)
        x = d.to_dict() if d.exists else {}
        exp = x.get("expires_at")
        now = datetime.now(timezone.utc)
        return (x.get("n", 0), int((exp - now).total_seconds())) if exp and exp > now else (0, 0)

    # ---- tables ----
    def list_sessions(self) -> list[dict]:
        """Every stored talk: id, title, source, concept count (counted from the graph when the doc predates the field)."""
        out = []
        for d in self._col("sessions").select(["session_id", "title", "source", "created_at", "concepts"]).stream(timeout=_T):
            x = d.to_dict()
            n = x.get("concepts")
            if n is None:
                g = self._col("sessions").document(d.id).get(timeout=_T).to_dict() or {}
                try:
                    n = len(json.loads(g.get("graph_json") or "{}").get("concepts", []))
                except Exception:
                    n = 0
            out.append({"id": x.get("session_id") or d.id, "title": x.get("title") or "", "source": x.get("source"),
                        "concepts": n, "created_at": x.get("created_at") or 0})
        return out

    def put_graph(self, session_id: str, graph: dict, now: int) -> None:
        self._col("sessions").document(_id(session_id)).set(
            {"session_id": session_id, "title": graph["video"]["title"], "source": graph.get("source"),
             "graph_json": json.dumps(graph), "created_at": now, "concepts": len(graph.get("concepts", []))}, timeout=_T)
        batch = self.db.batch()
        for c in graph["concepts"]:
            batch.set(self._col("concepts").document(_id(session_id, c["id"])),
                      {"session_id": session_id, "id": c["id"], "label": c["label"], "summary": c["summary"],
                       "start_s": c["start_s"], "end_s": c["end_s"], "kind": c["kind"], "level": c["level"]})
        batch.commit(timeout=_T)

    def get_graph(self, session_id: str) -> Optional[dict]:
        d = self._col("sessions").document(_id(session_id)).get(timeout=_T)
        return json.loads(d.to_dict()["graph_json"]) if d.exists else None

    def put_diff(self, session_id: str, a: str, b: str, diff: dict, now: int) -> None:
        self._col("concept_diffs").document(_id(session_id, a, b)).set(
            {"key": f"{a}:{b}", "session_id": session_id, "a": a, "b": b, "json": json.dumps(diff),
             "created_at": now}, timeout=_T)

    # ---- assets ----
    def put_asset(self, session_id: str, kind: str, data: bytes, content_type: str, ts: int) -> dict:
        """Upload to GCS, record in generated_assets. Returns gs key and a signed URL or None."""
        key = f"clipestry/{session_id}/{ts}_{kind}"
        self.bucket.blob(key).upload_from_string(data, content_type=content_type, timeout=20)
        gs = f"gs://{self.bucket_name}/{key}"
        signed = None
        try:  # works only with a key-bearing/IAM-signing credential; otherwise caller serves the local copy
            signed = self.bucket.blob(key).generate_signed_url(version="v4", expiration=timedelta(hours=24))
        except Exception:
            pass
        return {"gs": gs, "signed_url": signed}

    def record_asset(self, gs_key: str, session_id: str, kind: str, url: str, ts: int) -> None:
        self._col("generated_assets").document(_id(gs_key)).set(
            {"r2_key": gs_key, "gcs_key": gs_key, "session_id": session_id, "kind": kind, "url": url,
             "created_at": ts}, timeout=_T)
