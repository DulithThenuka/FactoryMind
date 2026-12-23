import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import {
  Boxes,
  Activity,
  CalendarDays,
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

import { Identity, Profile, api, type User } from "./Identity";
import { Admin } from "./Admin";
import {
  Bell,
  PanelLeft,
  ShieldCheck,
  UserRound,
  LogOut,
  Menu,
  Box,
  CheckCheck,
  BarChart3,
} from "lucide-react";
const pages = [
  "Digital twin",
  "Maintenance",
  "Model lab",
  "Notifications",
  "Administration",
  "My account",
];
const labels = ["Temperature", "Vibration", "Power"];
function Trends({ machine: m }: { machine: Machine }) {
  const [metric, pick] = useState(0),
    [cursor, point] = useState<number | null>(null);
  const v = m.history.map((h) => h[metric]),
    last = v.length - 1;
  const at = Math.min(cursor ?? last, last),
    low = Math.min(...v),
    hi = Math.max(...v),
    unit = ["°C", "mm/s", "kW"][metric],
    tint = ["#43e4c6", "#ffb75e", "#a29aff"][metric];
  const x = (n: number) => (n * 560) / Math.max(1, last),
    y = (n: number) => 97 - ((n - low) * 86) / (hi - low || 1);
  const points = v.map((n, i) => x(i) + "," + y(n)).join(" ");
  return (
    <>
      <header>
        <strong>Telemetry · {code(m.id)}</strong>
        <select
          aria-label="Sensor metric"
          value={metric}
          onChange={(e) => pick(+e.target.value)}
        >
          {labels.map((n, i) => (
            <option value={i} key={n}>
              {n}
            </option>
          ))}
        </select>
      </header>
      <header className="sample">
        <b style={{ color: tint }}>
          {v[at]} {unit}
        </b>
        <small>
          {cursor === null ? "Latest" : "Sample " + (at + 1)} · {low} – {hi}{" "}
          {unit}
        </small>
      </header>
      <svg
        className="series"
        viewBox="0 0 560 108"
        preserveAspectRatio="none"
        tabIndex={0}
        role="slider"
        aria-label="Inspect sensor samples"
        aria-valuemin={1}
        aria-valuemax={v.length}
        aria-valuenow={at + 1}
        aria-valuetext={v[at] + " " + unit}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          point(
            Math.max(0, Math.round(((e.clientX - r.left) / r.width) * last)),
          );
        }}
        onPointerLeave={() => point(null)}
        onBlur={() => point(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            point(
              Math.max(
                0,
                Math.min(last, at + (e.key === "ArrowLeft" ? -1 : 1)),
              ),
            );
          }
        }}
      >
        <defs>
          <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={tint} stopOpacity=".28" />
            <stop offset="1" stopColor={tint} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[12, 40, 68, 96].map((n) => (
          <path
            key={n}
            d={"M0 " + n + " H560"}
            stroke="#263542"
            strokeDasharray="4 5"
          />
        ))}
        <polygon
          points={"0,108 " + points + " " + x(last) + ",108"}
          fill="url(#fade)"
        />
        <polyline points={points} stroke={tint} strokeWidth="2" fill="none" />
        <path d={"M" + x(at) + " 0 V108"} stroke={tint} opacity=".6" />
        <circle cx={x(at)} cy={y(v[at])} r={4} fill={tint} />
      </svg>
      <footer>
        <span>{v.length} samples</span>
        <span>Latest</span>
      </footer>
    </>
  );
}
function Models({ report }: { report: Snapshot["report"] }) {
  const [metric, pick] = useState("f1");
  return (
    <div className="bars">
      <header>
        <strong>Model comparison</strong>
        <select
          value={metric}
          aria-label="Compare metric"
          onChange={(e) => pick(e.target.value)}
        >
          <option value="f1">F1 score</option>
          <option value="accuracy">Accuracy</option>
          <option value="ap">Average precision</option>
          <option value="brier">Brier · lower is better</option>
        </select>
      </header>
      {Object.entries(report).map(([name, row]) => (
        <div key={name}>
          <header>
            {name}
            <b>{row[metric].toFixed(3)}</b>
          </header>
          <div className="track">
            <div style={{ width: row[metric] * 100 + "%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}
function App({
  user,
  exit,
  logout,
}: {
  user: User;
  exit: () => void;
  logout: () => void;
}) {
  const { permissions } = user;
  const [compact, fold] = useState(localStorage.getItem("fm-rail") === "1"),
    [mobile, open] = useState(false),
    [severity, choose] = useState("All"),
    [seen, mark] = useState<string[]>([]),
    [notice, notify] = useState("");
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => notify(""), 3500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") open(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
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

  const alerts = (data?.machines || [])
    .filter((r) => r.status !== "Normal")
    .sort((a, b) => a.status.localeCompare(b.status) || a.id - b.id);
  const key = (r: Machine) => r.id + "-" + r.status;
  const unread = alerts.filter((a) => !seen.includes(key(a)));
  const active = alerts.map(key).join(",");
  useEffect(() => {
    mark((old) => old.filter((k) => active.split(",").includes(k)));
  }, [active]);
  function navigate(i: number) {
    setTab(i);
    notify("");
    open(false);
    error("");
    window.scrollTo(0, 0);
  }
  function inspect(n: number) {
    select(n);
    navigate(0);
  }
  const status = offline
    ? "Feed unavailable"
    : data
      ? data.source + " simulator"
      : "Connecting";
  const section =
    tab === 4 ? "Security" : tab === 5 ? "Personal" : "Operations";
  return (
    <div
      className={
        "workspace" + (compact ? " compact" : "") + (mobile ? " opened" : "")
      }
    >
      {mobile && (
        <button
          className="shade"
          aria-label="Close menu"
          onClick={() => open(false)}
        />
      )}
      <aside className="rail">
        <div className="brand">
          <Boxes size={28} />
          <b>FactoryMind</b>
        </div>
        <div className="plant">
          <Factory size={19} />
          <div>
            <b>Plant 01</b>
            <small>Simulation</small>
          </div>
        </div>
        <nav>
          {pages.map((label, i) => {
            if (
              (i === 1 && !can("orders")) ||
              (i === 2 && !can("analytics")) ||
              (i === 4 && !can("admin"))
            )
              return null;
            const Icon = [
              Box,
              CalendarDays,
              BarChart3,
              Bell,
              ShieldCheck,
              UserRound,
            ][i];
            return (
              <div key={label}>
                {(i === 0 || i === 4 || (i === 5 && !can("admin"))) && (
                  <small>{i ? "Workspace" : "Operations"}</small>
                )}
                <button
                  title={label}
                  aria-label={label}
                  aria-current={tab === i ? "page" : undefined}
                  onClick={() => navigate(i)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                  {i === 3 && !!unread.length && <em>{unread.length}</em>}
                </button>
              </div>
            );
          })}
        </nav>
        <button
          className="who"
          onClick={() => navigate(5)}
          aria-label="Open profile"
        >
          <i className="avatar">{user.username.slice(0, 2).toUpperCase()}</i>
          <span>
            <b>{user.username}</b>
            <small>{user.role}</small>
          </span>
        </button>
        <button title="Sign out" aria-label="Sign out" onClick={logout}>
          <LogOut size={17} />
          <span>Sign out</span>
        </button>
      </aside>
      <div className="surface">
        <div className="top">
          <button
            className="fold"
            aria-label="Toggle sidebar"
            onClick={() => {
              fold(!compact);
              localStorage.setItem("fm-rail", compact ? "0" : "1");
            }}
          >
            <PanelLeft size={19} />
          </button>
          <button
            aria-label="Open menu"
            className="mobile"
            onClick={() => open(true)}
          >
            <Menu size={20} />
          </button>
          <div className="crumb">
            <button onClick={() => navigate(0)}>Plant 01</button>
            <ChevronRight size={14} />
            {section}
            <ChevronRight size={14} />
          </div>
          <b>{pages[tab]}</b>
          <div className={"feed " + (offline ? "bad" : "ok")}>
            <i />
            {status}
          </div>
          <button
            className="bell"
            aria-label="Open notifications"
            onClick={() => navigate(3)}
          >
            <Bell size={18} />
            {!!unread.length && <i />}
          </button>
          <button aria-label="Profile" onClick={() => navigate(5)}>
            <i className="avatar">{user.username.slice(0, 2).toUpperCase()}</i>
          </button>
        </div>
        <main key={tab}>
          {offline && (
            <p role="alert">
              Telemetry unavailable. Displayed readings may be stale. Retrying…
            </p>
          )}
          {tab === 4 && can("admin") ? (
            <Admin user={user} />
          ) : tab === 5 ? (
            <Profile user={user} exit={exit} />
          ) : !data ? (
            <p>Waiting for the first complete frame…</p>
          ) : tab === 3 ? (
            <>
              <header>
                <h1>Notification center</h1>
                <button
                  disabled={!unread.length}
                  onClick={() => mark(alerts.map(key))}
                >
                  <CheckCheck size={16} /> Mark all read
                </button>
              </header>
              <section>
                <header>
                  <strong>Active alerts · {unread.length} unread</strong>
                  <select
                    aria-label="Filter severity"
                    value={severity}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {["All", "Critical", "Warning"].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </header>
                <p>
                  Current machine conditions · Read status lasts until sign-out
                  or reload.
                </p>
                {alerts
                  .filter((a) => severity === "All" || severity === a.status)
                  .map((a) => (
                    <button
                      className="alertrow"
                      key={a.id}
                      onClick={() => {
                        mark((old) => [...old, key(a)]);
                        inspect(a.id);
                      }}
                    >
                      <TriangleAlert color={color[a.status]} size={18} />
                      <b>
                        {code(a.id)} · {a.name}
                      </b>
                      <span style={{ color: color[a.status] }}>{a.status}</span>
                      <span>
                        {a.values[0]} °C · {a.values[1]} mm/s
                      </span>
                      <small>{seen.includes(key(a)) ? "Read" : "Unread"}</small>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                {!alerts.some(
                  (a) => severity === "All" || severity === a.status,
                ) && <p>No matching conditions.</p>}
              </section>
            </>
          ) : (
            render(data)
          )}
          {notice && (
            <div role="status" className="toast">
              {notice}
            </div>
          )}
        </main>
      </div>
    </div>
  );
  function render(data: Snapshot) {
    const rows = data.machines,
      m = rows[id - 1],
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
        notify(body ? "Service scheduled." : "Service cancelled.");
      } catch {
        error("Could not save. Check the API and due date.");
      }
    }
    const queue = (filter === "Alerts" ? alerts : rows).filter((r) =>
      (code(r.id) + " " + r.name + " " + r.line)
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
    return (
      <>
        <header>
          <h1>
            {["Operations overview", "Maintenance schedule", "Model lab"][tab]}
          </h1>
          <small>
            Updated {new Date(data.tick * 2000).toLocaleTimeString()} · 2s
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
                  rows.length - alerts.length,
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
                  <small className="badge" style={{ color: color[m.status] }}>
                    ● {m.status}
                  </small>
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
                  <button className="primary" onClick={() => navigate(1)}>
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
                  <Trends machine={m} />
                  <div>
                    {" "}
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
                    <button key={r.id} onClick={() => inspect(r.id)}>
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
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm("Cancel this scheduled service?"))
                        void save();
                    }}
                  >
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
            <Models report={data.report} />{" "}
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
      </>
    );
  }
}
createRoot(document.getElementById("root")!).render(
  <Identity>
    {(user, exit, logout) => <App user={user} exit={exit} logout={logout} />}
  </Identity>,
);
