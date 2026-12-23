"use client";
import { useState as state, useEffect } from "react";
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
  Terminal,
  Radio,
  Box,
} from "lucide-react";
import { motion } from "motion/react";
import Builder from "./builder";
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
  thumbnail: { file: "" },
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
    [last, feed] = state<Row>({});
  const query = (path: string, enabled = true, interval = 0) =>
    useQuery({
      queryKey: [path],
      queryFn: () => api(path),
      enabled,
      refetchInterval: interval || false,
    });
  const me = query("me"),
    user = me.data;
  const stats = query("stats", !!user, 5000),
    s = stats.data;
  const jobs = query("jobs?offset=" + page * 100, !!user, 5000),
    detail = query("jobs/" + id, !!id && !!user, 3000).data;
  const keys = query("keys", !!user),
    schedules = query("schedules", !!user),
    flows = query("flows", !!user, 4000);
  function refresh() {
    client.invalidateQueries();
  }
  async function act(fn: () => Promise<any>) {
    warn("");
    try {
      await fn();
      refresh();
    } catch (e: any) {
      warn(e.message);
    }
  }
  useEffect(() => {
    if (!user) return;
    const stream = new EventSource("/api/stream");
    stream.onmessage = (e) => {
      feed(JSON.parse(e.data).at(-1));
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
  }, [user]);
  const rows: Row[] = (jobs.data || [])
    .filter(
      (r: Row) =>
        (r.name + r.id + r.kind).toLowerCase().includes(q.toLowerCase()) &&
        (!filter || r.state === filter),
    )
    .sort((a: Row, b: Row) =>
      sort === "Priority"
        ? b.priority - a.priority
        : sort === "Oldest"
          ? a.created - b.created
          : b.created - a.created,
    );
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
  const nav = pages.map((p, i) => {
    const Icon = icons[i];
    return (
      <button
        key={p}
        className={p === view ? "active" : ""}
        onClick={() => {
          go(p);
          skip(0);
          set("");
          search("");
          open("");
        }}
      >
        <Icon size={17} />
        {p}
      </button>
    );
  });
  const add = (
    <button className="primary" onClick={() => open("New job")}>
      <Plus size={16} /> New job
    </button>
  );
  if (me.isLoading)
    return <main className="animate-pulse">Connecting to TaskForge…</main>;
  if (!user)
    return (
      <main className="landing">
        {brand}
        <div>
          <small>BACKGROUND JOBS / DEVELOPER CONSOLE</small>
          <h1>
            Give every job
            <br />a paper trail.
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
            <button className="primary">
              {modal === "Register" ? "Create account" : "Sign in"}{" "}
              <ArrowRight size={16} />
            </button>
          </form>
          <div className="line">
            <button onClick={() => open(modal ? "" : "Register")}>
              {modal ? "Back to sign in" : "Register"}
            </button>
            <button
              onClick={() =>
                act(async () => {
                  let a = {
                    email: crypto.randomUUID() + "@demo.invalid",
                    password: crypto.randomUUID(),
                  };
                  await api("register", a);
                  await api("login", a);
                  for (let kind of Object.keys(samples).filter(
                    (k) => k !== "thumbnail",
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
            <a href="https://github.com/marellavenkatadeepak/taskforge">
              GitHub ↗
            </a>
            <a href="http://127.0.0.1:8123/docs">API ↗</a>
          </div>
          {err}
        </div>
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
            </div>
            <span className={w.online ? "ok" : "muted"}>
              {w.online ? "● Online" : "Offline"}
            </span>
          </div>
        ))}
      {!workers.length && "Waiting for first heartbeat"}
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
            placeholder="Search this page"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <select value={filter} onChange={(e) => set(e.target.value)}>
            <option value="">All states</option>
            {"created scheduled queued running completed dead_letter retrying cancelled"
              .split(" ")
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
          <select onChange={(e) => order(e.target.value)}>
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
          {selected.length > 0 && (
            <button
              onClick={() =>
                act(async () => {
                  for (const j of selected)
                    await api("jobs/" + j + "/cancel", {});
                  select([]);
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
      {!rows.length && (
        <p>No matching jobs. Submit a job to see its execution here.</p>
      )}
      {view === "Jobs" && (
        <div className="line">
          <button disabled={!page} onClick={() => skip(page - 1)}>
            ← Previous
          </button>
          <button
            disabled={jobs.data?.length !== 100}
            onClick={() => skip(page + 1)}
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
          <button onClick={() => theme(!light)}>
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
                    completions in this page (above P95)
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
          {view === "Workers" && fleet}
          {view === "Topology" && (
            <section>
              <h3>Event stream</h3>
              <div className="line">
                <Terminal /> FastAPI → PostgreSQL → Outbox → Redis → Celery
              </div>
              <motion.div
                key={last.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                <code>
                  {last.job} {last.state}
                </code>
              </motion.div>
            </section>
          )}
          {["Topology", "Queues"].includes(view) && (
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
              run={(nodes) => act(() => api("flows", { nodes }))}
              flows={flows.data || []}
              cancel={(j) => act(() => api("flows/" + j + "/cancel", {}))}
            />
          )}
          {view === "Scheduler" && (
            <section>
              <h3>
                Recurring jobs{" "}
                <button onClick={() => open("New schedule")}>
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
              <a href="http://127.0.0.1:8123/docs">API reference ↗</a>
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
              {token && <code>Copy now · {token}</code>}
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
        </motion.div>
      </main>
      {modal && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) open("");
          }}
        >
          <section role="dialog" aria-label={modal}>
            <h3>
              {modal}
              <button onClick={() => open("")}>Close ×</button>
            </h3>
            {err}
            {modal === "Navigate" && nav}
            {modal === "Schedule details" && <pre>{history}</pre>}
            {modal.startsWith("New") && (
              <form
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
                      {Object.keys(samples).map((k) => (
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
                    <input name="cron" required defaultValue="*/5 * * * *" />
                    <input name="zone" required defaultValue="Asia/Kolkata" />
                  </>
                )}
                <input name="tags" placeholder="Tags, comma separated" />
                <button className="primary">
                  {modal === "New job" ? "Submit job" : "Save schedule"}
                </button>
              </form>
            )}
            {modal === "Job details" && detail && (
              <>
                <h2>{detail.spec.name}</h2>
                <code>
                  {id} · {detail.worker}
                </code>
                {detail.events.map((r: Row) => (
                  <p key={r.id}>
                    {clock(r.ts)}　{r.state}　{r.detail}
                  </p>
                ))}
                <pre>
                  {JSON.stringify(
                    {
                      input: detail.spec,
                      output: detail.output,
                      attempts: detail.attempts,
                    },
                    null,
                    2,
                  )}
                </pre>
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
        </div>
      )}
    </div>
  );
}
