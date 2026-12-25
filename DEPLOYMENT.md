# Deployment decision

**Use Docker Compose locally.** The [interactive demo](https://marellavenkatadeepak.github.io/taskforge/) uses browser workers on GitHub Pages. The [separate HTTPS stack](STAGING.md) runs the full API and workers on one private host. Chrome checks returned HTTP 200 on desktop and mobile and exercised the worker selector, architecture and screenshot switches. The [hosted API](https://taskforge-mvd.onrender.com/docs) runs FastAPI, Redis, a scheduler and one Celery worker on Render Free with Neon PostgreSQL. [Check all four dependencies](https://taskforge-mvd.onrender.com/ready). Jobs require a private account. The service sleeps after inactivity and scheduled work can run late. The browser sandbox remains independent. The scheduler must run even when nobody has the dashboard open. A sleeping API host leaves no process to advance scheduled jobs, retry failures or detect lost heartbeats unless those responsibilities run elsewhere.

## Free-tier assessment · 23 December 2026

| Service | Potential use | Constraint for this deployment |
|---|---|---|
| [Render Free](https://render.com/docs/free) | Short-lived web demo | Free web services sleep after 15 idle minutes. The free resource list excludes dedicated background workers, and free PostgreSQL expires after 30 days. |
| [Neon Free](https://neon.com/pricing) | Temporary PostgreSQL instance | 100 CU-hours and 1 GB of storage per project. Scheduler polling and heartbeats can prevent scale-to-zero. Continuous 0.25 CU for 30 days would consume 180 CU-hours. |
| [Upstash Redis Free](https://upstash.com/pricing/redis) | Small experimental broker | 500,000 commands per month and 250 MB of data. One command per second for 30 days is 2,592,000 commands. Measure idle Celery traffic and test broker compatibility before adoption. |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | Personal Next.js product walkthrough | Hosting the web application alone supplies no always-on Celery process. A deployed dashboard would also need a reachable API and a tested streaming proxy. |

The arithmetic illustrates possible costs against quotas. These are estimates, not measured consumption. Recheck terms before provisioning. No account upgrade or payment is required to run this repository locally.

## Local release check

Run `docker compose config --quiet`, then `docker compose up --build -d`. Inspect `docker compose ps` and follow [the smoke test](DEVELOPMENT.md). Check a completed result and a fresh heartbeat separately. The API health route tests PostgreSQL connectivity only. Use `docker compose down` to stop the stack while retaining the named database volume.

## Path to a hosted demo

Start with a clearly labeled recording or static walkthrough of a local run. Keep data synthetic and remove credentials and account identifiers. For an interactive pilot, complete the [security checklist](SECURITY.md), provision private durable PostgreSQL, broker and continuous scheduler and worker capacity, and run schema changes once before the API rollout. Build Next.js with its API destination pointing to the reachable backend. Preserve cookies and disable buffering for the event stream.

Record a baseline, take a restorable database backup, deploy compatible workers before accepting new job types and check submit, execute, retry, cancel and restart behavior. Alert on overdue outbox entries and heartbeat age. For rollback, stop accepting submissions, drain consumers where possible and restore a prior compatible image. Avoid database rollback unless a tested recovery procedure accounts for jobs accepted since the backup.

## Continuous delivery

The [TaskForge workflow](https://github.com/marellavenkatadeepak/taskforge/actions/workflows/verify.yml) runs on pull requests and pushes to main or ci/delivery. One Linux runner builds the developer stack, checks TypeScript and Python, enforces 80% backend coverage and runs API, console and static demo tests. A separate runner creates fresh credentials and runs the HTTPS stack with three workers. It checks a real result, cookie flags, restricted routes and logout. Both runners are disposable.

Only a successful main build can promote the demo. Keep Pages configured for GitHub Actions. The deployment job receives Pages write and OIDC permissions. The upload contains the four named files in site/, the two existing public PNGs and revision.txt. The workflow compares the [live revision](https://marellavenkatadeepak.github.io/taskforge/revision.txt) to the triggering commit. A failed post-deployment check requires inspection because the new page may already be serving traffic.

Run these checks with Python, Playwright and Chromium installed. Set CHANNEL=chrome to use an existing Chrome installation. The local command builds a temporary directory by default. Set SITE_OUTPUT to a new directory to retain the artifact.

    python check_site.py
    python check_site.py https://marellavenkatadeepak.github.io/taskforge/

For rollback, revert the faulty change through a reviewed commit on main. Verify the new revision and run the public check again. The previous gh-pages branch remains available as a fallback snapshot. The Pages release never exposes the Docker API, database, worker network or private staging host. Render tracks main separately with After CI Checks Pass enabled. Confirm the live deploy SHA and /ready before considering a release complete.

## Single-instance demo backend

The compact container runs FastAPI, the scheduler, one Celery consumer and a loopback-only Redis broker. PostgreSQL lives outside the container. In a local 0.1 CPU, 512 MiB test, the application authenticated a private member, completed a text job, denied audit access and invalidated the session on logout. The measured post-test memory was about 259 MiB. This is a functional check under a small resource budget, not a throughput benchmark.

Use the root Dockerfile with FORGE_COMPACT=1. Mount a file named taskforge-db at /etc/secrets/taskforge-db containing only the restricted forge_runtime SQLAlchemy URI with certificate verification enabled. Migrate separately with the owner role and provision members privately. Set PUBLIC_ORIGIN to the HTTPS address unless Render supplies RENDER_EXTERNAL_URL. Use /ready for service health and /docs for API discovery. Registration, failure injection and public metrics are disabled. Keep the owner credential off the service.

Free web instances can sleep. Due work resumes on wake and local broker contents disappear on restart. PostgreSQL stores job state and the dispatch outbox. Never run two independent compact instances against the same database. The single-instance mode shares rate limits across proxy traffic, so avoid load tests on the hosted demo. Keep the development Compose stack for benchmarks. Check free compute quotas regularly and suspend the demo if continuous traffic approaches the allowance.
