import time
import sqlite3
from contextlib import closing
from datetime import date, datetime, timezone
from math import sin
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .model import experiment

root = Path(__file__).resolve().parents[1]
db = root / 'orders.sqlite'
app = FastAPI(title='FactoryMind simulator', version='0.1.0')
model, report = experiment()
lines = ['Machining', 'Forming', 'Assembly', 'Finishing', 'Packaging']
types = ['CNC mill', 'Hydraulic press', 'Robot cell', 'Polisher', 'Packer']


def reading(i, tick):
    wave = sin(tick * .23 + i) + .55 * sin(tick * .71 + i * 3)
    wear = {7: .91, 34: .83, 12: .59, 23: .54, 48: .57}.get(i, .08 + (i * 17 % 31) / 100)
    kw = 5 + i * 7 % 13 + wave
    return [round(39 + 46 * wear + .65 * kw + wave * 1.6, 1),
            round(.5 + 7 * wear + .24 * wave, 2), round(kw, 1)]


def status(temp, vibration, kw):
    if temp >= 85 or vibration >= 6:
        return 'Critical'
    if temp >= 75 or vibration >= 4:
        return 'Warning'
    return 'Normal'


@app.get('/api/floor')
def floor():
    tick = int(time.time() // 2)
    rows = [reading(i, tick) for i in range(1, 51)]
    machines = []
    for i, (row, risk) in enumerate(zip(rows, model.predict_proba(rows)[:, 1]), 1):
        line = (i - 1) // 10
        machines.append(dict(id=i, line=lines[line], name=types[line], values=row,
                             status=status(*row), risk=round(float(risk) * 100, 1),
                             history=[reading(i, t) for t in range(tick-29, tick+1)]))
    return dict(tick=tick, machines=machines, report=report, orders=orders())


def connect():
    con = sqlite3.connect(db)
    con.row_factory = sqlite3.Row
    con.execute('CREATE TABLE IF NOT EXISTS jobs (machine INTEGER PRIMARY KEY, due TEXT, task TEXT)')
    return con


def orders():
    with closing(connect()) as con:
        return [dict(row) for row in con.execute('SELECT * FROM jobs ORDER BY due, machine')]


class Job(BaseModel):
    machine: int = Field(ge=1, le=50)
    due: date
    task: Literal['Inspect bearings', 'Check cooling', 'Routine service']


@app.put('/api/orders')
def schedule(job: Job):
    if job.due < datetime.now(timezone.utc).date():
        raise HTTPException(422, 'Date must be today or later (UTC)')
    with closing(connect()) as con, con:
        con.execute('INSERT OR REPLACE INTO jobs VALUES (?,?,?)',
                    (job.machine, job.due.isoformat(), job.task))
    return orders()


@app.delete('/api/orders/{machine}')
def cancel(machine: int):
    with closing(connect()) as con, con:
        con.execute('DELETE FROM jobs WHERE machine=?', (machine,))
    return orders()


if (root / 'web/dist').is_dir():
    app.mount('/', StaticFiles(directory=root / 'web/dist', html=True))
