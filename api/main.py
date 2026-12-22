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

from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from contextlib import asynccontextmanager
from . import identity as iam
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .model import experiment

root = Path(__file__).resolve().parents[1]
db = root / "orders.sqlite"


@asynccontextmanager
async def lifespan(app):
    iam.initialize()
    yield


app = FastAPI(title="FactoryMind simulator", version="0.3.0", lifespan=lifespan)
app.include_router(iam.router)


@app.middleware("http")
async def protect(request: Request, call_next):
    if (
        request.url.path.startswith("/api/")
        and request.method not in ("GET", "HEAD", "OPTIONS")
        and request.headers.get("X-FactoryMind") != "1"
    ):
        return JSONResponse({"detail": "Client header required."}, 403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Check the submitted fields."}, 422)


@app.get("/health")
def health():
    if not DSN:
        return {"source": "Local"}
    try:
        tick, history = snapshot()
        return {"source": "MQTT", "tick": tick, "count": len(history)}
    except (ValueError, psycopg.Error):
        raise HTTPException(503, "Waiting for telemetry")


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
def floor(user=Depends(iam.require("floor"))):
    permissions = iam.grants[user["role"]]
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
                history=history[i - 1] if "monitor" in permissions else [],
            )
        )
    return dict(
        source="MQTT" if DSN else "Local",
        tick=tick,
        machines=machines,
        report=report if "analytics" in permissions else {},
        orders=orders() if "orders" in permissions else [],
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
def schedule(job: Job, user=Depends(iam.require("orders"))):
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
    iam.audit(user, "Service scheduled", str(job.machine))
    return orders()


@app.delete("/api/orders/{machine}")
def cancel(machine: int, user=Depends(iam.require("orders"))):
    with closing(connect()) as con, con:
        con.execute(
            (
                "DELETE FROM jobs WHERE machine=%s"
                if DSN
                else "DELETE FROM jobs WHERE machine=?"
            ),
            (machine,),
        )
    iam.audit(user, "Service cancelled", str(machine))
    return orders()


if (root / "web/dist").is_dir():
    app.mount("/", StaticFiles(directory=root / "web/dist", html=True))
