import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import {
  Boxes,
  Activity,
  CalendarDays,
  FlaskConical,
  Factory,
  TriangleAlert,
  Zap,
  ChevronRight,
} from "lucide-react";
import { Floor, Machine, color, code } from "./Floor";
import "./style.css";
type Job = { machine: number; due: string; task: string };
type Snapshot = {
  machines: Machine[];
  orders: Job[];
  tick: number;
  source: string;
  report: Record<string, Record<string, number>>;
};
function Trend({ values, tint }: { values: number[]; tint: string }) {
  const min = Math.min(...values),
    span = Math.max(...values) - min || 1;
  const points = values
    .map((v, i) =>
      [
        (i * 290) / Math.max(1, values.length - 1),
        45 - (40 * (v - min)) / span,
      ].join(","),
    )
    .join(" ");
  return (
    <svg
      width="100%"
      height="55"
      viewBox="0 0 290 50"
      preserveAspectRatio="none"
      aria-hidden
    >
      <polygon
        points={"0,50 " + points + " 290,50"}
        fill={tint}
        opacity=".09"
      />
      <polyline points={points} stroke={tint} strokeWidth="1.6" fill="none" />
    </svg>
  );
}
import { Identity, api } from "./Identity";
function App({ permissions }: { permissions: string[] }) {
  const can = (p: string) => permissions.includes(p);
  const [rate, setRate] = useState("0.10");
  const [data, setData] = useState<Snapshot>(),
    [id, select] = useState(7),
    [tab, setTab] = useState(0),
    [offline, setOffline] = useState(false),
    [filter, setFilter] = useState("Alerts"),
    [search, setSearch] = useState(""),
    [err, error] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      try {
        const r = await api("/api/floor", { signal: controller.signal });
        if (!r.ok) throw Error();
        setData(await r.json());
        setOffline(false);
      } catch {
        setOffline(true);
      }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  if (!data)
    return (
      <main>
        {offline
          ? "Waiting for fresh factory data · Retrying…"
          : "Connecting to Plant 01…"}
      </main>
    );
  const rows = data.machines,
    m = rows[id - 1],
    alerts = rows.filter((r) => r.status !== "Normal"),
    critical = alerts.filter((r) => r.status === "Critical").length;
  const power = rows.reduce((a, r) => a + r.values[2], 0);
  const job = data.orders.find((j) => j.machine === id);
  const today = new Date().toISOString().slice(0, 10);
  const suggestion =
    m.values[1] >= 4
      ? "Inspect bearings"
      : m.values[0] >= 75
        ? "Check cooling"
        : "Routine service";
  async function save(body?: object) {
    try {
      const r = await api(
        "/api/orders" + (body ? "" : "/" + id),
        body
          ? {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : { method: "DELETE" },
      );
      if (!r.ok) throw Error();
      const orders = await r.json();
      setData((old) => old && { ...old, orders });
      error("");
    } catch {
      error("Could not save. Check the API and due date.");
    }
  }
  const inspect = (n: number) => {
    select(n);
    setTab(0);
  };
  const queue = (filter === "Alerts" ? alerts : rows).filter((r) =>
    (code(r.id) + " " + r.name + " " + r.line)
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <nav>
        <b>
          <Boxes color="#40e0cf" size={29} />
          FactoryMind
        </b>
        <div>
          {["Digital twin", "Maintenance", "Model lab"].map((label, i) => {
            if ((i === 1 && !can("orders")) || (i === 2 && !can("analytics")))
              return null;
            const Icon = [Activity, CalendarDays, FlaskConical][i];
            return (
              <button
                key={label}
                className={tab === i ? "active" : ""}
                onClick={() => {
                  setTab(i);
                  error("");
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            );
          })}
        </div>
        <small className={offline ? "bad" : "ok"}>
          ●{" "}
          {offline
            ? "Disconnected · stale data"
            : data.source + " simulator online"}
        </small>
      </nav>
      <main>
        <header>
          <div>
            <small>PLANT 01　 /　 PRODUCTION</small>
            <h1>
              {
                [
                  "Operations overview",
                  "Maintenance schedule",
                  "Model comparison",
                ][tab]
              }
            </h1>
          </div>
          <small>
            {new Date(data.tick * 2000).toLocaleTimeString()} · 2s refresh
          </small>
        </header>
        {tab === 0 ? (
          <>
            <div className="stats">
              {[
                [Factory, "Machines", 50, "monitored", "#67d4ff"],
                [
                  Activity,
                  "Normal",
                  50 - alerts.length,
                  "within limits",
                  color.Normal,
                ],
                [
                  TriangleAlert,
                  "Active alerts",
                  alerts.length,
                  critical + " critical",
                  color.Warning,
                ],
                [Zap, "Power draw", power.toFixed(1), "kW", "#ad9afe"],
              ].map(([I, label, n, unit, c]) => {
                const Icon = I as typeof Zap;
                return (
                  <section key={String(label)}>
                    <Icon color={String(c)} size={20} />
                    {String(label)}
                    <div>
                      <b>{String(n)}</b> {String(unit)}
                    </div>
                  </section>
                );
              })}
            </div>
            <div className="layout">
              <Floor rows={rows} id={id} select={select} />
              <section className="detail">
                <header>
                  <strong>{code(id)}</strong>
                  <small style={{ color: color[m.status] }}>● {m.status}</small>
                </header>
                <p>
                  {m.name} · {m.line}
                </p>
                <select
                  aria-label="Select machine"
                  value={id}
                  onChange={(e) => select(+e.target.value)}
                >
                  {rows.map((r) => (
                    <option key={r.id} value={r.id}>
                      {code(r.id)} · {r.name}
                    </option>
                  ))}
                </select>
                <div className="risk">
                  <header>
                    24h failure estimate<b>{m.risk}%</b>
                  </header>
                  <div>
                    <div
                      style={{
                        width: m.risk + "%",
                        background: color[m.status],
                      }}
                    />
                  </div>
                  <small>Synthetic model · Logistic regression</small>
                </div>
                {["Temperature", "Vibration", "Power"].map((name, i) => (
                  <header key={name}>
                    {name}
                    <strong>
                      {m.values[i]} {["°C", "mm/s", "kW"][i]}
                    </strong>
                  </header>
                ))}
                <p>Rule-based suggestion · {suggestion}</p>
                {can("orders") && (
                  <button className="primary" onClick={() => setTab(1)}>
                    {job ? "Manage service · " + job.due : "Schedule service"}{" "}
                    <ChevronRight size={16} />
                  </button>
                )}
              </section>
            </div>
            <div
              className="bottom"
              style={can("monitor") ? {} : { gridTemplateColumns: "1fr" }}
            >
              {can("monitor") && (
                <section>
                  <header>
                    <strong>Sensor trends · {code(id)}</strong>
                    <small>{m.history.length} samples</small>
                  </header>
                  <div className="trends">
                    {["Temperature", "Vibration", "Power"].map((n, i) => {
                      const v = m.history.map((r) => r[i]);
                      return (
                        <div key={n}>
                          {n}
                          <Trend
                            values={v}
                            tint={["#ffb547", "#43e3cd", "#a79aff"][i]}
                          />
                          <small>
                            {Math.min(...v)} – {Math.max(...v)}{" "}
                            {["°C", "mm/s", "kW"][i]}
                          </small>
                        </div>
                      );
                    })}
                    <label className="cost">
                      USD / kWh{" "}
                      <input
                        aria-label="Electricity rate in USD per kWh"
                        type="number"
                        min="0"
                        step="0.01"
                        value={rate}
                        onChange={(e) => setRate(e.target.value)}
                      />{" "}
                      <span>
                        {rate !== "" && +rate >= 0
                          ? "$" +
                            (power * Number(rate)).toFixed(2) +
                            "/h at current plant load"
                          : "Enter a nonnegative rate"}
                      </span>
                    </label>
                  </div>
                </section>
              )}
              <section>
                <header>
                  <select
                    aria-label="Filter"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option>Alerts</option>
                    <option>All machines</option>
                  </select>
                  <input
                    placeholder="Search ID or line"
                    aria-label="Search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </header>
                <div className="list">
                  {queue.map((r) => (
                    <button key={r.id} onClick={() => select(r.id)}>
                      {code(r.id)}　{r.name}
                      <span style={{ color: color[r.status] }}>{r.status}</span>
                    </button>
                  ))}
                  {!queue.length && <p>No matches</p>}
                </div>
              </section>
            </div>
          </>
        ) : tab === 1 ? (
          <div className="layout">
            <section>
              <h2>Planned service · {data.orders.length}</h2>
              {!data.orders.length && (
                <p>
                  No visits scheduled. Choose a machine, task and date to plan
                  the first visit.
                </p>
              )}
              {data.orders.map((j) => (
                <header className="job" key={j.machine}>
                  <button onClick={() => inspect(j.machine)}>
                    {code(j.machine)}
                  </button>
                  {j.task} · {j.due}
                  <button onClick={() => select(j.machine)}>Edit</button>
                </header>
              ))}
            </section>
            <section>
              <h2>{job ? "Edit service" : "New service"}</h2>
              <form
                key={id + String(job?.due) + job?.task}
                onSubmit={(e) => {
                  e.preventDefault();
                  save({
                    ...Object.fromEntries(new FormData(e.currentTarget)),
                    machine: id,
                  });
                }}
              >
                <label>
                  Machine
                  <select value={id} onChange={(e) => select(+e.target.value)}>
                    {rows.map((r) => (
                      <option key={r.id} value={r.id}>
                        {code(r.id)} · {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Task
                  <select name="task" defaultValue={job?.task || suggestion}>
                    {[
                      "Inspect bearings",
                      "Check cooling",
                      "Routine service",
                    ].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Due date (UTC)
                  <input
                    name="due"
                    required
                    type="date"
                    min={today}
                    defaultValue={job?.due || today}
                  />
                </label>
                <button className="primary">Save service</button>
                {job && (
                  <button type="button" onClick={() => save()}>
                    Cancel scheduled service
                  </button>
                )}
                {err && <p role="alert">{err}</p>}
              </form>
            </section>
          </div>
        ) : (
          <section>
            <h2>Failure within 24 hours</h2>
            <p>
              6,000 synthetic training examples · 2,000 independent synthetic
              test examples · Decision threshold 0.50
            </p>
            <div style={{ overflowX: "auto" }}>
              <table>
                <thead>
                  <tr>
                    {[
                      "Model",
                      "Accuracy",
                      "F1",
                      "Average precision",
                      "Brier score ↓",
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(data.report).map(([name, s]) => (
                    <tr key={name}>
                      <td>{name}</td>
                      {["accuracy", "f1", "ap", "brier"].map((k) => (
                        <td key={k}>{s[k].toFixed(3)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Logistic regression powers the floor estimate. Alerts use separate
              sensor limits. Both models learn a simulated wear process. These
              results do not establish performance on real equipment.
            </p>
          </section>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Identity>{(permissions) => <App permissions={permissions} />}</Identity>,
);
