import time
import sqlite3
from contextlib import closing
from datetime import date, datetime, timezone
import psycopg
from psycopg.rows import dict_row
from .telemetry import DSN, snapshot
from .simulator import reading
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .model import experiment

root = Path(__file__).resolve().parents[1]
db = root / "orders.sqlite"
app = FastAPI(title="FactoryMind simulator", version="0.2.0")
model, report = experiment()
lines = ["Machining", "Forming", "Assembly", "Finishing", "Packaging"]
types = ["CNC mill", "Hydraulic press", "Robot cell", "Polisher", "Packer"]


def status(temp, vibration, kw):
    if temp >= 85 or vibration >= 6:
        return "Critical"
    if temp >= 75 or vibration >= 4:
        return "Warning"
    return "Normal"


@app.get("/api/floor")
def floor():
    tick = int(time.time() // 2)
    if DSN:
        try:
            tick, history = snapshot()
        except (ValueError, psycopg.Error) as exc:
            raise HTTPException(503, "Waiting for fresh MQTT telemetry") from exc
    else:
        history = [
            [reading(i, t) for t in range(tick - 29, tick + 1)] for i in range(1, 51)
        ]
    rows = [series[-1] for series in history]
    machines = []
    for i, (row, risk) in enumerate(zip(rows, model.predict_proba(rows)[:, 1]), 1):
        line = (i - 1) // 10
        machines.append(
            dict(
                id=i,
                line=lines[line],
                name=types[line],
                values=row,
                status=status(*row),
                risk=round(float(risk) * 100, 1),
                history=history[i - 1],
            )
        )
    return dict(
        source="MQTT" if DSN else "Local",
        tick=tick,
        machines=machines,
        report=report,
        orders=orders(),
    )


def connect():
    if DSN:
        return psycopg.connect(DSN, row_factory=dict_row, connect_timeout=3)
    con = sqlite3.connect(db)
    con.row_factory = sqlite3.Row
    con.execute(
        "CREATE TABLE IF NOT EXISTS jobs (machine INTEGER PRIMARY KEY, due TEXT, task TEXT)"
    )
    return con


def orders():
    with closing(connect()) as con:
        return [
            dict(row) for row in con.execute("SELECT * FROM jobs ORDER BY due, machine")
        ]


class Job(BaseModel):
    machine: int = Field(ge=1, le=50)
    due: date
    task: Literal["Inspect bearings", "Check cooling", "Routine service"]


@app.put("/api/orders")
def schedule(job: Job):
    if job.due < datetime.now(timezone.utc).date():
        raise HTTPException(422, "Date must be today or later (UTC)")
    with closing(connect()) as con, con:
        con.execute(
            (
                "INSERT INTO jobs VALUES (%s,%s,%s) ON CONFLICT (machine) "
                "DO UPDATE SET due=excluded.due, task=excluded.task"
                if DSN
                else "INSERT OR REPLACE INTO jobs VALUES (?,?,?)"
            ),
            (job.machine, job.due.isoformat(), job.task),
        )
    return orders()


@app.delete("/api/orders/{machine}")
def cancel(machine: int):
    with closing(connect()) as con, con:
        con.execute(
            (
                "DELETE FROM jobs WHERE machine=%s"
                if DSN
                else "DELETE FROM jobs WHERE machine=?"
            ),
            (machine,),
        )
    return orders()


if (root / "web/dist").is_dir():
    app.mount("/", StaticFiles(directory=root / "web/dist", html=True))
