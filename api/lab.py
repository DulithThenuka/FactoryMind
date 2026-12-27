"""Research-only models. Each version is a reproducible seed and recipe."""

from functools import lru_cache
from pathlib import Path
from threading import Lock
from typing import Literal
import io
import json
import time
import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, FiniteFloat
from sklearn.ensemble import (
    RandomForestClassifier,
    RandomForestRegressor,
    IsolationForest,
)
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    confusion_matrix,
    precision_recall_fscore_support,
    roc_curve,
    roc_auc_score,
    mean_absolute_error,
    brier_score_loss,
)
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier
from . import identity as iam

router = APIRouter(prefix="/api/lab", dependencies=[Depends(iam.require("analytics"))])
gate = Lock()
sources = Literal["twin", "rig"]
names = ["Logistic regression", "Random Forest", "XGBoost"]
schema = """CREATE TABLE IF NOT EXISTS fm_lab_v1 (seed INTEGER PRIMARY KEY, stamp BIGINT, actor TEXT, report TEXT)"""


def dataset(seed, source):
    if source == "rig":
        raw = np.loadtxt(Path(__file__).with_name("rig.csv"), delimiter=",", skiprows=1)
        # Hold out the final fifth of each experimentally imposed condition.
        i = np.arange(len(raw))
        test = ((i >= 586) & (i < 732)) | ((i >= 1318) & (i < 1464)) | (i >= 2057)
        return raw[:, :3], raw[:, 3].astype(int), test, i + 1, None
    rng = np.random.default_rng(seed)
    unit = np.repeat(np.arange(1, 241), 24)
    remaining = np.tile(np.arange(96, 0, -4), 240)
    rate = rng.uniform(105, 180, 240)
    wear = 1 - remaining / rate[unit - 1]
    load = rng.uniform(4, 19, len(unit))
    temp = 39 + 46 * wear + 0.65 * load + rng.normal(0, 4, len(unit))
    vib = 0.5 + 7 * wear + rng.normal(0, 0.55, len(unit))
    return (
        np.column_stack((temp, vib, load)),
        (remaining <= 24).astype(int),
        unit > 180,
        unit,
        remaining,
    )


def evaluate(y, p, rul):
    pred = p >= 0.5
    pr, re, f1, _ = precision_recall_fscore_support(
        y, pred, average="binary", zero_division=0
    )
    x, z, _ = roc_curve(y, p)
    out = dict(
        precision=float(pr),
        recall=float(re),
        f1=float(f1),
        auc=float(roc_auc_score(y, p)),
        brier=float(brier_score_loss(y, p)),
        matrix=confusion_matrix(y, pred).tolist(),
        roc=np.column_stack((x, z)).round(5).tolist(),
    )
    if rul is not None:
        lead = np.where(pred & (y == 1), rul, 0).reshape(-1, 24).max(axis=1)
        out.update(
            detected=int((lead > 0).sum()),
            early=int((lead >= 12).sum()),
            lead=float(lead.mean()),
        )
    return out


