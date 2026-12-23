"""Machine registry. Logical line membership is independent of MQTT channel IDs."""

from datetime import date, datetime, timezone
from typing import Literal, Annotated
from pathlib import Path
from contextlib import closing
import sqlite3
import time
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from . import identity as iam

router = APIRouter(prefix="/api")
manage = iam.require("assets")
view = iam.require("floor")
service = iam.require("orders")
LINES = ["Machining", "Forming", "Assembly", "Finishing", "Packaging"]
TYPES = ["CNC mill", "Hydraulic press", "Robot cell", "Polisher", "Packer"]
STATES = {
    "Planned": ["Active", "Retired"],
    "Active": ["Maintenance", "Offline", "Retired"],
    "Offline": ["Active", "Maintenance", "Retired"],
    "Maintenance": ["Active", "Offline", "Retired"],
    "Retired": [],
}
schema = [
    "CREATE TABLE IF NOT EXISTS fm_lines (id INTEGER PRIMARY KEY, name TEXT NOT NULL, normalized TEXT UNIQUE NOT NULL)",
    """CREATE TABLE IF NOT EXISTS fm_assets (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL, manufacturer TEXT NOT NULL, model TEXT NOT NULL,
 serial TEXT NOT NULL UNIQUE, line_id INTEGER NOT NULL REFERENCES fm_lines(id),
 state TEXT NOT NULL, installed TEXT, revision INTEGER NOT NULL DEFAULT 1)""",
    """CREATE TABLE IF NOT EXISTS fm_service (machine INTEGER PRIMARY KEY REFERENCES fm_assets(id),due TEXT NOT NULL,task TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS fm_events (machine INTEGER REFERENCES fm_assets(id),stamp BIGINT, actor TEXT,kind TEXT,detail TEXT,PRIMARY KEY(machine,stamp))""",
    "CREATE TABLE IF NOT EXISTS fm_registry_version (version INTEGER PRIMARY KEY)",
]


def lock(q):
    if iam.DSN:
        q("LOCK TABLE fm_assets, fm_lines, fm_service IN SHARE ROW EXCLUSIVE MODE")
    else:
        q("BEGIN IMMEDIATE")


def event(q, n, actor, kind, detail):
    q(
        "INSERT INTO fm_events VALUES (?,?,?,?,?)",
        n,
        time.time_ns(),
        actor,
        kind,
        detail,
    )
    iam.record(q, actor, kind, f"M-{n:03d}")


def initialize(old_db: Path):
    with iam.transaction() as q:
        if not iam.DSN:
            lock(q)
        for ddl in schema:
            q(ddl)
        if iam.DSN:
            lock(q)
        if q("SELECT 1 FROM fm_registry_version WHERE version=1").fetchone():
            return
        for idx, name in enumerate(LINES, 1):
            q("INSERT INTO fm_lines VALUES (?,?,?)", idx, name, name.casefold())
        for n in range(1, 51):
            line = (n - 1) // 10
            q(
                "INSERT INTO fm_assets (id,name,manufacturer,model,serial,line_id,state) VALUES (?,?,?,?,?,?,'Active')",
                n,
                TYPES[line],
                "FactoryMind Demo",
                f"SIM-{line+1}00",
                f"SIM-01-{n:04d}",
                line + 1,
            )
            q(
                "INSERT INTO fm_events VALUES (?,?,?,?,?)",
                n,
                time.time_ns(),
                "system",
                "Registered",
                "Imported simulator channel " + str(n),
            )
        legacy = []
        if iam.DSN:
            if q("SELECT to_regclass('jobs') AS t").fetchone()["t"]:
                legacy = q("SELECT machine,due,task FROM jobs").fetchall()
        elif old_db.exists():
            with closing(sqlite3.connect(old_db)) as db:
                db.row_factory = sqlite3.Row
                if db.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='jobs'"
                ).fetchone():
                    legacy = db.execute("SELECT machine,due,task FROM jobs").fetchall()
        for row in legacy:
            q(
                "INSERT INTO fm_service VALUES (?,?,?)",
                row["machine"],
                str(row["due"]),
                row["task"],
            )
            event(
                q,
                row["machine"],
                "system",
                "Service imported",
                f"{row['task']} · {row['due']}",
            )
        q("INSERT INTO fm_registry_version VALUES (1)")


def rows(q, sql, *args):
    return [dict(r) for r in q(sql, *args).fetchall()]


