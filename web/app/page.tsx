"use client";
import { useState as state, useEffect, useRef } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import {
  LayoutDashboard,
  Layers,
  Server,
  Network,
  ChartNoAxesCombined,
  Workflow,
  CalendarClock,
  Settings,
  Plus,
  Moon,
  ArrowRight,
  Search,
  LogOut,
  Sun,
  FlaskConical,
  Radio,
  Box,
} from "lucide-react";
import { motion } from "motion/react";
import Builder from "./builder";
import { Tour, Topology, Analytics, Timeline, FailureLab } from "./operations";
type Row = Record<string, any>;
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
async function api(path: string, data?: unknown, method?: string) {
  const r = await fetch("/api/" + path, {
    method: method || (data ? "POST" : "GET"),
    headers: { "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok) {
    let d = (await r.json().catch(() => ({}))).detail;
    throw Error(
      Array.isArray(d)
        ? d.map((x) => x.msg).join(", ")
        : d || "Service unavailable",
    );
  }
  return r.json();
}
const pages = [
  "Overview",
  "Jobs",
  "Workers",
  "Queues",
  "Workflows",
  "Scheduler",
  "Analytics",
  "Topology",
  "Settings",
];
const icons = [
  LayoutDashboard,
  Layers,
  Server,
  Network,
  Workflow,
  CalendarClock,
  ChartNoAxesCombined,
  Radio,
  Settings,
];
const samples: Row = {
  text: { text: "Build reliable systems together" },
  csv: { text: "name,count\nalpha,42" },
  aggregate: { values: [2, 5, 9] },
  json: { data: { z: 2, a: 3 } },
  report: { text: "Daily build report" },
  batch: { values: [1, 2, 3] },
  checksum: { file: "SGVsbG8=" },
  thumbnail: {
    file: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5qkAAAAASUVORK5CYII=",
  },
  pdf: { text: "Job summary" },
  demo: { seconds: 2, fail: 0 },
};
const clock = (t: number) =>
  t ? new Date(t * 1000).toLocaleTimeString() : "—";
const ms = (n: number | null) =>
  n == null ? "—" : Math.round(n * 1000) + " ms";
export default function Page() {
  return (
    <QueryClientProvider client={client}>
      <Console />
    </QueryClientProvider>
  );
}
function Console() {
  const [history, reveal] = state("");
  const [view, go] = state("Overview"),
    [light, theme] = state(false),
    [error, warn] = state(""),
    [modal, open] = state(""),
    [id, pick] = state(""),
    [q, search] = state(""),
    [filter, set] = state(""),
    [page, skip] = state(0),
    [kind, choose] = state("text"),
    [payload, edit] = state(JSON.stringify(samples.text)),
    [token, show] = state(""),
    [selected, select] = state<string[]>([]),
    [sort, order] = state("Recent"),
    [events, feed] = state<Row[]>([]),
    [connected, connect] = state(false),
    [notice, setNotice] = state<Row | null>(null),
    [term, commitQ] = state(""),
    [saving, save] = state(false),
    [working, lock] = state(false),
    [preview, dates] = state<number[]>([]);
  const high = useRef(0);
  const notifications = useRef(false);
  const modalRef = useRef<HTMLDialogElement>(null);
  function inspect(j: string) {
    pick(j);
    open("Job details");
  }
  function move(n: number) {
    skip(n);
    select([]);
  }
  function textFilter(x: string) {
    search(x);
    move(0);
  }
  useEffect(() => {
    const t = setTimeout(() => commitQ(q.trim()), 220);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!modal || !modalRef.current) return;
    const el = modalRef.current;
    el.showModal();
    return () => el.close();
  }, [modal]);
  const query = (path: string, enabled = true, interval = 0) =>
    useQuery({
      queryKey: [path],
      queryFn: () => api(path),
      enabled,
      refetchInterval: interval || false,
    });
  const capabilities = query("capabilities").data;
  const me = query("me"),
    user = me.data;
  const stats = query("stats", !!user, 5000),
    s = stats.data;
  const params = new URLSearchParams({
    offset: String(page * 100),
    q: term,
    state: filter,
    sort: sort.toLowerCase(),
  });
  const jobs = query("jobs?" + params, !!user, 5000);
  const jobQuery = query(
    "jobs/" + id,
    !!id && !!user && modal === "Job details",
    3000,
  );
  const detail = jobQuery.data;
  useEffect(() => {
    theme(user?.preferences?.theme === "light");
    notifications.current = !!user?.preferences?.notify;
  }, [user]);
  async function prefs(useLight: boolean, notify: boolean) {
    save(true);
    try {
      const preferences = { theme: useLight ? "light" : "dark", notify };
      await api("preferences", preferences, "PUT");
      client.setQueryData(["me"], { ...user, preferences });
      if (!notify) setNotice(null);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      save(false);
    }
  }
  const audit = query(
    "audit",
    user?.role === "admin" && view === "Settings",
    10000,
  );
  const beats = query("workers/history", !!user && view === "Workers", 5000);
  const [sourceWorker, workerSelect] = state("");
  const historyWorker = sourceWorker || beats.data?.[0]?.worker;
  const samplesForWorker = (beats.data || [])
    .filter((r: Row) => r.worker === historyWorker)
    .slice()
    .reverse()
    .map((r: Row) => ({ ...r, time: clock(r.ts) }));
  const keys = query("keys", !!user),
    schedules = query("schedules", !!user),
    flows = query("flows", !!user, 4000);
  function refresh() {
    client.invalidateQueries();
  }
  async function act(fn: () => Promise<any>) {
    warn("");
    try {
      lock(true);
      await fn();
      refresh();
    } catch (e: any) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (!user) return;
    const stream = new EventSource("/api/stream");
    stream.onopen = () => connect(true);
    stream.onerror = () => connect(false);
    stream.onmessage = (e) => {
      const fresh = (JSON.parse(e.data) as Row[]).filter(
        (r) => Number(r.id) > high.current,
      );
      if (!fresh.length) return;
      if (notifications.current && high.current) {
        const result = fresh
          .slice()
          .reverse()
          .find((e) => ["completed", "dead_letter"].includes(e.state));
        if (result) setNotice(result);
      }
      high.current = Math.max(...fresh.map((r) => Number(r.id)));
      feed((prev) => [...fresh.reverse(), ...prev].slice(0, 100));
      refresh();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") open("");
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        open("Navigate");
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      stream.close();
      window.removeEventListener("keydown", key);
    };
  }, [user?.email]);
  const rows: Row[] = jobs.data ?? [];
  const activeSelected = rows.filter(
    (r) => !r.finished && selected.includes(r.id),
  );
  const allPages = user?.lab ? [...pages, "Failure lab"] : pages;
  const allIcons = [...icons, FlaskConical];
  const err = error && (
    <p role="alert" onClick={() => warn("")}>
      {error} ×
    </p>
  );
  const brand = (
    <strong className="brand">
      <img src="/icon.svg" width="29" alt="" />
      TaskForge
    </strong>
  );
  const nav = allPages.map((p, i) => {
    const Icon = allIcons[i];
    return (
      <button
        key={p}
        className={p === view ? "active" : ""}
        onClick={() => {
          go(p);
          move(0);
          order("Recent");
          set("");
          search("");
          commitQ("");
          warn("");
          show("");
          open("");
        }}
      >
        <Icon size={17} />
        {p}
      </button>
    );
  });
  const add = (
    <button
      className="primary"
      onClick={() => {
        warn("");
        open("New job");
      }}
    >
      <Plus size={16} /> New job
    </button>
  );
  if (me.isLoading)
    return (
      <main className="skeleton" aria-label="Loading TaskForge">
        <div />
        <div />
        <div />
      </main>
    );
  if (!user)
    return (
      <main className="landing">
        {brand}
        <div>
          <small>BACKGROUND JOBS / DEVELOPER CONSOLE</small>
          <h1>
            Give every job
            <br />a <span>paper trail.</span>
          </h1>
          <p>Distributed jobs. Reliable execution. Real-time visibility.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const a = Object.fromEntries(new FormData(e.currentTarget));
              act(async () => {
                if (modal === "Register") await api("register", a);
                await api("login", a);
                open("");
              });
            }}
          >
            <input
              aria-label="Email"
              type="email"
              required
              placeholder="Email"
              name="email"
            />
            <input
              type="password"
              required
              minLength={10}
              placeholder="Password · 10+ characters"
              name="password"
            />
            <button className="primary" disabled={working}>
              {modal === "Register" ? "Create account" : "Sign in"}{" "}
              <ArrowRight size={16} />
            </button>
          </form>
          <div className="line">
            {capabilities?.register && (
              <>
                <button onClick={() => open(modal ? "" : "Register")}>
                  {modal ? "Back to sign in" : "Register"}
                </button>
                <button
                  disabled={working}
                  onClick={() =>
                    act(async () => {
                      let a = {
                        email: crypto.randomUUID() + "@demo.invalid",
                        password: crypto.randomUUID(),
                      };
                      await api("register", a);
                      await api("login", a);
                      for (let kind of Object.keys(samples).filter(
                        (k) =>
                          k !== "thumbnail" &&
                          (k !== "demo" || capabilities.lab),
                      ))
                        await api("jobs", {
                          name: kind + " · sample",
                          kind,
                          params: samples[kind],
                        });
                      open("");
                    })
                  }
                >
                  Try demo
                </button>
              </>
            )}
            <a href="https://github.com/marellavenkatadeepak/taskforge">
              GitHub ↗
            </a>
            <a href="/api/docs">API ↗</a>
          </div>
          {err}
        </div>
        <Tour />
      </main>
    );
  if (!s) return <main>{stats.error?.message || "Loading telemetry…"}</main>;
  const workers: Row[] = s.workers,
    online = workers.filter((w) => w.online).length;
  const trend = Array.from({ length: 30 }, (_, i) => {
    let m = Math.floor(Date.now() / 60000) - 29 + i;
    return {
      done: 0,
      failed: 0,
      ...s.trend.find((r: Row) => r.minute === m),
      time: new Date(m * 60000).toTimeString().slice(0, 5),
    };
  });
  const chart = (
    <section>
      <h3>
        Execution volume <small>LAST 30 MIN</small>
      </h3>
      <div className="line">
        <span className="ok">● Completed</span>
        <span className="bad">● Dead letter</span>
      </div>
      <ResponsiveContainer width="100%" height={205}>
        <AreaChart data={trend} margin={{ left: -30, right: 15, top: 15 }}>
          <CartesianGrid
            vertical={false}
            stroke="var(--line)"
            strokeDasharray="4 5"
          />
          <XAxis
            dataKey="time"
            minTickGap={36}
            tickLine={false}
            axisLine={false}
          />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={{ background: "var(--bg)" }} />
          <Area
            dataKey="done"
            stroke="#877aff"
            strokeWidth={2}
            fill="#7762ff"
            fillOpacity={0.16}
            isAnimationActive={false}
          />
          <Area
            dataKey="failed"
            stroke="#f57983"
            fill="#ff7181"
            fillOpacity={0.1}
          />
        </AreaChart>
      </ResponsiveContainer>
    </section>
  );
  const fleet = (
    <section>
      <h3>
        Worker fleet <small>{online} ONLINE</small>
      </h3>
      {workers
        .filter((w) => w.online || view === "Workers")
        .map((w) => (
          <div className="worker" key={w.name}>
            <Server size={17} />
            <div>
              <code>{w.name}</code>
              <p>
                {w.busy} active · {w.done} completed{" "}
                {view === "Workers" &&
                  " · " +
                    w.failed +
                    " failed · last seen " +
                    clock(w.last_seen) +
                    " · up " +
                    Math.round((w.last_seen - w.started) / 60) +
                    "m · fast / default / batch"}
              </p>
              {view === "Workers" && (
                <p>
                  {w.rss_mb == null
                    ? "Memory unavailable"
                    : w.rss_mb.toFixed(1) + " MB RSS"}{" "}
                  ·{" "}
                  {w.cpu_percent == null
                    ? "CPU unavailable"
                    : w.cpu_percent.toFixed(1) + "% CPU"}
                </p>
              )}
            </div>
            <span className={w.online ? "ok" : "muted"}>
              {w.online ? "● Online" : "Offline"}
            </span>
          </div>
        ))}
      {(!workers.length || (!online && view !== "Workers")) &&
        "Waiting for worker heartbeats"}
    </section>
  );
  const jobsTable = (
    <section>
      <h3>
        {view === "Overview" ? "Recent jobs" : "Execution history"}
        {view === "Overview" ? (
          <button onClick={() => go("Jobs")}>View all →</button>
        ) : (
          <small>PAGE {page + 1}</small>
        )}
      </h3>
      {view === "Jobs" && (
        <div className="line">
          <input
            placeholder="Search all jobs"
            aria-label="Search all jobs"
            maxLength={100}
            value={q}
            onChange={(e) => textFilter(e.target.value)}
          />
          <select
            aria-label="Filter by state"
            value={filter}
            onChange={(e) => {
              set(e.target.value);
              move(0);
            }}
          >
            <option value="">All states</option>
            {"created scheduled queued running completed dead_letter retrying cancelled"
              .split(" ")
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
          <select
            aria-label="Sort by"
            value={sort}
            onChange={(e) => {
              order(e.target.value);
              move(0);
            }}
          >
            {["Recent", "Oldest", "Priority"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button
            onClick={() => {
              let a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(rows, null, 2)]),
              );
              a.download = "jobs.json";
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Export page
          </button>
          <a href="/api/export" download>Export full history</a>
          {activeSelected.length > 0 && (
            <button
              onClick={() =>
                act(async () => {
                  if (
                    !confirm(
                      "Cancel " + activeSelected.length + " selected jobs?",
                    )
                  )
                    return;
                  const results = await Promise.allSettled(
                    activeSelected.map((r) =>
                      api("jobs/" + r.id + "/cancel", {}),
                    ),
                  );
                  select([]);
                  if (results.some((r) => r.status === "rejected"))
                    warn(
                      "Some jobs could not be cancelled. Check the latest states.",
                    );
                })
              }
            >
              Cancel selected
            </button>
          )}
        </div>
      )}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Job name",
                "Status",
                "Queue",
                "Priority",
                "Duration",
                "Created",
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, view === "Overview" ? 6 : 100).map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="line">
                    {view === "Jobs" && !r.finished && (
                      <input
                        type="checkbox"
                        aria-label={"Select " + r.name}
                        checked={selected.includes(r.id)}
                        onChange={(e) =>
                          select(
                            e.target.checked
                              ? [...selected, r.id]
                              : selected.filter((x) => x !== r.id),
                          )
                        }
                      />
                    )}
                    <button
                      onClick={() => {
                        pick(r.id);
                        open("Job details");
                      }}
                    >
                      <Box size={15} />
                      {r.name}
                    </button>
                  </div>
                </td>
                <td>
                  <span className={"pill " + r.state}>
                    ● {r.state.replace("_", " ")}
                  </span>
                </td>
                <td>{r.queue}</td>
                <td>P{r.priority}</td>
                <td>
                  {r.started && r.finished ? ms(r.finished - r.started) : "—"}
                </td>
                <td>{clock(r.created)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {jobs.isLoading && <p className="animate-pulse">Loading executions…</p>}
      {!jobs.isLoading && !jobs.error && !rows.length && (
        <p>No matching jobs. Submit a job to see its execution here.</p>
      )}
      {view === "Jobs" && (
        <div className="line">
          <button disabled={!page} onClick={() => move(page - 1)}>
            ← Previous
          </button>
          <button
            disabled={jobs.data?.length !== 100}
            onClick={() => move(page + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </section>
  );

  const metrics: Row = {
    "Total jobs": s.total,
    Running: s.running,
    Queued: s.queued,
    "Success rate":
      s.completed + s.failed
        ? ((100 * s.completed) / (s.completed + s.failed)).toFixed(1) + "%"
        : "—",
    "P95 duration": ms(s.p95),
    Completed: s.completed,
    "Dead letter": s.failed,
    "Mean duration": ms(s.mean),
    "Queue wait": ms(s.wait),
    "Jobs / min": s.rpm,
    Retried: s.total ? ((100 * s.retried) / s.total).toFixed(1) + "%" : "—",
  };
  return (
    <div className={light ? "light shell" : "shell"}>
      <aside>
        {brand}
        <small>WORKSPACE</small>
        {nav}
        <div className="bottom">
          <button
            disabled={saving}
            onClick={() => prefs(!light, !!user.preferences?.notify)}
          >
            {light ? <Moon /> : <Sun />} Switch theme
          </button>
          <button
            onClick={() =>
              act(async () => {
                await api("logout", {});
                location.reload();
              })
            }
          >
            <LogOut /> Sign out
          </button>
        </div>
      </aside>
      <main>
        <header>
          <span>Workspace　 /　 {view}</span>
          <button onClick={() => open("Navigate")}>
            <Search size={15} /> Jump to　⌘ K
          </button>
        </header>
        <div className="title">
          <div>
            <h1>{view}</h1>
            <p>
              <span className="ok">●</span> {online} workers online　 /　{" "}
              {s.rpm} jobs per minute
            </p>
          </div>
          {add}
        </div>
        {!modal && err}
        {notice && (
          <section className="line" role="status">
            <button
              onClick={() => {
                inspect(notice.job);
                setNotice(null);
              }}
            >
              {notice.name || notice.job} · {notice.state.replaceAll("_", " ")}{" "}
              ↗
            </button>
            <button onClick={() => setNotice(null)}>Dismiss</button>
          </section>
        )}
        {(stats.error || jobs.error) && (
          <p role="alert">Refresh failed. Showing last available data.</p>
        )}
        <motion.div
          key={view}
          initial={{ opacity: 0.3, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {["Overview", "Analytics"].includes(view) && (
            <>
              <div className="metrics">
                {Object.entries(metrics)
                  .slice(0, view === "Overview" ? 5 : 11)
                  .map(([k, v]) => (
                    <section key={k}>
                      <p>{k}</p>
                      <b>{v}</b>
                    </section>
                  ))}
              </div>
              <div className="grid2">
                {chart}
                {fleet}
              </div>
            </>
          )}
          {view === "Analytics" && <Analytics s={s} />}
          {view === "Analytics" && (
            <section>
              <h3>
                Local benchmark{" "}
                <small>23 DEC 2026 · 1,000 TEXT JOBS PER RUN</small>
              </h3>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Workers",
                        "Jobs/s",
                        "Mean",
                        "P50",
                        "P95",
                        "P99",
                        "Wait",
                        "Success",
                        "Efficiency",
                      ].map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [1, 53.46, 3325, 3040, 6081, 7174, 3103, "100%", "100%"],
                      [3, 79.93, 304, 300, 477, 521, 103, "100%", "49.8%"],
                      [5, 79.44, 325, 317, 496, 589, 110, "100%", "29.7%"],
                    ].map((a) => (
                      <tr key={a[0]}>
                        {a.map((v, i) => (
                          <td key={i}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                Times in ms. One run per configuration. A separate worker loss
                drill recovered in 29.09 s.
              </p>
            </section>
          )}
          {view === "Analytics" && (
            <section>
              <h3>Execution insights</h3>
              {s.completed < 20 ? (
                "At least 20 completions needed."
              ) : (
                <>
                  {s.wait > s.mean
                    ? "Jobs spend longer waiting than executing. Inspect queue depth and try additional workers."
                    : "Execution time dominates queue wait. Profile handlers before scaling."}
                  <p>
                    {s.retried} jobs needed more than one attempt. Slow
                    completions in the latest 100 jobs (above P95)
                  </p>
                  {rows
                    .filter(
                      (r) =>
                        r.state === "completed" &&
                        r.finished - r.started > s.p95,
                    )
                    .map((r) => (
                      <div key={r.id}>
                        {r.name} · {ms(r.finished - r.started)}
                      </div>
                    ))}
                </>
              )}
            </section>
          )}
          {["Jobs", "Overview"].includes(view) && jobsTable}
          {view === "Workers" && (
            <>
              {fleet}
              <section>
                <h3>Heartbeat history</h3>
                {beats.error ? (
                  <p role="alert">Worker samples unavailable.</p>
                ) : !historyWorker ? (
                  <p>Waiting for samples…</p>
                ) : (
                  <>
                    <div className="line">
                      <label>
                        Inspect worker
                        <select
                          value={historyWorker}
                          onChange={(e) => workerSelect(e.target.value)}
                        >
                          {Array.from(
                            new Set<string>(
                              (beats.data || []).map((r: Row) => r.worker),
                            ),
                          ).map((w) => (
                            <option key={w}>{w}</option>
                          ))}
                        </select>
                      </label>
                      <p>
                        {samplesForWorker.length} samples from the latest 180
                        heartbeats across the fleet
                      </p>
                    </div>
                    <div className="grid2">
                      {["rss_mb", "cpu_percent"].map((k, i) => (
                        <div key={k} style={{ minWidth: 0, marginTop: 18 }}>
                          <small>{i ? "CPU · %" : "RSS · MB"}</small>
                          {samplesForWorker.some((s: Row) => s[k] != null) ? (
                            <ResponsiveContainer width="100%" height={190}>
                              <AreaChart
                                data={samplesForWorker}
                                margin={{ left: -18, right: 20, top: 16 }}
                              >
                                <CartesianGrid
                                  stroke="var(--line)"
                                  vertical={false}
                                />
                                <XAxis dataKey="time" minTickGap={28} />
                                <YAxis />
                                <Tooltip
                                  contentStyle={{ background: "var(--panel)" }}
                                />
                                <Area
                                  dataKey={k}
                                  stroke={i ? "#3eb78c" : "#877aff"}
                                  fill={i ? "#3eb78c" : "#877aff"}
                                  fillOpacity={0.15}
                                  isAnimationActive={false}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          ) : (
                            <p>Measurement unavailable</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
          {view === "Topology" && (
            <Topology
              stats={s}
              events={events}
              connected={connected}
              inspect={inspect}
            />
          )}
          {view === "Failure lab" && user.lab && (
            <FailureLab submit={(j) => api("jobs", j)} inspect={inspect} />
          )}
          {view === "Queues" && (
            <>
              <div className="metrics">
                {s.queues.map((r: Row) => (
                  <section key={r.name}>
                    <h3>{r.name}</h3>
                    <p>
                      {r.waiting} waiting · {r.active} running
                    </p>
                    {r.rpm}/min · {r.paused ? "Paused" : "Ready"}
                    {user.role === "admin" && (
                      <button
                        onClick={() =>
                          act(() =>
                            api(
                              "queues/" + r.name + "?paused=" + !r.paused,
                              {},
                            ),
                          )
                        }
                      >
                        {r.paused ? "Resume" : "Pause"}
                      </button>
                    )}
                  </section>
                ))}
              </div>
              {fleet}
              <button
                onClick={() => {
                  go("Jobs");
                  set("dead_letter");
                }}
              >
                Dead letters →
              </button>
            </>
          )}
          {view === "Workflows" && (
            <Builder
              samples={Object.fromEntries(
                Object.entries(samples).filter(
                  ([k]) => user.lab || k !== "demo",
                ),
              )}
              working={working}
              run={(nodes) => act(() => api("flows", { nodes }))}
              inspect={inspect}
              flows={flows.data || []}
              cancel={(j) => act(() => api("flows/" + j + "/cancel", {}))}
            />
          )}
          {view === "Scheduler" && (
            <section>
              <h3>
                Recurring jobs{" "}
                <button
                  onClick={() => {
                    dates([]);
                    open("New schedule");
                  }}
                >
                  Create schedule
                </button>
              </h3>
              {!schedules.data?.length && "No recurring jobs yet."}
              {schedules.data?.map((r: Row) => (
                <div className="worker" key={r.id}>
                  {r.spec.name} · {r.cron} · {r.zone} · Next{" "}
                  {new Date(r.due * 1000).toLocaleString()} · {r.runs} runs
                  <button
                    onClick={() =>
                      act(async () => {
                        const cron = prompt("Edit cron", r.cron);
                        if (cron)
                          await api(
                            "schedules/" + r.id,
                            { cron, zone: r.zone, job: r.spec },
                            "PUT",
                          );
                      })
                    }
                  >
                    Edit
                  </button>
                  <button
                    onClick={() =>
                      act(async () => {
                        const runs = await api(
                          "schedules/" + r.id + "/history",
                        );
                        const dates = await api(
                          "schedules/preview?" +
                            new URLSearchParams({ cron: r.cron, zone: r.zone }),
                        );
                        reveal(
                          "Next five runs\n" +
                            dates.due
                              .map((n: number) =>
                                new Date(n * 1000).toLocaleString(),
                              )
                              .join("\n") +
                            "\nExecution history\n" +
                            JSON.stringify(runs, null, 2),
                        );
                        open("Schedule details");
                      })
                    }
                  >
                    Preview & history
                  </button>
                  <button
                    onClick={() => act(() => api("schedules/" + r.id, {}))}
                  >
                    {r.paused ? "Resume" : "Pause"}
                  </button>
                </div>
              ))}
            </section>
          )}
          {view === "Settings" && (
            <section>
              <h3>Developer settings</h3>
              <p>
                {user.email} · {user.role}
              </p>
              <div className="line prefs">
                <label>
                  Theme
                  <select
                    disabled={saving}
                    value={light ? "light" : "dark"}
                    onChange={(e) =>
                      prefs(
                        e.target.value === "light",
                        !!user.preferences?.notify,
                      )
                    }
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </label>
                <label className="line">
                  <input
                    type="checkbox"
                    checked={!!user.preferences?.notify}
                    disabled={saving}
                    onChange={(e) => prefs(light, e.target.checked)}
                  />
                  Show in-app completion and failure alerts
                </label>
              </div>
              <p>
                Alerts show the newest terminal job from each event batch while
                the console is connected.
              </p>
              <a href="/api/docs">API reference ↗</a>
              <button
                onClick={() =>
                  act(async () => {
                    const label = prompt("Key name");
                    if (label)
                      show(
                        (
                          await api(
                            "keys?label=" + encodeURIComponent(label),
                            {},
                          )
                        ).token,
                      );
                  })
                }
              >
                Create API key
              </button>
              {token && (
                <div className="line">
                  <code>Copy now · {token}</code>
                  <button onClick={() => show("")}>Hide key</button>
                </div>
              )}
              {keys.data?.map((r: Row) => (
                <div key={r.id} className="line">
                  {r.label}
                  <button
                    onClick={() =>
                      act(async () => {
                        await api("keys/" + r.id, undefined, "DELETE");
                        show("");
                      })
                    }
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </section>
          )}
          {view === "Settings" && user.role === "admin" && (
            <section>
              <h3>
                Audit log <small>LAST 200 ACTIONS</small>
              </h3>
              {audit.error && <p role="alert">Unable to load audit history.</p>}
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Account ID</th>
                      <th>Action</th>
                      <th>Target</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.data?.map((r: Row) => (
                      <tr key={r.id}>
                        <td>{new Date(r.ts * 1000).toLocaleString()}</td>
                        <td>{r.actor}</td>
                        <td>{r.action}</td>
                        <td>{r.target || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </motion.div>
      </main>
      {modal && (
        <dialog
          ref={modalRef}
          className="shade"
          onCancel={() => open("")}
          aria-label={modal}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) open("");
          }}
        >
          <section>
            <h3>
              {modal}
              <button onClick={() => open("")}>Close ×</button>
            </h3>
            {err}
            {modal === "Navigate" && nav}
            {modal === "Schedule details" && <pre>{history}</pre>}
            {modal.startsWith("New") && (
              <form
                onInput={() => dates([])}
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = Object.fromEntries(
                    new FormData(e.currentTarget),
                  ) as Record<string, string>;
                  act(async () => {
                    const { cron, zone, scheduled, tags, key, ...fields } = d;
                    const job = {
                      ...fields,
                      kind,
                      params: JSON.parse(payload),
                      tags: tags ? tags.split(",") : [],
                      key: key || null,
                      scheduled: scheduled
                        ? new Date(scheduled).toISOString()
                        : null,
                    };
                    if (cron) await api("schedules", { cron, zone, job });
                    else {
                      await api("jobs", job);
                      go("Jobs");
                      skip(0);
                      set("");
                      search("");
                      commitQ("");
                      order("Recent");
                      select([]);
                    }
                    open("");
                  });
                }}
              >
                <input name="name" placeholder="Job name" required />
                <input name="description" placeholder="Description" />
                <div className="line">
                  <label>
                    Handler
                    <select
                      value={kind}
                      onChange={(e) => {
                        choose(e.target.value);
                        edit(JSON.stringify(samples[e.target.value]));
                      }}
                    >
                      {Object.keys(samples)
                        .filter((k) => k !== "demo" || user.lab)
                        .map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Queue
                    <select name="queue">
                      <option>default</option>
                      <option>fast</option>
                      <option>batch</option>
                    </select>
                  </label>
                </div>
                {["thumbnail", "checksum", "csv"].includes(kind) && (
                  <label key={kind}>
                    Load file into input · up to 140 KB
                    <input
                      type="file"
                      accept={
                        kind === "thumbnail"
                          ? "image/jpeg,image/png"
                          : kind === "csv"
                            ? ".csv,text/csv"
                            : undefined
                      }
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 140000) {
                          warn("Choose a file smaller than 140 KB.");
                          e.currentTarget.value = "";
                          return;
                        }
                        warn("");
                        const reader = new FileReader();
                        reader.onload = () =>
                          edit(
                            JSON.stringify(
                              kind === "csv"
                                ? { text: reader.result }
                                : { file: String(reader.result).split(",")[1] },
                            ),
                          );
                        reader.onerror = () =>
                          warn("Could not read this file.");
                        if (kind === "csv") reader.readAsText(file);
                        else reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                )}
                <label>
                  JSON input
                  <textarea
                    value={payload}
                    onChange={(e) => edit(e.target.value)}
                  />
                </label>
                <div className="line">
                  {["priority", "retries", "timeout"].map((x, i) => (
                    <label key={x}>
                      {x}
                      <input
                        name={x}
                        type="number"
                        min={i === 2 ? 1 : 0}
                        max={[9, 5, 120][i]}
                        defaultValue={[5, 2, 30][i]}
                      />
                    </label>
                  ))}
                </div>
                {modal === "New job" ? (
                  <>
                    <label>
                      Run at (local, optional)
                      <input name="scheduled" type="datetime-local" />
                    </label>
                    <input name="key" placeholder="Idempotency key" />
                  </>
                ) : (
                  <>
                    <label>
                      Cron expression
                      <input name="cron" required defaultValue="*/5 * * * *" />
                    </label>
                    <label>
                      Time zone
                      <input name="zone" required defaultValue="Asia/Kolkata" />
                    </label>
                    <button
                      type="button"
                      onClick={(e) => {
                        const f = new FormData(e.currentTarget.form!);
                        act(async () =>
                          dates(
                            (
                              await api(
                                "schedules/preview?" +
                                  new URLSearchParams({
                                    cron: String(f.get("cron")),
                                    zone: String(f.get("zone")),
                                  }),
                              )
                            ).due,
                          ),
                        );
                      }}
                    >
                      Preview next five
                    </button>
                    {!!preview.length && (
                      <p>
                        Local time ·{" "}
                        {preview
                          .map((t) => new Date(t * 1000).toLocaleString())
                          .join(" / ")}
                      </p>
                    )}
                  </>
                )}
                <input name="tags" placeholder="Tags, comma separated" />
                <button className="primary" disabled={working}>
                  {modal === "New job" ? "Submit job" : "Save schedule"}
                </button>
              </form>
            )}
            {modal === "Job details" && !detail && (
              <p>{jobQuery.error?.message || "Loading job…"}</p>
            )}
            {modal === "Job details" && detail && (
              <>
                <Timeline detail={detail} />
                {(!detail.finished || detail.state === "dead_letter") && (
                  <button
                    onClick={() =>
                      act(async () => {
                        await api(
                          "jobs/" +
                            id +
                            (detail.finished ? "/retry" : "/cancel"),
                          {},
                        );
                        open("");
                      })
                    }
                  >
                    {detail.finished ? "Retry" : "Cancel"}
                  </button>
                )}
              </>
            )}
          </section>
        </dialog>
      )}
    </div>
  );
}