@lru_cache(maxsize=4)
def fit(seed, source):
    X, y, test, group, rul = dataset(seed, source)
    a, b = X[~test], y[~test]
    models = [
        make_pipeline(StandardScaler(), LogisticRegression(max_iter=500)),
        RandomForestClassifier(
            n_estimators=60, min_samples_leaf=4, random_state=seed, n_jobs=1
        ),
        XGBClassifier(
            n_estimators=65,
            max_depth=4,
            learning_rate=0.09,
            n_jobs=1,
            random_state=seed,
        ),
    ]
    scores = []
    for name, model in zip(names, models):
        model.fit(a, b)
        scores.append(
            dict(
                name=name,
                **evaluate(
                    y[test],
                    model.predict_proba(X[test])[:, 1],
                    None if rul is None else rul[test],
                )
            )
        )
    result = dict(
        train=len(b), test=int(test.sum()), positive=int(y[test].sum()), scores=scores
    )
    life = detector = None
    if rul is not None:
        life = RandomForestRegressor(
            n_estimators=40, min_samples_leaf=6, random_state=seed, n_jobs=1
        ).fit(a, rul[~test])
        result["mae"] = float(mean_absolute_error(rul[test], life.predict(X[test])))
        detector = IsolationForest(
            n_estimators=50, contamination=0.03, random_state=seed
        ).fit(a[b == 0])
    return result, models, life, detector, a[:: max(1, len(a) // 48)][:48]


def explain(model, bg, row):
    """Exact interventional SHAP over all eight coalitions for this background."""
    masks = (np.arange(8)[:, None] & (1 << np.arange(3))) != 0
    mixed = np.where(masks[:, None, :], row, bg)
    v = (
        model.predict_proba(mixed.reshape(-1, 3))[:, 1]
        .astype(float)
        .reshape(8, -1)
        .mean(axis=1)
    )
    phi = [
        sum(
            (v[s | k] - v[s]) * (1 / 6 if s.bit_count() == 1 else 1 / 3)
            for s in range(8)
            if not s & k
        )
        for k in (1, 2, 4)
    ]
    return float(v[0]), float(v[7]), [float(x) for x in phi]


def lookup(seed):
    with iam.transaction() as q:
        q(schema)
        row = q("SELECT report FROM fm_lab_v1 WHERE seed=?", seed).fetchone()
    if not row:
        raise HTTPException(404, "Unknown experiment.")
    return json.loads(row["report"])


@router.get("")
def versions():
    with iam.transaction() as q:
        q(schema)
        return [
            dict(row)
            for row in q(
                "SELECT seed,stamp,actor FROM fm_lab_v1 ORDER BY stamp DESC"
            ).fetchall()
        ]


class Training(BaseModel):
    seed: int = Field(ge=1, le=999999)


@router.post("")
def train(data: Training, user=Depends(iam.require("admin"))):
    seed = data.seed
    if not gate.acquire(False):
        raise HTTPException(409, "Training in progress.")
    try:
        if any(r["seed"] == seed for r in versions()):
            raise HTTPException(409, "Seed already trained. Select its saved version.")
        result = {s: fit(seed, s)[0] for s in ("twin", "rig")}
        with iam.transaction() as q:
            q(
                "INSERT INTO fm_lab_v1 VALUES (?,?,?,?)",
                seed,
                int(time.time()),
                user["username"],
                json.dumps(result),
            )
            iam.record(q, user["username"], "lab.train", str(seed))
        return result
    finally:
        gate.release()


@router.get("/{seed}")
def report(seed: int):
    return lookup(seed)


@router.get("/{seed}/csv/{source}")
def export(seed: int, source: sources):
    lookup(seed)
    X, y, test, group, rul = dataset(seed, source)
    cols = [group, *X.T, y, test.astype(int)]
    header = "cycle,TS1_mean,VS1_mean,FS1_mean,cooler_3pct,test"
    if rul is not None:
        cols.append(rul)
        header = "unit,temp_C,vibration_mm_s,power_kW,failure_24h,test,rul_hours"
    buf = io.StringIO()
    np.savetxt(
        buf,
        np.column_stack(cols),
        delimiter=",",
        header=header,
        comments="",
        fmt="%.12g",
    )
    return Response(buf.getvalue(), media_type="text/csv")


class Probe(BaseModel):
    values: tuple[FiniteFloat, FiniteFloat, FiniteFloat]
    model: int = Field(ge=0, le=2)


@router.post("/{seed}/probe")
def probe(seed: int, data: Probe):
    lookup(seed)
    with gate:
        _, models, life, detector, bg = fit(seed, "twin")
        row = np.array([data.values])
        base, risk, phi = explain(models[data.model], bg, row)
        anomaly = bool(detector.predict(row)[0] < 0)
        advice = [
            "Review the cooling trend with a technician.",
            "Request a bearing and alignment review.",
            "Review load changes with the line manager.",
        ][int(np.argmax(phi))]
        return dict(
            base=base,
            risk=risk,
            phi=phi,
            hours=float(life.predict(row)[0]),
            anomaly=anomaly,
            advice=advice if risk >= 0.5 or anomaly else "Continue routine monitoring.",
        )
