import { useEffect, useState, useRef } from "react";
import {
  Check,
  Minus,
  RefreshCw,
  Users,
  Clock,
  ShieldCheck,
  Monitor,
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import {
  api,
  json,
  read,
  roles,
  type User,
  type Account,
  type Log,
} from "./Identity";
const descriptions: Record<string, string> = {
  floor: "View live equipment",
  monitor: "Inspect sensor trends",
  orders: "Schedule maintenance",
  analytics: "Compare prediction models",
  assets: "Manage assets and lines",
  admin: "Manage access and audit",
};
type Directory = {
  users: Account[];
  events: Log[];
  permissions: Record<string, string[]>;
};
type Action = { title: string; summary: string; path: string; body?: object };
export function Admin({ user }: { user: User }) {
  const [data, set] = useState<Directory>(),
    [tab, tabTo] = useState(0),
    [query, search] = useState(""),
    [status, filter] = useState("All"),
    [page, turn] = useState(0),
    [focus, highlight] = useState("Maintenance Engineer"),
    [pending, ask] = useState<Action>(),
    [busy, wait] = useState(false),
    [message, notify] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  async function load() {
    try {
      set(await read(await api("/api/admin")));
    } catch (e) {
      notify((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (pending) modal.current?.showModal();
    else modal.current?.close();
  }, [pending]);
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => notify(""), 4800);
      return () => clearTimeout(t);
    }
  }, [message]);
  async function run() {
    if (!pending || busy) return;
    wait(true);
    try {
      await read(
        await api(
          "/api/admin/" + pending.path,
          json(pending.body ? "PUT" : "DELETE", pending.body),
        ),
      );
      notify("Access updated.");
      await load();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      wait(false);
      ask(undefined);
    }
  }
  if (!data) return <p>{message || "Loading access records…"}</p>;
  const { users, events, permissions } = data;
  const match = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const people = users.filter(
    (a) =>
      match(a.username + " " + a.role) &&
      (status === "All" || status === a.state),
  );
  const log = events.filter((l) =>
    match([l.actor, l.target, l.action].join(" ")),
  );
  const size = 8,
    total = tab === 0 ? people.length : log.length,
    max = Math.max(0, Math.ceil(total / size) - 1),
    start = Math.min(page, max) * size;
  function change(a: Account, role: string, state: string, title: string) {
    ask({
      title,
      summary:
        a.username +
        " · " +
        role +
        " · " +
        state +
        ". All current sessions for this account will end.",
      path: a.username,
      body: { role, state },
    });
  }
  return (
    <>
      <header>
        <h1>Access administration</h1>
        <button
          onClick={() => {
            void load();
          }}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </header>
      <div className="stats">
        {[
          users.length,
          users.filter((a) => a.state === "pending").length,
          users.reduce((n, a) => n + a.sessions, 0),
          users.filter((a) => a.state === "disabled").length,
        ].map((n, i) => {
          const Icon = [Users, Clock, Monitor, ShieldCheck][i];
          return (
            <section key={i}>
              <Icon size={19} />
              {
                ["Accounts", "Pending approval", "Active sessions", "Disabled"][
                  i
                ]
              }
              <div>
                <b>{n}</b>
              </div>
            </section>
          );
        })}
      </div>
      <section className="directory">
        <div className="tabs">
          {["People", "Permissions", "Audit log"].map((n, i) => (
            <button
              key={n}
              aria-pressed={tab === i}
              onClick={() => {
                tabTo(i);
                turn(0);
                search("");
                filter("All");
              }}
            >
              {n}
            </button>
          ))}
        </div>
        {tab === 1 ? (
          <>
            <h2>Role permissions</h2>
            <p>
              Select a role to highlight its access. Change an individual’s role
              under People.
            </p>
            <div className="scroll">
              <table className="matrix">
                <thead>
                  <tr>
                    <th>Capability</th>
                    {roles.map((r) => (
                      <th key={r}>
                        <button
                          aria-pressed={focus === r}
                          onClick={() => highlight(r)}
                        >
                          {r}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(descriptions).map(([key, label]) => (
                    <tr key={key}>
                      <td>{label}</td>
                      {roles.map((r) => (
                        <td key={r} className={focus === r ? "highlight" : ""}>
                          {permissions[r]?.includes(key) ? (
                            <Check
                              aria-label="Allowed"
                              className="ok"
                              size={18}
                            />
                          ) : (
                            <Minus aria-label="Unavailable" size={16} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <b>{focus}</b> ·{" "}
              {
                users.filter((u) => u.role === focus && u.state === "active")
                  .length
              }{" "}
              active accounts · {permissions[focus]?.length} permissions
            </p>
          </>
        ) : (
          <>
            <header className="tools">
              <div className="find">
                <Search size={16} />
                <input
                  aria-label="Search records"
                  placeholder={
                    tab ? "Search recent activity" : "Search people or roles"
                  }
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    turn(0);
                  }}
                />
              </div>
              {!tab ? (
                <select
                  aria-label="Account status"
                  value={status}
                  onChange={(e) => {
                    filter(e.target.value);
                    turn(0);
                  }}
                >
                  {["All", "active", "pending", "disabled"].map((s) => (
                    <option key={s} value={s}>
                      {s === "All" ? "All statuses" : s}
                    </option>
                  ))}
                </select>
              ) : (
                <small>Latest 100 events · Local time</small>
              )}
            </header>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {(tab
                      ? ["Time", "Actor", "Event", "Target"]
                      : ["Account", "Status", "Sessions", "Role", "Actions"]
                    ).map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tab
                    ? log.slice(start, start + size).map((e, i) => (
                        <tr key={i}>
                          <td>{new Date(e.stamp).toLocaleString()}</td>
                          <td>{e.actor}</td>
                          <td>{e.action}</td>
                          <td>{e.target || "—"}</td>
                        </tr>
                      ))
                    : people.slice(start, start + size).map((a) => (
                        <tr key={a.username + a.role + a.state}>
                          <td>
                            <div className="name">
                              <i className="avatar">
                                {a.username.slice(0, 2).toUpperCase()}
                              </i>
                              {a.username}
                            </div>
                          </td>
                          <td>
                            <span className={"badge " + a.state}>
                              {a.state}
                            </span>
                          </td>
                          <td>{a.sessions}</td>
                          {a.username === user.username ? (
                            <>
                              <td>{a.role}</td>
                              <td>You</td>
                            </>
                          ) : (
                            <>
                              <td>
                                <select
                                  form={"role-" + a.username}
                                  aria-label={"Role for " + a.username}
                                  name="role"
                                  defaultValue={a.role}
                                >
                                  {roles.map((r) => (
                                    <option key={r}>{r}</option>
                                  ))}
                                </select>
                              </td>
                              <td>
                                <form
                                  id={"role-" + a.username}
                                  className="actions"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    change(
                                      a,
                                      String(
                                        new FormData(e.currentTarget).get(
                                          "role",
                                        ),
                                      ),
                                      "active",
                                      a.state === "pending"
                                        ? "Approve account"
                                        : a.state === "disabled"
                                          ? "Enable account"
                                          : "Save role",
                                    );
                                  }}
                                >
                                  <button className="ok">
                                    {a.state === "pending"
                                      ? "Approve"
                                      : a.state === "disabled"
                                        ? "Enable"
                                        : "Save role"}
                                  </button>
                                  {a.state !== "disabled" && (
                                    <button
                                      type="button"
                                      className="bad"
                                      onClick={() =>
                                        change(
                                          a,
                                          a.role,
                                          "disabled",
                                          "Disable account",
                                        )
                                      }
                                    >
                                      Disable
                                    </button>
                                  )}
                                  {!!a.sessions && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        ask({
                                          title: "End sessions",
                                          summary:
                                            "Sign " +
                                            a.username +
                                            " out everywhere?",
                                          path: a.username + "/sessions",
                                        })
                                      }
                                    >
                                      End sessions
                                    </button>
                                  )}
                                </form>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
            {!total && <p>No matching records.</p>}
            <footer>
              <span>
                {total ? start + 1 : 0}–{Math.min(total, start + size)} of{" "}
                {total}
              </span>
              <div className="actions">
                <button
                  disabled={!start}
                  aria-label="Previous page"
                  onClick={() => turn(Math.min(page, max) - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  disabled={page >= max}
                  aria-label="Next page"
                  onClick={() => turn(page + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
      <dialog
        ref={modal}
        aria-labelledby="confirm-title"
        onCancel={() => ask(undefined)}
      >
        <h2 id="confirm-title">{pending?.title}</h2>
        <p>{pending?.summary}</p>
        <div className="actions">
          <button disabled={busy} onClick={() => ask(undefined)}>
            Cancel
          </button>
          <button className="primary" disabled={busy} onClick={run}>
            Confirm
          </button>
        </div>
      </dialog>
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </>
  );
}