def orders(q):
    return rows(q, "SELECT machine,due,task FROM fm_service ORDER BY due,machine")


def asset(q, n):
    r = q("SELECT * FROM fm_assets WHERE id=?", n).fetchone()
    if not r:
        raise HTTPException(404, "Machine not found.")
    return dict(r)


def floor_index(include_orders):
    with iam.transaction() as q:
        names = rows(
            q,
            "SELECT a.id,a.name,a.state,l.name AS line FROM fm_assets a JOIN fm_lines l ON a.line_id=l.id WHERE a.id<=50 ORDER BY a.id",
        )
        return names, orders(q) if include_orders else []


def health(temp, vibration):
    # Piecewise interpolation through the simulator warning and critical limits.
    def score(v, base, warn, crit):
        if v <= base:
            return 100
        if v <= warn:
            return 100 - 30 * (v - base) / (warn - base)
        return max(0, 70 - 35 * (v - warn) / (crit - warn))

    return round(min(score(temp, 55, 75, 85), score(vibration, 2, 4, 6)))


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


Label = Annotated[str, StringConstraints(min_length=1, max_length=80)]


class Line(Strict):
    name: Label


class Machine(Line):
    manufacturer: Label
    model: Label
    serial: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$")
    line_id: int = Field(gt=0, le=2147483647)
    installed: date | None = None


class Edit(Machine):
    revision: int = Field(ge=1)


class Transition(Strict):
    state: Literal["Active", "Maintenance", "Offline", "Retired"]
    revision: int = Field(ge=1)
    reason: str = Field(min_length=3, max_length=300)


class Job(Strict):
    machine: int = Field(ge=1, le=2147483647)
    due: date
    task: Literal["Inspect bearings", "Check cooling", "Routine service"]


class Completion(Strict):
    notes: str = Field(min_length=3, max_length=500)
    due: date
    task: Label


@router.get("/assets")
def registry(user=Depends(view)):
    with iam.transaction() as q:
        return dict(
            machines=rows(q, "SELECT * FROM fm_assets ORDER BY id"),
            lines=rows(q, "SELECT id,name FROM fm_lines ORDER BY id"),
            states=STATES,
            orders=orders(q) if "orders" in iam.grants[user["role"]] else [],
        )


