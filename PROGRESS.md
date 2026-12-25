# TaskForge progress · 25 December 2026

## Deployment

- [Public browser demo](https://marellavenkatadeepak.github.io/taskforge/) runs text analysis and numerical aggregation with one to five Web Workers. Input remains local. The scaling measurements, screenshots and recovery timeline are from separate Docker runs. Verified in Chrome at 390 and 1440 pixels.
- The developer stack exposes the [console](http://127.0.0.1:3123) and [API](http://127.0.0.1:8123/docs) on loopback. Three Celery containers, PostgreSQL, Redis and the scheduler passed smoke testing. In the monitoring profile, Grafana loaded the dashboard and all four Prometheus alert rules evaluated successfully.
- The isolated HTTPS deployment passed a local CA check, session and route restrictions, result retrieval, logout and a database restore rehearsal. See [deployment](DEPLOYMENT.md).
- The [hosted API](https://taskforge-mvd.onrender.com/docs) runs FastAPI, Redis, a scheduler and one Celery worker on Render Free with Neon PostgreSQL. [Check all four dependencies](https://taskforge-mvd.onrender.com/ready). Jobs require a private account. The service sleeps after inactivity and scheduled work can run late. The browser sandbox remains independent.

## Verified features

1. The API commits job creation and the scheduler writes dispatch intent atomically with the queued transition. At-least-once delivery, attempt fencing, retries, timeouts, cancellation and dead letters are exercised by tests.
2. A worker-loss drill recovered in 29.09 seconds. The separate Redis outage drill accepted 50 jobs while offline in development mode. All 100 jobs completed 7.59 seconds after the restart command returned, with zero dead letters and 100 attempts. Production deliberately fails closed for requests requiring Redis rate limits.
3. The console includes server-side filters and ordering, full history export, persistent preferences, account-scoped event views, telemetry, a bounded local lab, queue controls and scheduling. Worker CPU is relative to one core. RSS sums processes and can double-count shared pages.
4. Graph editing supports typed inputs through direct dependencies. Browser verification observed a batch result consumed by an aggregate job returning 78. Invalid bindings fail the node. Additional checks covered a four-node fork and join, cyclic graphs and failure conditions.
5. Twelve integration and unit tests passed. [Coverage](COVERAGE.txt) is 89% over five backend modules. The Playwright walkthrough includes the streaming proxy and mobile navigation. A Starlette test-client deprecation warning remains. [Benchmark conditions](BENCHMARKS.md) distinguish single-trial local results from capacity estimates.

## Remaining work

- [Hosted checks](https://github.com/marellavenkatadeepak/taskforge/actions/runs/51605204673) passed for both stacks. The [delivery workflow](.github/workflows/verify.yml) gates Pages releases on both jobs.
- Secure staging is for one trusted machine. The public API has managed HTTPS. Always-on scheduling still requires continuous compute. No external alert receiver is configured. Keep the demo and production databases separate.
- Test longer sustained loads, concurrent schedulers, schema rollback from backups, DST transitions and additional alert conditions. Add account recovery, fine-grained key scopes, retention scheduling and broader tenant isolation before public multi-user use.
- The UI uses custom Tailwind components. Analytics are descriptive, and the queue estimate assumes the most recent five-minute completion rate continues.

## Resume

Run `docker compose --profile monitoring up --build -d --wait`, then `python smoke.py`. Use `python browser.py` with CAPTURE_DIR outside the checkout to avoid replacing public captures. Never publish private environment files or screenshots without a review.
