from ..services import discovery


def run(req: dict) -> dict:
    return discovery.discover(req or {})
