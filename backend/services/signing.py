"""Signatures for text the server wrote, so Narrate and Translate only work on that text.

Without this, `/api/translate` and `/api/narrate` take any text from the caller and work as a general text and speech service.
The server signs the alert headlines, alert bodies, translations and Lang Compare takeaways it sends out. The page sends the signature back with
the text, and the two routes refuse text that does not match its signature. A signature is a keyed hash of the text alone (no expiry).
"""
import hashlib
import hmac
import os


def _key() -> bytes:
    return hashlib.sha256(("said-v1|" + os.environ.get("USAGE_SALT", "")).encode()).digest()


def sign(text: str) -> str:
    return hmac.new(_key(), (text or "").encode(), hashlib.sha256).hexdigest()[:24]


def ok(text: str, sig: str | None) -> bool:
    return bool(sig) and hmac.compare_digest(sign(text), sig or "")
