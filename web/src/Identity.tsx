import { useEffect, useState, type FormEvent } from "react";
import {
  Boxes,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { Floor } from "./Floor";
import "./identity.css";

export type User = {
  username: string;
  role: string;
  sid: string;
  permissions: string[];
};
type Session = { user: User; access: string };
export type Account = {
  username: string;
  role: string;
  state: string;
  sessions: number;
};
type Device = { sid: string; agent: string; created: number; expires: number };
export type Log = {
  stamp: number;
  actor: string;
  action: string;
  target: string;
};
export const roles = [
  "Viewer",
  "Operator",
  "Maintenance Engineer",
  "Factory Manager",
  "Super Admin",
];
let session: Session | undefined;
let refreshing: Promise<unknown> | undefined;
export const json = (method: string, body?: unknown) => ({
  method,
  body: JSON.stringify(body),
});
function send(url: string, init: RequestInit = {}) {
  return fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-FactoryMind": "1",
      ...(session ? { Authorization: "Bearer " + session.access } : {}),
    },
  });
}
export async function read(r: Response) {
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => null))?.detail ||
        "Request failed. Try again.",
    );
  return r.json();
}
async function renew() {
  const run = async () => {
    const r = await send("/api/auth/refresh", json("POST"));
    if (!r.ok) {
      if (r.status === 401) {
        session = undefined;
        window.dispatchEvent(new Event("signedout"));
      }
      throw Error("Please sign in again.");
    }
    const next: Session = await r.json();
    if (session && next.user.sid !== session.user.sid) {
      location.reload();
      throw Error("Account changed.");
    }
    session = next;
  };
  if (!refreshing)
    refreshing = (
      navigator.locks ? navigator.locks.request("fm-session", run) : run()
    ).finally(() => {
      refreshing = undefined;
    });
  return refreshing;
}
export async function api(url: string, init: RequestInit = {}) {
  const r = await send(url, init);
  if (r.status !== 401 || init.signal?.aborted) return r;
  await renew();
  return send(url, init);
}
const preview = Array.from({ length: 50 }, (_, i) => ({
  id: i + 1,
  name: "",
  line: "",
  risk: 0,
  status: "Normal",
  values: [],
  history: [],
}));
const noop = () => {};
function Login({ enter }: { enter: (u: User) => void }) {
  const [register, toggle] = useState(false),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [visible, show] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    wait(true);
    say("");
    try {
      const result = await read(
        await send(
          "/api/auth/" + (register ? "register" : "login"),
          json("POST", Object.fromEntries(new FormData(form))),
        ),
      );
      if (register) {
        form.reset();
        toggle(false);
        show(false);
        say(result.message);
      } else {
        session = result;
        enter(result.user);
      }
    } catch (e) {
      say((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="gate">
      <aside>
        <b>
          <Boxes />
          FactoryMind
        </b>
        <div>
          <small>PLANT 01　 /　 OPERATIONS</small>
          <h1>Industrial digital twin</h1>
        </div>
        <div className="blueprint" inert>
          <Floor rows={preview} id={7} select={noop} />
        </div>
        <footer>
          SIMULATED PLANT <span>05 LINES　 /　 50 MACHINES</span>
        </footer>
      </aside>
      <article>
        <form onSubmit={submit}>
          <div className="authMark">
            <ShieldCheck size={20} /> FactoryMind ID
          </div>
          <h1>{register ? "Request access" : "Welcome back"}</h1>
          <p>
            {register
              ? "An administrator will review your request and assign a role."
              : "Sign in to your FactoryMind workspace."}
          </p>
          <label>
            Username
            <input
              autoComplete="username"
              required
              name="username"
              placeholder="e.g. line.lead"
              pattern="[a-zA-Z0-9._\-]{3,40}"
              title="3–40 letters, digits, dots, underscores or hyphens"
            />
          </label>
          <label>
            Password
            <span className="secret">
              <input
                autoComplete={register ? "new-password" : "current-password"}
                required
                name="password"
                minLength={12}
                maxLength={128}
                type={visible ? "text" : "password"}
                placeholder={
                  register ? "12–128 characters" : "Enter your password"
                }
              />
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : register ? "Submit request" : "Sign in"}
            <ArrowRight size={17} />
          </button>
          {message && <p role="status">{message}</p>}
          <button
            type="button"
            className="link"
            onClick={() => {
              toggle(!register);
              say("");
              show(false);
            }}
          >
            {register ? "Back to sign in" : "Need an account? Request access"}
          </button>
        </form>
      </article>
    </div>
  );
}
export function Profile({ user, exit }: { user: User; exit: () => void }) {
  const [devices, setDevices] = useState<Device[]>([]),
    [note, message] = useState("");
  async function load() {
    try {
      setDevices(await read(await api("/api/sessions")));
    } catch (e) {
      message((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function update(url: string, init: RequestInit, quit = false) {
    try {
      await read(await api("/api/" + url, init));
      if (quit) {
        exit();
        return;
      }
      message("Changes saved.");
      await load();
    } catch (e) {
      message((e as Error).message);
    }
  }
  return (
    <>
      <header>
        <h1>Profile & sessions</h1>
        <button onClick={load}>
          <RefreshCw size={15} /> Refresh
        </button>
      </header>
      {note && <p role="status">{note}</p>}
      <div className="profile">
        <i className="avatar">{user.username.slice(0, 2).toUpperCase()}</i>
        <div>
          <strong>{user.username}</strong>
          <p>{user.role} · Plant 01</p>
        </div>
        <span className="badge">{devices.length} sessions</span>
      </div>
      <div className="layout">
        <section>
          <h2>
            {user.username} · {user.role}
          </h2>
          <p>Active sessions</p>
          {devices.map((d) => (
            <div key={d.sid} className="device">
              <strong>
                {d.sid === user.sid ? "This browser" : "Other session"}
              </strong>
              <p>{d.agent}</p>
              <small>
                Signed in {new Date(d.created * 1000).toLocaleString()} ·
                Expires {new Date(d.expires * 1000).toLocaleString()}
              </small>
              {d.sid !== user.sid && (
                <button
                  onClick={() => update("sessions/" + d.sid, json("DELETE"))}
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </section>
        <section>
          <h2>Change password</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void update(
                "auth/password",
                json("POST", Object.fromEntries(new FormData(e.currentTarget))),
                true,
              );
            }}
          >
            <label>
              Current password
              <input
                required
                name="current"
                autoComplete="current-password"
                type="password"
              />
            </label>
            <label>
              New password
              <input
                required
                name="password"
                minLength={12}
                maxLength={128}
                placeholder="12–128 characters"
                autoComplete="new-password"
                type="password"
              />
            </label>
            <p>This signs you out on all devices.</p>
            <button className="primary">Change and sign out</button>
          </form>
        </section>
      </div>
    </>
  );
}
export function Identity({
  children,
}: {
  children: (
    user: User,
    exit: () => void,
    logout: () => void,
  ) => React.ReactNode;
}) {
  const [user, enter] = useState<User>(),
    [loading, wait] = useState(true),
    [error, say] = useState("");
  function exit() {
    session = undefined;
    enter(undefined);
  }
  useEffect(() => {
    window.addEventListener("signedout", exit);
    renew()
      .then(() => enter(session?.user))
      .catch(() => {})
      .finally(() => wait(false));
    return () => window.removeEventListener("signedout", exit);
  }, []);
  if (loading) return <main>Opening workspace…</main>;
  if (!user) return <Login enter={enter} />;
  async function logout() {
    try {
      await read(await send("/api/auth/logout", json("POST")));
      say("");
      exit();
    } catch {
      say("Sign out failed. Check your connection.");
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {children(user, exit, logout)}
    </>
  );
}
