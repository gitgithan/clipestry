"""Cloudflare backend for the store adapter: D1 (tables), KV (cache) and R2 (assets) over the REST API.
Only used when all CLOUDFLARE_* settings are present; the deployed app runs on Google (store_gcp).
Constructor raises if unusable; Store catches that and falls back."""
from typing import Optional

import httpx

from .. import config
from .store_local import SCHEMA


class CloudflareBackend:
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
