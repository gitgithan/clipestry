"""Entry point for discovery requests (kept as an agent seam; the work is in services/discovery)."""
from ..services import discovery


def run(req: dict) -> dict:
    return discovery.discover(req or {})
