# Defending TaskForge in an engineering interview

Start with a trace from `POST /jobs` to `GET /jobs/{id}`. Show the original specification, attempt rows, worker identity and committed output. Use [architecture diagrams](ARCHITECTURE.md) to explain where a failure can interrupt that trace.

## Storage and dispatch

### 1. Why use both PostgreSQL and Redis?

PostgreSQL lets the application commit job state, attempts, results and history atomically. Redis gives Celery a broker that multiple consumers can share. Losing a Redis message leaves a recoverable database record. Losing PostgreSQL removes the authority required for safe execution.

### 2. Why avoid publishing directly inside the request transaction?

Publishing first can deliver an identifier before the job exists. Committing first and then crashing can leave a job without a message. TaskForge persists a created row and lets the scheduler atomically record queue entry and publication intent.

### 3. When is an outbox row removed?

A worker removes it while claiming a queued job. Publishing merely pushes the next publication opportunity 60 seconds into the future. This covers broker loss after publication at the cost of duplicate messages when work waits longer than the reservation.

### 4. What does at-least-once mean here?

A job may be delivered repeatedly. A handler can even finish computing before its process dies without saving the result. The later retry repeats computation. External effects need independent deduplication and the application has a finite retry budget.

### 5. How does submission idempotency differ from worker deduplication?

A unique owner and key pair protects the API from repeated submissions. Matching specifications return the existing row and conflicting specifications get HTTP 409. Worker deduplication uses a conditional state update, which also works when no client key was supplied.

### 6. What if two workers receive the same message?

Each attempts to update the same queued row. The first successful claim moves it to running. The other update cannot match that state and returns no row. Only a successful claim produces an attempt and calls the handler.

### 7. How can an old worker lose authority?

Recovery can move attempt one to retrying and a later claim can start attempt two. A late completion for attempt one must match both running state and its original attempt number. Checking state alone would allow the old computation to overwrite the new one.

### 8. Why release the database connection during execution?

Spending a timeout interval holding a row lock would block cancellation and recovery. A short claim transaction frees the connection while CPU or I/O work proceeds. A second transaction verifies ownership before recording the outcome.

### 9. What does SKIP LOCKED buy the scheduler?

