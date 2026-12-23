"""Wait for two complete, advancing MQTT frames after Compose starts."""

from http.client import IncompleteRead, RemoteDisconnected
import json
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

URL = "http://127.0.0.1:8002/health"


def wait_for_frame(previous=0):
    deadline = monotonic() + 120
    attempt = 0
    last = "no response"
    while monotonic() < deadline:
        attempt += 1
        try:
            with urlopen(URL, timeout=4) as response:
                data = json.load(response)
            if not isinstance(data, dict) or data.get("source") != "MQTT":
                raise SystemExit("Expected MQTT mode. Check the API database configuration.")
            if data.get("count") != 50 or type(data.get("tick")) is not int:
                raise SystemExit("Invalid health data. Expected 50 machines and an integer tick.")
            if data["tick"] > previous:
                return data["tick"]
            last = f"frame has not advanced beyond {previous}"
        except HTTPError as exc:
            exc.close()
            if exc.code not in (502, 503, 504):
                raise SystemExit(f"Unexpected /health HTTP status {exc.code}") from exc
            last = f"HTTP {exc.code}"
        except (URLError, ConnectionError, TimeoutError, IncompleteRead, RemoteDisconnected) as exc:
            last = f"{type(exc).__name__}: {exc}"
        if attempt == 1 or attempt % 5 == 0:
            print(f"Waiting for MQTT at {URL} (attempt {attempt}): {last}", flush=True)
        sleep(2)
    raise SystemExit(f"No fresh frame after 120 seconds ({last}). Check docker compose logs.")


if __name__ == "__main__":
    first = wait_for_frame()
    print("Two fresh MQTT frames received:", first, wait_for_frame(first))
