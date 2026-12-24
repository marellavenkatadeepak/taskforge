# Local measurements · 23 December 2026

Windows host, Docker Desktop Linux engine reporting 16 CPUs and 8,166,506,496 bytes RAM. Python 3.12, PostgreSQL 16, Redis 7, one FastAPI process, one scheduler, two prefork processes per Celery container, prefetch multiplier 1. These measurements cover the original core before adding the recurring schedule and DAG scans. Re-run before sizing a deployment.

| Worker containers | Successful | Wall s | Jobs/s | Mean ms | P50 | P95 | P99 | Mean queue ms | Efficiency |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|1|1000/1000|18.70|53.46|3325|3040|6081|7174|3103|100%|
|3|1000/1000|12.51|79.93|304|300|477|521|103|49.8%|
|5|1000/1000|12.59|79.44|325|317|496|589|110|29.7%|

[Raw measurements](measurements.jsonl). The driver uses eight HTTP submission threads, a fresh synthetic user, one default queue and three-word text inputs. It checks the full ID set, terminal counts and one result. Wall time runs from first submission through the final statistics poll. Latency runs from persisted creation to finish. Percentiles use nearest rank. Wait runs from queue entry to start. Efficiency divides throughput by single-worker throughput times replica count. The initial 100-job run, including worker startup, completed in 3.075 s across three workers.

One run per size in order 1, 5, 3, with 12 seconds after each resize. Other builds shared the host. Five workers showed no improvement over three. The roughly 80 jobs/s plateau could reflect the client, API, dispatch or shared database. Tracing and repeated trials are needed to isolate it. These measurements do not predict PDF or image throughput.

## Reproduce

Use an isolated local stack with no unrelated jobs. Install HTTPX and start Compose as in [development](DEVELOPMENT.md). Repeat for N = 1, 5, 3.

```sh
docker compose up -d --no-deps --scale worker=1 worker
sleep 12
python bench.py 1000
```

The separate k6 script checks submission only. Provide a temporary key via FORGE_KEY and run `k6 run load.js`.

## Recovery drill

Run only against the disposable local taskforge Compose project. With at least two workers and no other tasks, set LAB=1 in the shell and run `python lab.py`. The script stops the container claiming the eight-second demo workload and starts it again in a finally block. One run took 29.09 seconds from issuing the stop to observing successful completion. The scheduler recorded a lost heartbeat about 19.23 seconds after the first claim. Another worker finished attempt two. The measure includes backoff, the second workload and observation delay.

Use the demo handler with {"seconds":5}, timeout 1 and retries 0 to exercise dead lettering, or {"fail":1} and retries 2 to observe recovery. Use a burst of demo jobs to observe congestion. No public container control endpoint is provided.

## Independent submission check

The k6 workload passed 100 of 100 HTTP checks with five virtual users and no HTTP errors. The driver targeted api on port 8000 from the internal Compose network. A subsequent API read showed all 100 completed and zero dead letters. The temporary key was revoked. This is a separate test from the 1,000-job latency measurements.

## Broker interruption · 24 December 2026

In the isolated development Compose project, the driver submitted 30 text jobs, stopped Redis, submitted another 50 using an existing session and then started Redis before submitting 20 more. The driver observed all 100 distinct IDs as completed 7.59 seconds after broker start, with 100 attempts, zero dead letters and a correct sample output. This includes the final 20 submissions and polling. It is one run. The secure profile fails closed while its rate limiter is unavailable.

Use the broker drill instructions in [STAGING.md](STAGING.md#monitoring-and-drills). The default priority ordering now ages jobs and consumers rotate queues. The earlier scaling trials predate those changes.
