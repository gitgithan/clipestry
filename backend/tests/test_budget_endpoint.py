"""The tray asks whether parsing is possible today. It learns yes or no and the reset time, never how many parses are left."""
from backend import guard
from backend.services.store import store


def test_budget_says_available_then_used_up_without_revealing_the_amount(client):
    d = client.get("/api/budget").json()
    assert d["parse"]["available"] is True and 0 < d["parse"]["resets_in_s"] <= 86400 and set(d["parse"]) == {"available", "resets_in_s"}
    store.counter_add(f"budget:parse:{guard._day()}", guard._LIMITS["parse"], 10 ** 9, 3600)
    assert client.get("/api/budget").json()["parse"]["available"] is False
