# TaskForge

[![TaskForge CI and deployment](https://github.com/marellavenkatadeepak/taskforge/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/marellavenkatadeepak/taskforge/actions/workflows/verify.yml)

**Distributed jobs. Reliable execution. Real-time visibility.**

Submit a job, see which worker claimed it and follow each attempt through to a result or a dead letter. TaskForge is a locally tested development platform. The default stack runs three independent Celery containers.

The [hosted API](https://taskforge-mvd.onrender.com/docs) runs FastAPI, Redis, a scheduler and one Celery worker on Render Free with Neon PostgreSQL. [Check all four dependencies](https://taskforge-mvd.onrender.com/ready). Jobs require a private account. The service sleeps after inactivity and scheduled work can run late. The browser sandbox remains independent.

[Run the interactive browser demo](https://marellavenkatadeepak.github.io/taskforge/) · Try word counting or numerical aggregation with one to five browser workers. The separate Docker benchmarks and screenshots are recorded. For persistent jobs and distributed workers, run Compose locally.

![TaskForge word count in the browser sandbox](docs/screenshots/taskforge-dashboard.jpg)

### How many workers helped?

Three local trials per configuration, 1,000 short text jobs each. The hosted service uses one worker and the browser sandbox uses Web Workers.

| Containers | Jobs/s, median | Jobs/s, range | p95 ms, median | p95 ms, range |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 52.46 | 46.54–67.65 | 597 | 592–646 |
| 3 | 41.05 | 39.34–48.87 | 527 | 501–538 |
| 5 | 66.48 | 63.27–68.75 | 464 | 458–474 |

All 9,000 jobs completed. Five containers had the highest median throughput and the lowest median p95. Three containers finished fewer jobs per second than one despite lower p95 latency. Throughput includes submission time. The latency clock starts when each job is created.

[Inspect the measurements and recovery drills](BENCHMARKS.md) · [Interactive case study](https://marellavenkatadeepak.github.io/marella-portfolio/#project-taskforge)

![TaskForge local demo with actual worker activity](dashboard.png)

[Mobile screenshot](mobile.png) · [Architecture and ER diagram](ARCHITECTURE.md) · [Measurements](BENCHMARKS.md) · [Interview guide](INTERVIEW_PREPARATION.md) · [Progress](PROGRESS.md)

[HTTPS staging guide](STAGING.md) · [Deployment options](DEPLOYMENT.md)

## Start locally

Install Docker with Compose v2. From the repository root run

```sh
docker compose up --build
```

Open [the console](http://127.0.0.1:3123) and select **Try demo** to create a disposable account and submit nine real sample jobs. Register separately to keep access. Use synthetic data only. The default credentials and HTTP cookies are for local use. See [security](SECURITY.md) before changing network bindings.

## Run your first job

The [interactive API](http://127.0.0.1:8123/docs) supports cookie sessions and bearer tokens. Create a developer key under Settings, put it in the FORGE_KEY environment variable and install HTTPX. Run this in the repository root.

```python
import os
from sdk import TaskForge
client = TaskForge(key=os.environ["FORGE_KEY"])
job = dict(name="Release notes", kind="text", params={"text":"Ship it ship it"})
j = client.submit(**job, key="example-1")
print(client.status(j)["state"])
print(client.result(j))
# Optional recurring job, pause it on the Scheduler page when finished.
# client.schedule("0 9 * * 1-5", job, "Asia/Kolkata")
client.close()
```

The handlers accept text, CSV, JSON, numeric arrays, and base64 files for checksums and thumbnailing. Report and PDF generation use text input. The demo workload sleeps for at most ten seconds and can fail selected attempts. Job types are allowlisted. No user scripts or remote fetches run.

## Components

Next.js, TypeScript, Tailwind, Motion, TanStack Query, Recharts, Lucide and React Flow drive the console. FastAPI uses Pydantic, synchronous SQLAlchemy Core transactions and Alembic. AsyncIO serves event invalidations. A dedicated scheduler handles both due jobs and outbox publication, avoiding a second schedule store in Beat.

```mermaid
flowchart LR
  Console --> API --> PostgreSQL
  Scheduler <--> PostgreSQL
  Scheduler --> Redis --> Workers --> PostgreSQL
  API -->|SSE| Console
```

```mermaid
flowchart LR
  Created --> Scheduled --> Queued
  Created --> Queued --> Running --> Completed
  Running --> Failure[Failed or timed out]
  Failure --> Retrying --> Queued
  Failure --> DeadLetter
  Running --> Cancelled
  Queued --> Cancelled
```

The queue transition and outbox insert commit together. Redis can deliver more than once. A database claim and attempt counter fence stale results. A cancelled task may finish computing. Pure handlers keep retries safe. [Detailed state model and schema](ARCHITECTURE.md#entity-relationships).

## Checks and operations

```sh
docker compose run --rm -e COVERAGE_FILE=/tmp/.coverage api python -m pytest -p no:cacheprovider --cov=forge --cov=handlers --cov=advanced --cov=operations --cov=retention test_forge.py
python smoke.py
python bench.py 100
docker compose --profile monitoring up -d
```

Host smoke and benchmark scripts require HTTPX. Install Playwright and its Chromium browser to run `python browser.py`. Prometheus uses port 9090 and Grafana uses 3100 with a preconfigured data source. Query forge_jobs or forge_workers. Queue pause requires an admin. For a disposable local operator, use `docker compose exec db psql -U forge` and update only your own test user with `UPDATE users SET role='admin' WHERE email='operator@example.invalid';`.

[Twelve tests passed with 89% coverage](COVERAGE.txt). The earlier 79.93 jobs/s result used the pre-scheduler core. See [benchmarks and recovery limitations](BENCHMARKS.md). A four-node fork and join was tested through real workers. Direct dependencies can pass full results or named fields into a child. See the [binding example](ARCHITECTURE.md#output-bindings). The jobs API searches and sorts across all pages. Export one page as JSON or the full account history as streaming NDJSON. Public visitors use browser workers. The full API also completed an authenticated text job on Render. The three-worker results above were measured locally.

[Development](DEVELOPMENT.md) · [Deployment](DEPLOYMENT.md) · [Contributing](CONTRIBUTING.md) · [Changes](CHANGELOG.md)
