import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Plus,
  RefreshCw,
  ScanLine,
  Factory,
  Activity,
  Wrench,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Box,
  History,
  X,
} from "lucide-react";
import { api, read, json } from "./Identity";
import { code, color, type Machine } from "./Floor";
import "./assets.css";
import { Trends } from "./Trends";

type Asset = {
  id: number;
  name: string;
  serial: string;
  manufacturer: string;
  model: string;
  line_id: number;
  state: string;
  installed: string | null;
  revision: number;
};
type Line = { id: number; name: string };
type Order = { machine: number; due: string; task: string };
type Registry = {
  machines: Asset[];
  lines: Line[];
  states: Record<string, string[]>;
  orders: Order[];
};
type Entry = { kind: string; detail: string; actor: string; stamp: number };
type Props = {
  live: Machine[];
  initial?: number;
  inspect: (n: number) => void;
  can: (p: string) => boolean;
  notify: (s: string) => void;
};
type Mode =
  | "Register machine"
  | "Edit machine"
  | "Change lifecycle"
  | "New line"
  | "Rename line"
  | "Schedule service"
  | "Complete service"
  | "Cancel service";
const today = () => new Date().toISOString().slice(0, 10);
const tag = (id: number) => "FM:PLANT01:" + code(id);
function Qr({ id }: { id: number }) {
  const [image, set] = useState("");
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((q) =>
        q.toDataURL(tag(id), {
          width: 450,
          margin: 4,
          errorCorrectionLevel: "M",
        }),
      )
      .then((src) => {
        if (alive) set(src);
      })
      .catch(() => set("error"));
    return () => {
      alive = false;
    };
  }, [id]);
  return (
    <section className="qr">
      <h2>Asset label</h2>
      {image === "error" ? (
        <p>Could not create label.</p>
      ) : image ? (
        <>
          <img alt={"QR for " + code(id)} src={image} />
          <b>{tag(id)}</b>
          <a download={code(id) + "-QR.png"} href={image}>
            <Download size={15} /> Save QR code
          </a>
        </>
      ) : (
        <p>Preparing label…</p>
      )}
      <small>Scan the image from Machines to open this record.</small>
    </section>
  );
}
async function decode(file: File) {
  if (file.size > 12000000) throw Error("Choose a PNG or JPEG under 12 MB.");
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jsQR = (await import("jsqr")).default;
  const value = jsQR(
    ctx.getImageData(0, 0, canvas.width, canvas.height).data,
    canvas.width,
    canvas.height,
  )?.data;
  if (!value || !/^FM:PLANT01:M-\d{3,}$/.test(value))
    throw Error("No FactoryMind label found. Use a clear, uncropped QR image.");
  return Number(value.split("-")[1]);
}
function Meter({ score }: { score?: number | null }) {
  if (score == null) return <>—</>;
  const tint =
    score <= 35 ? color.Critical : score <= 70 ? color.Warning : color.Normal;
  return (
    <div className="meter" style={{ color: tint }}>
      <div>
        <i style={{ width: score + "%", background: tint }} />
      </div>
      {score}
    </div>
  );
}
export default function Assets({ live, initial, inspect, can, notify }: Props) {
  const [registry, set] = useState<Registry>(),
    [id, select] = useState(initial),
    [entries, history] = useState<Entry[]>([]),
    [mode, open] = useState<Mode>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [map, toggle] = useState(initial === 0),
    [query, search] = useState(""),
    [line, filterLine] = useState(0),
    [stage, filterStage] = useState(""),
    [condition, filterHealth] = useState(""),
    [sort, order] = useState("ID"),
    [page, turn] = useState(0),
    [target, rename] = useState<Line>();
  const modal = useRef<HTMLDialogElement>(null),
    upload = useRef<HTMLInputElement>(null);
  const manage = can("assets"),
    service = can("orders");
  async function load() {
    try {
      const data: Registry = await read(await api("/api/assets"));
      set(data);
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    select(initial);
  }, [initial]);
  useEffect(() => {
    let active = true;
    history([]);
    if (id)
      api("/api/assets/" + id + "/history")
        .then(read)
        .then((data) => {
          if (active) history(data);
        })
        .catch((e) => {
          if (active) fail(e.message);
        });
    return () => {
      active = false;
    };
  }, [id, registry]);
  useEffect(() => {
    if (mode) {
      fail("");
      modal.current?.showModal();
    } else modal.current?.close();
  }, [mode]);
  useEffect(() => {
    turn(0);
  }, [query, line, stage, condition, sort]);
  function visit(n?: number) {
    select(n);
    fail("");
    window.scrollTo(0, 0);
  }
  if (!registry)
    return (
      <section>
        {error || "Loading machines…"}{" "}
        {error && <button onClick={load}>Retry</button>}
      </section>
    );
  const { machines, lines, orders, states } = registry;
  const asset = machines.find((a) => a.id === id),
    feed = live.find((m) => m.id === id),
    job = orders.find((o) => o.machine === id);
  const lineName = (n: number) => lines.find((l) => l.id === n)?.name;
  const current = (a: Asset) => live[a.id - 1];
  const signal = (a: Asset) =>
    a.id > 50 ? "Unlinked" : current(a)?.status || "Stale";
  const score = (a: Asset) =>
    a.state === "Active" ? current(a)?.health : null;
  const rows = machines.filter(
    (a) =>
      (!line || a.line_id === line) &&
      (!stage || a.state === stage) &&
      (!condition || signal(a) === condition) &&
      [
        code(a.id),
        tag(a.id),
        a.name,
        a.serial,
        a.model,
        a.manufacturer,
        lineName(a.line_id),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (sort === "Health")
    rows.sort((a, b) => (score(a) ?? 101) - (score(b) ?? 101));
  if (sort === "Name") rows.sort((a, b) => a.name.localeCompare(b.name));
  const max = Math.max(0, Math.ceil(rows.length / 10) - 1),
    start = Math.min(page, max) * 10;
  const editable = asset && asset.state !== "Retired";
  const edit = mode === "Edit machine" ? asset : undefined;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    fail("");
    const f = Object.fromEntries(new FormData(e.currentTarget));
    let path = "assets",
      method = "POST",
      body: unknown = f;
    switch (mode) {
      case "Register machine":
      case "Edit machine":
        body = {
          ...f,
          line_id: Number(f.line_id),
          installed: f.installed || null,
          ...(edit ? { revision: edit.revision } : {}),
        };
        if (edit) {
          method = "PUT";
          path += "/" + id;
        }
        break;
      case "Change lifecycle":
        path += "/" + id + "/state";
        body = { ...f, revision: asset?.revision };
        break;
      case "New line":
        path = "lines";
        break;
      case "Rename line":
        path = "lines/" + target?.id;
        method = "PUT";
        break;
      case "Schedule service":
        method = "PUT";
        path = "orders";
        body = { machine: id, ...f };
        break;
      case "Complete service":
        path = "orders/" + id + "/complete";
        body = { ...f, due: job?.due, task: job?.task };
        break;
      case "Cancel service":
        path = "orders/" + id;
        method = "DELETE";
        body = undefined;
        break;
    }
    try {
      const result = await read(await api("/api/" + path, json(method, body)));
      open(undefined);
      if (mode === "Register machine") visit(result.id);
      if (mode === "New line") {
        filterLine(0);
        toggle(true);
      }
      notify(
        mode === "Cancel service" ? "Appointment cancelled." : "Changes saved.",
      );
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="assets">
      <header>
        <div>
          {asset && (
            <button className="back" onClick={() => visit()}>
              <ArrowLeft size={15} /> Machines
            </button>
          )}
          <h1>{asset ? asset.name : "Machine registry"}</h1>
        </div>
        <div className="actions">
          <button title="Refresh registry" onClick={load}>
            <RefreshCw size={16} />
          </button>
          {asset ? (
            <>
              {asset.id <= 50 && (
                <button onClick={() => inspect(asset.id)}>
                  <Box size={16} /> View in twin
                </button>
              )}
              {manage && editable && (
                <button
                  className="primary"
                  onClick={() => open("Edit machine")}
                >
                  Edit machine
                </button>
              )}
            </>
          ) : (
            <>
              <input
                hidden
                ref={upload}
                type="file"
                accept="image/png,image/jpeg"
                aria-label="QR image"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    const n = await decode(file);
                    if (!machines.some((a) => a.id === n))
                      throw Error("Unknown asset ID. Refresh the registry.");
                    visit(n);
                  } catch (e) {
                    fail((e as Error).message);
                  }
                }}
              />
              <button onClick={() => upload.current?.click()}>
                <ScanLine size={16} /> Scan QR
              </button>
              {manage && (
                <button
                  className="primary"
                  onClick={() => open("Register machine")}
                >
                  <Plus size={16} /> Register machine
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {error && !mode && <p role="alert">{error}</p>}
      {asset ? (
        <>
          <div className="assetMeta">
            <span>{code(asset.id)}</span>
            <span>{lineName(asset.line_id)}</span>
            <span className="badge">{asset.state}</span>
            {manage && editable && (
              <button onClick={() => open("Change lifecycle")}>
                Change lifecycle
              </button>
            )}
          </div>
          <div className="assetGrid">
            <div>
              <section>
                <header>
                  <strong>Machine condition</strong>
                  <span style={{ color: color[signal(asset)] }}>
                    {signal(asset)}
                  </span>
                </header>
                <div className="readings">
                  {["Health / 100", "Temperature", "Vibration", "Power"].map(
                    (label, i) => (
                      <div key={label}>
                        <small>{label}</small>
                        <b>
                          {i === 0
                            ? (score(asset) ?? "—")
                            : feed
                              ? feed.values[i - 1] +
                                ["", " °C", " mm/s", " kW"][i]
                              : "—"}
                        </b>
                      </div>
                    ),
                  )}
                </div>
                <small>
                  {asset.id > 50
                    ? "Registry only · no sensor channel assigned."
                    : !feed
                      ? "Waiting for fresh telemetry."
                      : asset.state !== "Active"
                        ? "Simulated readings continue independently of lifecycle. Health is paused."
                        : "Demo health uses the lower of temperature and vibration scores. Higher is better."}
                </small>
                {feed && asset.state === "Active" && (
                  <div className="risk">
                    <header>
                      24h failure estimate · synthetic model<b>{feed.risk}%</b>
                    </header>
                    <div>
                      <div
                        style={{
                          width: feed.risk + "%",
                          background: color[feed.status],
                        }}
                      />
                    </div>
                  </div>
                )}
              </section>
              {feed && feed.history.length > 0 && (
                <section>
                  <Trends machine={feed} />
                </section>
              )}
              <section>
                <h2>Asset information</h2>
                <dl>
                  {[
                    ["Manufacturer", asset.manufacturer],
                    ["Model", asset.model],
                    ["Serial number", asset.serial],
                    ["Installed", asset.installed || "Not recorded"],
                    ["Production line", lineName(asset.line_id)],
                    [
                      "Simulator channel",
                      asset.id <= 50 ? code(asset.id) : "Unlinked",
                    ],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <section>
                <header>
                  <strong>
                    <History size={18} /> Lifecycle & history
                  </strong>
                  <small>
                    {entries.length} {entries.length === 1 ? "event" : "events"}
                  </small>
                </header>
                {entries.map((e, i) => (
                  <article key={i}>
                    <b>{e.kind}</b>
                    <p>{e.detail}</p>
                    <small>
                      {new Date(e.stamp).toLocaleString()}{" "}
                      {e.actor && " · " + e.actor}
                    </small>
                  </article>
                ))}
              </section>
            </div>
            <div>
              {service && (
                <section>
                  <h2>Maintenance</h2>
                  {job ? (
                    <>
                      <b>{job.task}</b>
                      <p>Due {job.due} · UTC</p>
                      <button
                        className="primary"
                        onClick={() => open("Complete service")}
                      >
                        Complete service
                      </button>
                      <div className="actions">
                        <button onClick={() => open("Schedule service")}>
                          Reschedule
                        </button>
                        <button
                          className="bad"
                          onClick={() => open("Cancel service")}
                        >
                          Cancel service
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>
                        {editable
                          ? "No open appointment."
                          : "Retired asset · history preserved."}
                      </p>
                      {editable && (
                        <button
                          className="primary"
                          onClick={() => open("Schedule service")}
                        >
                          Schedule service
                        </button>
                      )}
                    </>
                  )}
                </section>
              )}
              <Qr key={asset.id} id={asset.id} />
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="stats">
            {[
              machines.length,
              machines.filter((a) => a.state === "Active").length,
              machines.filter((a) => a.state === "Maintenance").length,
              lines.length,
            ].map((n, i) => {
              const Icon = [Boxes, Activity, Wrench, Factory][i];
              return (
                <section key={i}>
                  <Icon size={20} />
                  {
                    [
                      "Registered",
                      "Active",
                      "In maintenance",
                      "Production lines",
                    ][i]
                  }
                  <div>
                    <b>{n}</b>
                  </div>
                </section>
              );
            })}
          </div>
          <section>
            <header>
              <div className="tabs">
                <button aria-pressed={!map} onClick={() => toggle(false)}>
                  Registry
                </button>
                <button aria-pressed={map} onClick={() => toggle(true)}>
                  Line map
                </button>
              </div>
              {manage && (
                <button onClick={() => open("New line")}>
                  <Plus size={14} /> New line
                </button>
              )}
            </header>
            <div className="filters">
              <div className="find">
                <Search size={16} />
                <input
                  aria-label="Find machine"
                  placeholder="ID, serial, model, manufacturer…"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </div>
              <select
                aria-label="Production line filter"
                value={line}
                onChange={(e) => filterLine(+e.target.value)}
              >
                <option value={0}>All lines</option>
                {lines.map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Lifecycle filter"
                value={stage}
                onChange={(e) => filterStage(e.target.value)}
              >
                <option value="">All stages</option>
                {Object.keys(states).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Condition filter"
                value={condition}
                onChange={(e) => filterHealth(e.target.value)}
              >
                <option value="">All conditions</option>
                {["Normal", "Warning", "Critical", "Unlinked", "Stale"].map(
                  (s) => (
                    <option key={s}>{s}</option>
                  ),
                )}
              </select>
              <select
                aria-label="Sort machines"
                value={sort}
                onChange={(e) => order(e.target.value)}
              >
                <option>ID</option>
                <option>Name</option>
                <option value="Health">Lowest health</option>
              </select>
              <button
                onClick={() => {
                  search("");
                  filterLine(0);
                  filterStage("");
                  filterHealth("");
                  order("ID");
                }}
              >
                Clear
              </button>
            </div>
            {map ? (
              <>
                <p>
                  Logical assignments · select a machine to inspect its record.
                  Simulated floor positions remain fixed.
                </p>
                {lines
                  .filter((l) => !line || line === l.id)
                  .map((l) => (
                    <div className="lane" key={l.id}>
                      <header>
                        <b>
                          {l.name} ·{" "}
                          {rows.filter((a) => a.line_id === l.id).length}
                        </b>
                        {manage && (
                          <button
                            onClick={() => {
                              rename(l);
                              open("Rename line");
                            }}
                          >
                            Rename line
                          </button>
                        )}
                      </header>
                      <div className="tiles">
                        {rows
                          .filter((a) => a.line_id === l.id)
                          .map((a) => (
                            <button key={a.id} onClick={() => visit(a.id)}>
                              <b>{code(a.id)}</b>
                              <small style={{ color: color[signal(a)] }}>
                                {signal(a)}
                              </small>
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
              </>
            ) : (
              <>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Machine",
                          "Manufacturer / Model",
                          "Line",
                          "Lifecycle",
                          "Signal",
                          "Health / 100",
                          "",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(start, start + 10).map((a) => (
                        <tr key={a.id} onClick={() => visit(a.id)}>
                          <td>
                            <button className="assetLink">
                              <b>
                                {code(a.id)} · {a.name}
                              </b>
                              <small>{a.serial}</small>
                            </button>
                          </td>
                          <td>
                            {a.manufacturer}
                            <small>{a.model}</small>
                          </td>
                          <td>{lineName(a.line_id)}</td>
                          <td>
                            <span className={"badge " + a.state.toLowerCase()}>
                              {a.state}
                            </span>
                          </td>
                          <td style={{ color: color[signal(a)] }}>
                            {signal(a)}
                          </td>
                          <td>
                            <Meter score={score(a)} />
                          </td>
                          <td>
                            <ArrowUpRight size={16} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!rows.length && (
                  <p>No matching machines. Try clearing the filters.</p>
                )}
                <footer>
                  <span>
                    {rows.length ? start + 1 : 0}–
                    {Math.min(start + 10, rows.length)} of {rows.length}
                  </span>
                  <div className="actions">
                    <button
                      aria-label="Previous machines"
                      disabled={!start}
                      onClick={() => turn(Math.min(page, max) - 1)}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      aria-label="Next machines"
                      disabled={page >= max}
                      onClick={() => turn(page + 1)}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </footer>
              </>
            )}
          </section>
        </>
      )}
      <dialog
        ref={modal}
        onCancel={() => open(undefined)}
        aria-labelledby="record-form"
      >
        <header>
          <strong id="record-form">{mode}</strong>
          <button
            aria-label="Close"
            disabled={busy}
            onClick={() => open(undefined)}
          >
            <X size={16} />
          </button>
        </header>
        {mode && (
          <form key={mode} onSubmit={save}>
            {mode === "Register machine" || mode === "Edit machine" ? (
              <>
                <label>
                  Machine name
                  <input
                    name="name"
                    required
                    maxLength={80}
                    defaultValue={edit?.name}
                  />
                </label>
                <div className="pair">
                  <label>
                    Manufacturer
                    <input
                      name="manufacturer"
                      required
                      maxLength={80}
                      defaultValue={edit?.manufacturer}
                    />
                  </label>
                  <label>
                    Model
                    <input
                      name="model"
                      required
                      maxLength={80}
                      defaultValue={edit?.model}
                    />
                  </label>
                </div>
                <label>
                  Serial number
                  <input
                    name="serial"
                    required
                    pattern="[A-Za-z0-9][A-Za-z0-9._\/\-]{0,63}"
                    maxLength={64}
                    defaultValue={edit?.serial}
                    title="Letters, numbers, dots, underscores, slashes and hyphens"
                  />
                </label>
                <label>
                  Production line
                  <select
                    name="line_id"
                    defaultValue={edit?.line_id || line || lines[0].id}
                  >
                    {lines.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Installation date
                  <input
                    name="installed"
                    type="date"
                    max={today()}
                    defaultValue={edit?.installed || ""}
                  />
                </label>
                {!edit && (
                  <p>New assets start as Planned without a connected sensor.</p>
                )}
              </>
            ) : mode === "Change lifecycle" && asset ? (
              <>
                <label>
                  Next stage
                  <select name="state">
                    {states[asset.state].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <p>
                  Retirement is permanent. Changes do not control simulated
                  equipment.
                </p>
                <label>
                  Reason
                  <input required name="reason" minLength={3} maxLength={300} />
                </label>
              </>
            ) : mode === "Schedule service" ? (
              <>
                <label>
                  Task
                  <select name="task" defaultValue={job?.task}>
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
                    type="date"
                    required
                    min={today()}
                    defaultValue={job?.due || today()}
                  />
                </label>
              </>
            ) : mode === "Complete service" ? (
              <label>
                Work performed
                <input name="notes" required minLength={3} maxLength={500} />
              </label>
            ) : mode === "Cancel service" ? (
              <p>
                Cancel {job?.task} for {asset && code(asset.id)}?
              </p>
            ) : (
              <label>
                Line name
                <input
                  name="name"
                  required
                  maxLength={80}
                  defaultValue={mode === "Rename line" ? target?.name : ""}
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : "Confirm"}
            </button>
          </form>
        )}
      </dialog>
    </div>
  );
}
