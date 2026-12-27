import { useEffect, useState } from "react";
import { Activity, Download, Play } from "lucide-react";
import { api, read, json } from "./Identity";
import { code, type Machine } from "./Floor";
import "./lab.css";

type Score = {
  name: string;
  precision: number;
  recall: number;
  f1: number;
  auc: number;
  brier: number;
  matrix: number[][];
  roc: number[][];
  early: number;
  detected: number;
  lead: number;
};
type Study = {
  scores: Score[];
  train: number;
  test: number;
  positive: number;
  mae: number;
};
type Run = { seed: number; stamp: number; actor: string };
type Prediction = {
  key: string;
  risk: number;
  anomaly: boolean;
  hours: number;
  base: number;
  phi: number[];
  advice: string;
};
const colors = ["#52dfc4", "#8db5ff", "#edb46d"];
const fmt = (n: number) => n.toFixed(3);
const url = "/api/lab";
export default function Lab({
  admin,
  machine,
  rows,
  select,
  offline,
}: {
  admin: boolean;
  machine: Machine;
  rows: Machine[];
  select: (n: number) => void;
  offline: boolean;
}) {
  const [runs, list] = useState<Run[]>([]),
    [seed, pick] = useState(0),
    [next, input] = useState(42),
    [source, change] = useState<"twin" | "rig">("twin"),
    [model, focus] = useState(1),
    [busy, wait] = useState(true),
    [error, warn] = useState("");
  const [result, show] = useState<Record<"twin" | "rig", Study>>(),
    [prediction, update] = useState<Prediction>(),
    [probeError, fail] = useState("");
  const twin = source === "twin",
    study = result?.[source],
    score = study?.scores[model];
  async function load(train = false) {
    wait(true);
    warn("");
    try {
      if (train) await read(await api(url, json("POST", { seed: next })));
      const all: Run[] = await read(await api(url));
      list(all);
      const chosen = train ? next : all[0]?.seed;
      if (chosen) {
        pick(chosen);
        input((chosen % 999999) + 1);
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!seed) return;
    let current = true;
    show(undefined);
    api(url + "/" + seed)
      .then(read)
      .then((r) => {
        if (current) show(r);
      })
      .catch((e) => {
        if (current) warn(e.message);
      });
    return () => {
      current = false;
    };
  }, [seed]);
  const key = [seed, model, machine.id].join("-");
  useEffect(() => {
    if (!seed || !twin || offline || machine.lifecycle !== "Active" || busy)
      return;
    let current = true;
    api(
      url + "/" + seed + "/probe",
      json("POST", { values: machine.values, model }),
    )
      .then(read)
      .then((r) => {
        if (current) {
          update({ ...r, key });
          fail("");
        }
      })
      .catch((e) => {
        if (current) {
          update(undefined);
          fail(e.message);
        }
      });
    return () => {
      current = false;
    };
  }, [key, twin, machine, offline, busy]);
  const live =
    !offline && machine.lifecycle === "Active" && prediction?.key === key
      ? prediction
      : null;
  async function download() {
    try {
      const r = await api(url + "/" + seed + "/csv/" + source);
      if (!r.ok) throw Error("Export failed");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = "factorymind-" + source + "-" + seed + ".csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <div className="lab">
      <div className="labtools">
        <div>
          {(["twin", "rig"] as const).map((s, i) => (
            <button
              key={s}
              aria-pressed={s === source}
              onClick={() => change(s)}
            >
              {["Twin · 24 h forecast", "UCI · Cooler diagnosis"][i]}
            </button>
          ))}
        </div>
        {runs.length > 0 && (
          <select
            aria-label="Saved experiment"
            disabled={busy}
            value={seed}
            onChange={(e) => pick(+e.target.value)}
          >
            {runs.map((r) => (
              <option key={r.seed} value={r.seed}>
                Run {r.seed} · {r.actor} ·{" "}
                {new Date(r.stamp * 1000).toLocaleDateString()}
              </option>
            ))}
          </select>
        )}
        {admin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load(true);
            }}
          >
            <label>
              Seed{" "}
              <input
                required
                type="number"
                min="1"
                max="999999"
                value={next || ""}
                onChange={(e) => input(+e.target.value)}
              />
            </label>
            <button disabled={busy}>
              <Play size={14} />
              {busy ? "Working…" : "Train models"}
            </button>
          </form>
        )}
        {study && (
          <button onClick={download}>
            <Download size={15} />
            CSV
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!study || !score ? (
        <section>
          <h2>
            {busy || seed
              ? "Preparing experiment"
              : "Compare three predictive models"}
          </h2>
          <p>
            {seed
              ? "Loading saved results…"
              : admin
                ? "Choose a seed and train all three classifiers on simulated lifetimes and UCI hydraulic measurements."
                : "Ask a Super Admin to train the first version."}
          </p>
        </section>
      ) : (
        <>
          <section>
            <header>
              <strong>
                {twin ? "Failure within 24 hours" : "Severe cooler degradation"}
              </strong>
              <small>
                {study.train.toLocaleString()} train ·{" "}
                {study.test.toLocaleString()} test · {study.positive} positives
                · threshold 0.50
              </small>
            </header>
            <p>
              {twin
                ? "Simulated run-to-failure records · 60 unseen machines · readings every 4 hours. Misses count as zero warning hours."
                : "UCI hydraulic rig · last fifth of each cooler condition held out. Adjacent cycles may be similar. This measures current condition only."}
            </p>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    {[
                      "Classifier",
                      "Precision",
                      "Recall",
                      "F1",
                      "ROC AUC",
                      "Brier ↓",
                      "False alarms",
                      ...(twin ? ["≥12 h notice", "Avg. lead"] : []),
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {study.scores.map((s, i) => (
                    <tr key={i} className={model === i ? "chosen" : ""}>
                      <td>
                        <button
                          aria-pressed={model === i}
                          style={{ color: colors[i] }}
                          onClick={() => focus(i)}
                        >
                          {s.name}
                        </button>
                      </td>
                      {[s.precision, s.recall, s.f1, s.auc, s.brier].map(
                        (x, j) => (
                          <td key={j}>{fmt(x)}</td>
                        ),
                      )}
                      <td>{s.matrix[0][1]}</td>
                      {twin && (
                        <>
                          <td>{s.early} / 60</td>
                          <td>{s.lead.toFixed(1)} h</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="labgrid">
            <section>
              <strong>ROC curves</strong>
              <svg
                viewBox="0 0 270 202"
                role="img"
                aria-label="ROC plot showing sensitivity against false positive rate"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                  <g key={t} stroke="var(--stroke)">
                    <path
                      d={
                        "M34 " +
                        (166 - 150 * t) +
                        "h225 M" +
                        (34 + 225 * t) +
                        " 16v150"
                      }
                    />
                    <g stroke="none" fontSize="10" fill="currentColor">
                      <text x="6" y={169 - 150 * t}>
                        {t}
                      </text>
                      <text x={34 + 225 * t} textAnchor="middle" y="181">
                        {t}
                      </text>
                    </g>
                  </g>
                ))}
                <path
                  d="M34 166L259 16"
                  stroke="var(--sub)"
                  strokeDasharray="4 4"
                />
                {study.scores.map((s, i) => (
                  <polyline
                    key={i}
                    fill="none"
                    stroke={colors[i]}
                    opacity={model === i ? 1 : 0.48}
                    strokeWidth={model === i ? 2.5 : 1.2}
                    points={s.roc
                      .map(([x, y]) => [34 + x * 225, 166 - y * 150].join(","))
                      .join(" ")}
                  >
                    <title>
                      {s.name} · {fmt(s.auc)}
                    </title>
                  </polyline>
                ))}
                <text
                  x="145"
                  y="200"
                  fill="currentColor"
                  fontSize="10"
                  textAnchor="middle"
                >
                  False positive rate →
                </text>
              </svg>
              <small>Vertical axis · True positive rate</small>
            </section>
            <section>
              <strong>Confusion matrix</strong>
              <p style={{ color: colors[model] }}>{score.name}</p>
              <div className="labmatrix">
                {score.matrix.flat().map((n, i) => (
                  <div key={i}>
                    <b>{n}</b>
                    {
                      [
                        "True negative",
                        "False positive",
                        "False negative",
                        "True positive",
                      ][i]
                    }
                  </div>
                ))}
              </div>
              <p>
                {twin
                  ? score.detected + " of 60 failures flagged within 24 h."
                  : "Positive label · 3% cooler condition."}
              </p>
            </section>
            {twin ? (
              <section>
                <header>
                  <strong>
                    <Activity size={15} /> Live inference
                  </strong>
                  <select
                    aria-label="Machine"
                    value={machine.id}
                    onChange={(e) => select(+e.target.value)}
                  >
                    {rows.map((m) => (
                      <option key={m.id} value={m.id}>
                        {code(m.id)}
                      </option>
                    ))}
                  </select>
                </header>
                {live ? (
                  <>
                    <div className="labpair">
                      <div>
                        <b>{(live.risk * 100).toFixed(1)}%</b>Failure risk
                      </div>
                      <div>
                        <b>{live.hours.toFixed(1)} h</b>Remaining life
                      </div>
                    </div>
                    <small>
                      RF life estimate · test MAE {study.mae.toFixed(1)} h
                    </small>
                    <p
                      style={{
                        color: live.anomaly ? "var(--danger)" : "var(--mint)",
                      }}
                    >
                      {live.anomaly
                        ? "Anomaly detected"
                        : "Within learned range"}{" "}
                      · Isolation Forest
                    </p>
                    <strong>SHAP · risk drivers</strong>
                    {live.phi.map((v, i) => (
                      <div className="labdriver" key={i}>
                        <span>{["Heat", "Vibration", "Power"][i]}</span>
                        <div>
                          <i
                            style={{
                              background:
                                v > 0 ? "var(--danger)" : "var(--mint)",
                              width: Math.min(100, Math.abs(v) * 100) + "%",
                            }}
                          />
                        </div>
                        {v > 0 ? "+" : ""}
                        {(100 * v).toFixed(1)} pp
                      </div>
                    ))}
                    <small>
                      Baseline {(100 * live.base).toFixed(1)}% · {score.name}
                    </small>
                    <p>{live.advice}</p>
                  </>
                ) : (
                  <p>
                    {offline
                      ? "Telemetry offline"
                      : machine.lifecycle !== "Active"
                        ? "Select an active machine"
                        : probeError || "Scoring…"}
                  </p>
                )}
              </section>
            ) : (
              <section>
                <strong>Hydraulic test rig</strong>
                <h2>2,205 cycles</h2>
                <p>
                  Each 60-second cycle contributes average temperature,
                  vibration and flow. Labels come from the cooler condition
                  profile.
                </p>
                <p>Helwig, Pignanelli & Schütze (2015) · UCI · CC BY 4.0</p>
                <a href="https://doi.org/10.24432/C5CW21">Dataset source ↗</a>
              </section>
            )}
          </div>
          <small>
            {twin
              ? "Research simulation only. Advice uses templates ranked by model contributions. Floor alerts and work orders remain unchanged."
              : "Single-rig benchmark. No evidence of generalization to new rigs or future failures."}
          </small>
        </>
      )}
    </div>
  );
}