A competing scheduler can process different due rows without waiting on each locked row. That makes sense for a work queue where a later pass can revisit skipped rows. It sacrifices a globally consistent ordered scan. [PostgreSQL locking clauses](https://www.postgresql.org/docs/current/sql-select.html)

### 10. Can database deadlocks still happen?

Yes. A batch operation and a cancellation path can require several locks. Skipping some locked rows does not order all other writes. I would inspect the conflicting statements, standardize lock order, shorten transactions and retry an aborted transaction only if its effects are safe to repeat.

## Execution and recovery

### 11. How many jobs can run concurrently?

Compose requests three worker replicas and two Celery execution slots per replica by default. That gives six nominal slots. Actual concurrency depends on registered workers, container limits, available work, CPU and database capacity. A worker identity represents a replica, not one slot.

### 12. Why configure prefetch and late acknowledgment?

A prefetch multiplier of one limits how much work one consumer reserves ahead of others. Late acknowledgment delays normal acknowledgment until execution finishes. Broker redelivery behavior varies with failure mode, so the database recovery loop is still necessary. [Celery Redis transport](https://docs.celeryq.dev/en/stable/getting-started/backends-and-brokers/redis.html)

### 13. Does priority guarantee strict ordering?

A priority point moves a job three seconds earlier in the scheduler ordering. Even priority nine has only a 27-second advantage over zero. Redis consumers rotate queues. Running jobs, pause controls and concurrent claims can still change start order, so priority is a preference.

### 14. What happens when a queue is paused?

The scheduler excludes paused queues from publishing and the claim query checks queue status again. Already-running work can complete. Due jobs may still enter queued state, and a previously reserved message can take until its next publication opportunity to return.

### 15. How do retries avoid synchronized bursts?

The first retry waits roughly one to two seconds. The next waits roughly two to three. Random jitter reduces synchronized re-entry after a shared outage. The scheduler tick and queue backlog can add further delay.

### 16. Which failures should be retried?

A lost heartbeat or transient dependency outage can benefit from retry. Malformed CSV typically cannot. The current worker routes handler exceptions through the same budget. A useful extension would classify permanent validation failures separately and record the reason.

### 17. How do timeouts interact with worker loss?

A soft limit gives the worker a chance to record a timeout. A hard limit follows three seconds later. If the process disappears first, the scheduler can identify a stale running job once its timeout plus five seconds has elapsed or its worker heartbeat is stale.

### 18. Does a missing heartbeat prove a crash?

No. Host pauses, database delays and network partitions can produce silence. After 20 seconds without a heartbeat the recovery logic may authorize another attempt. Fencing the result protects the database, but both processes might briefly perform work.

### 19. What does cancelling a running job guarantee?

A successful cancellation changes the durable state and closes unfinished attempt records. The running function can continue until it returns or reaches its deadline. Its completion check then fails. External side effects would require separate compensation.

### 20. Why replay dead letters as new jobs?

Keeping the exhausted job intact preserves its events, failed attempts and original client key. Replay creates a fresh job without the prior schedule or key. Repeated manual clicks can therefore create multiple new jobs. A replay request key would improve this path.

## Scheduling and workflows

### 21. Why implement scheduling outside Celery Beat?

The same PostgreSQL transaction can advance a schedule, create a job and record the occurrence. The scheduler also handles delayed retries and workflow gates. The trade-off is extra polling and a shared failure domain across scheduling functions.

### 22. What prevents duplicate cron occurrences?

The scheduler locks a due schedule and records a unique schedule and due-time pair. Job creation, occurrence insertion and advancement commit together. After a long outage only one missed run is dispatched before calculating the next future occurrence.

### 23. How do time zones affect scheduling?

A one-time job requires an offset-aware timestamp. Recurring schedules use a five-field cron expression interpreted in an IANA zone, then store absolute instants. The preview endpoint exposes five occurrences. I would test ambiguous and missing local times around daylight-saving transitions.

### 24. How is a cycle rejected?

The API checks node identifiers and dependencies before calling Python's TopologicalSorter. A cycle raises an error mapped to HTTP 422. The graph is persisted only after ordering succeeds. Traversal costs scale with the number of vertices plus edges.

### 25. How does the diamond graph run?

For A → B, A → C, B → D and C → D, only A starts initially. After A completes, B and C become eligible independently. D waits for both. Worker availability determines whether B and C actually overlap. Inputs are fixed per node.

### 26. What if one branch fails?

Dependency evaluation waits for all parents to terminate. A success-only child is skipped if any parent did not complete. A failure child can run after a dead letter or cancellation. An always child can perform cleanup. The original failure remains visible in the flow outcome.

## Visibility, security and performance

### 27. Why use SSE instead of WebSockets?

The browser mainly receives change notifications and sends commands over REST. SSE supports that one-way stream with a simple HTTP endpoint. Bidirectional WebSockets could carry interactive control messages but would introduce additional connection and authorization logic.

### 28. Can the dashboard reconstruct every event from the stream?

No. A read returns up to 200 events in ascending ID order. A transaction can allocate an ID before another transaction and commit later. Reconnection may replay rows. Treat the stream as a refresh signal. Use the job detail endpoint for complete per-job history and periodically reconcile summary counts.

### 29. What protects one user's records from another?

The credential digest resolves an owner and role. Reads and mutations include owner predicates. A second account requesting someone else's job receives 404. Queue operations additionally require an administrator because their effects cross account boundaries.

### 30. What are the limitations of the rate limiter?

Counters use IP address and a fixed minute window in Redis. Shared proxies can group unrelated users and window boundaries allow bursts. Authentication fails closed when Redis is unavailable while other paths can continue. A production service should add per-account quotas and trusted proxy handling.

### 31. Which latency number would you present?

For end-user waiting time, use creation through final completion. The dashboard calculates completed execution duration from the latest start, which excludes previous failed attempts and queue delay. A timed workload comparison should report both distributions and the exact number of successful jobs.

### 32. How would you find the next scaling bottleneck?

Keep payload, concurrency per replica and host fixed. Compare one, three and five replicas with repeated runs. Divide each throughput by the one-replica throughput times replica count to estimate efficiency. Check queue age, database connections, CPU and broker traffic before attributing a plateau to the worker code.

### 33. What do the Prometheus gauges miss?

The metrics route snapshots jobs by state and active workers across tenants. Gauges can go down and do not establish how many retries occurred between scrapes. Add transition counters and latency histograms, avoid job IDs as labels and restrict scraping to trusted infrastructure.

### 34. What would you prioritize before offering this publicly?

I would isolate broker and database traffic, secure browser credentials, enforce tenant-level quotas and test backup recovery. Then I would validate schema upgrades and prove worker-loss behavior under sustained load. A successful local benchmark answers a narrower question about the tested machine.
