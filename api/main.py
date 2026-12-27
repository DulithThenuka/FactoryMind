import time
import psycopg
from .telemetry import DSN, snapshot
from .simulator import reading
from pathlib import Path

from fastapi import FastAPI, HTTPException, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from contextlib import asynccontextmanager
from . import assets
from . import lab
from . import identity as iam
from fastapi.staticfiles import StaticFiles
from .model import experiment

root = Path(__file__).resolve().parents[1]
db = root / "orders.sqlite"


@asynccontextmanager
async def lifespan(app):
    iam.initialize()
    assets.initialize(db)
    yield


app = FastAPI(title="FactoryMind simulator", version="0.5.0", lifespan=lifespan)
app.include_router(iam.router)
app.include_router(assets.router)
app.include_router(lab.router)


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
    index, jobs = assets.floor_index("orders" in permissions)
    machines = []
    for i, (row, risk) in enumerate(zip(rows, model.predict_proba(rows)[:, 1]), 1):
        entry = index[i - 1]
        machines.append(
            dict(
                id=i,
                line=entry["line"],
                name=entry["name"],
                lifecycle=entry["state"],
                health=assets.health(*row[:2]) if entry["state"] == "Active" else None,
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
        orders=jobs,
    )


if (root / "web/dist").is_dir():
    app.mount("/", StaticFiles(directory=root / "web/dist", html=True))
