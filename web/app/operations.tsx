import { useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  Database,
  Layers,
  Radio,
  Server,
  Terminal,
  Download,
  GitBranch,
  TimerReset,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

type Row = Record<string, any>;
type Inspect = (job: string) => void;
const stations = [
  [
    "API",
    "FastAPI checks your credentials, validates the handler and resolves duplicate requests within your account.",
  ],
  [
    "PostgreSQL",
    "The scheduler commits the queue transition and a dispatch record together. A delayed job waits here until due.",
  ],
  [
    "Redis",
    "Celery sends the job ID to the selected queue. Until a worker claims it, the dispatch record can be published again.",
  ],
  [
    "Worker",
    "A worker claims the database row. Each attempt has its own number. A stale attempt cannot overwrite a newer result.",
  ],
  [
    "Result",
    "Results and status commit together. Server-sent events refresh the console. Open a job to see every attempt.",
  ],
];
const symbols = [Terminal, Database, Layers, Server, Radio];
const sec = (n: number) =>
  n < 1 ? Math.round(n * 1000) + " ms" : n.toFixed(2) + " s";
const pct = (n: number) => (100 * n).toFixed(1) + "%";
const clock = (n: number) =>
  n ? new Date(n * 1000).toLocaleTimeString() : "—";

export function Tour() {
  const [stage, setStage] = useState(0);
  return (
    <div className="tour">
      <section className="trace">
        <small>DISPATCH PATH</small>
        <h2>From request to result</h2>
        <div className="line">
          {stations.map(([title], i) => {
            const Icon = symbols[i];
            return (
              <button
                key={title}
                aria-pressed={i === stage}
                className={stage === i ? "active" : ""}
                onClick={() => setStage(i)}
              >
                <Icon size={16} />
                {title}
              </button>
            );
          })}
        </div>
        <p aria-live="polite">{stations[stage][1]}</p>
      </section>
      <div className="grid2">
        <figure>
          <a
            href="/console-preview.png"
            aria-label="View full console screenshot"
          >
            <img
              src="/console-preview.png"
              alt="Captured TaskForge console with three online workers and nine completed sample jobs"
              width={1440}
              loading="lazy"
            />
          </a>
          <figcaption>
            Local demo capture · Open the image to inspect the dashboard.
          </figcaption>
        </figure>
        <div className="quick">
          <small>LOCAL QUICK START</small>
          <h2>Run a three-worker stack</h2>
          <p>
            Clone the repository. In the TaskForge directory with Docker
            running, start the API, database, broker and workers together.
          </p>
          <pre>docker compose up --build</pre>
          <p>
            Open localhost on port 3123 and choose Try demo to run sample jobs
            with a disposable account.
          </p>
          <div className="line">
            <a href="https://github.com/marellavenkatadeepak/taskforge#readme">
              Setup guide ↗
            </a>
            <a href="https://marellavenkatadeepak.github.io/taskforge/">
              Recorded benchmarks ↗
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Topology({
  events,
  stats,
  inspect,
  connected,
}: {
  events: Row[];
  stats: Row;
  inspect: Inspect;
  connected: boolean;
}) {
  const [focus, choose] = useState<number | null>(null);
  const live = events.find((e) => e.id === focus) || events[0];
  const queues: Row[] = stats.queues;
  const workers: Row[] = stats.workers.filter(
    (w: Row) => w.online || w.name === live?.worker,
  );
  const step = live?.state;
  const stage = !step
    ? -1
    : ["created", "scheduled"].includes(step)
      ? 0
      : ["queued", "retrying"].includes(step)
        ? 1
        : step === "running"
          ? 2
          : 3;
  return (
    <>
      <section className="trace">
        <h3>
          Dispatch path{" "}
          <small className={connected ? "ok" : ""}>
            {connected ? "STREAM CONNECTED" : "RECONNECTING"}
          </small>
        </h3>
        <div className="route">
          <div>
            <small>01 · ACCEPT</small>
            <div className={stage === 0 ? "station active" : "station"}>
              <Terminal size={18} />
              FastAPI
            </div>
            <div className="station">
              <Database size={18} />
              PostgreSQL<p>Durable outbox</p>
            </div>
          </div>
          <ArrowRight />
          <div>
            <small>02 · REDIS</small>
            {queues.map((r) => (
              <div
                key={r.name}
                className={
                  "station " + (live?.queue === r.name ? "active" : "")
                }
              >
                <Layers size={16} />
                {r.name}
                <p>
                  {r.waiting} waiting ·{" "}
                  {r.paused ? "paused" : r.active + " active"}
                </p>
              </div>
            ))}
          </div>
          <ArrowRight />
          <div>
            <small>03 · CELERY</small>
            {workers.map((w) => (
              <div
                key={w.name}
                className={
                  "station " + (live?.worker === w.name ? "active" : "")
                }
              >
                <Server size={16} />
                <code>{w.name}</code>
                <p>
                  {w.online
                    ? w.busy + " active · " + w.done + " completed"
                    : "Offline"}
                </p>
              </div>
            ))}
            {!workers.length && <p>No active workers</p>}
          </div>
          <ArrowRight />
          <div>
            <small>04 · STATE</small>
            <motion.div
              key={live?.id}
              initial={{ opacity: 0.3 }}
              animate={{ opacity: 1 }}
              className={"station " + (stage === 3 ? "active" : "")}
            >
              <Radio size={16} />
              <b className={step}>{step?.replaceAll("_", " ") || "Idle"}</b>
              {live && (
                <button onClick={() => inspect(live.job)}>
                  {live.name || live.job} ↗
                </button>
              )}
            </motion.div>
            <p>
              {stats.completed} completed
              <br />
              {stats.failed} dead letters
            </p>
          </div>
        </div>
        <p>
          The highlighted route follows the selected job. Queue and worker
          counts show current activity for your account. A queue event records
          dispatch intent. Broker receipt is not measured.
        </p>
      </section>
      <section>
        <h3>
          Recent transitions
          <button
            aria-pressed={focus === null}
            className={focus === null ? "active" : ""}
            onClick={() => choose(null)}
          >
            Follow newest
          </button>
        </h3>
        {!events.length && <p>Submit a job to trace its progress.</p>}
        <div className="transitions">
          {events.map((e) => (
            <button
              key={e.id}
              className={live.id === e.id ? "active" : ""}
              onClick={() => choose(e.id)}
            >
              <code>{clock(e.ts)}</code>
              <b>{e.name || e.job}</b>
              <span className={"pill " + e.state}>
                {e.state.replaceAll("_", " ")}
              </span>
              <code>{e.worker || e.queue}</code>
            </button>
          ))}
        </div>
        <p>
          Recent events can skip transitions during bursts. Open a job for its
          full timeline.
        </p>
      </section>
    </>
  );
}

export function Analytics({ s }: { s: Row }) {
  const bins: Row[] = s.histogram || [];
  return (
    <div className="grid2">
      <section>
        <h3>
          Execution latency <small>COMPLETED JOBS</small>
        </h3>
        {bins.some((b) => b.count) ? (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={bins} margin={{ left: -25, right: 5, bottom: 16 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis
                dataKey="bucket"
                axisLine={false}
                tickLine={false}
                angle={-18}
                textAnchor="end"
                interval="preserveStartEnd"
              />
              <YAxis axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: "var(--chip)" }}
                contentStyle={{ background: "var(--panel)" }}
              />
              <Bar
                dataKey="count"
                name="Jobs"
                fill="#8473fa"
                radius={[5, 5, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <p>Complete a job to view its latency range.</p>
        )}
      </section>
      <section>
        <h3>Capacity signals</h3>
        <dl className="signals">
          <dt>Queue drain · 5 min rate</dt>
          <dd>
            {s.eta_seconds == null
              ? "Insufficient throughput data"
              : sec(s.eta_seconds)}
          </dd>
          <dt>P95 · older than one hour</dt>
          <dd>
            {s.baseline_p95 == null
              ? "Collecting samples"
              : sec(s.baseline_p95)}
          </dd>
          <dt>Failures · last hour</dt>
          <dd>
            {s.recent_failure_rate == null
              ? "No recent observations"
              : pct(s.recent_failure_rate)}
          </dd>
          <dt>Failures · prior hour</dt>
          <dd>
            {s.previous_failure_rate == null
              ? "No previous observations"
              : pct(s.previous_failure_rate)}
          </dd>
        </dl>
        <p>
          {s.recent_failure_rate != null &&
          s.previous_failure_rate != null &&
          s.recent_failure_rate > s.previous_failure_rate
            ? "Failures increased. Inspect the latest dead letters before scaling."
            : "Estimates can change as execution times and incoming traffic vary."}
        </p>
      </section>
    </div>
  );
}

export function FailureLab({
  submit,
  inspect,
}: {
  submit: (job: Row) => Promise<Row>;
  inspect: Inspect;
}) {
  const [busy, setBusy] = useState(false);
  const [submitted, record] = useState<Row[]>([]);
  const [error, warn] = useState("");
  async function drill(
    name: string,
    seconds: number,
    fail: number,
    retries: number,
    timeout: number,
    n: number,
  ) {
    setBusy(true);
    warn("");
    record([]);
    const attempt = crypto.randomUUID();
    try {
      for (let i = 0; i < n; i++) {
        const result = await submit({
          kind: "demo",
          name: "Lab · " + name + (n > 1 ? " " + (i + 1) : ""),
          params: { seconds, fail },
          retries,
          timeout,
          queue: "batch",
          key: attempt + "-" + i,
          tags: ["lab"],
        });
        record((prev) => [...prev, result]);
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3>
        Failure lab <small>AUTHORIZED SANDBOX</small>
      </h3>
      <p>
        Each drill submits real, bounded jobs to the batch queue. Open a job
        below to inspect its attempts.
      </p>
      <div className="line">
        <button disabled={busy} onClick={() => drill("Retry", 1, 1, 1, 4, 1)}>
          <TimerReset size={16} />
          Fail once
        </button>
        <button disabled={busy} onClick={() => drill("Timeout", 4, 0, 0, 1, 1)}>
          Timeout after 1s
        </button>
        <button disabled={busy} onClick={() => drill("Exhaust", 0, 3, 2, 3, 1)}>
          Exhaust two retries
        </button>
        <button disabled={busy} onClick={() => drill("Burst", 3, 0, 0, 6, 10)}>
          Queue ten jobs
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="line">
        {submitted.map((r) => (
          <button key={r.id} onClick={() => inspect(r.id)}>
            {r.spec.name} ↗
          </button>
        ))}
      </div>
      <details>
        <summary>Worker interruption drill</summary>
        <p>
          Only in a disposable local Compose environment, run lab.py with LAB=1
          in your shell. The CLI stops and restores the test worker. Browser
          access to the Docker engine is disabled.
        </p>
      </details>
    </section>
  );
}

export function Timeline({ detail }: { detail: Row }) {
  const binary = detail.output?.pdf ? "pdf" : detail.output?.png ? "png" : null;
  const kind = binary === "pdf" ? "application/pdf" : "image/png";
  return (
    <>
      <h2>{detail.spec.name}</h2>
      <div className="line">
        <span className={"pill " + detail.state}>
          {detail.state.replaceAll("_", " ")}
        </span>
        <code>{detail.id}</code>
      </div>
      <dl className="signals">
        <dt>Worker</dt>
        <dd>{detail.worker || "Unassigned"}</dd>
        <dt>Queue</dt>
        <dd>
          {detail.queue} · P{detail.priority}
        </dd>
        <dt>Last execution</dt>
        <dd>
          {detail.started && detail.finished
            ? sec(detail.finished - detail.started)
            : "—"}
        </dd>
        <dt>Attempts</dt>
        <dd>{detail.attempts.length}</dd>
      </dl>
      {detail.error && <p className="bad">{detail.error}</p>}
      <h3>
        <GitBranch size={16} />
        Execution timeline
      </h3>
      <ol className="timeline">
        {detail.events.map((r: Row) => (
          <li key={r.id}>
            <time dateTime={new Date(r.ts * 1000).toISOString()}>
              {clock(r.ts)}
            </time>
            <b className={r.state}>{r.state.replaceAll("_", " ")}</b>
            <code>{r.detail}</code>
          </li>
        ))}
      </ol>
      {binary && (
        <a
          className="line"
          href={"data:" + kind + ";base64," + detail.output[binary]}
          download={detail.id + "." + binary}
        >
          <Download size={16} />
          Download {binary.toUpperCase()}
        </a>
      )}
      {["Output", "Input", "Attempts"].map((label, i) => (
        <details key={label} open={!i && !binary}>
          <summary>{label}</summary>
          <pre>
            {JSON.stringify(
              [detail.output, detail.spec, detail.attempts][i],
              null,
              2,
            )}
          </pre>
        </details>
      ))}
    </>
  );
}
