# Architecture

PostgreSQL owns job state. A Redis message carries a job identifier that invites a worker to claim a row. Only a successful database transition authorizes work. The scheduler, API and workers share a Python image and schema but have distinct entry points.

```mermaid
flowchart LR
  UI[Next.js dashboard] -->|REST via /api| API[FastAPI]
  API -->|SSE invalidations| UI
  API -->|credentials and jobs| DB[(PostgreSQL)]
  API -->|rate limits| R[(Redis)]
  S[Scheduler] <-->|due rows and outbox| DB
  S -->|Celery publish| R
  R --> F[fast]
  R --> D[default]
  R --> B[batch]
  F --> W[Celery worker pool]
  D --> W
  B --> W
  W <-->|claim, heartbeat, finish| DB
```

## One job, four commits

1. **Acceptance.** An authenticated request validates a job and commits its specification and creation event. An optional owner-scoped key deduplicates retries of the same request. A conflicting specification returns 409. An acknowledged job can still be waiting for a scheduler tick.
2. **Enqueue.** The scheduler claims up to 200 due rows with row locks and `SKIP LOCKED`. It writes the queued transition, event and outbox row together. It reserves up to 100 available outbox rows by moving their next publication time 60 seconds forward. Only after commit does it send identifiers to Celery. A separate retry reservation can occur without another state change.
3. **Claim.** A worker conditionally changes a queued job on an unpaused queue to running, increments the attempt counter, records its identity, deletes the outbox record and inserts attempt and event rows. The handler executes **outside** this transaction.
4. **Finish.** The worker locks the job only if its status is still running and its attempt number still matches. It records either the output or the failure, closes the attempt and commits the next state and events. Cancellation and recovery invalidate late completions.

```mermaid
stateDiagram-v2
  [*] --> created
  created --> scheduled: future instant
  created --> queued: due
  scheduled --> queued: due
  queued --> running: claim
  running --> completed: result committed
  running --> retrying: error or timeout with budget
  running --> dead_letter: exhausted
  retrying --> queued: due
  created --> cancelled
  scheduled --> cancelled
  queued --> cancelled
  running --> cancelled
  retrying --> cancelled
  cancelled --> [*]
  dead_letter --> [*]
  completed --> [*]
```

The diagram includes the creation event. A future job is inserted directly in scheduled state. `failed` and `timed_out` describe attempt events. The job moves directly to retrying or dead letter in the same transaction. Manual replay creates a new job and clears the original schedule and key.

## Delivery and recovery

Delivery is **at least once** under eventual service recovery, with bounded application retries. Cancellation, paused queues and exhausted budgets stop progress. A worker can compute a result more than once. Only the current attempt may commit. A downstream payment or email would still need its own idempotency mechanism.

| Failure point | Durable evidence | Recovery and limits |
|---|---|---|
| Response lost after insert | Job and optional key | Retry with the same key and payload. Without a key a second submission creates another job. |
| Publish fails or Redis loses pending messages | Outbox survives until claim | Scheduler retries after reservation expiry. Slow queues can accumulate duplicate messages. |
| Worker dies after claim | Running attempt and last heartbeat | A tick handles a heartbeat older than 20 seconds or a start older than timeout plus five seconds. Delay and pauses can produce false positives. |
| Handler exceeds deadline | Attempt and requested timeout | Celery gets a soft limit and a hard limit three seconds later. The worker also checks elapsed time. A killed process relies on recovery. |
| Failure during execution | Attempt error and event history | Delay is 2 raised to min(5, attempt − 1) seconds plus less than one second of jitter. Two retries allow three attempts. |
| Cancel races with finish | Job lock serializes both writes | The first terminal commit wins. Cancellation drops dispatch intent and closes active attempts. Computation already started may continue. |
| PostgreSQL unavailable | No safe authority for new claims | Restore the database before resuming. The named volume is local persistence, not a backup. |

## Scheduling and workflows

