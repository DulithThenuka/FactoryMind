"""One reading per machine per two-second UTC slot. Topic and event ID are canonical."""

import os
import time
from datetime import datetime, timezone

import psycopg
from pydantic import BaseModel, ConfigDict, Field
from .simulator import reading

DSN = os.getenv("FACTORY_DSN")
TOPIC = "factory/01/machines/+/telemetry"


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    version: int = Field(ge=1, le=1)
    machine: int = Field(ge=1, le=50)
    sequence: int = Field(ge=0, le=100_000_000_000)
    event_id: str
    timestamp: str
    temperature_c: float = Field(ge=-50, le=300)
    vibration_mm_s: float = Field(ge=0, le=200)
    power_kw: float = Field(ge=0, le=1000)

    @property
    def topic(self):
        return TOPIC.replace("+", f"{self.machine:03d}")

    @property
    def observed(self):
        return datetime.fromtimestamp(self.sequence * 2, timezone.utc)


def sample(machine, tick):
    temp, vibration, power = reading(machine, tick)
    return Event(
        version=1,
        machine=machine,
        sequence=tick,
        event_id=f"01-{machine:03d}-{tick}",
        timestamp=datetime.fromtimestamp(tick * 2, timezone.utc).isoformat(),
        temperature_c=temp,
        vibration_mm_s=vibration,
        power_kw=power,
    )


def parse(topic, payload):
    if len(payload) > 1024:
        raise ValueError("oversized message")
    e = Event.model_validate_json(payload)
    if (
        topic != e.topic
        or e.event_id != f"01-{e.machine:03d}-{e.sequence}"
        or e.sequence > int(time.time() // 2) + 1
        or e.timestamp != e.observed.isoformat()
    ):
        raise ValueError("event identity mismatch")
    return e


def insert(con, event):
    return con.execute(
        "INSERT INTO telemetry VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING",
        (
            event.observed,
            event.machine,
            event.temperature_c,
            event.vibration_mm_s,
            event.power_kw,
        ),
    ).rowcount


def snapshot():
    # Read only complete frames, so no partly delivered factory cycle appears live.
    with psycopg.connect(DSN, connect_timeout=3) as con:
        rows = con.execute("""
            WITH frames AS (
                SELECT observed_at FROM telemetry
                WHERE observed_at >= now() - interval '90 seconds'
                GROUP BY observed_at HAVING count(*) = 50
                ORDER BY observed_at DESC LIMIT 30
            )
            SELECT machine, observed_at, temperature_c, vibration_mm_s, power_kw
            FROM telemetry JOIN frames USING (observed_at)
            ORDER BY observed_at, machine
        """).fetchall()
    if not rows or time.time() - rows[-1][1].timestamp() > 10:
        raise ValueError("No fresh complete frame")
    history = [[] for _ in range(50)]
    for machine, _, temp, vibration, power in rows:
        history[machine - 1].append(
            [round(temp, 1), round(vibration, 2), round(power, 1)]
        )
    return int(rows[-1][1].timestamp() // 2), history
