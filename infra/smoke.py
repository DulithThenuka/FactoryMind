"""Run after docker compose up. Requires only Python's standard library."""

import json
import time
from urllib.request import urlopen
from urllib.error import URLError


def wait_for_frame(previous=0):
    for _ in range(60):
        try:
            with urlopen("http://127.0.0.1:8002/api/floor", timeout=4) as r:
                data = json.load(r)
            assert data["source"] == "MQTT"
            assert len(data["machines"]) == 50
            if data["tick"] > previous:
                return data["tick"]
        except URLError:
            pass
        time.sleep(2)
    raise SystemExit("No fresh frame. Inspect docker compose logs.")


if __name__ == "__main__":
    first = wait_for_frame()
    print("Two fresh MQTT frames received:", first, wait_for_frame(first))