@router.get("/assets/{n}/history")
def history(n: int, user=Depends(view)):
    with iam.transaction() as q:
        asset(q, n)
        events = rows(
            q, "SELECT * FROM fm_events WHERE machine=? ORDER BY stamp DESC", n
        )
        allowed = "orders" in iam.grants[user["role"]]
        return [
            dict(r, stamp=r["stamp"] // 1000000, actor=r["actor"] if allowed else "")
            for r in events
            if allowed or not r["kind"].startswith("Service")
        ]


def write_line(q, data, user, n=None):
    if q(
        "SELECT id FROM fm_lines WHERE normalized=? AND id<>?",
        data.name.casefold(),
        n or 0,
    ).fetchone():
        raise HTTPException(409, "Line name already exists.")
    if n is None:
        n = q("SELECT MAX(id)+1 AS n FROM fm_lines").fetchone()["n"]
        q("INSERT INTO fm_lines VALUES (?,?,?)", n, data.name, data.name.casefold())
        iam.record(q, user["username"], "Line created", data.name)
    else:
        if not q(
            "UPDATE fm_lines SET name=?,normalized=? WHERE id=?",
            data.name,
            data.name.casefold(),
            n,
        ).rowcount:
            raise HTTPException(404, "Line not found.")
        iam.record(q, user["username"], "Line renamed", data.name)
    return {"id": n}


@router.post("/lines", status_code=201)
def new_line(data: Line, user=Depends(manage)):
    with iam.transaction() as q:
        lock(q)
        return write_line(q, data, user)


@router.put("/lines/{n}")
def rename(n: int, data: Line, user=Depends(manage)):
    with iam.transaction() as q:
        lock(q)
        return write_line(q, data, user, n)


def check_revision(old, revision):
    if old["revision"] != revision:
        raise HTTPException(409, "Record changed. Refresh before editing.")
    if old["state"] == "Retired":
        raise HTTPException(409, "Retired machines are read-only.")


def validate(q, data, n=0):
    if data.installed and data.installed > datetime.now(timezone.utc).date():
        raise HTTPException(422, "Installation date cannot be in the future.")
    if not q("SELECT 1 FROM fm_lines WHERE id=?", data.line_id).fetchone():
        raise HTTPException(422, "Unknown production line.")
    if q(
        "SELECT 1 FROM fm_assets WHERE serial=? AND id<>?", data.serial.upper(), n
    ).fetchone():
        raise HTTPException(409, "Serial number already registered.")
    return (
        data.name,
        data.manufacturer,
        data.model,
        data.serial.upper(),
        data.line_id,
        data.installed.isoformat() if data.installed else None,
    )


@router.post("/assets", status_code=201)
def register(data: Machine, user=Depends(manage)):
    with iam.transaction() as q:
        lock(q)
        values = validate(q, data)
        n = q("SELECT MAX(id)+1 AS n FROM fm_assets").fetchone()["n"]
        q(
            "INSERT INTO fm_assets (name,manufacturer,model,serial,line_id,installed,id,state) VALUES (?,?,?,?,?,?,?,'Planned')",
            *values,
            n,
        )
        event(q, n, user["username"], "Registered", "Planned · " + data.name)
        return asset(q, n)


@router.put("/assets/{n}")
def edit(n: int, data: Edit, user=Depends(manage)):
    with iam.transaction() as q:
        lock(q)
        old = asset(q, n)
        check_revision(old, data.revision)
        values = validate(q, data, n)
        q(
            "UPDATE fm_assets SET name=?,manufacturer=?,model=?,serial=?,line_id=?,installed=?,revision=revision+1 WHERE id=?",
            *values,
            n,
        )
        new = asset(q, n)
        changes = [
            f"{k}: {old[k]} → {new[k]}"
            for k in new
            if k != "revision" and new[k] != old[k]
        ]
        event(
            q,
            n,
            user["username"],
            "Updated",
            " · ".join(changes) or "Details confirmed",
        )
        return new


@router.post("/assets/{n}/state")
def transition(n: int, data: Transition, user=Depends(manage)):
    with iam.transaction() as q:
        lock(q)
        old = asset(q, n)
        check_revision(old, data.revision)
        if data.state not in STATES[old["state"]]:
            raise HTTPException(409, "Invalid lifecycle transition.")
        if (
            data.state == "Retired"
            and q("SELECT 1 FROM fm_service WHERE machine=?", n).fetchone()
        ):
            raise HTTPException(409, "Complete or cancel the open service first.")
        q("UPDATE fm_assets SET state=?,revision=revision+1 WHERE id=?", data.state, n)
        event(
            q,
            n,
            user["username"],
            "Lifecycle",
            old["state"] + " → " + data.state + " · " + data.reason,
        )
        return asset(q, n)


@router.put("/orders")
def schedule(job: Job, user=Depends(service)):
    if job.due < datetime.now(timezone.utc).date():
        raise HTTPException(422, "Date must be today or later (UTC).")
    with iam.transaction() as q:
        lock(q)
        row = q("SELECT state FROM fm_assets WHERE id=?", job.machine).fetchone()
        if not row or row["state"] == "Retired":
            raise HTTPException(422, "Choose a registered, non-retired machine.")
        prior = q("SELECT 1 FROM fm_service WHERE machine=?", job.machine).fetchone()
        q(
            "INSERT INTO fm_service VALUES (?,?,?) ON CONFLICT(machine) DO UPDATE SET due=excluded.due,task=excluded.task",
            job.machine,
            job.due.isoformat(),
            job.task,
        )
        event(
            q,
            job.machine,
            user["username"],
            "Service rescheduled" if prior else "Service scheduled",
            f"{job.task} · {job.due}",
        )
        return orders(q)


def close_job(n, user, done=None):
    with iam.transaction() as q:
        lock(q)
        asset(q, n)
        row = q("SELECT * FROM fm_service WHERE machine=?", n).fetchone()
        if done and (
            not row or row["due"] != str(done.due) or row["task"] != done.task
        ):
            raise HTTPException(409, "The service changed. Refresh first.")
        if row:
            q("DELETE FROM fm_service WHERE machine=?", n)
            event(
                q,
                n,
                user["username"],
                "Service completed" if done else "Service cancelled",
                f"{row['task']} · due {row['due']}"
                + (" · " + done.notes if done else ""),
            )
        return orders(q)


@router.delete("/orders/{n}")
def cancel(n: int, user=Depends(service)):
    return close_job(n, user)


@router.post("/orders/{n}/complete")
def complete(n: int, done: Completion, user=Depends(service)):
    return close_job(n, user, done)