A custom scheduler combines row recovery, outbox dispatch, workflow advancement and recurring schedules. This avoids coordinating a separate Celery Beat schedule store. Five numeric cron fields are interpreted in an IANA zone. Due times are absolute Unix seconds. The run key is the pair of schedule and due instant. Each overdue schedule generates one catch-up run, then advances from the current time. Resume computes the next future occurrence. Test daylight-saving transitions in the target zone.

Flows accept 1–50 nodes. Python's topological sorter rejects cycles before persistence. Parent edges refer to nodes in the same flow. Roots can start together. Each child waits for every parent to finish before checking its condition.

| Condition | Dispatch rule |
|---|---|
| success | Every dependency completed. |
| failure | At least one dependency was cancelled or reached dead letter. |
| always | All dependencies are terminal, including skipped ones. |

Ineligible nodes become skipped. A successful failure handler does not erase the original failure. Flow cancellation closes outstanding jobs. Data moves only through an explicit mapping.

### Output bindings

Submit this JSON to POST /flows. The batch handler returns two partial sums. The aggregate handler validates that output as a numeric array and returns a total of 78.

```json
{"nodes":[
 {"id":"a","job":{"name":"Partial sums","kind":"batch","params":{"values":[1,2,3,4,5,6,7,8,9,10,11,12]}}},
 {"id":"b","needs":["a"],"job":{"name":"Combine","kind":"aggregate","params":{"values":[0]}},"bindings":{"values":{"node":"a","field":""}}}
]}
```

The template must pass initial validation including a sample target parameter. An empty field copies the whole result. A named field reads one top-level value. Missing output or failed validation leaves the child in dead letter with an error. Sources must be immediate parents in the same graph. The dispatcher defers quota-limited graphs, pauses invalid schedule templates and records the pause in the audit log.

## Entity relationships

```mermaid
erDiagram
    USERS ||--o{ TOKENS : owns
    USERS ||--o{ JOBS : submits
    QUEUES ||--o{ JOBS : routes
    WORKERS o|--o{ JOBS : last_executes
    JOBS ||--o{ EVENTS : records
    JOBS ||--o{ ATTEMPTS : tries
    WORKERS ||--o{ ATTEMPTS : performs
    JOBS ||--o| RESULTS : produces
    JOBS ||--o| OUTBOX : awaits
    USERS ||--o{ SCHEDULES : creates
    SCHEDULES ||--o{ SCHEDULE_RUNS : generates
    JOBS ||--o| SCHEDULE_RUNS : represents
    USERS ||--o{ FLOWS : starts
    FLOWS ||--|{ FLOW_NODES : contains
    JOBS o|--o| FLOW_NODES : executes
    FLOW_NODES ||--o{ FLOW_EDGES : parent
    FLOW_NODES ||--o{ FLOW_EDGES : child
```

The job JSONB specification preserves type-specific input. Indexed columns support owner timelines and due scans. Separate result rows keep large binary representations out of list responses. Attempts retain history even when the job's current timestamps change. Tokens share a table for sessions and developer keys. Workers retain the latest heartbeat and a separate heartbeats table records RSS and CPU samples. Audit rows cover sessions, key changes, queue changes and job, schedule and flow operations. They do not include every read. A single dispatch_clock row records scheduler health.

## Read model and limits

The stream polls PostgreSQL each second per subscriber and reads up to 200 ascending event IDs. The dashboard keeps the latest 100. A reconnect can replay events, and concurrent commits can be seen out of order. Refresh job detail for the authoritative timeline. Stats count the caller's jobs while worker availability is global. Dashboard duration uses the final attempt whereas the benchmark measures creation through completion. A retry can therefore increase benchmark latency without moving dashboard execution time by the same amount.

The maintenance CLI previews bounded batches of terminal records, expired tokens, old audit records and heartbeat history. Apply only after a backup and after the client retry window. Pruning job rows releases their idempotency keys. See [maintenance](STAGING.md#recovery-and-retention).
